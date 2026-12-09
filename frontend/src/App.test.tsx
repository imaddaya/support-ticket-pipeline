import { afterEach, expect, test, vi } from "vitest";
import {
  act as reactAct,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";

test("clear filters restores tickets and single-page navigation is not rendered", async () => {
  const ticket = {
    id: 1,
    title: "Example ticket",
    body: "Synthetic",
    source: "synthetic-csv",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const parsed = new URL(url, "http://test");
      return {
        ok: true,
        json: async () =>
          parsed.pathname.endsWith("/jobs")
            ? { items: [], total: 0 }
            : parsed.searchParams.get("q")
              ? { items: [], total: 0 }
              : { items: [ticket], total: 1 },
      };
    }),
  );
  render(<App />);
  await screen.findByRole("button", { name: /Example ticket/ });
  expect(screen.queryByRole("navigation", { name: "Job pages" })).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Ticket pages" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Search"), {
    target: { value: "missing" },
  });
  await screen.findByText("No matching tickets.");
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Clear filters" }));
  await screen.findByRole("button", { name: /Example ticket/ });
  expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
});

test("saving an unchanged reviewed suggestion is disabled until a field changes", async () => {
  const suggestion = {
    id: 8,
    category: "billing",
    summary: "Original AI result",
    status: "succeeded",
    provider: "ollama",
    model: "local",
    review_category: "billing",
    review_summary: "Reviewed result",
  };
  const ticket = {
    id: 1,
    title: "Reviewed ticket",
    body: "Synthetic",
    source: "synthetic-csv",
    suggestions: [suggestion],
  };
  let saves = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/review")) {
        saves++;
        const body = JSON.parse(init!.body as string);
        suggestion.review_category = body.category;
        suggestion.review_summary = body.summary;
        return { ok: true, json: async () => suggestion };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("/jobs?")
            ? { items: [], total: 0 }
            : url.endsWith("/tickets/1")
              ? ticket
              : { items: [ticket], total: 1 },
      };
    }),
  );
  render(<App />);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: /Reviewed ticket/ }),
  );
  const save = screen.getByRole("button", {
    name: "Save human review",
  }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  await user.type(screen.getByLabelText("Reviewed summary"), " updated");
  expect(save.disabled).toBe(false);
  await user.click(save);
  await waitFor(() => expect(saves).toBe(1));
  await waitFor(() => expect(save.disabled).toBe(true));
});

test("jobs show ten rows per page with filenames and working navigation", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const parsed = new URL(url, "http://test");
      if (parsed.pathname.endsWith("/jobs")) {
        const page = Number(parsed.searchParams.get("page"));
        const items = Array.from({ length: page === 1 ? 10 : 1 }, (_, i) => ({
          id: `job-${(page - 1) * 10 + i}`,
          label: `upload-${(page - 1) * 10 + i}.csv`,
          kind: "csv",
          status: "completed",
          accepted: 1,
          rejected: 0,
          duplicates: 0,
        }));
        return { ok: true, json: async () => ({ items, total: 11 }) };
      }
      return { ok: true, json: async () => ({ items: [], total: 0 }) };
    }),
  );
  render(<App />);
  await screen.findByText("upload-0.csv");
  expect(screen.getAllByRole("button", { name: "View result" })).toHaveLength(
    10,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Next jobs" }));
  await screen.findByText("upload-10.csv");
  expect(screen.getAllByRole("button", { name: "View result" })).toHaveLength(
    1,
  );
  expect(screen.queryByText("upload-0.csv")).toBeNull();
});

