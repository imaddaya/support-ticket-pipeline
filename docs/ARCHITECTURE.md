# Architecture

```mermaid
flowchart LR
  UI[React dashboard] --> API[FastAPI]
  API --> DB[(PostgreSQL)]
  API --> Redis[Redis broker]
  Redis --> Worker[Separate Celery worker]
  Worker --> DB
  Worker --> JSON[JSONPlaceholder: fake posts]
  Worker --> Ollama[Local Ollama model]
```

FastAPI handles bounded file decoding/header validation and stores job payloads, then publishes only the application job ID. Celery task IDs identify deliveries, not application records. The separate worker validates rows, imports tickets and performs inference. Status, attempts, counts and errors live in PostgreSQL; Celery's ephemeral state is not the UI's source of truth.

The async CSV route awaits a thread-pool boundary for synchronous SQLAlchemy and Celery publication, so a slow database/broker operation does not hold the web event loop. A controlled concurrency test verifies that health requests can complete while publication is blocked. The dashboard aborts superseded reads and checks request/selection versions before accepting results; slow cancelled responses are ignored even if a transport completes them anyway. Polling waits for each refresh to finish before scheduling the next.

HTTPX uses one scoped async client per provider operation. JSONPlaceholder requests use a four-slot semaphore and connection pool. Each request has a timeout; cancellation cancels and awaits outstanding requests. The reviewed provider URL is fixed. Up to 50 posts are accepted. Ollama is a provider boundary with Pydantic-validated category/summary output. Prompt revision, model, provider, latency and failed results are stored. Ticket text is serialized as untrusted data, never executed. Structured output improves syntax, not factual correctness; reviewer corrections are separate columns.

The unique `(source, external_id)` constraint prevents duplicates under concurrent imports. PostgreSQL ON CONFLICT handles expected duplicates without aborting the transaction. Job row locks serialize repeated task delivery; imported rows, counts and completed status commit atomically. A crash rolls back effects. Late acknowledgement allows redelivery, but this is not exactly-once execution: an inference HTTP request can run again after a crash before commit. Source B-tree indexing supports equality filtering and the composite unique index supports deduplication. Text search uses escaped ILIKE and scans this bounded demo dataset; a larger deployment would need full-text/trigram indexing.

Publication errors become failed jobs and HTTP 503 responses. Timeouts, network failures and selected transient HTTP statuses retry twice with exponential delay; validation errors do not retry automatically. Explicit retries create a new job, retaining failed history. Completed redeliveries are no-ops. A broker crash between database commit and publication can leave queued records: this demo lacks a transactional outbox. Inspect worker/broker logs; reconcile queued/running jobs manually after confirming no active delivery. Do not claim automatic crash reconciliation. The worker holds a database transaction during bounded provider I/O, a deliberate small-demo simplification; production work would use leases and fencing rather than long row locks.

Review updates never alter original text or original model output. The newest suggestion determines category filtering, with a saved human category taking precedence. Import/job lists are bounded; full job history archival and authentication are outside scope.
