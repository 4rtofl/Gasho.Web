// The fake gasho.4rtofl.org that the Rust gasho-hub reads the latest versions from (GASHO_DAEMON_RELEASES,
// GASHO_HUB_RELEASES: <base>/latest.json, src/latest.rs of 4rtofl/Gasho.Hub), where the TypeScript one asks npm
// (`npm view <package> version`). It answers from the fake npm's table (fakes.ts), so that a test gives the latest
// versions once, as npm answers, for either Gasho server: a version is latest.json's `version`; an npm error that says
// E404 is 404 (none published yet), any other a 503 with npm's message. The calls are recorded beside npm's
// (releases.calls.jsonl), with the path asked for as their only argument.
import fs from "node:fs/promises";
import http from "node:http";
import type net from "node:net";
import path from "node:path";
import { FAKES_DIR, matches, readTable } from "./fakes.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The package npm is asked about, for each path the Rust gasho-hub reads. */
const PACKAGE_OF: Readonly<Record<string, string>> = {
  "/daemon/latest.json": "@4rtofl/gasho-daemon",
  "/hub/latest.json": "@4rtofl/gasho-hub",
};

export class FakeReleases {
  /** GASHO_DAEMON_RELEASES and GASHO_HUB_RELEASES, for the Gasho server's environment. */
  readonly env: Record<string, string>;
  private server: http.Server;

  private constructor(server: http.Server) {
    this.server = server;
    const base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
    this.env = { GASHO_DAEMON_RELEASES: `${base}/daemon`, GASHO_HUB_RELEASES: `${base}/hub` };
  }

  /** Listens on a free port of the loopback, answering from the fake npm's table under `home`. */
  static async start(home: string): Promise<FakeReleases> {
    const server = http.createServer((req, res) => {
      void answer(home, req.url ?? "/").then(
        ({ status, body }) => res.writeHead(status, { "content-type": "application/json" }).end(body),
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

async function answer(home: string, url: string): Promise<{ status: number; body: string }> {
  const at = Date.now();
  const urlPath = new URL(url, "http://fake").pathname;
  // As the fakes record theirs (bin/run.ts); not made when the test's folder is gone.
  await fs.appendFile(path.join(home, FAKES_DIR, "releases.calls.jsonl"), `${JSON.stringify({ args: [urlPath], cwd: "", at })}\n`).catch(() => undefined);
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
