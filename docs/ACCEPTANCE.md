# Clean dashboard acceptance

Frontend polish follow-up: **9 frontend behavior tests and 4 real browser flows passed**, with strict TypeScript, production build and formatting checks. New checks cover sample download, guide navigation, filter reset, omitted single-page controls and disabling unchanged saved reviews. The desktop and mobile screenshots were refreshed after the visual redesign. Backend behavior is unchanged from the 27-test baseline below. See [UI_GUIDE.md](UI_GUIDE.md) for the purpose and expected result of every control.

Verified 9 December 2026 on the running Docker application, after the usability fixes.

| Check | Observed result |
|---|---|
| Backend suite / PostgreSQL | 27 passed; lint/format, package build and dependency checks passed |
| Frontend suite | 7 passed; strict TypeScript and production build passed |
| Browser acceptance | 3 passed: sample upload/report/pagination, invalid upload, new ticket flow with cleanup; desktop and mobile |
| History | API and UI return/show at most 10 jobs per page, with previous/next controls and total pages |
| Ticket list | 10 per page; four intended sample tickets remain locally |
| Import feedback | Filename, queued/running/finished message, highlighted job, plain-language counts |
| Reports | Row errors visible without reading JSON; technical details collapsed |
| AI feedback | Clicked the real dashboard button; observed disabled Generating button, local progress message and completed result |
| Model unavailable | Stopped only the project's Ollama service; bounded retries ended in a persisted failed job and original text was preserved |
| Model recovery | Restarted Ollama; explicitly retried the failed job; real qwen2.5:0.5b suggestion succeeded and human review persisted |
| Test-data cleanup | Removed three recognised browser fixtures and two original DB fixtures; backed up under ignored .local/pre-cleanup.json; four normal sample tickets preserved |
| Future browser tests | Clean their exact fixture and its job in a finally block, with backup; cleanup safety test preserves non-test tickets and shared jobs |

`model-acceptance.json` contains observed failure/recovery jobs, suggestions and persisted review. These are real local model operations, separate from mocked tests. The expected offline failure is labelled in the live history so it is not mistaken for a user request. `dashboard.png`, `dashboard-mobile.png` and `review.png` were refreshed from the clean running app and visually inspected.

The backend `/api/v1/jobs?page=1&page_size=10` contract now returns `{items,total,page,page_size}`, rather than an unpaginated array. Ticket detail includes `analysis_job` for that ticket, so an unrelated ticket's analysis never disables the button. Job labels include CSV filenames or the ticket title; UUIDs remain available under Job ID.

[Hosted CI](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48386202116) passed for `7a26067`. The [new explicit live JSONPlaceholder recheck](https://github.com/imaddaya/support-ticket-pipeline/actions/runs/48386202089) also passed: five accepted through the real separate worker, TLS verification enabled. Its emitted evidence is saved in `live-external-recheck.json`. This laptop still cannot establish a TLS connection to that provider; no certificate validation was disabled. Local CSV and Ollama flows work independently.

This is a tested local demo, not a guarantee that every possible failure has been eliminated. Known single-team/outbox/crash-reconciliation limitations in ARCHITECTURE still apply.
