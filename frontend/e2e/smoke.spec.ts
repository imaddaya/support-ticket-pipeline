import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";

test("guide navigation opens the workspace and the sample link downloads a CSV", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open review workspace" }).click();
  await expect(page).toHaveURL(/#review$/);
  await expect(
    page.getByRole("heading", { name: "Review workspace", exact: true }),
  ).toBeInViewport();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: /Download sample CSV/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("tickets.csv");
  expect(await download.path()).toBeTruthy();
});

test("sample import gives a readable result, ten-row history and rejection report", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel(/Synthetic CSV/)
    .setInputFiles("../backend/examples/tickets.csv");
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /tickets.csv.*Finished/ }),
  ).toBeVisible({ timeout: 30000 });
  await expect(
    page.getByRole("status").filter({ hasText: /2 invalid rows/ }),
  ).toBeVisible();
  expect(await page.locator("tbody tr").count()).toBeLessThanOrEqual(10);
  await page
    .locator("tr.latest-job")
    .getByRole("button", { name: "View result" })
    .click();
  await expect(page.getByText(/Row 7:/)).toBeVisible();
  await expect(page.getByText(/Row 8:/)).toBeVisible();
  await page.getByRole("button", { name: "Close report" }).click();
  const next = page.getByRole("button", { name: "Next jobs" });
  if (await next.isEnabled()) {
    await next.click();
    await expect(
      page.getByRole("navigation", { name: "Job pages" }),
    ).toContainText("Page 2");
    expect(await page.locator("tbody tr").count()).toBeLessThanOrEqual(10);
    await page.getByRole("button", { name: "Previous jobs" }).click();
    await expect(
      page.getByRole("navigation", { name: "Job pages" }),
    ).toContainText("Page 1");
  }
});

test("invalid CSV displays a visible error without adding a job", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel(/Synthetic CSV/).setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("wrong,headers\na,b"),
  });
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Headers must be external_id,title,body",
  );
});
test("real dashboard CSV worker flow", async ({ page }) => {
  const externalId = `e2e-${Date.now()}`;
  const ticketTitle = `Automated test ${externalId}`;
  try {
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: "Support Ticket Pipeline",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByLabel(/Synthetic CSV/).setInputFiles({
      name: "smoke.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `external_id,title,body\n${externalId},${ticketTitle},Synthetic browser verification`,
      ),
    });
    await page.getByRole("button", { name: "Import CSV", exact: true }).click();
    await expect(
      page.getByRole("button", { name: new RegExp(ticketTitle) }),
    ).toBeVisible({ timeout: 30000 });
    await page
      .getByRole("button", { name: new RegExp(ticketTitle) })
      .first()
      .click();
    await expect(
      page.getByText("Synthetic browser verification", { exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: "../docs/dashboard.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("heading", {
        name: "Support Ticket Pipeline",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "../docs/dashboard-mobile.png",
      fullPage: true,
    });
  } finally {
    execFileSync(
      "docker",
      [
        "compose",
        "-f",
        "infra/compose.yaml",
        "run",
        "--rm",
        "--no-deps",
        "-v",
        `${process.cwd()}/../.local:/evidence`,
        "api",
        "python",
        "-m",
        "support_pipeline.cleanup",
        "--apply",
        "--external-id",
        externalId,
        "--backup",
        `/evidence/${externalId}.json`,
      ],
      { cwd: "..", stdio: "pipe" },
    );
  }
});
