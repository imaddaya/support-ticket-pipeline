from typing import Annotated

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, text
from starlette.concurrency import run_in_threadpool

from .db import Attempt, InvalidRow, Job, Session, Suggestion, Ticket, identity, now
from .ingestion import MAX_BYTES, parse_csv
from .providers import Category, Result
from .tasks import celery, publish

app = FastAPI(title="Support Ticket Pipeline", version="0.1.0")
prefix = "/api/v1"


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return JSONResponse({"error": {"message": str(exc.detail)}}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse(
        {"error": {"message": "Invalid request", "details": jsonable_encoder(exc.errors())}}, status_code=422
    )


def serialize(row):
    result = {
        column.name: getattr(row, column.name) for column in row.__table__.columns if column.name != "payload"
    }
    if isinstance(row, Job):
        result["ticket_id"] = row.payload.get("ticket_id")
        result["label"] = (
            row.payload.get("filename", "Synthetic tickets CSV")
            if row.kind == "csv"
            else "JSONPlaceholder demo import"
            if row.kind == "demo"
            else f"AI suggestion · {row.payload.get('title', 'ticket #' + str(row.payload.get('ticket_id')))}"
        )
    return result


def require(session, model, key):
    row = session.get(model, key)
    if row is None:
        raise HTTPException(404, "Not found")
    return row


def enqueue(kind, payload):
    with Session.begin() as session:
        job = Job(kind=kind, payload=payload)
        session.add(job)
        session.flush()
    return publish_response(job)


def publish_response(job):
    ok = publish(job)
    body = {"id": job.id, "task_id": job.task_id, "status": "queued" if ok else "failed"}
    if not ok:
        body["error"] = {"message": "Queue publication failed; check Redis, then explicitly retry."}
    return JSONResponse(body, status_code=202 if ok else 503)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    try:
        with Session() as session:
            session.execute(text("SELECT 1"))
        with celery.connection_for_read() as connection:
            connection.ensure_connection(max_retries=0)
    except Exception:
        raise HTTPException(503, "Database or queue unavailable")
    return {"status": "ready"}


@app.post(prefix + "/imports/csv")
async def import_csv(file: Annotated[UploadFile, File()]):
    content = await file.read(MAX_BYTES + 1)
    await file.close()
    try:
        rows = parse_csv(content)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    filename = (file.filename or "tickets.csv").replace("\\", "/").split("/")[-1][:200]
    return await run_in_threadpool(enqueue, "csv", {"rows": rows, "filename": filename})


class DemoRequest(BaseModel):
    limit: int = Field(default=10, ge=1, le=50)


@app.post(prefix + "/imports/demo")
def import_demo(body: DemoRequest):
    return enqueue("demo", body.model_dump())


@app.get(prefix + "/jobs")
def jobs(page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=10)):
    with Session() as session:
        total = session.scalar(select(func.count()).select_from(Job))
        rows = session.scalars(
            select(Job)
            .order_by(Job.created_at.desc(), Job.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return {
            "items": [serialize(row) for row in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
        }


@app.get(prefix + "/jobs/{job_id}")
def job_detail(job_id: str):
    with Session() as session:
        job = require(session, Job, job_id)
        return {
            **serialize(job),
            "invalid_rows": [
                serialize(r) for r in session.scalars(select(InvalidRow).where(InvalidRow.job_id == job_id))
            ],
            "attempts": [
                serialize(r)
                for r in session.scalars(select(Attempt).where(Attempt.job_id == job_id).order_by(Attempt.id))
            ],
        }


@app.post(prefix + "/jobs/{job_id}/retry")
def retry_job(job_id: str):
    with Session.begin() as session:
        job = session.scalar(select(Job).where(Job.id == job_id).with_for_update())
        if not job:
            raise HTTPException(404, "Not found")
        if job.status != "failed":
            raise HTTPException(409, "Only failed jobs may be explicitly retried")
        kind, payload = job.kind, job.payload
    # New application job preserves failed attempt/suggestion history.
    return enqueue(kind, payload)


@app.get(prefix + "/tickets")
def tickets(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    q: str = Query("", max_length=200),
    source: str | None = None,
    category: Category | None = None,
):
    query = select(Ticket)
    if q:
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.where(
            or_(
                Ticket.title.ilike(f"%{escaped}%", escape="\\"),
                Ticket.body.ilike(f"%{escaped}%", escape="\\"),
            )
        )
    if source:
        query = query.where(Ticket.source == source)
    if category:
        latest = (
            select(Suggestion.id)
            .where(Suggestion.ticket_id == Ticket.id)
            .order_by(Suggestion.id.desc())
            .limit(1)
            .correlate(Ticket)
            .scalar_subquery()
        )
        query = query.where(
            select(Suggestion.id)
            .where(
                Suggestion.id == latest,
                func.coalesce(Suggestion.review_category, Suggestion.category) == category,
            )
            .exists()
        )
    with Session() as session:
        total = session.scalar(select(func.count()).select_from(query.subquery()))
        items = session.scalars(
            query.order_by(Ticket.id.desc()).offset((page - 1) * page_size).limit(page_size)
        )
        return {"items": [serialize(t) for t in items], "total": total, "page": page, "page_size": page_size}


@app.get(prefix + "/tickets/{ticket_id}")
def detail(ticket_id: int):
    with Session() as session:
        active = session.scalars(
            select(Job)
            .where(Job.kind == "analysis", Job.status.in_(["queued", "running"]))
            .order_by(Job.created_at.desc())
        )
        active_job = next((j for j in active if j.payload.get("ticket_id") == ticket_id), None)
        return {
            **serialize(require(session, Ticket, ticket_id)),
            "analysis_job": serialize(active_job) if active_job else None,
            "suggestions": [
                serialize(s)
                for s in session.scalars(
                    select(Suggestion).where(Suggestion.ticket_id == ticket_id).order_by(Suggestion.id.desc())
                )
            ],
        }


@app.post(prefix + "/tickets/{ticket_id}/analysis")
def analyze(ticket_id: int):
    with Session.begin() as session:
        ticket = session.scalar(select(Ticket).where(Ticket.id == ticket_id).with_for_update())
        if not ticket:
            raise HTTPException(404, "Not found")
        active = session.scalars(
            select(Job).where(Job.kind == "analysis", Job.status.in_(["queued", "running"]))
        )
        if any(j.payload.get("ticket_id") == ticket_id for j in active):
            raise HTTPException(409, "Analysis already queued or running")
        job = Job(
            kind="analysis", payload={"ticket_id": ticket_id, "title": ticket.title}, task_id=identity()
        )
        session.add(job)
        session.flush()
    return publish_response(job)


@app.put(prefix + "/suggestions/{suggestion_id}/review")
def review(suggestion_id: int, body: Result):
    with Session.begin() as session:
        suggestion = require(session, Suggestion, suggestion_id)
        if suggestion.status != "succeeded":
            raise HTTPException(409, "Cannot review a failed suggestion")
        suggestion.review_category = body.category
        suggestion.review_summary = body.summary
        suggestion.reviewed_at = now()
        session.flush()
        return serialize(suggestion)
