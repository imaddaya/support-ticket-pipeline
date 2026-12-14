# Support Ticket Pipeline

A support-ticket workspace that imports records, processes them through background workers, and combines structured AI suggestions with human review. Original ticket text, model output and the saved review remain separate.

**Python · FastAPI · PostgreSQL · Celery · Redis · HTTPX · Ollama · React · TypeScript · Docker Compose**

## Start locally

Install Git and Docker Desktop, then start Docker Desktop with Linux containers. In PowerShell:

```powershell
git clone https://github.com/imaddaya/support-ticket-pipeline.git
cd support-ticket-pipeline
Copy-Item .env.example .env
docker compose --env-file .env -f infra/compose.yaml up -d --build
docker compose -f infra/compose.yaml exec ollama ollama pull qwen2.5:0.5b
```

On Linux/WSL use `cp .env.example .env`. Open **http://localhost:5177**; API documentation is at **http://localhost:8173/docs**. Docker manages the database, queue, workers and local model. The model download requires an internet connection.

## Try it step by step

The animated tour uses captured screens from the running application with synthetic tickets.

![Import and review screen tour](docs/screenshots/walkthrough.gif)

### 1. Import example tickets

Choose `backend/examples/tickets.csv` in **Import tickets**, then click **Import CSV**. The import result reports accepted rows, invalid rows and duplicate IDs. **Import demo posts** provides a second route using labelled JSONPlaceholder data.

![CSV import, processing jobs and ticket list](docs/dashboard.png)

### 2. Follow the processing job

Find the import in **Processing jobs**. Watch its status and counts, then click **View result** to open its tickets. The dashboard paginates jobs and tickets in groups of ten.

### 3. Request a suggestion

Select a ticket in **Review workspace** and click **Request AI suggestion**. A Celery worker calls the local Ollama model and returns a category and summary beside the preserved original text.

### 4. Save the human review

Confirm or edit the suggested category and summary, then click **Save human review**. The saved decision is recorded separately from the model suggestion.

![Original ticket, local model suggestion and saved human review](docs/review.png)

[Control-by-control guide](docs/UI_GUIDE.md) · [Five-minute demo](docs/DEMO.md)

## How it works

1. FastAPI validates CSV/API input and records imports in PostgreSQL.
2. Redis queues work for a separate Celery worker.
3. HTTPX handles external-source and model requests.
4. Ollama returns structured suggestions for the selected ticket.
5. The React dashboard displays progress, source records and human decisions.

This is a loopback-bound, single-team local demo using synthetic records. API access is unauthenticated; keep it on the local machine.

## Tests and implementation

[Testing commands and results](docs/TESTING.md) · [Acceptance checks](docs/ACCEPTANCE.md) · [Architecture](docs/ARCHITECTURE.md) · [Requirements mapping](docs/REQUIREMENTS.md)

Python dependencies are pinned in `backend/requirements.lock`, frontend dependencies in `frontend/package-lock.json`, and Compose images by digest. The project includes backend, frontend and browser tests plus a separate live external-source workflow.

## Stop or inspect

```powershell
docker compose -f infra/compose.yaml logs --tail 50 worker
docker compose -f infra/compose.yaml stop
docker compose -f infra/compose.yaml start
```

`docker compose -f infra/compose.yaml down` removes this project's containers and network while preserving its database and model volumes.
