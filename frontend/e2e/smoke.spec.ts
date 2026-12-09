import { expect, test } from "@playwright/test";
test("real dashboard CSV worker flow", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Support Ticket Pipeline", exact: true }),
  ).toBeVisible();
  await page.getByLabel(/Synthetic CSV/).setInputFiles({
    name: "smoke.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `external_id,title,body\nsmoke-${Date.now()},Browser smoke ticket,Synthetic browser verification`,
    ),
  });
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /Browser smoke ticket/ }),
  ).toBeVisible({ timeout: 30000 });
  await page
    .getByRole("button", { name: /Browser smoke ticket/ })
    .first()
    .click();
  await expect(
    page.getByText("Synthetic browser verification", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "../docs/dashboard.png", fullPage: true });
});
