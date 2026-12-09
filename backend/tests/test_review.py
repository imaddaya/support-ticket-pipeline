import os
import uuid

import pytest
from fastapi.testclient import TestClient

from support_pipeline.api import app
from support_pipeline.db import Job, Session, Ticket
from support_pipeline.providers import Ollama, Result
from support_pipeline.tasks import process

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Opt-in PostgreSQL tests")


def test_analysis_review_and_filter_contract(monkeypatch):
    async def controlled_result(*args):
        return Result(category="billing", summary="Controlled test result, not live inference.")

    monkeypatch.setattr(Ollama, "suggest", controlled_result)
    monkeypatch.setattr(process, "apply_async", lambda **kwargs: None)
    client = TestClient(app)
    with Session.begin() as session:
        parent = Job(kind="csv", payload={}, status="completed")
        session.add(parent)
        session.flush()
        ticket = Ticket(
            source="synthetic-review",
            external_id=str(uuid.uuid4()),
            title="Review test",
            body="Preserved original",
            job_id=parent.id,
        )
        session.add(ticket)
        session.flush()
    response = client.post(f"/api/v1/tickets/{ticket.id}/analysis")
    assert response.status_code == 202
    active = client.get(f"/api/v1/tickets/{ticket.id}").json()["analysis_job"]
    assert active["id"] == response.json()["id"] and active["status"] == "queued"
    assert client.post(f"/api/v1/tickets/{ticket.id}/analysis").status_code == 409
    process.run(response.json()["id"])
    suggestion = client.get(f"/api/v1/tickets/{ticket.id}").json()["suggestions"][0]
    route = f"/api/v1/suggestions/{suggestion['id']}/review"
    assert client.put(route, json={"category": "unsupported", "summary": "Test"}).status_code == 422
    reviewed = client.put(route, json={"category": "account", "summary": "Human correction"})
    assert reviewed.status_code == 200
    assert reviewed.json()["category"] == "billing"
    assert reviewed.json()["review_category"] == "account"
    assert client.get(f"/api/v1/tickets/{ticket.id}").json()["body"] == "Preserved original"
    matching = client.get("/api/v1/tickets?source=synthetic-review&category=account&page_size=50").json()
    assert ticket.id in [t["id"] for t in matching["items"]]
