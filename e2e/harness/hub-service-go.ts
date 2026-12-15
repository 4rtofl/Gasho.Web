// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Go Gasho server (GASHO_E2E_HUB_BIN) as `gasho-hub install` installs it, for the tests of its updates
// (HubOptions.service), in the form of 4rtofl/Gasho.Hub's docs/install.md and scripts/check-update.sh since gasho-hub
// 1.2.0, which serves no screen (4rtofl/Gasho.Epic#4: gasho-web serves it, and gasho-hub answers a browser with a page
// that links to gasho-web):
//
// - its releases: one for each version of GO_SERVICE_VERSIONS, from the programs built under those versions in
//   GASHO_E2E_HUB_VERSIONS (<folder>/<version>/gasho-hub), packed as its release packs them (gasho-hub alone in
//   gasho-hub-<machine>.tar.gz, with manifest.json saying gashoWeb), and served by the fake gasho.4rtofl.org/hub/
//   (releases.ts, GASHO_HUB_RELEASES), where an update downloads them;
// - installed by the first version's `gasho-hub install`, as install.sh runs it once it has unpacked the tarball, in a
//   layout of the test's folder (GASHO_HUB_HOME), with HOME and XDG_* of the test's own;
// - the screen served by gasho-web, installed before it as install.sh installs it after gasho-hub, and run as its
//   service (web-service.ts): an update of gasho-hub gets gasho-web's latest release ready (the fake
//   gasho.4rtofl.org/web/) and the version on trial has it take the screen over (`gasho-web install`, the URL it tells
//   of reaching this Gasho server) before it is confirmed;
// - run as the services they set up: `systemctl --user` and `loginctl` are fakes first on PATH (bin/fake-systemd/),
//   which reach nothing of the person's, and bin/service.ts runs each unit's ExecStart as systemd would, when the fake
//   systemctl is told to start or restart it.
//
// Linux only: on macOS, gasho-hub sets up a launchd agent (launchctl), which is not faked.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { HubServiceOptions } from "./hub-service.ts";
import { FAKE_SYSTEMD, runnerDir, SYSTEMD_ENV } from "./hub-service.ts";
import { runScript } from "./process.ts";

/** A folder of the Go gasho-hub built under other versions: <folder>/<version>/gasho-hub. */
export const HUB_VERSIONS_ENV = "GASHO_E2E_HUB_VERSIONS";

/** The versions the tests of the updates run, an update apart (the TypeScript ones are 0.90.0 and 0.90.1). */
export const GO_SERVICE_VERSIONS = ["1.90.0", "1.90.1"] as const;

/** This machine as a release names its tarball (as gasho-hub's install.Machine() does). */
const MACHINE = `${process.platform}-${process.arch}`;

function versionsDir(): string | undefined {
  const dir = process.env[HUB_VERSIONS_ENV];
  return dir ? path.resolve(dir) : undefined;
}

function programOf(version: string): string {
  return path.join(versionsDir() ?? "", version, "gasho-hub");
}

/** Why the Go Gasho server cannot be run as a service for a test, if it cannot. */
export function goServiceProblem(): string | undefined {
  if (process.platform !== "linux") return "Go 版の gasho-hub の常駐は Linux でだけ試す（macOS の launchd は偽物を用意していない）";
  if (!versionsDir()) return `${HUB_VERSIONS_ENV} が無いので、更新を試す Go 版の gasho-hub（${GO_SERVICE_VERSIONS.join("・")}）が無い`;
  const missing = GO_SERVICE_VERSIONS.filter((v) => !fs.existsSync(programOf(v)));
  return missing.length ? `${HUB_VERSIONS_ENV} に ${missing.map((v) => `${v}/gasho-hub`).join("・")} が無い` : undefined;
}

let made: Promise<{ releases: string; unpacked: Record<string, string> }> | undefined;

/**
 * The releases of GO_SERVICE_VERSIONS, made once per test runner: <releases>/<version>/ with manifest.json and the
 * tarball, as gasho.4rtofl.org/hub/<version>/ serves them since 1.2.0 (gasho-hub alone, gashoWeb), and each unpacked,
 * as install.sh unpacks it.
 */
export function goReleases(): Promise<{ releases: string; unpacked: Record<string, string> }> {
  made ??= (async () => {
    const problem = goServiceProblem();
    if (problem) throw new Error(problem);
    const root = await runnerDir();
    const releases = path.join(root, "hub-releases");
    const unpacked: Record<string, string> = {};
    await Promise.all(
      GO_SERVICE_VERSIONS.map(async (version) => {
        const dir = path.join(root, `hub-unpacked-${version}`);
        await fsp.mkdir(dir, { recursive: true });
        await fsp.copyFile(programOf(version), path.join(dir, "gasho-hub"));
        await fsp.chmod(path.join(dir, "gasho-hub"), 0o755);
        const out = path.join(releases, version);
        await fsp.mkdir(out, { recursive: true });
        const file = `gasho-hub-${MACHINE}.tar.gz`;
        await promisify(execFile)("tar", ["-czf", path.join(out, file), "-C", dir, "gasho-hub"]);
        const bytes = await fsp.readFile(path.join(out, file));
        const manifest = { version, gashoWeb: true, platforms: { [MACHINE]: { file, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), size: bytes.length } } };
        await fsp.writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
        unpacked[version] = dir;
      }),
    );
    return { releases, unpacked };
  })();
  return made;
}

/** The service of the Go Gasho server in the test's folder: how bin/service.ts runs it, and how it is installed. */
export interface GoService {
  /** bin/service.ts's arguments. */
  serviceArgs: string[];
  /** The service's environment: the test's, with the layout, the fake systemctl, and none of a service's marks. */
  env: Record<string, string>;
  /** Installs it once bin/service.ts runs (which starts it when `gasho-hub install` has the fake systemctl start it). */
  install: (env: Record<string, string>) => Promise<void>;
  /** What the Gasho server prints once the version the test runs listens. */
  listening: RegExp;
}

export async function goService(o: {
  layout: string;
  systemd: string;
  control: string;
  base: Record<string, string>;
  options: HubServiceOptions;
}): Promise<GoService> {
  const { unpacked } = await goReleases();
  const systemd = o.systemd;
  const env: Record<string, string> = {
    ...o.base,
    GASHO_HUB_HOME: o.layout,
    [SYSTEMD_ENV]: systemd,
    PATH: `${FAKE_SYSTEMD}${path.delimiter}${o.base.PATH ?? ""}`,
  };
  // It serves no screen: gasho-web does.
  delete env.GASHO_WEB_DIST;
  delete env.INVOCATION_ID;
  delete env.XPC_SERVICE_NAME;
  const home = env.HOME ?? "";
  const unit = path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "systemd", "user", "gasho-hub.service");
  const asService = o.options.asService !== false;
  const serviceArgs = asService ? ["--unit", unit, systemd, o.control] : ["--by-hand", path.join(home, ".local", "bin", "gasho-hub"), systemd, o.control];
  const first = o.options.trialFrom ?? o.options.version;
  const from = unpacked[first];
  if (!from || !unpacked[o.options.version]) throw new Error(`no release of ${first} or ${o.options.version} (${GO_SERVICE_VERSIONS.join(", ")})`);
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
