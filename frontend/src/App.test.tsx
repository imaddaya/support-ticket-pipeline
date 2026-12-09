import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
          url.endsWith("/jobs")
            ? [
                {
                  id: "failed-id",
                  kind: "csv",
                  status: "failed",
                  accepted: 0,
                  rejected: 0,
                  duplicates: 0,
                  error: "Queue unavailable",
                },
              ]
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
            ? []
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
          url.endsWith("/jobs")
            ? [
                {
                  id: "job-1",
                  kind: "csv",
                  status: "running",
                  accepted: 2,
                  rejected: 1,
                  duplicates: 0,
                },
              ]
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
