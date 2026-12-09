# Verification record

Observed locally on Windows / Docker Desktop Linux containers, 9 December 2026 (Africa/Cairo). Commands below run from the repository root unless indicated. No paid provider was used. Python tested in containers: 3.13.18. Host Python 3.10 was not used to run this package.

## Unit and controlled provider checks — passed

```powershell
docker compose -f infra/compose.yaml run --rm --no-deps api pytest -q tests/test_core.py
```

19 tests passed: encoding/header/size/row-limit failures, multiline CSV preservation, category/summary validation, four-request concurrency bound, cancellation, timeout, HTTP 503, malformed JSON/response shape and valid/invalid structured Ollama output. These use controlled HTTP transports and prove no live inference or live external connectivity.

## PostgreSQL, migrations and transactional API checks — passed

Initialize the project-owned test database once (an already-existing database error simply means this step was previously completed):

```powershell
docker compose -f infra/compose.yaml exec db psql -U pipeline -d pipeline -c 'CREATE DATABASE pipeline_test;'
docker compose -f infra/compose.yaml run --rm --no-deps -e DATABASE_URL=postgresql+psycopg://pipeline:demo@db/pipeline_test -e RUN_DB_TESTS=1 api sh -c 'alembic upgrade head && pytest -q'
```

24 tests passed including the 19 unit checks. Real PostgreSQL tests cover committed persistence, duplicate import handling, redelivery, concurrent delivery from four threads, transaction rollback, paginated/query validation, missing IDs, visible queue-publication failure, analysis submission protection, review/category filtering and original preservation after invalid model output. Migration upgrade → downgrade → upgrade was also run successfully on this separate test database. The earliest run used the demo database; its explicitly synthetic test records remain visible. Subsequent tests use `pipeline_test`. Final verification ran against the installed rebuilt package; checks during development with a mounted source tree also set `PYTHONPATH=/app/src` explicitly.

## Redis / separate Celery worker — passed

```powershell
docker compose -f infra/compose.yaml up -d api worker
docker compose -f infra/compose.yaml run --rm api python tests/queue_check.py
docker compose -f infra/compose.yaml logs --tail 50 worker
```

Observed a real separate worker consume CSV jobs from Redis. Initial sample: 4 accepted, 2 rejected (records 7 and 8), 1 duplicate. Repeated sample: 0 accepted, 2 rejected, 5 duplicates. See `initial-live-results.json` for application/task IDs and persisted attempt evidence. Unit/DB tests call the task directly for controlled cases; this check uses actual queued delivery.

## Live JSONPlaceholder — failed (environment TLS connection)

```powershell
docker compose -f infra/compose.yaml run --rm -v "${PWD}/docs:/evidence" api python tests/live_check.py
```

The worker attempted the real HTTPS provider and exhausted its two bounded retries. A direct worker HTTPX request reported `SSL: UNEXPECTED_EOF_WHILE_READING`; Windows Invoke-WebRequest also failed establishing TLS. TLS verification was not disabled and fake cached content was not substituted. Response-contract/concurrency tests passed independently. Successful live external ingestion remains pending a working TLS route to `https://jsonplaceholder.typicode.com`. The explicit live script exits nonzero if either real provider fails, while writing observed evidence before its final assertions.

## Live local model — passed

Approved free local setup: CPU-only Alpine community Ollama image, Ollama 0.40.21, `qwen2.5:0.5b`. A genuine worker HTTP request completed with category `billing` and summary `Two charges for November`. Stored inference elapsed time was 1935 ms for this single observation; this is not a benchmark. Prompt revision 1, provider/model, successful status and output are persisted in `live-results.json`. The API saved an explicit human review and verified that original ticket text remained unchanged. Initial model-unavailability failures are preserved in `initial-live-results.json`; inference succeeded after installing the runtime/model. This small model has not undergone an accuracy evaluation and may produce incorrect suggestions. The combined live script still exits nonzero because JSONPlaceholder fails independently; a passing model result does not imply the external import passed.

Observed local model ID: `a8b0c5157701`. `review.png` shows the real persisted result and saved review; it was captured with `node scripts/capture-review.mjs` from `frontend` and visually inspected. That capture command reads existing results and does not initiate inference.

## Frontend checks — passed

From `frontend`:

```powershell
npm ci
npm run format:check
npm test
npm run build
npx playwright install chromium
npm run smoke
```

Three RTL/Vitest behavior tests passed: upload request and visible queue error/explicit refresh retry; job counts, ticket selection and explicit human category review request; failed jobs require an explicit retry click. TypeScript strict compilation and Vite production build passed. Vite 7.3.8 / Vitest 4.1.12 replaced vulnerable initial versions; npm audit reported zero vulnerabilities after updating. Playwright Chromium passed a real dashboard upload → separate worker import → ticket detail flow using a unique ticket title per run to avoid matching a previous import. Desktop and 390px mobile checks passed, including absence of whole-page horizontal overflow. `dashboard.png` and `dashboard-mobile.png` are real screenshots, visually inspected; they do not prove model inference. Hosted CI has not run yet.

## Packaging / lint / reproducibility — passed

```powershell
docker compose -f infra/compose.yaml run --rm api sh -c 'ruff check src tests migrations && ruff format --check src tests migrations && python -m build'
docker compose -f infra/compose.yaml run --rm api sh -c 'cd /tmp && python -c "import support_pipeline; print(support_pipeline.__file__)"'
```

Wheel and sdist built; installation/import resolved to `/usr/local/lib/python3.13/site-packages/support_pipeline/__init__.py` from `/tmp`. Ruff checks passed. Direct and transitive dependency versions are committed; Docker images are digest-pinned in Dockerfiles and Compose. One Starlette/AnyIO deprecation warning is observed in tests; no test failures result. Frontend strict TypeScript checks are the static type check; backend annotations are not validated by a separate static type checker.

## Limitations and publication

No authentication, transactional outbox, crash reconciliation daemon, model accuracy benchmark or production hosting is claimed. File reads and job payloads are bounded, but multipart parsing happens before application validation; a hosted service would need upstream streaming/request limits. The small model needs human review. Existing GitHub tools do not expose repository creation, and no `gh` CLI was found. Public repository creation/publication and hosted CI are pending. After creating the empty public `imaddaya/support-ticket-pipeline` repository:

```powershell
git remote add origin https://github.com/imaddaya/support-ticket-pipeline.git
git push -u origin main
```

Do not publish credentials, local dependencies or model weights; these are excluded from Git. No other project's containers, volumes or source were changed.
