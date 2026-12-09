# What to click, what to expect, and why

The four sample support tickets are already in this laptop's workspace. To test AI, start with Open review workspace; importing again is optional.

| Click | What you should see | Purpose |
|---|---|---|
| Open review workspace | The page scrolls to the ticket list | Start with tickets that are already saved |
| Download sample CSV | A tickets.csv file downloads | Get test data without finding a repository folder |
| Choose File, then Import CSV | Filename result changes from queued/processing to Finished, with counts | Validate and import new tickets while preventing duplicates |
| View result | A readable report with status, counts and row errors | Understand exactly what happened to that task |
| Close report | The report closes | Return to the activity list |
| Retry job (failed tasks only) | A new attempt appears and is tracked | Retry after fixing the unavailable connection/model; it does not erase the failed attempt |
| A ticket title | Its original title/body and AI review controls open | Choose the message you want to inspect |
| Request AI suggestion | Generating message, then a category and summary | Obtain a draft classification and summary from the local model |
| Save human review | Review saved; the unchanged save button becomes disabled | Persist a human decision separately from the original text and model output |
| Clear filters (only when filters are active) | The full ticket list returns | Undo a search/source/category filter without altering any ticket |
| Previous/Next jobs or tickets | Another page of up to 10 items | Browse history; these controls are omitted for single-page lists |
| Import / Activity / Review navigation | Scrolls to the named section | Move directly between the three parts of the workflow |
| support / pipeline wordmark | Returns to the top | Return to the overview and guide |
| Import demo posts (optional) | A labelled external import job, or a clear failure result | Exercise the external JSONPlaceholder adapter; the laptop's TLS limitation can still prevent this, independently of CSV/local AI |
| Retry refresh (only after a request error) | The application tries reading current data again | Recover from a temporary API/read failure |
| Technical details (inside an open result) | Expanded raw evidence including job/task IDs | Optional troubleshooting; not required for the normal test |

Search, Source and Latest category narrow the visible tickets. They do not update or delete records. A grey disabled control cannot currently perform an action: select a file before importing, wait during submission/generation, or change a saved review before saving it again.

For the existing sample CSV, repeated imports normally produce **0 new, 5 already saved, 2 invalid rows**. Four distinct valid tickets remain. Rejected rows are deliberately included to demonstrate validation.
