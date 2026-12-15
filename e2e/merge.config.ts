// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The reports of a run split into shards (.github/workflows/e2e-rust.yml): `playwright merge-reports -c e2e/merge.config.ts`
// merges the shards' blob reports into the HTML report and results.json that playwright.config.ts writes on CI when the
// run is not split, in the same places.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  reporter: [
    ["html", { open: "never", outputFolder: "playwright-report" }],
    ["json", { outputFile: "results.json" }],
  ],
});
