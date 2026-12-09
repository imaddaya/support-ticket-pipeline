"""Explicit real service checks, deliberately excluded from normal pytest discovery."""

import json
import time
from pathlib import Path

import httpx


def wait(client, job_id):
    for _ in range(180):
        job = client.get("/api/v1/jobs/" + job_id).json()
        if job["status"] in ("completed", "failed"):
            return job
        time.sleep(1)
    raise RuntimeError("Job did not finish within 180 seconds")


def main():
    evidence = {}
    with httpx.Client(base_url="http://api:8000", timeout=20) as client:
        assert client.get("/ready").status_code == 200
        content = Path("examples/tickets.csv").read_bytes()
        for name in ("first_csv", "repeat_csv"):
            response = client.post("/api/v1/imports/csv", files={"file": ("tickets.csv", content)})
            assert response.status_code == 202, response.text
            evidence[name] = wait(client, response.json()["id"])
            assert evidence[name]["status"] == "completed", evidence[name]
        assert evidence["repeat_csv"]["accepted"] == 0
        assert evidence["repeat_csv"]["duplicates"] == 5
        response = client.post("/api/v1/imports/demo", json={"limit": 5})
        assert response.status_code == 202
        evidence["live_jsonplaceholder"] = wait(client, response.json()["id"])
        tickets = client.get("/api/v1/tickets", params={"q": "Charged twice"}).json()["items"]
        ticket_id = tickets[0]["id"]
        response = client.post(f"/api/v1/tickets/{ticket_id}/analysis")
        assert response.status_code == 202
        evidence["live_ollama_job"] = wait(client, response.json()["id"])
        detail = client.get(f"/api/v1/tickets/{ticket_id}").json()
        evidence["live_suggestion"] = detail["suggestions"][0]
        if evidence["live_suggestion"]["status"] == "succeeded":
            response = client.put(
                "/api/v1/suggestions/" + str(evidence["live_suggestion"]["id"]) + "/review",
                json={"category": "billing", "summary": "Reviewer verified duplicate charge report."},
            )
            assert response.status_code == 200
            assert response.json()["review_category"] == "billing"
            assert client.get(f"/api/v1/tickets/{ticket_id}").json()["body"] == detail["body"]
            assert client.get("/api/v1/tickets?category=billing").json()["total"] >= 1
            evidence["human_review"] = "passed; original body unchanged"
    Path("/evidence/live-results.json").write_text(json.dumps(evidence, indent=2))
    print(json.dumps(evidence, indent=2))
    assert evidence["live_jsonplaceholder"]["status"] == "completed"
    assert evidence["live_ollama_job"]["status"] == "completed"


if __name__ == "__main__":
    main()
