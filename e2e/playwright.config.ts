// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The end-to-end tests: the built screen (npm run web:build) served by a Gasho server of each test's own
// (harness/hub.ts), in Chromium as a computer and in WebKit as an iPhone. npm run e2e builds the screen and runs them.
import { defineConfig, devices } from "@playwright/test";

const CI = !!process.env.CI;
// A shard of a run split over machines (--shard, .github/workflows/e2e-rust.yml) writes a blob report, which the run
// merges into one HTML report and results.json afterwards (merge.config.ts).
const BLOB = !!process.env.GASHO_E2E_BLOB;

export default defineConfig({
  // Installs the published gasho-hub and gasho-daemon the tests run (harness/gasho.ts).
  globalSetup: "./harness/global-setup.ts",
  testDir: "tests",
  // Every test starts a Gasho server of its own and needs nothing of the others: the tests of a file run in parallel
  // too, so that the shards of a run take about as long as each other.
  fullyParallel: true,
  outputDir: "test-results",
  // Each test starts a Gasho server, and the machine may be busy.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  forbidOnly: CI,
  reporter: BLOB
    ? [["list"], ["blob", { outputDir: "blob-report" }]]
    : CI
      ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }], ["json", { outputFile: "results.json" }]]
      : [["list"]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["iPhone 15"] } },
  ],
});
