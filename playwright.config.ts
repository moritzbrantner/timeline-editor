import { defineConfig, devices } from "@playwright/test";

const isCi = Boolean(process.env.CI);

const port = Number(process.env.E2E_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./src/react/workbench",
  testMatch: "*.playwright.spec.ts",
  fullyParallel: true,
  retries: isCi ? 2 : 0,
  workers: isCi ? 1 : undefined,
  reporter: isCi ? [["github"], ["html"]] : [["list"], ["html"]],
  use: {
    baseURL,
    screenshot: "only-on-failure",
    trace: "on-first-retry",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      testMatch: "workbench-cross-browser-smoke.playwright.spec.ts",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      testMatch: "workbench-cross-browser-smoke.playwright.spec.ts",
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command:
      `bunx vite --config src/react/workbench/playwright/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
