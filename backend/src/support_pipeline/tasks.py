import asyncio
import os
import time

import httpx
from celery import Celery
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .db import Attempt, InvalidRow, Job, Session, Suggestion, Ticket
from .providers import Ollama, TicketInput, fetch_posts

celery = Celery("pipeline", broker=os.getenv("REDIS_URL", "redis://redis:6379/0"))
celery.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    broker_connection_timeout=3,
    broker_transport_options={"visibility_timeout": 600},
    task_soft_time_limit=180,
    task_time_limit=210,
)


def publish(job):
    try:
        process.apply_async(args=[job.id], task_id=job.task_id, retry=False)
    except Exception:
        with Session.begin() as session:
            stored = session.get(Job, job.id)
            stored.status = "failed"
            stored.error = "Queue publication failed; check Redis, then explicitly retry."
        return False
    return True


@celery.task(bind=True, max_retries=2)
def process(self, job_id):
    started = time.monotonic()
    attempt_id = None
    # A row lock serializes redeliveries. All effects and completion commit together.
    try:
        with Session.begin() as session:
            job = session.scalar(select(Job).where(Job.id == job_id).with_for_update())
            if not job or job.status in ("completed", "failed"):
                return
            job.status = "running"
            attempt = Attempt(job_id=job_id, status="running")
            session.add(attempt)
            session.flush()
            attempt_id = attempt.id
        with Session.begin() as session:
            job = session.scalar(select(Job).where(Job.id == job_id).with_for_update())
            if job.status in ("completed", "failed"):
                session.get(Attempt, attempt_id).status = "skipped"
                return
            if job.kind == "analysis":
                ticket = session.get(Ticket, job.payload["ticket_id"])
                result = asyncio.run(Ollama().suggest(ticket.title, ticket.body))
                session.add(
                    Suggestion(
                        ticket_id=ticket.id,
                        job_id=job.id,
                        model=os.getenv("OLLAMA_MODEL", "qwen2.5:0.5b"),
                        status="succeeded",
                        elapsed_ms=int((time.monotonic() - started) * 1000),
                        **result.model_dump(),
                    )
                )
                job.accepted = 1
            else:
                rows = (
                    asyncio.run(fetch_posts(job.payload["limit"]))
                    if job.kind == "demo"
                    else job.payload["rows"]
                )
                source = "jsonplaceholder-demo" if job.kind == "demo" else "synthetic-csv"
                for number, row in enumerate(rows, 2):
                    try:
                        if None in row:
                            raise ValueError("Too many columns")
                        data = TicketInput.model_validate(row).model_dump()
                    except (ValidationError, ValueError):
                        job.rejected += 1
                        session.add(
                            InvalidRow(
                                job_id=job.id,
                                row_number=number,
                                error="Expected external_id (1–100), title (1–200), body (1–10000), no extra columns",
                            )
                        )
                        continue
                    inserted = session.scalar(
                        insert(Ticket)
                        .values(source=source, job_id=job.id, **data)
                        .on_conflict_do_nothing(constraint="uq_ticket_source_external")
                        .returning(Ticket.id)
                    )
                    if inserted:
                        job.accepted += 1
                    else:
                        job.duplicates += 1
            job.status = "completed"
            job.error = None
            attempt = session.get(Attempt, attempt_id)
            attempt.status = "completed"
            attempt.elapsed_ms = int((time.monotonic() - started) * 1000)
    except Exception as exc:
        transient = isinstance(exc, (httpx.TimeoutException, httpx.NetworkError)) or (
            isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in (429, 502, 503, 504)
        )
        retry = transient and self.request.retries < 2
        with Session.begin() as session:
            job = session.scalar(select(Job).where(Job.id == job_id).with_for_update())
            if job.status in ("completed", "failed"):
                return
            job.status = "queued" if retry else "failed"
            job.error = (
                "Provider temporarily unavailable"
                if transient
                else "Processing failed: invalid or unavailable provider response"
            )
            attempt = session.get(Attempt, attempt_id) if attempt_id is not None else None
            if attempt:
                attempt.status = "failed"
                attempt.elapsed_ms = int((time.monotonic() - started) * 1000)
            if job.kind == "analysis" and not retry:
                session.add(
                    Suggestion(
                        ticket_id=job.payload["ticket_id"],
                        job_id=job.id,
                        model=os.getenv("OLLAMA_MODEL", "qwen2.5:0.5b"),
                        status="failed",
                        elapsed_ms=int((time.monotonic() - started) * 1000),
                    )
                )
        if retry:
            raise self.retry(
                exc=RuntimeError("Transient provider failure"), countdown=2 ** (self.request.retries + 1)
            )
