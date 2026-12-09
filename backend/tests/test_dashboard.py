import os
import sys
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from support_pipeline.api import app
from support_pipeline.cleanup import main
from support_pipeline.db import Job, Session, Ticket

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Opt-in PostgreSQL tests")


def test_job_pagination_and_labels():
    with Session.begin() as session:
        for i in range(11):
            session.add(Job(kind="csv", status="completed", payload={"filename": f"file-{i}.csv"}))
    client = TestClient(app)
    first = client.get("/api/v1/jobs").json()
    second = client.get("/api/v1/jobs?page=2").json()
    assert len(first["items"]) == 10
    assert first["page_size"] == 10 and first["total"] >= 11
    assert not ({j["id"] for j in first["items"]} & {j["id"] for j in second["items"]})
    assert first["items"][0]["label"].startswith("file-")
    assert client.get("/api/v1/jobs?page=0").status_code == 422
    assert client.get("/api/v1/jobs?page_size=11").status_code == 422


def test_cleanup_removes_only_recognised_fixture_and_preserves_shared_job(monkeypatch, tmp_path):
    token = "e2e-" + str(uuid4())
    with Session.begin() as session:
        job = Job(kind="csv", status="completed", payload={})
        session.add(job)
        session.flush()
        fixture = Ticket(
            source="synthetic-csv",
            external_id=token,
            title="Automated test",
            body="Synthetic browser verification",
            job_id=job.id,
        )
        retained = Ticket(
            source="synthetic-csv",
            external_id=str(uuid4()),
            title="Retain me",
            body="A normal synthetic ticket",
            job_id=job.id,
        )
        session.add_all([fixture, retained])
        session.flush()
    backup = tmp_path / "backup.json"
    monkeypatch.setattr(sys, "argv", ["cleanup", "--apply", "--external-id", token, "--backup", str(backup)])
    main()
    assert backup.exists()
    with Session() as session:
        assert session.get(Ticket, fixture.id) is None
        assert session.get(Ticket, retained.id) is not None
        assert session.get(Job, job.id) is not None
