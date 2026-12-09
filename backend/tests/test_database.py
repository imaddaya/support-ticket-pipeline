"""Run against the project-owned PostgreSQL database, never a shared database."""

import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from support_pipeline.api import app
from support_pipeline.db import Job, Session, Ticket
from support_pipeline.tasks import process

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Opt-in PostgreSQL tests")
client = TestClient(app)


def test_transactions_import_counts_and_redelivery():
    token = str(uuid.uuid4())
    with Session.begin() as session:
        job = Job(
            kind="csv",
            payload={
                "rows": [
                    {"external_id": token, "title": "Original", "body": "Safe"},
                    {"external_id": token, "title": "Repeated", "body": "Safe"},
                    {"external_id": "invalid", "title": "", "body": "Safe"},
                ]
            },
        )
        session.add(job)
        session.flush()
    process.run(job.id)
    process.run(job.id)
    detail = client.get("/api/v1/jobs/" + job.id).json()
    assert (detail["accepted"], detail["duplicates"], detail["rejected"]) == (1, 1, 1)
    assert detail["invalid_rows"][0]["row_number"] == 4
    assert len(detail["attempts"]) == 1
    with Session() as session:
        assert (
            session.scalar(select(func.count()).select_from(Ticket).where(Ticket.external_id == token)) == 1
        )
    with pytest.raises(RuntimeError):
        with Session.begin() as session:
            session.add(Job(kind="csv", payload={}))
            session.flush()
            raise RuntimeError("rollback")
    response = client.get("/api/v1/tickets", params={"q": "Original", "page_size": 1})
    assert response.status_code == 200 and response.json()["page_size"] == 1
    assert client.get("/api/v1/tickets?page=0").status_code == 422
    assert client.get("/api/v1/tickets?category=bogus").status_code == 422
    assert client.get("/api/v1/jobs/missing").status_code == 404


def test_queue_publication_failure(monkeypatch):
    def fail(*args, **kwargs):
        raise ConnectionError("controlled redis outage")

    monkeypatch.setattr(process, "apply_async", fail)
    response = client.post("/api/v1/imports/demo", json={"limit": 2})
    assert response.status_code == 503
    assert "Queue publication failed" in response.json()["error"]["message"]
    assert client.get("/api/v1/jobs/" + response.json()["id"]).json()["status"] == "failed"


def test_model_failure_preserves_original(monkeypatch):
    from support_pipeline.providers import Ollama

    async def fail(*args):
        raise ValueError("controlled malformed model output")

    monkeypatch.setattr(Ollama, "suggest", fail)
    with Session.begin() as session:
        parent = Job(kind="csv", payload={}, status="completed")
        session.add(parent)
        session.flush()
        ticket = Ticket(
            source="synthetic-test",
            external_id=str(uuid.uuid4()),
            title="Original",
            body="Unchanged synthetic data",
            job_id=parent.id,
        )
        session.add(ticket)
        session.flush()
        job = Job(kind="analysis", payload={"ticket_id": ticket.id})
        session.add(job)
        session.flush()
    process.run(job.id)
    detail = client.get(f"/api/v1/tickets/{ticket.id}").json()
    assert detail["body"] == "Unchanged synthetic data"
    assert detail["suggestions"][0]["status"] == "failed"


def test_concurrent_delivery_has_one_committed_effect():
    from concurrent.futures import ThreadPoolExecutor

    token = str(uuid.uuid4())
    with Session.begin() as session:
        job = Job(
            kind="csv", payload={"rows": [{"external_id": token, "title": "Concurrent", "body": "Synthetic"}]}
        )
        session.add(job)
        session.flush()
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda _: process.run(job.id), range(4)))
    response = client.get("/api/v1/jobs/" + job.id).json()
    assert response["accepted"] == 1 and response["status"] == "completed"
    assert all(a["status"] in ("completed", "skipped") for a in response["attempts"])
    with Session() as session:
        assert (
            session.scalar(select(func.count()).select_from(Ticket).where(Ticket.external_id == token)) == 1
        )
