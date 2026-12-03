// Playwright's global setup (playwright.config.ts): installs the Gasho server and gasho-daemon the tests run (gasho.ts),
// once, before the workers start.
import { installGasho } from "./gasho.ts";

export default function globalSetup(): void {
  installGasho();
}
