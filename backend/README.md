# Support Ticket Pipeline backend

Installable Python package for a local synthetic support-ticket demo.

See the repository README for Docker/PowerShell setup and docs/TESTING.md for observed verification.
Run `alembic upgrade head` before starting the FastAPI API and separate Celery worker.
The `support-demo` command imports explicitly labelled fake JSONPlaceholder posts through the API.
Normal pytest tests use controlled providers; live-check scripts are explicit and separate.
