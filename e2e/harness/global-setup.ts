// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Playwright's global setup (playwright.config.ts): installs the Gasho server and gasho-daemon the tests run (gasho.ts),
// and builds gasho-web when it serves the screen (web.ts), once, before the workers start.
import { installGasho } from "./gasho.ts";
import { buildWeb } from "./web.ts";

export default function globalSetup(): void {
  installGasho();
  buildWeb();
}
