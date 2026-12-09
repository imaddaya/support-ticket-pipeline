# Interview notes

Follow `api.py` → `tasks.py` → `providers.py` → `db.py`. The web request stores a job and publishes its ID. A separate worker owns expensive ingestion/inference. `ingestion.py` handles envelope validation; `TicketInput` validates individual rows. The UI polls persisted job state, displays the original text and saves explicit reviews.

- Why async and a queue? Async HTTP waits let several external requests progress without blocking each other; Celery moves work outside the request and into another process. Neither alone guarantees correctness.
- Why a SQL uniqueness constraint? Python pre-checks race under concurrency. The database enforces source identity regardless of caller.
- What commits together? Ticket inserts, rejection records, counts and completion. A database error rolls them all back. Worker crashes can repeat model calls, but redelivery does not duplicate committed import effects.
- Which failures retry? Bounded transient transport/service errors. Bad CSV rows and invalid categories are permanent validation failures. User retries are explicit and preserve history.
- How are model errors handled? Schema validation rejects unsupported categories, malformed JSON and unwanted fields. Failed suggestions retain provenance; originals remain unchanged. Good JSON does not guarantee a good summary.
- Why not confidence percentages? No calibrated probability is available from this API contract.
- What do mocks prove? Controlled error handling, concurrency and schema behavior. Only the separate live check proves that the actual external/model endpoint was contacted.
- What would change for production? Authentication, upload streaming before multipart buffering, transactional outbox, worker leases, bounded retained payload storage, monitoring, model evaluation and robust review audit history. This demo is not production infrastructure.

Use this as study material while applying; it is not an application prerequisite.
