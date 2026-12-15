// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-web, the screen's own server (go/ of this checkout), started beside a test's Gasho server so that the screen is
// served by gasho-web and connects to gasho-hub on another port, as on a machine since 4rtofl/Gasho.Epic#4
// (4rtofl/Gasho.Web#8). gasho-hub lets the page of gasho-web's port use it (CORS and the Origin of its WebSocket: it is
// told the port, GASHO_WEB_PORT), which the Go gasho-hub does (4rtofl/Gasho.Hub#28) and the published TypeScript one
// does not: so by default only the Go one is run so (GASHO_E2E_HUB_BIN), and the TypeScript one serves the screen
// itself, as before.
//
// - GASHO_E2E_WEB=on|off: run gasho-web beside gasho-hub, or not, whatever gasho-hub is.
// - GASHO_E2E_WEB_BIN: a gasho-web built already, in place of the one built from go/ in e2e/.gasho/gasho-web (by the
//   global setup, with the go of PATH).
//
// The tests of the TypeScript Gasho server's updates (HubOptions.service) keep the screen gasho-hub serves: each version
// serves its own build of it, which a page reloads to after an update. The Go one's (1.2.0 and after) serve no screen:
// gasho-web is installed as its service beside it instead (web-service.ts, hub-service-go.ts).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PACKAGES_DIR, runsGo } from "./gasho.ts";
import { GASHO_DIR, isolatedEnv, Proc } from "./process.ts";

/** Generous: the machine that runs the tests may be busy. */
const START_MS = 30_000;

/** Whether the tests' screen is served by gasho-web beside gasho-hub (GASHO_E2E_WEB, or the Go gasho-hub). */
export function runsWeb(): boolean {
  const said = process.env.GASHO_E2E_WEB;
  if (said === "on") return true;
  if (said === "off") return false;
  if (said) throw new Error(`GASHO_E2E_WEB は on か off です：${said}`);
  return runsGo("hub");
}

/** The gasho-web the tests run: GASHO_E2E_WEB_BIN, or the one built from go/ (buildWeb). */
export function webProgram(): string {
  const given = process.env.GASHO_E2E_WEB_BIN;
  return given ? path.resolve(given) : path.join(PACKAGES_DIR, "gasho-web");
}

/** Builds gasho-web from go/ of this checkout into e2e/.gasho/gasho-web, when the tests run it and none is given. */
export function buildWeb(): void {
  if (!runsWeb() || process.env.GASHO_E2E_WEB_BIN) return;
  const out = webProgram();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  console.log(`building gasho-web from go/ into ${path.relative(GASHO_DIR, out)}`);
  try {
    execFileSync("go", ["build", "-o", out, "./cmd/gasho-web"], { cwd: path.join(GASHO_DIR, "go"), stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0" } });
  } catch (e) {
    throw new Error("gasho-web をビルドできませんでした。go（go/go.mod の版）が PATH に要ります。ビルド済みのものは GASHO_E2E_WEB_BIN で渡せます。", { cause: e });
  }
}

/**
 * Starts gasho-web on `port` of the loopback, serving the screen in `webDist` and telling it gasho-hub is at `hub`, with
 * the test's HOME and none of the person's settings (GASHO_WEB_ENV=off).
 */
export async function startWeb(o: { port: number; hub: string; webDist: string; home: string }): Promise<Proc> {
  const program = webProgram();
  if (!fs.existsSync(program)) throw new Error(`${program} がありません。npm run e2e（playwright test -c e2e）の global setup がビルドします。`);
  const env = isolatedEnv(o.home, {
    GASHO_WEB_ENV: "off",
    GASHO_WEB_HOST: "127.0.0.1",
    GASHO_WEB_PORT: String(o.port),
    GASHO_WEB_DIST: o.webDist,
    GASHO_HUB_URL: o.hub,
  });
  const proc = new Proc("gasho-web", program, ["start"], env);
  try {
    await proc.waitForLog(/listening on /, START_MS);
  } catch (e) {
    await proc.stop();
    throw e;
  }
  return proc;
}
