import asyncio
import threading

import httpx
from fastapi.responses import JSONResponse

from support_pipeline import api


def test_slow_csv_publication_does_not_block_health(monkeypatch):
    started = threading.Event()
    release = threading.Event()
    loop_thread = threading.get_ident()
    worker_threads = []

    def slow_enqueue(kind, payload):
        assert kind == "csv" and payload["filename"] == "test.csv"
        worker_threads.append(threading.get_ident())
        started.set()
        release.wait(timeout=3)  # Fail safely even if the old blocking handler is restored.
        return JSONResponse({"id": "controlled-job", "status": "queued"}, status_code=202)

    monkeypatch.setattr(api, "enqueue", slow_enqueue)

    async def exercise():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=api.app), base_url="http://test"
        ) as client:
            upload = asyncio.create_task(
                client.post(
                    "/api/v1/imports/csv",
                    files={"file": ("test.csv", b"external_id,title,body\na,Title,Synthetic")},
                )
            )
            try:
                for _ in range(200):
                    if started.is_set():
                        break
                    await asyncio.sleep(0.005)
                assert started.is_set()
                health = await asyncio.wait_for(client.get("/health"), timeout=1)
                assert health.status_code == 200
                assert not upload.done(), "Health must respond while publication is still blocked"
                assert worker_threads == [worker_threads[0]] and worker_threads[0] != loop_thread
            finally:
                release.set()
                response = await upload
            assert response.status_code == 202

    asyncio.run(exercise())
