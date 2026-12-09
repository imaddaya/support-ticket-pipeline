"""Explicit separate-worker smoke check; no external provider requests."""

from pathlib import Path

import httpx

from live_check import wait

with httpx.Client(base_url="http://api:8000", timeout=20) as client:
    for _ in range(2):
        response = client.post(
            "/api/v1/imports/csv", files={"file": ("tickets.csv", Path("examples/tickets.csv").read_bytes())}
        )
        assert response.status_code == 202, response.text
        job = wait(client, response.json()["id"])
        assert job["status"] == "completed", job
        assert job["rejected"] == 2 and len(job["invalid_rows"]) == 2
        print({key: job[key] for key in ("id", "task_id", "status", "accepted", "rejected", "duplicates")})
    assert job["accepted"] == 0 and job["duplicates"] == 5
