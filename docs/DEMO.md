# Five-minute demonstration

1. Start Compose using README commands. Open the dashboard and `/docs`. Explain that every ticket is synthetic and the services are isolated.
2. Upload `backend/examples/tickets.csv`. Observe queued/running/completed status and use `docker compose -f infra/compose.yaml logs --tail 30 worker` to show the separate process. Expected clean-first-import counts: four accepted, two rejected, one duplicate. The report names invalid record numbers (header is record 1).
3. Upload the same file again: zero accepted, five duplicates, two rejected. Original source IDs remain unique. Open a ticket and search/filter the list.
4. Request an AI suggestion on the duplicate-charge ticket. Wait for the actual Ollama model, inspect the provider/model label, then change the reviewed category or summary and save. Show that original ticket and original suggestion are preserved.
5. Import demo posts: these are real HTTP requests to JSONPlaceholder, yielding fake content labelled `jsonplaceholder-demo`. Show the job's application ID versus task ID.
6. Stop only this project's model: `docker compose -f infra/compose.yaml stop ollama`. Request a new analysis; transient retries end in a failed job, leaving original text intact. Restart with `docker compose -f infra/compose.yaml start ollama`, then explicitly retry the failed job. Inference correctness is not guaranteed, especially with the small local model.
