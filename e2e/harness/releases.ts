// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The fake gasho.4rtofl.org that the Go gasho-hub reads the latest versions from (GASHO_DAEMON_RELEASES,
// GASHO_HUB_RELEASES: <base>/latest.json, src/latest.rs of 4rtofl/Gasho.Hub), where the TypeScript one asks npm
// (`npm view <package> version`). It answers from the fake npm's table (fakes.ts), so that a test gives the latest
// versions once, as npm answers, for either Gasho server: a version is latest.json's `version`; an npm error that says
// E404 is 404 (none published yet), any other a 503 with npm's message. The calls are recorded beside npm's
// (releases.calls.jsonl), with the path asked for as their only argument.
//
// With the releases of the Go Gasho server (hub-service-go.ts), it serves them too, as gasho.4rtofl.org/hub/ does:
// /hub/<version>/manifest.json and /hub/<version>/<tarball>, which an update downloads. A test makes one missing or
// slow (setHubRelease), in releases.json beside the fakes' tables, read at each request.
//
// With the releases of gasho-web (web-service.ts), it serves them as gasho.4rtofl.org/web/ does (GASHO_WEB_RELEASES):
// /web/<version>/manifest.json, /web/<version>/<tarball>, and /web/latest.json, the manifest of the newest of them.
import fs from "node:fs/promises";
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import type net from "node:net";
import path from "node:path";
import { FAKES_DIR, matches, readTable } from "./fakes.ts";

/** How the fake serves a release of the Go Gasho server: as it is, missing (404), or after a while. */
export interface HubReleaseAnswer {
  missing?: boolean;
  /** How long its tarball takes to start (ms). */
  delayMs?: number;
}

const CONTROL = "releases.json";

export async function setHubRelease(home: string, version: string, answer: HubReleaseAnswer): Promise<void> {
  const file = path.join(home, FAKES_DIR, CONTROL);
  const all = JSON.parse(await fs.readFile(file, "utf8").catch(() => "{}")) as Record<string, HubReleaseAnswer>;
  all[version] = answer;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(all));
  await fs.rename(`${file}.tmp`, file);
}

async function hubReleaseAnswer(home: string, version: string): Promise<HubReleaseAnswer> {
  const all = JSON.parse(await fs.readFile(path.join(home, FAKES_DIR, CONTROL), "utf8").catch(() => "{}")) as Record<string, HubReleaseAnswer>;
  return all[version] ?? {};
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The package npm is asked about, for each path the Go gasho-hub reads. */
const PACKAGE_OF: Readonly<Record<string, string>> = {
  "/daemon/latest.json": "@4rtofl/gasho-daemon",
  "/hub/latest.json": "@4rtofl/gasho-hub",
};

export class FakeReleases {
  /** GASHO_DAEMON_RELEASES and GASHO_HUB_RELEASES, for the Gasho server's environment, and GASHO_WEB_RELEASES. */
  readonly env: Record<string, string>;
  private server: http.Server;

  private constructor(server: http.Server) {
    this.server = server;
    const base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
    this.env = { GASHO_DAEMON_RELEASES: `${base}/daemon`, GASHO_HUB_RELEASES: `${base}/hub`, GASHO_WEB_RELEASES: `${base}/web` };
  }

  /**
   * Listens on a free port of the loopback, answering from the fake npm's table under `home`, and with the releases of
   * the Go Gasho server in `hubReleases` and of gasho-web in `webReleases` (<version>/manifest.json and the tarball), if
   * given.
   */
  static async start(home: string, hubReleases?: string, webReleases?: string): Promise<FakeReleases> {
    const server = http.createServer((req, res) => {
      void answer(home, req.url ?? "/", hubReleases, webReleases).then(
        (a) => {
          if ("file" in a) {
            res.writeHead(200, { "content-type": "application/octet-stream", "content-length": statSync(a.file).size });
            createReadStream(a.file).pipe(res);
          } else {
            res.writeHead(a.status, { "content-type": "application/json" }).end(a.body);
          }
        },
        (e: unknown) => res.writeHead(500).end(String(e)),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    return new FakeReleases(server);
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

const RELEASE_PATH = /^\/hub\/(\d{1,9}\.\d{1,9}\.\d{1,9})\/([A-Za-z0-9][A-Za-z0-9._-]*)$/;
const WEB_RELEASE_PATH = /^\/web\/(\d{1,9}\.\d{1,9}\.\d{1,9})\/([A-Za-z0-9][A-Za-z0-9._-]*)$/;
const NOT_FOUND = { status: 404, body: JSON.stringify({ error: "not found" }) };

/** gasho-web's releases: a file of one, or latest.json (the newest one's manifest.json). */
async function webAnswer(dir: string, urlPath: string): Promise<{ status: number; body: string } | { file: string } | undefined> {
  if (urlPath === "/web/latest.json") {
    const versions = (await fs.readdir(dir).catch(() => [] as string[])).filter((v) => /^\d+\.\d+\.\d+$/.test(v));
    const newest = versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
    return newest ? { file: path.join(dir, newest, "manifest.json") } : NOT_FOUND;
  }
  const release = WEB_RELEASE_PATH.exec(urlPath);
  if (!release) return undefined;
  const file = path.join(dir, release[1] ?? "", release[2] ?? "");
  return existsSync(file) ? { file } : NOT_FOUND;
}

async function answer(home: string, url: string, hubReleases: string | undefined, webReleases: string | undefined): Promise<{ status: number; body: string } | { file: string }> {
  const at = Date.now();
  const urlPath = new URL(url, "http://fake").pathname;
  // As the fakes record theirs (bin/run.ts); not made when the test's folder is gone.
  await fs.appendFile(path.join(home, FAKES_DIR, "releases.calls.jsonl"), `${JSON.stringify({ args: [urlPath], cwd: "", at })}\n`).catch(() => undefined);
  const web = webReleases ? await webAnswer(webReleases, urlPath) : undefined;
  if (web) return web;
  const release = RELEASE_PATH.exec(urlPath);
  if (release && hubReleases) {
    const [, version = "", name = ""] = release;
    const file = path.join(hubReleases, version, name);
    const how = await hubReleaseAnswer(home, version);
    if (how.missing || !existsSync(file)) return { status: 404, body: JSON.stringify({ error: "not found" }) };
    if (how.delayMs && name.endsWith(".tar.gz")) await sleep(how.delayMs);
    return { file };
  }
  const pkg = PACKAGE_OF[urlPath];
  if (!pkg) return { status: 404, body: JSON.stringify({ error: "not found" }) };
  const table = await readTable(home, "npm");
  const found = table.answers?.find((a) => matches(a.args, ["view", pkg, "version"]));
  if (!found) return { status: 503, body: `fake npm: no answer for: view ${pkg} version` };
  if (found.delayMs) await sleep(found.delayMs);
  if ((found.exitCode ?? 0) !== 0) {
    const message = found.stderr ?? "";
    return /\bE404\b/.test(message) ? { status: 404, body: JSON.stringify({ error: "not found" }) } : { status: 503, body: message };
  }
  const version = JSON.parse(found.stdout ?? '""') as string;
  return { status: 200, body: JSON.stringify({ version, platforms: {} }) };
}
