// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Gasho server (gasho-hub) and gasho-daemon the end-to-end tests run: the packages published from
// 4rtofl/Gasho.Legacy (GitHub Packages), of the versions of the commit Gasho.Web was moved from (docs/development.md), installed
// by npm in e2e/.gasho/<hub|daemon>-<version>/ before the tests start (installGasho, the global setup of
// playwright.config.ts). npm reads the registry of @4rtofl and its token from the user's ~/.npmrc.
//
// - GASHO_E2E_HUB_VERSION, GASHO_E2E_DAEMON_VERSION: another published version.
// - GASHO_E2E_HUB_CLI, GASHO_E2E_DAEMON_CLI: a script Node.js runs in place of the package's lib/cli.js, such as
//   apps/hub/src/cli.ts or apps/daemon/src/cli.ts of a clone of 4rtofl/Gasho.Legacy, to try changes not published yet.
// - GASHO_E2E_HUB_BIN, GASHO_E2E_DAEMON_BIN: a program run as it is in place of the package, the Go gasho-hub (1.x) of
//   4rtofl/Gasho.Hub (go build ./cmd/gasho-hub in its go/) or the Rust gasho-daemon of 4rtofl/Gasho.Daemon (laid out
//   as its release's tarball: gasho-daemon, gasho-terminal-host and claude-plugin/ in one folder). Wins over *_CLI.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GASHO_DIR, isolatedEnv } from "./process.ts";

export type GashoApp = "hub" | "daemon";

/** The versions published from 4rtofl/Gasho.Legacy at the commit Gasho.Web was moved from. */
export const PINNED_VERSIONS: Readonly<Record<GashoApp, string>> = { hub: "0.28.1", daemon: "0.41.0" };

export const GASHO_PACKAGES: Readonly<Record<GashoApp, string>> = { hub: "@4rtofl/gasho-hub", daemon: "@4rtofl/gasho-daemon" };

/** Where the published packages are installed, one npm prefix for each (git ignores it). */
export const PACKAGES_DIR = path.join(GASHO_DIR, "e2e/.gasho");

const ENV_NAME: Readonly<Record<GashoApp, string>> = { hub: "HUB", daemon: "DAEMON" };

function versionWanted(app: GashoApp): string {
  return process.env[`GASHO_E2E_${ENV_NAME[app]}_VERSION`] || PINNED_VERSIONS[app];
}

/** GASHO_E2E_*_BIN, as an absolute path. */
function binGiven(app: GashoApp): string | undefined {
  const bin = process.env[`GASHO_E2E_${ENV_NAME[app]}_BIN`];
  return bin ? path.resolve(bin) : undefined;
}

/** GASHO_E2E_*_BIN or GASHO_E2E_*_CLI, as an absolute path. */
function cliGiven(app: GashoApp): string | undefined {
  const cli = process.env[`GASHO_E2E_${ENV_NAME[app]}_CLI`];
  return binGiven(app) ?? (cli ? path.resolve(cli) : undefined);
}

function prefixOf(app: GashoApp): string {
  return path.join(PACKAGES_DIR, `${app}-${versionWanted(app)}`);
}

/** The folder of the installed package of `app`. */
export function packageDir(app: GashoApp): string {
  return path.join(prefixOf(app), "node_modules", ...GASHO_PACKAGES[app].split("/"));
}

/**
 * What runs as gasho-hub or gasho-daemon (Proc runs a script with Node.js, and a program as it is): GASHO_E2E_*_BIN,
 * GASHO_E2E_*_CLI, or the installed package's lib/cli.js.
 */
export function gashoCli(app: GashoApp): string {
  const cli = cliGiven(app) ?? path.join(packageDir(app), "lib/cli.js");
  if (!fs.existsSync(cli)) throw new Error(`${cli} がありません。npm run e2e（playwright test -c e2e）で、先に公開済みの ${GASHO_PACKAGES[app]} を入れてください。`);
  return cli;
}

/** A version, not a range or a tag of npm. */
const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const versions = new Map<GashoApp, string>();

