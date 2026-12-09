import { expect, test } from "@playwright/test";
test("real dashboard CSV worker flow", async ({ page }) => {
  const ticketTitle = `Browser smoke ${Date.now()}`;
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Support Ticket Pipeline", exact: true }),
  ).toBeVisible();
  await page.getByLabel(/Synthetic CSV/).setInputFiles({
    name: "smoke.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `external_id,title,body\nsmoke-${Date.now()},${ticketTitle},Synthetic browser verification`,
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
    page.getByRole("heading", { name: "Support Ticket Pipeline", exact: true }),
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
});
