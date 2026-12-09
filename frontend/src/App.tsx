import { useCallback, useEffect, useRef, useState } from "react";
type Job = {
  id: string;
  kind: string;
  status: string;
  accepted: number;
  rejected: number;
  duplicates: number;
  error: string | null;
  label?: string;
  ticket_id?: number;
  created_at?: string;
  invalid_rows?: { row_number: number; error: string }[];
};
type Suggestion = {
  id: number;
  category: string;
  summary: string;
  review_category: string | null;
  review_summary: string | null;
  provider: string;
  model: string;
  status: string;
};
type Ticket = {
  id: number;
  title: string;
  body: string;
  source: string;
  suggestions?: Suggestion[];
  analysis_job?: Job | null;
};
type Page = { items: Ticket[]; total: number; page: number; page_size: number };
const categories = ["billing", "account", "technical", "other"];
export async function api(path: string, init?: RequestInit) {
  const response = await fetch("/api/v1" + path, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || "Request failed");
  return body;
}
export default function App() {
  const [jobs, setJobs] = useState<Job[]>([]),
    [data, setData] = useState<Page>({
      items: [],
      total: 0,
      page: 1,
      page_size: 10,
    });
  const [selected, setSelected] = useState<Ticket | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [page, setPage] = useState(1);
  const [q, setQ] = useState(""),
    [source, setSource] = useState(""),
    [category, setCategory] = useState("");
  const [reviewCategory, setReviewCategory] = useState("other"),
    [summary, setSummary] = useState(""),
    [report, setReport] = useState<Job | null>(null);
  const [jobPage, setJobPage] = useState(1),
    [jobTotal, setJobTotal] = useState(0);
  const [feedback, setFeedback] = useState<Job | null>(null);
  const trackedJob = useRef<{ id: string; label: string } | null>(null);
  const reportContainer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (report)
      reportContainer.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
  }, [report]);
  const gate = useRef(false),
    selectedId = useRef<number | null>(null);
  const query = useRef({ page, q, source, category, jobPage });
  query.current = { page, q, source, category, jobPage };
  const requestVersion = useRef(0),
    loadController = useRef<AbortController | null>(null),
    selectionVersion = useRef(0),
    selectionController = useRef<AbortController | null>(null);
  const cancelLoad = useCallback(() => {
    requestVersion.current += 1;
    loadController.current?.abort();
  }, []);
  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const version = ++requestVersion.current;
    const current = () =>
      version === requestVersion.current && !controller.signal.aborted;
    const ticketId = selectedId.current;
    const ticketVersion = selectionVersion.current;
    const { page, q, source, category, jobPage } = query.current;
    try {
      const [j, t] = await Promise.all([
        api(`/jobs?page=${jobPage}&page_size=10`, {
          signal: controller.signal,
        }),
        api(
          "/tickets?" +
            new URLSearchParams({
              page: String(page),
              q,
              ...(source ? { source } : {}),
              ...(category ? { category } : {}),
            }),
          { signal: controller.signal },
        ),
      ]);
      if (!current()) return;
      setJobs(j.items);
      setJobTotal(j.total);
      if (jobPage > 1 && (jobPage - 1) * 10 >= j.total)
        setJobPage(Math.max(1, Math.ceil(j.total / 10)));
      setData(t);
      const tracked = trackedJob.current;
      if (tracked) {
        const result = await api("/jobs/" + tracked.id, {
          signal: controller.signal,
        });
        if (current() && trackedJob.current?.id === tracked.id) {
          setFeedback({ ...result, label: tracked.label });
        }
      }
      if (ticketId && ticketVersion === selectionVersion.current) {
        const detail = await api("/tickets/" + ticketId, {
          signal: controller.signal,
        });
        if (
          current() &&
          ticketVersion === selectionVersion.current &&
          ticketId === selectedId.current
        ) {
          setSelected(detail);
        }
      }
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      if (current()) setLoading(false);
    }
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await load();
      if (!stopped) timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      cancelLoad();
    };
  }, [load, cancelLoad, page, q, source, category, jobPage]);
  useEffect(
    () => () => {
      selectionVersion.current += 1;
      selectionController.current?.abort();
    },
    [],
  );
  async function act(action: () => Promise<unknown>) {
    if (gate.current) return;
    gate.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }
  async function selectTicket(id: number) {
    await act(async () => {
      selectedId.current = id;
      const version = ++selectionVersion.current;
      selectionController.current?.abort();
      const controller = new AbortController();
      selectionController.current = controller;
      setSelected(null);
      const t = await api("/tickets/" + id, { signal: controller.signal });
      if (controller.signal.aborted || version !== selectionVersion.current)
        return;
      setSelected(t);
      const s = t.suggestions?.[0];
      setReviewCategory(s?.review_category || s?.category || "other");
      setSummary(s?.review_summary || s?.summary || "");
    });
  }
  async function startJob(path: string, label: string, init?: RequestInit) {
    const result = await api(path, init);
    trackedJob.current = { id: result.id, label };
    setFeedback({ ...result, label });
    setJobPage(1);
    setReport(null);
    if (selectedId.current && path.endsWith("/analysis")) {
      setSelected((current) =>
        current?.id === selectedId.current
          ? { ...current, analysis_job: { ...result, label } }
          : current,
      );
    }
  }
  const suggestion = selected?.suggestions?.[0];
  useEffect(() => {
    if (suggestion) {
      setReviewCategory(
        suggestion.review_category || suggestion.category || "other",
      );
      setSummary(suggestion.review_summary || suggestion.summary || "");
    }
  }, [suggestion?.id]);
  return (
    <main>
      <header>
        <div>
          <span className="eyebrow">IMADEDDINE DAYEH · PORTFOLIO LAB</span>
          <h1>Support Ticket Pipeline</h1>
          <p>Synthetic tickets. Real processing. Human review.</p>
        </div>
        <span className="badge">LOCAL DEMO</span>
      </header>
      <aside className="notice">
        Original ticket content is preserved. AI suggestions are labelled and
        require human review. No customer replies are sent.
      </aside>
      {error && (
        <div role="alert" className="error">
          {error}{" "}
          <button disabled={busy} onClick={() => void act(load)}>
            Retry refresh
          </button>
        </div>
      )}
      <section>
        <h2>01 / Import tickets</h2>
        <div className="import-grid">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                if (!file) throw Error("Choose a CSV file");
                const body = new FormData();
                body.append("file", file);
                await startJob("/imports/csv", file.name, {
                  method: "POST",
                  body,
                });
              });
            }}
          >
            <label htmlFor="csv">
              Synthetic CSV · UTF-8, up to 1 MB / 500 rows
            </label>
            <input
              id="csv"
              type="file"
              accept=".csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <button disabled={busy || !file}>
              {busy ? "Submitting…" : "Import CSV"}
            </button>
            <p className="meta">
              Choose a CSV, then click Import CSV once. The result appears
              below. Importing the same file again does not create duplicate
              tickets.
            </p>
          </form>
          <div>
            <h3>Try the external adapter</h3>
            <p>
              Import 10 fake posts from JSONPlaceholder, labelled as demo
              tickets.
            </p>
            <button
              disabled={busy}
              onClick={() =>
                void act(() =>
                  startJob("/imports/demo", "JSONPlaceholder demo import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ limit: 10 }),
                  }),
                )
              }
            >
              Import demo posts
            </button>
          </div>
        </div>
        {feedback && (
          <div
            className={feedback.status === "failed" ? "error" : "notice"}
            role="status"
          >
            <strong>{feedback.label}</strong>:{" "}
            {feedback.status === "completed"
              ? "Finished"
              : feedback.status === "failed"
                ? "Failed"
                : feedback.status === "running"
                  ? "Processing…"
                  : "Queued — waiting for the worker…"}
            {feedback.status === "completed" && (
              <p>
                {feedback.kind === "analysis"
                  ? "Your AI suggestion is ready in the selected ticket."
                  : `${feedback.accepted} new tickets · ${feedback.duplicates} already saved · ${feedback.rejected} invalid rows. Open a ticket in section 03 below.`}
              </p>
            )}
            {feedback.error && <p>{feedback.error}</p>}
          </div>
        )}
      </section>
      <section>
        <h2>
          02 / Processing jobs{" "}
          <small>10 per page · updates automatically</small>
        </h2>
        {loading ? (
          <p role="status">Loading jobs…</p>
        ) : jobs.length === 0 ? (
          <p>No jobs yet. Import your first tickets above.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Task / file</th>
                  <th>Status</th>
                  <th>New tickets</th>
                  <th>Invalid rows</th>
                  <th>Already saved</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr
                    key={j.id}
                    className={feedback?.id === j.id ? "latest-job" : ""}
                  >
                    <td>
                      <strong>
                        {j.label ||
                          (j.kind === "csv"
                            ? "CSV import"
                            : j.kind === "analysis"
                              ? "AI suggestion"
                              : "Demo import")}
                      </strong>
                      <div className="meta">
                        {j.created_at
                          ? new Date(j.created_at).toLocaleString()
                          : ""}
                      </div>
                      <details>
                        <summary>Job ID</summary>
                        <code>{j.id}</code>
                      </details>
                    </td>
                    <td>
                      <span className={"status " + j.status}>{j.status}</span>
                      {j.error && <p>{j.error}</p>}
                    </td>
                    <td>{j.kind === "analysis" ? "—" : j.accepted}</td>
                    <td>{j.kind === "analysis" ? "—" : j.rejected}</td>
                    <td>{j.kind === "analysis" ? "—" : j.duplicates}</td>
                    <td>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () =>
                            setReport(await api("/jobs/" + j.id)),
                          )
                        }
                      >
                        Report
                      </button>
                      {j.status === "failed" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            void act(() =>
                              startJob(
                                "/jobs/" + j.id + "/retry",
                                j.label || "Retried task",
                                {
                                  method: "POST",
                                },
                              ),
                            )
                          }
                        >
                          Retry job
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav aria-label="Job pages">
          <button
            disabled={jobPage === 1 || busy}
            onClick={() => setJobPage(jobPage - 1)}
          >
            Previous jobs
          </button>
          <span>
            Page {jobPage} of {Math.max(1, Math.ceil(jobTotal / 10))} ·{" "}
            {jobTotal} jobs
          </span>
          <button
            disabled={jobPage * 10 >= jobTotal || busy}
            onClick={() => setJobPage(jobPage + 1)}
          >
            Next jobs
          </button>
        </nav>
        {report && (
          <div className="job-report" ref={reportContainer}>
            <h3>Import / task result: {report.label || report.kind}</h3>
            <p>
              Status: <strong>{report.status}</strong>
              {report.kind !== "analysis" && (
                <>
                  {" "}
                  · {report.accepted} new · {report.duplicates} already saved ·{" "}
                  {report.rejected} invalid
                </>
              )}
            </p>
            {report.error && <p className="error">{report.error}</p>}
            {report.invalid_rows?.map((row) => (
              <p key={row.row_number}>
                Row {row.row_number}: {row.error}
              </p>
            ))}
            <details>
              <summary>Technical details</summary>
              <pre>{JSON.stringify(report, null, 2)}</pre>
            </details>
            <button onClick={() => setReport(null)}>Close report</button>
          </div>
        )}
      </section>
      <section>
        <h2>
          03 / Review workspace{" "}
          <small>{data.total} tickets · 10 per page</small>
        </h2>
        <div className="filters">
          <label>
            Search
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search original content"
            />
          </label>
          <label>
            Source
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All sources</option>
              <option>synthetic-csv</option>
              <option>jsonplaceholder-demo</option>
            </select>
          </label>
          <label>
            Latest category
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="workspace">
          <div>
            <ul className="tickets">
              {data.items.map((t) => (
                <li key={t.id}>
                  <button
                    className={selected?.id === t.id ? "chosen" : ""}
                    disabled={busy}
                    onClick={() => void selectTicket(t.id)}
                  >
                    <strong>{t.title}</strong>
                    <span>
                      {t.source} · #{t.id}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!loading && !data.items.length && <p>No matching tickets.</p>}
            <nav aria-label="Ticket pages">
              <button
                disabled={page === 1 || busy}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {Math.max(1, Math.ceil(data.total / 10))}
              </span>
              <button
                disabled={page * 10 >= data.total || busy}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </nav>
          </div>
          {selected ? (
            <article>
              <h3>Original ticket</h3>
              <h4>{selected.title}</h4>
              <p className="original">{selected.body}</p>
              <button
                disabled={busy || !!selected.analysis_job}
                onClick={() =>
                  void act(() =>
                    startJob(
                      "/tickets/" + selected.id + "/analysis",
                      "AI suggestion: " + selected.title,
                      {
                        method: "POST",
                      },
                    ),
                  )
                }
              >
                {selected.analysis_job
                  ? "Generating AI suggestion…"
                  : "Request AI suggestion"}
              </button>
              {selected.analysis_job && (
                <p role="status" className="notice">
                  AI{" "}
                  {selected.analysis_job.status === "running"
                    ? "is reading this ticket and generating a suggestion"
                    : "request is queued"}
                  . This can take up to two minutes. The result will appear here
                  automatically.
                </p>
              )}
              {!selected.analysis_job &&
                feedback?.kind === "analysis" &&
                feedback.ticket_id === selected.id &&
                feedback.status === "completed" && (
                  <p className="notice" role="status">
                    AI suggestion ready. Review the category and summary below.
                  </p>
                )}
              {error && <p className="error">{error}</p>}
              <hr />
              <h3>
                {selected.analysis_job
                  ? "Previous AI suggestion"
                  : "AI suggestion"}{" "}
                · {suggestion?.provider || "Ollama"}
              </h3>
              {suggestion ? (
                <>
                  <p className="meta">
                    {suggestion.model} · {suggestion.status} · actual model
                    provider
                  </p>
                  {suggestion.status === "succeeded" ? (
                    <>
                      <p>
                        <b>{suggestion.category}</b> — {suggestion.summary}
                      </p>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act(() =>
                            api("/suggestions/" + suggestion.id + "/review", {
                              method: "PUT",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                category: reviewCategory,
                                summary,
                              }),
                            }),
                          );
                        }}
                      >
                        <label>
                          Reviewed category
                          <select
                            value={reviewCategory}
                            onChange={(e) => setReviewCategory(e.target.value)}
                          >
                            {categories.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Reviewed summary
                          <textarea
                            required
                            maxLength={500}
                            value={summary}
                            onChange={(e) => setSummary(e.target.value)}
                          />
                        </label>
                        <button disabled={busy}>Save human review</button>
                        {suggestion.review_category && (
                          <span role="status">
                            {suggestion.review_category === reviewCategory &&
                            suggestion.review_summary === summary
                              ? " Review saved"
                              : " Unsaved changes"}
                          </span>
                        )}
                      </form>
                    </>
                  ) : (
                    <p>
                      Model request failed. Original content is safe. Check the
                      job report and retry explicitly.
                    </p>
                  )}
                </>
              ) : (
                <p>
                  No suggestion yet. Request one to send this synthetic ticket
                  to the configured local model.
                </p>
              )}
            </article>
          ) : (
            <article className="empty">
              Select a ticket to inspect its original text and AI suggestion.
            </article>
          )}
        </div>
      </section>
      <footer>
        Built by Imadeddine Dayeh · FastAPI / PostgreSQL / Celery / React
      </footer>
    </main>
  );
}
