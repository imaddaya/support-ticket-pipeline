# Support Ticket Pipeline

An Imadeddine Dayeh portfolio project for practicing Python APIs, SQL, ingestion, queues and structured model integration. Synthetic support tickets only. This is evidence of project practice, not professional employment or production experience.

The dashboard preserves original text beside Ollama suggestions and human corrections. CSV imports report invalid rows and duplicate IDs. The JSONPlaceholder adapter imports explicitly labelled fake posts; it is not a Zendesk integration.

The dashboard shows 10 jobs and 10 tickets per page. Imports are labelled with filenames and plain-language results. AI requests show progress beside the selected ticket and update automatically. Automated test tickets are cleaned up after browser checks. See [the latest acceptance checks](docs/ACCEPTANCE.md).

The interface includes a three-step guide, sample CSV download, section navigation and a responsive review workspace. [What each control does](docs/UI_GUIDE.md) explains what to click, what appears next and why. Single-page pagination is omitted; unchanged saved reviews cannot be resubmitted.

Verified locally: PostgreSQL persistence/migrations, Redis and separate Celery worker, CSV ingestion, genuine Ollama inference, human review and the production dashboard. A [live JSONPlaceholder import](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48377225864) passed through the actual worker on an isolated GitHub runner: five demo tickets, TLS verification enabled. Direct provider connections on this laptop still fail during the TLS handshake; no insecure fallback is used. Source is published at [imaddaya/support-ticket-pipeline](https://github.com/imaddaya/support-ticket-pipeline); [hosted backend/frontend/queue verification](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48377225756) passes with the request-ordering and CSV responsiveness fixes. See TESTING for evidence and exact scope.

## Run on Windows / PowerShell

Docker Desktop must be running with Linux containers. From this repository:

```powershell
Copy-Item .env.example .env
docker compose --env-file .env -f infra/compose.yaml up -d --build
docker compose -f infra/compose.yaml exec ollama ollama pull qwen2.5:0.5b
```

Open http://localhost:5177 and API documentation http://localhost:8173/docs. Upload `backend/examples/tickets.csv`. Ports bind to loopback; database, Redis and Ollama are internal. Compose owns its network and data/model volumes under `support-ticket-pipeline`. No other project containers need to stop.

```powershell
docker compose -f infra/compose.yaml logs --tail 50 worker
docker compose -f infra/compose.yaml run --rm api support-demo --api http://api:8000
docker compose -f infra/compose.yaml stop
docker compose -f infra/compose.yaml start
```

`docker compose -f infra/compose.yaml down` removes this project's containers/network while preserving its volumes. Never use global prune commands. No authentication is provided: this is a local single-team demo.

## Tested dependencies

Python 3.13.18; FastAPI 0.121.1; Pydantic 2.12.4; SQLAlchemy 2.0.44; Alembic 1.17.1; psycopg 3.2.12; Celery 5.5.3; HTTPX 0.28.1; PostgreSQL 17; Redis 7; React 19.2.0; TypeScript 5.9.3; Vite 7.3.8; Vitest 4.1.12. Exact Python transitive pins are in `backend/requirements.lock`; npm pins are in `frontend/package-lock.json`. Base and service images are pinned by digest. The CPU-only `alpine/ollama` image packages Ollama 0.40.21; it is an Alpine community image, distinct from the much larger official GPU-capable `ollama/ollama` image. Observed verification is recorded in [TESTING](docs/TESTING.md).

See [architecture](docs/ARCHITECTURE.md), [five-minute demo](docs/DEMO.md), [tests](docs/TESTING.md), [requirements evidence](docs/REQUIREMENTS.md) and [interview notes](docs/INTERVIEW_NOTES.md).

![Real running dashboard](docs/dashboard.png)

![Actual local model suggestion and saved human review](docs/review.png)
