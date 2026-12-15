// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-web as install.sh installs it, for the tests of its update from the 端末 screen (HubOptions.webService), and
// beside the Go Gasho server of the tests of its updates (HubOptions.service: since gasho-hub 1.2.0, gasho-web serves
// the screen, hub-service-go.ts), in the form of scripts/check-update.sh:
//
// - its releases: one for each version of WEB_SERVICE_VERSIONS, gasho-web built from go/ of this checkout under that
//   version, beside this checkout's screen (web/), packed as scripts/pack.ts packs them (gasho-web-<machine>.tar.gz and
//   manifest.json, with the protocol of gasho-hub the screen needs), and served by the fake gasho.4rtofl.org/web/
//   (releases.ts, GASHO_WEB_RELEASES), where an update downloads them;
// - installed by the first version's `gasho-web install`, as install.sh runs it once it has unpacked the tarball, with
//   HOME and XDG_* of the test's own and its settings in the test's web.env (gasho-hub's URL, its port, the releases,
//   a short trial);
// - run as the service it sets up: `systemctl --user` and `loginctl` are fakes first on PATH (bin/fake-systemd/), which
//   reach nothing of the person's, and bin/service.ts runs the unit's ExecStart as systemd would (in the folder of the
//   Gasho server's unit, if it has one: gasho-hub starts gasho-web's).
//
// Linux only, as the Go Gasho server's service (hub-service-go.ts).
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { FAKE_SYSTEMD, runnerDir, SERVICE_BIN, SYSTEMD_ENV, systemdDir } from "./hub-service.ts";
import { GASHO_DIR, Proc, runScript } from "./process.ts";
import { runsWeb } from "./web.ts";

/** The versions the tests of gasho-web's update run, an update apart. */
export const WEB_SERVICE_VERSIONS = ["0.90.0", "0.90.1"] as const;

/** The newest of them, which gasho.4rtofl.org/web/latest.json says: what an update of the Gasho server gets ready. */
export const LATEST_WEB_VERSION = WEB_SERVICE_VERSIONS[1];

export interface WebServiceOptions {
  /** The version installed first, which the test updates from. */
  version: (typeof WEB_SERVICE_VERSIONS)[number];
}

const MACHINE = `${process.platform}-${process.arch}`;
/** Where go/ sets the version gasho-web says (go/internal/version). */
const VERSION_VAR = "github.com/4rtofl/Gasho.Web/go/internal/version.Version";
/** Generous: the machine that runs the tests may be busy. */
const START_MS = 60_000;

/** Why gasho-web cannot be run as a service for a test, if it cannot. */
export function webServiceProblem(): string | undefined {
  if (!runsWeb()) return "gasho-web を立てない（公開済みの TypeScript 版の gasho-hub が画面を配る）";
  if (process.platform !== "linux") return "gasho-web の常駐は Linux でだけ試す（macOS の launchd は偽物を用意していない）";
  return undefined;
}

let made: Promise<{ releases: string; unpacked: Record<string, string> }> | undefined;

/**
 * The releases of WEB_SERVICE_VERSIONS, made once per test runner from go/ and the screen in `webDist`:
 * <releases>/<version>/ with manifest.json and the tarball, and each unpacked, as install.sh unpacks it.
 */
