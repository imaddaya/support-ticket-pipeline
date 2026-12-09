# Requirements and evidence

Official advert reviewed 9 December 2026: https://macrocoderz.com/careers/python-developer . Requirements: Python fundamentals/packaging, one end-to-end backend project, basic SQL/Git. Duties: REST APIs, ingestion/processing, database/queue/external integration, tests/fixes and code review. Nice-to-haves: FastAPI, async Python, Celery, LLM API calls and Docker. This independent project cannot establish professional code-review or employment experience.

| Area | Implementation | Evidence |
|---|---|---|
| Python and packaging | backend/pyproject.toml, src/support_pipeline, cli.py | wheel build and import outside working directory |
| SQL and persistence | db.py, migrations/versions/001_initial.py | PostgreSQL integration tests, unique constraint, rollback |
| API and validation | api.py | generated OpenAPI, database/API tests |
| CSV processing | ingestion.py, tasks.py | core tests; database tests; real worker flow |
| Queue | tasks.py, infra/compose.yaml | separate worker live import; see TESTING |
| Async integration | providers.py | bounded concurrency/cancellation/timeout tests; [successful live worker import](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48377225864), docs/live-external-results.json |
| LLM | Ollama provider, Result schema | controlled schema tests; genuine inference result in TESTING |
| Dashboard | frontend/src/App.tsx | RTL behavior tests, production build and browser smoke |
| Git and Docker | milestone commits, infra | local history and Compose verification |
| CI | .github/workflows/ci.yml | [successful hosted backend/frontend/queue run with targeted fixes](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48377225756) |

Observed outcomes, pending checks and limitations are kept in TESTING; implementation alone is not proof of live operation.
