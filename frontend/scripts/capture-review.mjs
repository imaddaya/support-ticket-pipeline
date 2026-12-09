// Capture persisted real-model evidence after the explicit live check. No inference is triggered here.
import { chromium } from "@playwright/test";

const browser = await chromium.launch({ channel: "chromium", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  await page.goto("http://127.0.0.1:5177");
  await page
    .getByRole("button", { name: /Charged twice for my subscription/ })
    .waitFor();
  await page.screenshot({ path: "../docs/dashboard.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "../docs/dashboard-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel("Search", { exact: true }).fill("Charged twice");
  await page
    .getByRole("button", { name: /Charged twice for my subscription/ })
    .click();
  await page.getByText(/actual model provider/).waitFor();
  await page.getByRole("status").filter({ hasText: "Review saved" }).waitFor();
  await page
    .locator("section")
    .last()
    .screenshot({ path: "../docs/review.png" });
} finally {
  await browser.close();
}
