import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  use: {
    baseURL: "http://127.0.0.1:5177",
    headless: true,
    channel: "chromium",
  },
  workers: 1,
});