test("AI requests show immediate progress and finish in the selected ticket", async () => {
  let requested = false;
  const suggestion = {
    id: 7,
    category: "billing",
    summary: "Two charges",
    status: "succeeded",
    provider: "ollama",
    model: "local-model",
  };
  const ticket = {
    id: 1,
    title: "Billing example",
    body: "Synthetic original",
    source: "synthetic-csv",
    suggestions: [],
  };
  let finished = false;
  let completePost!: (value: unknown) => void;
  const post = new Promise((resolve) => {
    completePost = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/analysis")) {
        requested = true;
        return { ok: true, json: () => post };
      }
      if (url.includes("/jobs?"))
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: "unrelated",
                kind: "analysis",
                status: "running",
                ticket_id: 99,
              },
            ],
            total: 1,
          }),
        };
      if (url.endsWith("/jobs/ai-1"))
        return {
          ok: true,
          json: async () => ({
            id: "ai-1",
            kind: "analysis",
            status: finished ? "completed" : "running",
            accepted: finished ? 1 : 0,
          }),
        };
      if (url.endsWith("/tickets/1"))
        return {
          ok: true,
          json: async () => ({
            ...ticket,
            suggestions: finished ? [suggestion] : [],
            analysis_job:
              requested && !finished ? { id: "ai-1", status: "running" } : null,
          }),
        };
      return { ok: true, json: async () => ({ items: [ticket], total: 1 }) };
    }),
  );
  render(<App />);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: /Billing example/ }),
  );
  await user.click(
    screen.getByRole("button", { name: "Request AI suggestion" }),
  );
  expect(requested).toBe(true); // An unrelated running job must not disable this ticket.
  await reactAct(async () => {
    completePost({ id: "ai-1", status: "queued" });
    await post;
  });
  await screen.findByText(/AI is reading this ticket/);
  expect(
    (
      screen.getByRole("button", {
        name: "Generating AI suggestion…",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  finished = true;
  await screen.findByText("Two charges", {}, { timeout: 4000 });
  expect(screen.queryByText(/AI is reading this ticket/)).toBeNull();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a slow polling detail cannot restore the previously selected ticket", async () => {
  vi.useFakeTimers();
  let finishOld!: (value: unknown) => void;
  const old = new Promise((resolve) => {
    finishOld = resolve;
  });
  let firstDetails = 0;
  const first = {
    id: 1,
    title: "First ticket",
    body: "First original",
    source: "synthetic-csv",
    suggestions: [],
  };
  const second = {
    id: 2,
    title: "Second ticket",
    body: "Second original",
    source: "synthetic-csv",
    suggestions: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/jobs?"))
        return { ok: true, json: async () => ({ items: [], total: 0 }) };
      if (url.endsWith("/tickets/1")) {
        firstDetails += 1;
        return {
          ok: true,
          json: () => (firstDetails === 3 ? old : Promise.resolve(first)),
        };
      }
      if (url.endsWith("/tickets/2"))
        return { ok: true, json: async () => second };
      return {
        ok: true,
        json: async () => ({ items: [first, second], total: 2 }),
      };
    }),
  );
  await reactAct(async () => {
    render(<App />);
  });
  await reactAct(async () => {
    fireEvent.click(screen.getByRole("button", { name: /First ticket/ }));
  });
  expect(screen.getByText("First original")).toBeTruthy();
  await reactAct(async () => {
    vi.advanceTimersByTime(2000);
  });
  expect(firstDetails).toBe(3);
  await reactAct(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Second ticket/ }));
  });
  expect(screen.getByText("Second original")).toBeTruthy();
  await reactAct(async () => {
    finishOld(first);
    await old;
  });
  expect(screen.queryByText("First original")).toBeNull();
  expect(screen.getByText("Second original")).toBeTruthy();
});