export function webReleases(webDist: string): Promise<{ releases: string; unpacked: Record<string, string> }> {
  made ??= (async () => {
    const problem = webServiceProblem();
    if (problem) throw new Error(problem);
    const root = await runnerDir();
    const releases = path.join(root, "web-releases");
    // The protocol of gasho-hub the screen needs, as pack.ts writes it: the min of its build.json's hubProtocol.
    const build = JSON.parse(await fsp.readFile(path.join(webDist, "build.json"), "utf8")) as { hubProtocol?: { min?: number } };
    const hubProtocol = build.hubProtocol?.min ?? 0;
    const unpacked: Record<string, string> = {};
    for (const version of WEB_SERVICE_VERSIONS) {
      const dir = path.join(root, `web-unpacked-${version}`);
      await fsp.mkdir(dir, { recursive: true });
      await promisify(execFile)("go", ["build", "-ldflags", `-X ${VERSION_VAR}=${version}`, "-o", path.join(dir, "gasho-web"), "./cmd/gasho-web"], {
        cwd: path.join(GASHO_DIR, "go"),
        env: { ...process.env, CGO_ENABLED: "0" },
      });
      await fsp.cp(webDist, path.join(dir, "web"), { recursive: true, dereference: true });
      const out = path.join(releases, version);
      await fsp.mkdir(out, { recursive: true });
      const file = `gasho-web-${MACHINE}.tar.gz`;
      await promisify(execFile)("tar", ["-czf", path.join(out, file), "-C", dir, "gasho-web", "web"]);
      const bytes = await fsp.readFile(path.join(out, file));
      const manifest = { version, hubProtocol, platforms: { [MACHINE]: { file, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), size: bytes.length } } };
      await fsp.writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      unpacked[version] = dir;
    }
    return { releases, unpacked };
  })();
  return made;
}

/**
 * Installs gasho-web `o.version` in the test's HOME and runs it as its service on `o.port`, telling it gasho-hub is at
 * `o.hub` and its releases at `o.releases` (GASHO_WEB_RELEASES). Resolves once it listens.
 */
export async function startWebService(o: {
  root: string;
  home: string;
  port: number;
  hub: string;
  releases: string;
  webDist: string;
  base: Record<string, string>;
  options: WebServiceOptions;
}): Promise<Proc> {
  const { unpacked } = await webReleases(o.webDist);
  const from = unpacked[o.options.version];
  if (!from) throw new Error(`no release of gasho-web ${o.options.version} (${WEB_SERVICE_VERSIONS.join(", ")})`);
  const systemd = systemdDir(o.root);
  await fsp.mkdir(systemd, { recursive: true });
  const env: Record<string, string> = {
    ...o.base,
    [SYSTEMD_ENV]: systemd,
    PATH: `${FAKE_SYSTEMD}${path.delimiter}${o.base.PATH ?? ""}`,
  };
  // What the service reads: its web.env, not what the test's Gasho server was given.
  for (const k of Object.keys(env)) if (k.startsWith("GASHO_WEB_") || k === "GASHO_HUB_URL") delete env[k];
  delete env.INVOCATION_ID;
  delete env.XPC_SERVICE_NAME;
  const config = path.join(env.XDG_CONFIG_HOME ?? path.join(o.home, ".config"), "gasho");
  await fsp.mkdir(config, { recursive: true });
  // A short trial, as check-update.sh gives it: the update is confirmed a few seconds after it started.
  await fsp.writeFile(
    path.join(config, "web.env"),
    `GASHO_WEB_RELEASES=${o.releases}\nGASHO_HUB_URL=${o.hub}\nGASHO_WEB_HOST=127.0.0.1\nGASHO_WEB_PORT=${o.port}\nGASHO_WEB_PROBATION_MS=5000\n`,
  );
  const unit = path.join(env.XDG_CONFIG_HOME ?? path.join(o.home, ".config"), "systemd", "user", "gasho-web.service");
  const proc = new Proc("gasho-web (service)", SERVICE_BIN, ["--unit", unit, systemd, path.join(o.root, "web", "service.json")], env);
  try {
    // As install.sh runs it, from where it unpacked the release; it has the fake systemctl start the service.
    await runScript(`gasho-web ${o.options.version} install`, path.join(from, "gasho-web"), ["install"], { ...env, GASHO_WEB_RELEASES: o.releases });
    await proc.waitForLog(new RegExp(`gasho-web ${o.options.version.replaceAll(".", "\\.")} listening on `), START_MS);
  } catch (e) {
    await proc.stop();
    throw e;
  }
  return proc;
}

