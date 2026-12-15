// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Gasho server as `gasho-hub service install` installs it, for the tests of its updates (HubOptions.service): the
// installed package's JavaScript (gasho.ts) under made-up versions, with this checkout's screen built for each version
// as its web/ (as the release of gasho-hub builds it), each in its folder of a layout in the test's folder (as
// install.ts of gasho-hub lays them out), and started by the layout's launcher under bin/service.ts, which starts it
// again as the service manager would. Nothing is registered with launchd or systemd. The Go Gasho server is installed
// and run as its own `gasho-hub install` sets it up instead, beside gasho-web, which serves its screen since 1.2.0
// (hub-service-go.ts).
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { SYSTEMD_ENV } from "./bin/systemctl.ts";
import { type FakeAnswer, npmInstallAnswer } from "./fakes.ts";
import { gashoCli, givenCli, packageDir, runsGo } from "./gasho.ts";
import { GO_SERVICE_VERSIONS, goServiceProblem } from "./hub-service-go.ts";
import { GASHO_DIR, onExit, type Proc } from "./process.ts";

const PACKAGE = ["@4rtofl", "gasho-hub"] as const;
export const HUB_PACKAGE = PACKAGE.join("/");
export const SERVICE_BIN = "e2e/harness/bin/service.ts";

/**
 * The fake systemctl and loginctl (bin/fake-systemd/), first on the PATH of the services of the Go Gasho server and
 * gasho-web, and the setting that gives them the folder where they keep each unit's state (bin/systemctl.ts): one
 * folder for a test, for both units, so that each reaches the other's (gasho-hub starts and stops gasho-web).
 */
export const FAKE_SYSTEMD = fileURLToPath(new URL("./bin/fake-systemd", import.meta.url));
export { SYSTEMD_ENV };

/** The folder of the fake systemctl's units in the test's folder. */
export function systemdDir(root: string): string {
  return path.join(root, "systemd");
}

export interface HubServiceOptions {
  /** The version it runs (made up: the package's code is made to say it is that version). */
  version: string;
  /** Other versions installed beside it, which an update switches to without npm. */
  installed?: string[];
  /** It was started by an update from this version, and is on trial (trial.json; started once it starts). */
  trialFrom?: string;
  /** false: started by the launcher, but not by a service manager (runAsService), so Gasho cannot update it. */
  asService?: boolean;
}

let runner: Promise<string> | undefined;

