// The Rust Gasho server (GASHO_E2E_HUB_BIN) as `gasho-hub install` installs it, for the tests of its updates
// (HubOptions.service), in the form of 4rtofl/Gasho.Hub's docs/install.md and scripts/check-update.sh:
//
// - its releases: one for each version of RUST_SERVICE_VERSIONS, from the programs built under those versions in
//   GASHO_E2E_HUB_VERSIONS (<folder>/<version>/gasho-hub), packed as its release packs them (gasho-hub and web/, this
//   checkout's screen built for the version, in gasho-hub-<machine>.tar.gz, with manifest.json), and served by the fake
//   gasho.4rtofl.org/hub/ (releases.ts, GASHO_HUB_RELEASES), where an update downloads them;
// - installed by the first version's `gasho-hub install`, as install.sh runs it once it has unpacked the tarball, in a
//   layout of the test's folder (GASHO_HUB_HOME), with HOME and XDG_* of the test's own;
// - run as the service it sets up: `systemctl --user` and `loginctl` are fakes first on PATH (bin/fake-systemd/), which
//   reach nothing of the person's, and bin/service.ts runs the unit's ExecStart as systemd would, when the fake
//   systemctl is told to start or restart it.
//
// Linux only: on macOS, gasho-hub sets up a launchd agent (launchctl), which is not faked.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { HubServiceOptions } from "./hub-service.ts";
import { runnerDir, screenOf } from "./hub-service.ts";
import { runScript } from "./process.ts";

/** A folder of the Rust gasho-hub built under other versions: <folder>/<version>/gasho-hub. */
export const HUB_VERSIONS_ENV = "GASHO_E2E_HUB_VERSIONS";

/** The versions the tests of the updates run, an update apart (the TypeScript ones are 0.90.0 and 0.90.1). */
export const RUST_SERVICE_VERSIONS = ["1.90.0", "1.90.1"] as const;

/** Where the fake systemctl and loginctl are, first on PATH. */
const FAKE_SYSTEMD = fileURLToPath(new URL("./bin/fake-systemd", import.meta.url));

/** This machine as a release names its tarball (install.rs's machine()). */
const MACHINE = `${process.platform}-${process.arch}`;

function versionsDir(): string | undefined {
  const dir = process.env[HUB_VERSIONS_ENV];
  return dir ? path.resolve(dir) : undefined;
}

function programOf(version: string): string {
  return path.join(versionsDir() ?? "", version, "gasho-hub");
}

/** Why the Rust Gasho server cannot be run as a service for a test, if it cannot. */
export function rustServiceProblem(): string | undefined {
  if (process.platform !== "linux") return "Rust 版の gasho-hub の常駐は Linux でだけ試す（macOS の launchd は偽物を用意していない）";
  if (!versionsDir()) return `${HUB_VERSIONS_ENV} が無いので、更新を試す Rust 版の gasho-hub（${RUST_SERVICE_VERSIONS.join("・")}）が無い`;
  const missing = RUST_SERVICE_VERSIONS.filter((v) => !fs.existsSync(programOf(v)));
  return missing.length ? `${HUB_VERSIONS_ENV} に ${missing.map((v) => `${v}/gasho-hub`).join("・")} が無い` : undefined;
}

let made: Promise<{ releases: string; unpacked: Record<string, string> }> | undefined;

/**
 * The releases of RUST_SERVICE_VERSIONS, made once per test runner: <releases>/<version>/ with manifest.json and the
 * tarball, as gasho.4rtofl.org/hub/<version>/ serves them, and each unpacked, as install.sh unpacks it.
 */
export function rustReleases(): Promise<{ releases: string; unpacked: Record<string, string> }> {
  made ??= (async () => {
    const problem = rustServiceProblem();
    if (problem) throw new Error(problem);
    const root = await runnerDir();
    const releases = path.join(root, "hub-releases");
    const unpacked: Record<string, string> = {};
    await Promise.all(
      RUST_SERVICE_VERSIONS.map(async (version) => {
        const dir = path.join(root, `hub-unpacked-${version}`);
        await fsp.mkdir(dir, { recursive: true });
        await fsp.copyFile(programOf(version), path.join(dir, "gasho-hub"));
        await fsp.chmod(path.join(dir, "gasho-hub"), 0o755);
        await fsp.cp(await screenOf(version), path.join(dir, "web"), { recursive: true, dereference: true });
        const out = path.join(releases, version);
        await fsp.mkdir(out, { recursive: true });
        const file = `gasho-hub-${MACHINE}.tar.gz`;
        await promisify(execFile)("tar", ["-czf", path.join(out, file), "-C", dir, "gasho-hub", "web"]);
        const bytes = await fsp.readFile(path.join(out, file));
        const manifest = { version, platforms: { [MACHINE]: { file, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), size: bytes.length } } };
        await fsp.writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
        unpacked[version] = dir;
      }),
    );
    return { releases, unpacked };
  })();
  return made;
}

/** The service of the Rust Gasho server in the test's folder: how bin/service.ts runs it, and how it is installed. */
export interface RustService {
  /** bin/service.ts's arguments. */
  serviceArgs: string[];
  /** The service's environment: the test's, with the layout, the fake systemctl, and none of a service's marks. */
  env: Record<string, string>;
  /** Installs it once bin/service.ts runs (which starts it when `gasho-hub install` has the fake systemctl start it). */
  install: (env: Record<string, string>) => Promise<void>;
  /** What the Gasho server prints once the version the test runs listens. */
  listening: RegExp;
}

export async function rustService(o: { root: string; layout: string; control: string; base: Record<string, string>; options: HubServiceOptions }): Promise<RustService> {
  const { unpacked } = await rustReleases();
  const systemd = path.join(o.root, "hub", "systemd");
  await fsp.mkdir(systemd, { recursive: true });
  const env: Record<string, string> = {
    ...o.base,
    GASHO_HUB_HOME: o.layout,
    GASHO_E2E_SYSTEMD: systemd,
    PATH: `${FAKE_SYSTEMD}${path.delimiter}${o.base.PATH ?? ""}`,
  };
  // The screen beside the running version (its web/), which a page reloads to after an update.
  delete env.GASHO_WEB_DIST;
  delete env.INVOCATION_ID;
  delete env.XPC_SERVICE_NAME;
  const home = env.HOME ?? "";
  const unit = path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "systemd", "user", "gasho-hub.service");
  const asService = o.options.asService !== false;
  const serviceArgs = asService ? ["--unit", unit, systemd, o.control] : ["--by-hand", path.join(home, ".local", "bin", "gasho-hub"), systemd, o.control];
  const first = o.options.trialFrom ?? o.options.version;
  const from = unpacked[first];
  if (!from || !unpacked[o.options.version]) throw new Error(`no release of ${first} or ${o.options.version} (${RUST_SERVICE_VERSIONS.join(", ")})`);
  return {
    serviceArgs,
    env,
    listening: new RegExp(`gasho-hub ${o.options.version.replaceAll(".", "\\.")} listening on `),
    install: async (e) => {
      // As install.sh runs it, from where it unpacked the release.
      await runScript(`gasho-hub ${first} install`, path.join(from, "gasho-hub"), ["install"], e);
      // Then switched to the version on trial, as an update leaves it: `service use` downloads it from the releases,
      // checks it, writes trial.json and restarts the service.
      if (o.options.trialFrom) await runScript(`gasho-hub service use ${o.options.version}`, path.join(home, ".local", "bin", "gasho-hub"), ["service", "use", o.options.version], e);
    },
  };
}
