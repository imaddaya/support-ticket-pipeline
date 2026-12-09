"""Explicit local-model outage/recovery acceptance; not collected by pytest.

Stop/start only the project's Ollama service outside this script between phases.
"""

import argparse
import json
from pathlib import Path

import httpx

from live_check import wait
from support_pipeline.db import Job, Session

parser = argparse.ArgumentParser()
parser.add_argument("phase", choices=["failure", "recovery"])
args = parser.parse_args()
path = Path("/evidence/model-acceptance.json")
evidence = json.loads(path.read_text()) if path.exists() else {}
with httpx.Client(base_url="http://api:8000", timeout=20) as client:
    ticket = client.get("/api/v1/tickets", params={"q": "Charged twice"}).json()["items"][0]
    route = (
        f"/api/v1/jobs/{evidence['failure']['job']['id']}/retry"
        if args.phase == "recovery"
        else f"/api/v1/tickets/{ticket['id']}/analysis"
    )
    response = client.post(route)
    assert response.status_code == 202, response.text
    job = wait(client, response.json()["id"])
    with Session.begin() as session:
        stored = session.get(Job, job["id"])
        stored.payload = {
            **stored.payload,
            "title": "Model-offline check (expected failure)" if args.phase == "failure" else ticket["title"],
        }
    job = client.get(f"/api/v1/jobs/{job['id']}").json()
    detail = client.get(f"/api/v1/tickets/{ticket['id']}").json()
    assert detail["body"] == ticket["body"]
    assert job["status"] == ("failed" if args.phase == "failure" else "completed"), job
    if args.phase == "recovery":
        suggestion = detail["suggestions"][0]
        assert suggestion["status"] == "succeeded"
        review = client.put(
            f"/api/v1/suggestions/{suggestion['id']}/review",
            json={"category": "billing", "summary": "Customer reports two November subscription charges."},
        )
        assert review.status_code == 200
        detail = client.get(f"/api/v1/tickets/{ticket['id']}").json()
        assert (
            detail["suggestions"][0]["review_summary"]
            == "Customer reports two November subscription charges."
        )
    evidence[args.phase] = {"job": job, "ticket": detail, "original_preserved": True}
    path.write_text(json.dumps(evidence, indent=2))
    print(args.phase, job["status"], job["id"])
