import { defineConfig } from "@playwright/test";

const executablePath = process.env.AGENTRL_PLAYWRIGHT_EXECUTABLE;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 10_000,
  },
  reporter: "list",
  use: {
    baseURL: process.env.AGENTRL_WEB_URL ?? "http://127.0.0.1:3000",
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    ...(executablePath
      ? { launchOptions: { executablePath } }
      : { channel: "chrome" }),
  },
});
