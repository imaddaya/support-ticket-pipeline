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
const sourceLabel = (source: string) =>
  source === "synthetic-csv"
    ? "Synthetic CSV"
    : source === "jsonplaceholder-demo"
      ? "External demo"
      : source;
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
      <div className="topbar">
        <a className="wordmark" href="#top" aria-label="Back to top">
          <span className="brand-symbol" aria-hidden="true">
            s<span>p</span>
          </span>
          support<span className="wordmark-divider">/</span>pipeline
        </a>
        <nav aria-label="Workspace sections">
          <a href="#import">Import</a>
          <a href="#activity">Activity</a>
          <a href="#review">Review</a>
        </nav>
        <span className="workspace-badge">Local workspace</span>
      </div>
      <header className="hero" id="top">
        <div className="hero-copy">
          <span className="eyebrow">LESS ADMIN. MORE CLARITY.</span>
          <h1>Support Ticket Pipeline</h1>
          <p>
            A calmer place to turn incoming tickets into clear, reviewed
            suggestions.
          </p>
          <div className="hero-actions">
            <a
              className="primary-link"
              href={
                data.total || q || source || category ? "#review" : "#import"
              }
            >
              {data.total || q || source || category
                ? "Open review workspace"
                : "Import your first CSV"}
              <span aria-hidden="true"> ↗</span>
            </a>
            <span>Original text stays intact. You make the final call.</span>
          </div>
        </div>
        <div className="workspace-summary" aria-label="Workspace summary">
          <span className="eyebrow">YOUR WORKSPACE</span>
          <div>
            <strong>{loading ? "—" : data.total}</strong>
            <span>
              {q || source || category
                ? "matching tickets"
                : "tickets to explore"}
            </span>
          </div>
          <div>
            <strong>{loading ? "—" : jobTotal}</strong>
            <span>recorded tasks</span>
          </div>
          <p>Synthetic data · human review</p>
        </div>
      </header>
      <aside
        className="walkthrough"
        aria-label="What to click and what happens"
      >
        <div className="walkthrough-intro">
          <span className="eyebrow">A SIMPLE FIRST TEST</span>
          <h2>Three steps. A clear outcome.</h2>
          <p>
            {data.total
              ? "Sample tickets are ready. You can start at step 2."
              : q || source || category
                ? "No matching tickets? Clear the filters in Review."
                : "Start by importing the supplied sample CSV."}
          </p>
        </div>
        <ol>
          <li>
            <span className="guide-number">1</span>
            <div>
              <strong>Import CSV</strong>
              <p>
                Choose tickets.csv, then import. See a result with new,
                already-saved and invalid rows—so you know what entered the
                system.
              </p>
            </div>
          </li>
          <li>
            <span className="guide-number">2</span>
            <div>
              <strong>Open a ticket → request AI</strong>
              <p>
                Click a ticket title in Review, then Request AI suggestion.
                Watch the progress message become a category and summary.
              </p>
            </div>
          </li>
          <li>
            <span className="guide-number">3</span>
            <div>
              <strong>Save human review</strong>
              <p>
                Accept or edit the suggestion, then save. Your correction is
                stored separately because the original must stay unchanged.
              </p>
            </div>
          </li>
        </ol>
      </aside>
      {error && (
        <div role="alert" className="error">
          {error}{" "}
          <button disabled={busy} onClick={() => void act(load)}>
            Retry refresh
          </button>
        </div>
      )}
      <div className="operations-grid">
        <section id="import" className="import-section">
          <div className="section-heading">
            <span className="step-badge">01</span>
            <div>
              <span className="eyebrow">BRING YOUR DATA</span>
              <h2>Import tickets</h2>
            </div>
          </div>
          <p className="section-description">
            Add a CSV. We check every row and keep duplicate tickets out.
          </p>
          <a className="sample-link" href="/tickets.csv" download="tickets.csv">
            ↓ Download sample CSV
          </a>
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
              <label htmlFor="csv" className="file-label">
                Synthetic CSV · UTF-8, up to 1 MB / 500 rows
              </label>
              <input
                id="csv"
                type="file"
                accept=".csv"
                aria-describedby="csv-help"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <button disabled={busy || !file}>
                {busy ? "Submitting…" : "Import CSV"}
              </button>
              <p className="meta" id="csv-help">
                Choose a CSV, then click Import CSV once. The result appears
                below. Importing the same file again does not create duplicate
                tickets.
              </p>
            </form>
            <div className="external-import">
              <span className="eyebrow">OPTIONAL · NEEDS INTERNET</span>
              <h3>Explore external demo data</h3>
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
              <p className="meta">
                Adds fake posts as labelled tickets. A connection failure
                appears in the result; CSV and local AI are independent.
              </p>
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
        <section id="activity" className="activity-section">
          <div className="section-heading">
            <span className="step-badge">02</span>
            <div>
              <span className="eyebrow">FOLLOW THE PROGRESS</span>
              <h2>Processing jobs</h2>
            </div>
            <span className="section-tag">10 per page</span>
          </div>
          <p className="section-description">
            Updates automatically. View result explains the outcome. Retry job
            tries a failed task again—use it after the connection or model is
            restored.
          </p>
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
                      data-kind={j.kind}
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
                      </td>
                      <td>
                        <span className={"status " + j.status}>{j.status}</span>
                        {j.error && <p>{j.error}</p>}
                      </td>
                      <td data-label="New tickets">
                        {j.kind === "analysis" ? "—" : j.accepted}
                      </td>
                      <td data-label="Invalid rows">
                        {j.kind === "analysis" ? "—" : j.rejected}
                      </td>
                      <td data-label="Already saved">
                        {j.kind === "analysis" ? "—" : j.duplicates}
                      </td>
                      <td>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void act(async () =>
                              setReport(await api("/jobs/" + j.id)),
                            )
                          }
                        >
                          View result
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
          {jobTotal > 10 ? (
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
          ) : (
            <p className="pagination-note">
              {jobTotal
                ? `Showing all ${jobTotal} tasks`
                : "Your first import will appear here."}
            </p>
          )}
          {report && (
            <div className="job-report" ref={reportContainer}>
              <h3>Import / task result: {report.label || report.kind}</h3>
              <p>
                Status: <strong>{report.status}</strong>
                {report.kind !== "analysis" && (
                  <>
                    {" "}
                    · {report.accepted} new · {report.duplicates} already saved
                    · {report.rejected} invalid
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
      </div>
      <section id="review" className="review-section">
        <div className="section-heading">
          <span className="step-badge">03</span>
          <div>
            <span className="eyebrow">YOU MAKE THE FINAL CALL</span>
            <h2>Review workspace</h2>
          </div>
          <span className="section-tag">
            {data.total} tickets · 10 per page
          </span>
        </div>
        <p className="section-description">
          Click a ticket title to open its original text. Ask for an AI
          suggestion, then confirm or correct it before saving.
        </p>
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
              <option value="synthetic-csv">CSV tickets</option>
              <option value="jsonplaceholder-demo">
                External demo tickets
              </option>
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
        {(q || source || category) && (
          <div className="filter-feedback">
            <span>
              Filters change the list; they do not change or delete tickets.
            </span>
            <button
              className="quiet-button"
              onClick={() => {
                setQ("");
                setSource("");
                setCategory("");
                setPage(1);
              }}
            >
              Clear filters
            </button>
          </div>
        )}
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
                    <span className="ticket-initial" aria-hidden="true">
                      {t.title.charAt(0)}
                    </span>
                    <span className="ticket-copy">
                      <strong>{t.title}</strong>
                      <span>
                        {sourceLabel(t.source)} · #{t.id}
                      </span>
                    </span>
                    <span className="ticket-arrow" aria-hidden="true">
                      ↗
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!loading && !data.items.length && <p>No matching tickets.</p>}
            {data.total > 10 ? (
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
            ) : (
              <p className="pagination-note">
                {data.total
                  ? `Showing all ${data.total} tickets`
                  : "Try a different search or clear the filters."}
              </p>
            )}
          </div>
          {selected ? (
            <article className="ticket-detail">
              <div className="detail-heading">
                <h3>Original ticket</h3>
                <span className="section-tag">Preserved source</span>
              </div>
              <h4>{selected.title}</h4>
              <p className="original">{selected.body}</p>
              <button
                aria-describedby="ai-help"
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
              <p className="meta" id="ai-help">
                Click to ask the local model for a category and short summary. A
                progress message appears here first; no customer reply is sent.
              </p>
              {selected.analysis_job && (
                <p role="status" className="notice">
                  AI{" "}
                  {selected.analysis_job.status === "running"
                    ? "is reading this ticket and generating a suggestion"
                    : "request is queued"}
                  . Usually this takes a few seconds; model startup and retries
                  can take longer. The result will appear here automatically.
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
                      <div className="suggestion-result">
                        <span className="category-label">
                          {suggestion.category}
                        </span>
                        <p>{suggestion.summary}</p>
                      </div>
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
                        <p className="meta">
                          Confirm the suggestion as-is or change the fields.
                          Save human review stores your decision without
                          rewriting the ticket or AI output.
                        </p>
                        <button
                          disabled={
                            busy ||
                            (suggestion.review_category === reviewCategory &&
                              suggestion.review_summary === summary)
                          }
                        >
                          Save human review
                        </button>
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
              <span className="empty-symbol" aria-hidden="true">
                ↗
              </span>
              <span className="eyebrow">START WITH A TICKET</span>
              <h3>One ticket. A clearer next step.</h3>
              <p>
                Click a title in the list to see the original message and the AI
                review controls.
              </p>
              <p className="meta">
                Nothing is sent to a customer. You stay in control.
              </p>
            </article>
          )}
        </div>
      </section>
      <footer>
        <span>Support Ticket Pipeline</span>
        <span>Built by Imadeddine Dayeh · Synthetic portfolio demo</span>
      </footer>
    </main>
  );
}
