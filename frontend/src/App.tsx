import { useCallback, useEffect, useRef, useState } from "react";
type Job = {
  id: string;
  kind: string;
  status: string;
  accepted: number;
  rejected: number;
  duplicates: number;
  error: string | null;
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
    [report, setReport] = useState("");
  const gate = useRef(false),
    selectedId = useRef<number | null>(null);
  const load = useCallback(async () => {
    try {
      const [j, t] = await Promise.all([
        api("/jobs"),
        api(
          "/tickets?" +
            new URLSearchParams({
              page: String(page),
              q,
              ...(source ? { source } : {}),
              ...(category ? { category } : {}),
            }),
        ),
      ]);
      setJobs(j);
      setData(t);
      if (selectedId.current) {
        const detail = await api("/tickets/" + selectedId.current);
        setSelected(detail);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, q, source, category]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [load]);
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
      const t = await api("/tickets/" + id);
      selectedId.current = id;
      setSelected(t);
      const s = t.suggestions?.[0];
      setReviewCategory(s?.review_category || s?.category || "other");
      setSummary(s?.review_summary || s?.summary || "");
    });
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
                await api("/imports/csv", { method: "POST", body });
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
            <button disabled={busy || !file}>Import CSV</button>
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
                  api("/imports/demo", {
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
      </section>
      <section>
        <h2>
          02 / Processing jobs <small>Updates every 2 seconds</small>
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
                  <th>Job / type</th>
                  <th>Status</th>
                  <th>Accepted</th>
                  <th>Rejected</th>
                  <th>Duplicates</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <code title={j.id}>{j.id.slice(0, 8)}</code> / {j.kind}
                    </td>
                    <td>
                      <span className={"status " + j.status}>{j.status}</span>
                      {j.error && <p>{j.error}</p>}
                    </td>
                    <td>{j.accepted}</td>
                    <td>{j.rejected}</td>
                    <td>{j.duplicates}</td>
                    <td>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () =>
                            setReport(
                              JSON.stringify(
                                await api("/jobs/" + j.id),
                                null,
                                2,
                              ),
                            ),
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
                              api("/jobs/" + j.id + "/retry", {
                                method: "POST",
                              }),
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
        {report && (
          <details open>
            <summary>Job report (includes row errors and task ID)</summary>
            <pre>{report}</pre>
          </details>
        )}
      </section>
      <section>
        <h2>
          03 / Review workspace <small>{data.total} tickets</small>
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
              <span>Page {page}</span>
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
                disabled={
                  busy ||
                  jobs.some(
                    (j) =>
                      j.kind === "analysis" &&
                      ["queued", "running"].includes(j.status),
                  )
                }
                onClick={() =>
                  void act(() =>
                    api("/tickets/" + selected.id + "/analysis", {
                      method: "POST",
                    }),
                  )
                }
              >
                Request AI suggestion
              </button>
              <hr />
              <h3>AI suggestion · {suggestion?.provider || "Ollama"}</h3>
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
                          <span role="status"> Review saved</span>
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
