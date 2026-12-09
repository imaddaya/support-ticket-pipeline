import asyncio
import json

import httpx
import pytest
from pydantic import ValidationError

from support_pipeline.ingestion import MAX_BYTES, parse_csv
from support_pipeline.providers import Ollama, Result, fetch_posts


@pytest.mark.parametrize(
    "content",
    [
        b"wrong,headers\na,b",
        b"\xff",
        b"external_id,title,body\n",
        b"x" * (MAX_BYTES + 1),
        b"external_id,title,body\n" + b"a,b,c\n" * 501,
        b'external_id,title,body\n"unclosed',
    ],
)
def test_reject_csv(content):
    with pytest.raises(ValueError):
        parse_csv(content)


def test_csv_preserves_original():
    assert parse_csv(b'\xef\xbb\xbfexternal_id,title,body\na,"A title","line 1\nline 2"')[0] == {
        "external_id": "a",
        "title": "A title",
        "body": "line 1\nline 2",
    }


@pytest.mark.parametrize(
    "value",
    [
        {"category": "urgent", "summary": "x"},
        {"category": "billing", "summary": ""},
        {"category": "other", "summary": "ok", "confidence": 99},
    ],
)
def test_result_validation(value):
    with pytest.raises(ValidationError):
        Result.model_validate(value)


def test_concurrency_bounded():
    active = peak = 0

    async def handler(request):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.01)
        active -= 1
        return httpx.Response(
            200,
            json={
                "id": int(request.url.path.split("/")[-1]),
                "userId": 1,
                "title": "Demo",
                "body": "Synthetic",
            },
        )

    rows = asyncio.run(fetch_posts(12, httpx.MockTransport(handler)))
    assert len(rows) == 12
    assert peak == 4


@pytest.mark.parametrize("mode", ["timeout", "status", "json", "shape"])
def test_provider_failures(mode):
    async def handler(request):
        if mode == "timeout":
            raise httpx.ReadTimeout("controlled timeout")
        if mode == "status":
            return httpx.Response(503)
        return httpx.Response(200, content=b"not json" if mode == "json" else b"{}")

    with pytest.raises((httpx.HTTPError, ValueError, KeyError)):
        asyncio.run(fetch_posts(8, httpx.MockTransport(handler)))


def test_cancellation():
    async def exercise():
        closed = 0

        async def handler(request):
            nonlocal closed
            try:
                await asyncio.sleep(60)
            finally:
                closed += 1

        task = asyncio.create_task(fetch_posts(10, httpx.MockTransport(handler)))
        await asyncio.sleep(0.02)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert closed == 4

    asyncio.run(exercise())


@pytest.mark.parametrize(
    "response",
    [
        '{"category":"billing","summary":"Duplicate charge."}',
        '{"category":"impossible","summary":"x"}',
        "not json",
    ],
)
def test_ollama_schema(monkeypatch, response):
    original = httpx.AsyncClient

    def handler(request):
        body = json.loads(request.content)
        assert body["stream"] is False
        assert "untrusted data" in body["system"]
        return httpx.Response(200, json={"response": response})

    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: original(**kw, transport=httpx.MockTransport(handler))
    )
    if response.startswith('{"category":"billing"'):
        assert asyncio.run(Ollama().suggest("Charged twice", "Synthetic")).category == "billing"
    else:
        with pytest.raises(ValidationError):
            asyncio.run(Ollama().suggest("Synthetic", "Example"))
