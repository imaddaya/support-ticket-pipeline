import { defineConfig } from "vitest/config";
export default defineConfig({
  server: { proxy: { "/api": "http://localhost:8173" } },
  test: { environment: "jsdom", include: ["src/**/*.test.tsx"] },
});