/** This test runner's folder for the packages it makes, removed when it ends. */
export function runnerDir(): Promise<string> {
  runner ??= (async () => {
    const dir = await fsp.realpath(await fsp.mkdtemp("/tmp/ge2e-pkg-"));
    onExit(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  })();
  return runner;
}

/**
 * Why HubOptions.service cannot be had, if it cannot: it is made of the installed package's JavaScript, which a script
 * GASHO_E2E_HUB_CLI gives (a clone's TypeScript) does not replace; the Go one, of its builds under other versions.
 */
export function hubServiceProblem(): string | undefined {
  // The Go gasho-hub installs and updates as gasho-daemon does (GitHub Releases), not with npm: hub-service-go.ts.
  if (runsGo("hub")) return goServiceProblem();
  return givenCli("hub") ? "GASHO_E2E_HUB_CLI のときは、更新を試す Gasho サーバー（公開済みのパッケージの JavaScript から作る）を作れない" : undefined;
}

/** The versions the tests of the Gasho server's updates run (HubOptions.service), an update apart: made up from the
 * TypeScript package (0.x), or the Go one's builds (1.x, hub-service-go.ts). */
export function hubServiceVersions(): readonly [string, string] {
  return runsGo("hub") ? GO_SERVICE_VERSIONS : ["0.90.0", "0.90.1"];
}

/** The installed package of the Gasho server (gasho.ts), whose lib/ each made-up version copies. */
function hubPackageDir(): string {
  const problem = hubServiceProblem();
  if (problem) throw new Error(problem);
  gashoCli("hub");
  return packageDir("hub");
}

/** What the package of the Gasho server depends on, and where each is installed beside it (its folder). */
function hubDependencies(): { name: string; dir: string }[] {
  const pkg = hubPackageDir();
  const own = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
  return Object.keys(own.dependencies ?? {}).map((name) => {
    // As Node.js finds it from the package: in the node_modules of a folder above.
    for (let dir = pkg; dir !== path.dirname(dir); dir = path.dirname(dir)) {
      const found = path.join(dir, "node_modules", ...name.split("/"));
      if (fs.existsSync(path.join(found, "package.json"))) return { name, dir: found };
    }
    throw new Error(`${name}, which the Gasho server depends on, is not installed beside ${pkg}`);
  });
}

const screens = new Map<string, Promise<string>>();

/**
 * This checkout's screen built as the package of `version` builds it (GASHO_WEB_BUILD=hub-<version>), made
 * once per version: a page of one version's screen reloads once it connects to another version, as after an update.
 * Not a copy of apps/web/dist with another build.json: its scripts would keep their names, which the browser caches.
 */
export function screenOf(version: string): Promise<string> {
  let made = screens.get(version);
  if (!made) {
    made = (async () => {
      const out = path.join(await runnerDir(), `web-${version}`);
      const vite = path.join(GASHO_DIR, "node_modules/.bin/vite");
      await promisify(execFile)(vite, ["build", "--outDir", out, "--emptyOutDir", "--logLevel", "error"], {
        cwd: path.join(GASHO_DIR, "apps/web"),
        env: { ...process.env, GASHO_WEB_BUILD: `hub-${version}` },
      });
      return out;
    })();
    screens.set(version, made);
  }
  return made;
}

const packages = new Map<string, Promise<string>>();

/**
 * The npm prefix of `version`, as npm installs it there: node_modules with the package (the installed package's lib/,
 * which says it is `version`; its web/ is the screen built for it) and the ones it depends on (the installed package's).
 */
function hubPackage(version: string): Promise<string> {
  let made = packages.get(version);
  if (!made) {
    made = (async () => {
      const lib = path.join(hubPackageDir(), "lib");
      const web = await screenOf(version);
      const prefix = path.join(await runnerDir(), `v${version}`);
      const pkg = path.join(prefix, "node_modules", ...PACKAGE);
      await fsp.cp(lib, path.join(pkg, "lib"), { recursive: true });
      const file = path.join(pkg, "lib", "version.js");
      const said = (await fsp.readFile(file, "utf8")).replace(/export const HUB_VERSION = "[^"]+"/, `export const HUB_VERSION = "${version}"`);
      await fsp.writeFile(file, said);
      await fsp.symlink(web, path.join(pkg, "web"));
      await fsp.writeFile(path.join(pkg, "package.json"), `${JSON.stringify({ name: HUB_PACKAGE, version, type: "module" }, null, 2)}\n`);
      for (const { name, dir } of hubDependencies()) {
        const to = path.join(prefix, "node_modules", ...name.split("/"));
        await fsp.mkdir(path.dirname(to), { recursive: true });
        await fsp.symlink(await fsp.realpath(dir), to);
      }
      return prefix;
    })();
    packages.set(version, made);
  }
  return made;
}

/** The fake npm's answer to an update's npm install of the Gasho server's `version`. */
export async function hubInstallAnswer(version: string): Promise<FakeAnswer> {
  return npmInstallAnswer(HUB_PACKAGE, version, path.join(await hubPackage(version), "node_modules"));
}

/**
 * Makes the layout at `root` as `service install` and the updates leave it: the versions, `current` linking to the one
 * it runs, the launcher of the last version that started well, and the trial. Gives the launcher's path.
 */
export async function makeLayout(root: string, o: HubServiceOptions): Promise<string> {
  const versions = path.join(root, "versions");
  const all = [...new Set([o.version, ...(o.installed ?? []), ...(o.trialFrom ? [o.trialFrom] : [])])];
  // Made side by side: each builds its screen.
  const prefixes = await Promise.all(all.map(hubPackage));
  for (const [i, v] of all.entries()) await fsp.cp(prefixes[i] ?? "", path.join(versions, v), { recursive: true, verbatimSymlinks: true });
  await fsp.symlink(path.join("versions", o.version), path.join(root, "current"));
  const launcher = path.join(root, "launcher.mjs");
  await fsp.copyFile(path.join(versions, o.trialFrom ?? o.version, "node_modules", ...PACKAGE, "lib", "launcher.js"), launcher);
  if (o.trialFrom) {
    const trial = { from: o.trialFrom, to: o.version, at: Date.now(), starts: 0 };
    await fsp.writeFile(path.join(root, "trial.json"), `${JSON.stringify(trial, null, 2)}\n`);
  }
  return launcher;
}

/** The service a test's Gasho server runs under (bin/service.ts): its layout, and how the test drives it. */
export class HubService {
  /** The layout (GASHO_HUB_HOME): versions/, current, launcher.mjs, trial.json, update.json, rollback.json. */
  readonly root: string;
  private control: string;
  private proc: Proc;

  constructor(o: { root: string; control: string; proc: Proc }) {
    this.root = o.root;
    this.control = o.control;
    this.proc = o.proc;
  }

  /** Once the Gasho server ends, it is not started again until allowRestarts (a restart that takes long). */
  async holdRestarts(): Promise<void> {
    await fsp.writeFile(this.control, JSON.stringify({ hold: true }));
  }

  async allowRestarts(): Promise<void> {
    await fsp.writeFile(this.control, JSON.stringify({ hold: false }));
  }

  /** Kills the Gasho server at once (SIGKILL), as one that crashed; it is started again, as the service manager does. */
  crash(): void {
    this.proc.child.kill("SIGUSR2");
  }
}