/** The version of the Gasho server or gasho-daemon the tests run: its package's, or what GASHO_E2E_*_CLI says it is. */
export function gashoVersion(app: GashoApp): string {
  let version = versions.get(app);
  if (!version) {
    const cli = cliGiven(app);
    if (cli) {
      // `version` prints it and reads nothing of the person's: HOME is a folder of its own.
      const home = fs.mkdtempSync(path.join(os.tmpdir(), "ge2e-version-"));
      const [file, args] = binGiven(app) ? [cli, ["version"]] : [process.execPath, ["--disable-warning=ExperimentalWarning", cli, "version"]];
      try {
        version = execFileSync(file, args, { env: isolatedEnv(home), encoding: "utf8" }).trim();
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    } else if (EXACT.test(versionWanted(app))) {
      // The one installed: known before it is, for the test files, which Playwright loads before the global setup.
      version = versionWanted(app);
    } else {
      version = (JSON.parse(fs.readFileSync(path.join(packageDir(app), "package.json"), "utf8")) as { version: string }).version;
    }
    versions.set(app, version);
  }
  return version;
}

/** Whether `app` runs from a script GASHO_E2E_*_CLI gives, not from the installed package. */
export function givenCli(app: GashoApp): boolean {
  return cliGiven(app) !== undefined;
}

/** Whether the Gasho server is the Go one (1.x) of 4rtofl/Gasho.Hub (GASHO_E2E_HUB_BIN), not the TypeScript package. */
export function runsGo(app: "hub"): boolean {
  return binGiven(app) !== undefined;
}

/** Whether version `a` (major.minor.patch, a pre-release's ignored) is `b` or later. */
export function versionAtLeast(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).slice(0, 3).map(Number));
  const d = [0, 1, 2].map((i) => (x![i] ?? 0) - (y![i] ?? 0)).find((n) => n !== 0);
  return (d ?? 0) >= 0;
}

/**
 * The version gasho-hub built from 4rtofl/Gasho.Hub's source says it is, at any commit since 4rtofl/Gasho.Epic#232:
 * its releases write their version into the build only (go/internal/version/version.go), and main keeps this one.
 */
const SOURCE_HUB_VERSION = "1.27.4";

/**
 * Whether the Gasho server is the Go gasho-hub of `version` or later, for a test of what that version brought. Up to
 * SOURCE_HUB_VERSION only: a build of a later commit says that one too, so a later version would skip the test with
 * the very gasho-hub it needs. What came later is told by what gasho-hub sends the page (as switch-account.spec.ts
 * does).
 */
export function goHubFrom(version: string): boolean {
  if (!versionAtLeast(SOURCE_HUB_VERSION, version)) {
    throw new Error(
      `gasho-hub ${version} からの機能は、版では判定できません。ソースからビルドした gasho-hub は、どのコミットでも ${SOURCE_HUB_VERSION} を名乗ります（4rtofl/Gasho.Epic#232）。` +
        "gasho-hub が画面に送ったもので判定してください（e2e/tests/switch-account.spec.ts の followSwitch）。",
    );
  }
  return runsGo("hub") && versionAtLeast(gashoVersion("hub"), version);
}

/** Whether gasho-daemon is the Rust one of 4rtofl/Gasho.Daemon (GASHO_E2E_DAEMON_BIN), not the TypeScript package. */
export function runsRust(app: "daemon"): boolean {
  return binGiven(app) !== undefined;
}

/**
 * The skills gasho-daemon gives the sessions it starts (--plugin-dir): claude-plugin/ of its package, or beside the
 * Rust gasho-daemon, as its release's tarball has it.
 */
export function claudePluginDir(): string {
  const cli = gashoCli("daemon");
  return fs.realpathSync(runsRust("daemon") ? path.join(path.dirname(cli), "claude-plugin") : path.join(path.dirname(cli), "..", "claude-plugin"));
}

/** Whether `app` runs from a clone of 4rtofl/Gasho.Legacy (its TypeScript run as is, which GASHO_E2E_*_CLI gives). */
export function runsFromClone(app: GashoApp): boolean {
  return cliGiven(app)?.endsWith(".ts") ?? false;
}

/**
 * Installs the published packages the tests run, those not installed yet and not replaced by GASHO_E2E_*_CLI. Each in
 * a folder of its own, made beside and renamed once npm has installed it all, so that a failed install leaves none.
 */
export function installGasho(): void {
  for (const app of ["hub", "daemon"] as const) {
    if (cliGiven(app) || fs.existsSync(path.join(packageDir(app), "package.json"))) continue;
    const prefix = prefixOf(app);
    const making = `${prefix}.making-${process.pid}`;
    fs.rmSync(making, { recursive: true, force: true });
    fs.mkdirSync(making, { recursive: true });
    const manifest = { private: true, dependencies: { [GASHO_PACKAGES[app]]: versionWanted(app) } };
    fs.writeFileSync(path.join(making, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`installing ${GASHO_PACKAGES[app]}@${versionWanted(app)} in ${path.relative(GASHO_DIR, prefix)}`);
    try {
      execFileSync("npm", ["install", "--prefix", making, "--no-audit", "--no-fund", "--loglevel", "error"], { cwd: making, stdio: "inherit" });
    } catch (e) {
      fs.rmSync(making, { recursive: true, force: true });
      throw new Error(
        `${GASHO_PACKAGES[app]}@${versionWanted(app)} を入れられませんでした。~/.npmrc に GitHub Packages（@4rtofl:registry と、read:packages のあるトークン）の設定が要ります。`,
        { cause: e },
      );
    }
    fs.rmSync(prefix, { recursive: true, force: true });
    fs.renameSync(making, prefix);
  }
}
