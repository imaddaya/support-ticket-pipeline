"""Explicit live external import via API -> Redis -> separate Celery worker.

Not part of pytest: run only when deliberately verifying the real free provider.
"""

import json
from pathlib import Path

import httpx

from live_check import wait

with httpx.Client(base_url="http://api:8000", timeout=20) as client:
    response = client.post("/api/v1/imports/demo", json={"limit": 5})
    assert response.status_code == 202, response.text
    job = wait(client, response.json()["id"])
    tickets = client.get("/api/v1/tickets", params={"source": "jsonplaceholder-demo"}).json()
    evidence = {
        "provider_url": "https://jsonplaceholder.typicode.com/posts/{1..5}",
        "tls_verification": True,
        "execution": "API publication to Redis, processed by separate Celery worker",
        "job": job,
        "tickets": tickets,
    }
    target = Path("/evidence")
    target.mkdir(exist_ok=True)
    (target / "live-external-results.json").write_text(json.dumps(evidence, indent=2))
    print(json.dumps(evidence, indent=2))
    assert job["status"] == "completed", job
    assert job["accepted"] + job["duplicates"] == 5
    assert tickets["total"] >= 5
    assert all(t["source"] == "jsonplaceholder-demo" for t in tickets["items"])