test("a slow superseded search cannot overwrite newer results even if fetch ignores abort", async () => {
  let finishOld!: (value: unknown) => void;
  let oldSignal: AbortSignal | undefined;
  const old = new Promise((resolve) => {
    finishOld = resolve;
  });
  const result = (title: string) => ({
    items: [{ id: 1, title, body: "Synthetic", source: "synthetic-csv" }],
    total: 1,
    page: 1,
    page_size: 10,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/jobs?"))
        return { ok: true, json: async () => ({ items: [], total: 0 }) };
      const q = new URL(url, "http://test").searchParams.get("q");
      if (q === "old") {
        oldSignal = init?.signal as AbortSignal;
        return { ok: true, json: () => old };
      }
      return {
        ok: true,
        json: async () =>
          q === "new" ? result("New result") : { items: [], total: 0 },
      };
    }),
  );
  render(<App />);
  await screen.findByText(/No jobs yet/);
  fireEvent.change(screen.getByLabelText("Search"), {
    target: { value: "old" },
  });
  fireEvent.change(screen.getByLabelText("Search"), {
    target: { value: "new" },
  });
  await screen.findByRole("button", { name: /New result/ });
  expect(oldSignal?.aborted).toBe(true);
  await reactAct(async () => {
    finishOld(result("Old result"));
    await old;
  });
  expect(screen.queryByRole("button", { name: /Old result/ })).toBeNull();
  expect(screen.getByRole("button", { name: /New result/ })).toBeTruthy();
});

test("failed jobs require an explicit retry action", async () => {
  let retries = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/jobs/failed-id/retry")) {
        expect(init?.method).toBe("POST");
        retries += 1;
        return {
          ok: true,
          json: async () => ({ id: "new-id", status: "queued" }),
        };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("/jobs?")
            ? {
                items: [
                  {
                    id: "failed-id",
                    kind: "csv",
                    status: "failed",
                    accepted: 0,
                    rejected: 0,
                    duplicates: 0,
                    error: "Queue unavailable",
                  },
                ],
                total: 1,
              }
            : { items: [], total: 0, page: 1, page_size: 10 },
      };
    }),
  );
  render(<App />);
  await screen.findByText("failed");
  expect(retries).toBe(0);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Retry job" }));
  await waitFor(() => expect(retries).toBe(1));
});
test("empty state, upload and provider error with explicit retry", async () => {
  let uploaded = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/imports/csv")) {
        uploaded = init?.body instanceof FormData;
        return {
          ok: false,
          json: async () => ({ error: { message: "Queue unavailable" } }),
        };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("/jobs")
            ? { items: [], total: 0 }
            : { items: [], total: 0, page: 1, page_size: 10 },
      };
    }),
  );
  render(<App />);
  await screen.findByText(/No jobs yet/);
  const user = userEvent.setup();
  await user.upload(
    screen.getByLabelText(/Synthetic CSV/),
    new File(["external_id,title,body\na,b,c"], "demo.csv", {
      type: "text/csv",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Import CSV" }));
  await screen.findByRole("alert");
  expect(uploaded).toBe(true);
  expect(screen.getByText("Queue unavailable")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Retry refresh" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
test("shows running job counts and saves explicit human review", async () => {
  let saved = false;
  const ticket = {
    id: 1,
    title: "Charged twice",
    body: "Original synthetic text",
    source: "synthetic-csv",
    suggestions: [
      {
        id: 2,
        category: "billing",
        summary: "Duplicate charge",
        provider: "ollama",
        model: "local-model",
        status: "succeeded",
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/review")) {
        saved = JSON.parse(init!.body as string).category === "account";
        return { ok: true, json: async () => ({}) };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("/jobs?")
            ? {
                items: [
                  {
                    id: "job-1",
                    kind: "csv",
                    status: "running",
                    accepted: 2,
                    rejected: 1,
                    duplicates: 0,
                  },
                ],
                total: 1,
              }
            : url.endsWith("/tickets/1")
              ? ticket
              : { items: [ticket], total: 1, page: 1, page_size: 10 },
      };
    }),
  );
  render(<App />);
  await screen.findByText("running");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Charged twice/ }));
  await screen.findByText("Original synthetic text");
  await user.selectOptions(
    screen.getByLabelText("Reviewed category"),
    "account",
  );
  await user.click(screen.getByRole("button", { name: "Save human review" }));
  await waitFor(() => expect(saved).toBe(true));
});
