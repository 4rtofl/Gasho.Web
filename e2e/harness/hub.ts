// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A Gasho server for one test, in a folder of its own (its database, plugins, caches, and the HOME of the fakes), on a
// free port of the loopback, with the fake gh and npm. The screen of apps/web/dist is served by gasho-web beside it, on
// another port (web.ts: with the Go gasho-hub, or GASHO_E2E_WEB=on; HubOptions.service of the Go one: gasho-web
// installed and run as its service, web-service.ts), or by the TypeScript Gasho server itself (HubOptions.service: its
// package's, built for its version, so that the screen and the Gasho server are of one build: a page of another build
// reloads). Working servers are added to it as fake daemons, or
// as real gasho-daemons that run the fake claude and gh. The Gasho server and the real gasho-daemons are the published
// packages, or the Go gasho-hub and the Rust gasho-daemon (gasho.ts), whose Gasho server reads the latest versions from a fake of its own (releases.ts). Nothing of the person's own Gasho server, gasho-daemon or Claude Code is read or written.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { FakeDaemon, type FakeDaemonOptions } from "./fake-daemon.ts";
import { type AgyTable, type ClaudeTable, FakeCommand, type FakeAnswer, npmLatestAnswer, catalogAnswer } from "./fakes.ts";
import { gashoCli, gashoVersion, runsGo } from "./gasho.ts";
import { HubService, type HubServiceOptions, hubInstallAnswer, makeLayout, SERVICE_BIN, systemdDir } from "./hub-service.ts";
import { goReleases, goService } from "./hub-service-go.ts";
import { freePort, GASHO_DIR, isolatedEnv, keepPort, onExit, Proc, runScript } from "./process.ts";
import { FakeReleases, setHubRelease } from "./releases.ts";
import { runsWeb, startWeb } from "./web.ts";
import { LATEST_WEB_VERSION, startWebService, type WebServiceOptions, webReleases } from "./web-service.ts";

/** Generous: the machine that runs the tests may be busy. */
const START_MS = 60_000;
/**
 * What the Gasho server prints when another process has its port: when it looks before it starts (portInUse), or when
 * it listens, if the port was taken in between; and what gasho-web prints ("port in use").
 */
const PORT_TAKEN = /is in use|port in use|EADDRINUSE/;

export interface HubOptions {
  /** Plugin folders (a built dist/) added with `plugin add --link` before the Gasho server starts. */
  plugins?: string[];
  /** The fake gh's answers; by default, an empty catalog of plugins. */
  gh?: FakeAnswer[];
  /**
   * The fake npm's answers; by default, the versions the tests run (gasho.ts) are the latest. The Go gasho-hub reads
   * the answers to `npm view` as latest.json (releases.ts).
   */
  npm?: FakeAnswer[];
  /** The fake claude's table, for the real gasho-daemons. */
  claude?: ClaudeTable;
  /** More settings of the Gasho server (GASHO_*). */
  env?: Record<string, string>;
  /** The screen it serves (apps/web/dist); not with `service`. */
  webDist?: string;
  /**
   * Run as `gasho-hub service install` installs it, which Gasho can update (hub-service.ts), in place of the package's
   * lib/cli.js run as it is. Each version of the TypeScript one serves its own build of the screen, as the published
   * packages do; the Go one (1.2.0 and after) serves none, and gasho-web, installed beside it as its service
   * (web-service.ts, at the latest version of its releases), serves the screen.
   */
  service?: HubServiceOptions;
  /**
   * gasho-web installed by its `gasho-web install` and run as its service, which Gasho can update (web-service.ts), in
   * place of the gasho-web run from go/; not with `service`.
   */
  webService?: WebServiceOptions;
}

/** Where there is no agy: GASHO_AGY_BIN of a gasho-daemon without DaemonOptions.antigravity. */
const NO_AGY = "/nonexistent/gasho-e2e/agy";

export interface DaemonOptions {
  name?: string;
  /**
   * Folders made in HOME and trusted in Claude Code (~/.claude.json), which gasho-daemon offers to start sessions in
   * (paths from HOME).
   */
  folders?: string[];
  /**
   * Antigravity CLI: the fake agy (bin/agy.ts, the table of GashoHub.agy) as GASHO_AGY_BIN. Without it, a path where
   * there is nothing: gasho-daemon finds no agy, and the tests never run the agy of the machine they run on.
   */
  antigravity?: boolean;
  /** More settings of gasho-daemon (GASHO_*). */
  env?: Record<string, string>;
}

/** The registration cookie of a browser, as Playwright's BrowserContext.addCookies takes it. */
export interface BrowserCookie {
  name: string;
  value: string;
  url: string;
  httpOnly: boolean;
  sameSite: "Strict";
}

/**
 * Closes the terminals a gasho-daemon started, which outlive it: asks each one's host (<stateDir>/terminals/<name>.sock)
 * to close it, as gasho-daemon does (one line of JSON, {"op":"kill"}): its program gets SIGHUP (then SIGKILL), and the
 * host ends. One that does not answer is left to the test runner's end (RealDaemon's pkill).
 */
async function closeTerminals(stateDir: string): Promise<void> {
  const dir = path.join(stateDir, "terminals");
  const sockets = (await fsp.readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".sock"));
  await Promise.all(
    sockets.map(
      (file) =>
        new Promise<void>((resolve) => {
          const c = net.connect(path.join(dir, file));
          const done = () => {
            clearTimeout(timer);
            c.destroy();
            resolve();
          };
          const timer = setTimeout(done, 5000);
          c.on("connect", () => c.write(`${JSON.stringify({ op: "kill" })}\n`));
          c.on("data", done);
          c.on("error", done);
          c.on("close", done);
        }),
    ),
  );
}

/** A gasho-daemon (gasho.ts), registered with the Gasho server, running the fake claude and gh. */
export class RealDaemon {
  readonly name: string;
  readonly machineId: string;
  /** Its registration's folder, where its terminals' sockets are (<stateDir>/terminals/<name>.sock). */
  readonly stateDir: string;
  readonly proc: Proc;
  private env: Record<string, string>;
  private forget: () => void;

  constructor(name: string, machineId: string, stateDir: string, proc: Proc, env: Record<string, string>) {
    this.env = env;
    this.name = name;
    this.machineId = machineId;
    this.stateDir = stateDir;
    this.proc = proc;
    // The terminals are no children of the test runner's: found by the folder in their command line.
    this.forget = onExit(() => spawnSync("pkill", ["-f", `${stateDir}/terminals/`]));
  }

  log(): string {
    return this.proc.log();
  }

  /** `gasho-daemon session …` against this daemon's control socket. */
  session(...args: string[]): Promise<string> {
    return runScript("gasho-daemon session", gashoCli("daemon"), ["session", ...args], this.env);
  }

  /** Stops gasho-daemon, and closes the terminals it started, which outlive it. */
  async stop(): Promise<void> {
    await this.proc.stop();
    await closeTerminals(this.stateDir);
    this.forget();
  }
}

export class GashoHub {
  /** The Gasho server (gasho-hub): its API, WebSocket and registration. */
  readonly url: string;
  readonly port: number;
  /** Where the screen is opened: gasho-web's URL when it runs beside the Gasho server (web.ts), else the Gasho server's. */
  readonly screenUrl: string;
  /** gasho-web, when it serves the screen (web.ts). */
  readonly web: Proc | undefined;
  /** The test's folder: hub/ (the Gasho server), home/ (HOME), d<n>/ (each real gasho-daemon). */
  readonly root: string;
  readonly home: string;
  readonly gh: FakeCommand;
  readonly npm: FakeCommand;
  readonly claude: FakeCommand<ClaudeTable>;
  /** The fake agy, which a gasho-daemon started with DaemonOptions.antigravity runs. */
  readonly agy: FakeCommand<AgyTable>;
  /** The Gasho server's process (another one once startServer has started it again). */
  proc: Proc;
  readonly fakeDaemons: FakeDaemon[] = [];
  readonly daemons: RealDaemon[] = [];
  /** HubOptions.service: what the Gasho server runs under. */
  readonly service: HubService | undefined;
  /** Where the Go gasho-hub reads the latest versions (releases.ts). */
  private releases: FakeReleases | undefined;
  private env: Record<string, string>;
  private forget: () => void;
  /** The Gasho server's processes before startServer, for logs(). */
  private earlier: Proc[] = [];
  /** Lets freePort give the port again, which stopServer kept (HubOptions.service: kept from the start to stop). */
  private releasePort: (() => void) | undefined;
  /** The first browser registered, which asks for the codes after it. */
  private cookie: BrowserCookie | undefined;

  constructor(o: {
    root: string;
    port: number;
    env: Record<string, string>;
    proc: Proc;
    fakes: [FakeCommand, FakeCommand, FakeCommand<ClaudeTable>];
    forget: () => void;
    service?: HubService;
    releasePort?: () => void;
    releases?: FakeReleases;
    web?: { proc: Proc; port: number };
  }) {
    this.root = o.root;
    this.web = o.web?.proc;
    this.releases = o.releases;
    this.service = o.service;
    this.releasePort = o.releasePort;
    this.forget = o.forget;
    this.home = path.join(o.root, "home");
    this.port = o.port;
    this.url = `http://127.0.0.1:${o.port}`;
    this.screenUrl = o.web ? `http://127.0.0.1:${o.web.port}` : this.url;
    this.env = o.env;
    this.proc = o.proc;
    [this.gh, this.npm, this.claude] = o.fakes;
    this.agy = new FakeCommand<AgyTable>("agy", this.home);
  }

  /**
   * A registration code: from `gasho-hub pair`, or, once a browser is registered, from POST /api/pairing-codes as that
   * browser (quicker than starting Node.js again).
   */
  async pairingCode(): Promise<string> {
    if (this.cookie) {
      const res = await fetch(`${this.url}/api/pairing-codes`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${this.cookie.name}=${this.cookie.value}` },
        body: "{}",
      });
      if (res.status === 201) return ((await res.json()) as { code: string }).code;
    }
    const out = await runScript("gasho-hub pair", gashoCli("hub"), ["pair"], this.env);
    const code = /registration code: (\S+)/.exec(out)?.[1];
    if (!code) throw new Error(`gasho-hub pair printed no code:\n${out}`);
    return code;
  }

  /** Registers a browser with a code, and gives the cookie that the Gasho server set for it. */
  async browserCookie(name = "e2e-browser"): Promise<BrowserCookie> {
    const res = await this.pair("browser", name);
    const value = /gasho_device=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
    if (!value) throw new Error("the Gasho server set no registration cookie");
    const cookie: BrowserCookie = { name: "gasho_device", value, url: this.url, httpOnly: true, sameSite: "Strict" };
    this.cookie ??= cookie;
    return cookie;
  }

  /** Registers a working server and connects a fake gasho-daemon as it. */
  async fakeDaemon(o: FakeDaemonOptions = {}): Promise<FakeDaemon> {
    const name = o.name ?? `e2e-machine-${this.fakeDaemons.length + 1}`;
    const res = await this.pair("machine", name);
    const { deviceId, token } = (await res.json()) as { deviceId: string; token: string };
    const d = new FakeDaemon({ ...o, name, url: this.url, machineId: deviceId, token, defaultVersion: gashoVersion("daemon"), fakeDaemons: this.fakeDaemons });
    this.fakeDaemons.push(d);
    await d.connect();
    return d;
  }

  /**
   * Registers a working server and runs gasho-daemon (gasho.ts) as it, with the fake claude and gh (the tables of
   * this.claude and this.gh), until it has connected to the Gasho server.
   */
  async startDaemon(o: DaemonOptions = {}): Promise<RealDaemon> {
    for (const f of o.folders ?? []) await this.trustFolder(path.join(this.home, f));
    // Watched by gasho-daemon, which Claude Code would have made.
    await fsp.mkdir(path.join(this.home, ".claude", "sessions"), { recursive: true });
    const n = this.daemons.length + 1;
    const name = o.name ?? `e2e-daemon-${n}`;
    // Short: a terminal's socket is <stateDir>/terminals/<name>.sock, and a socket's path may not exceed 104 bytes.
    const stateDir = path.join(this.root, `d${n}`);
    const env = isolatedEnv(this.home, {
      GASHO_DAEMON_CONFIG: path.join(stateDir, "daemon.json"),
      GASHO_HOOK_PORT: String(await freePort()),
      GASHO_CLAUDE_BIN: this.claude.bin,
      GASHO_GH_BIN: this.gh.bin,
      GASHO_CLAUDE_DIR: path.join(this.home, ".claude"),
      GASHO_POLL_MS: "1000",
      // Its own: gasho-daemon removes the attachments of sessions that it does not keep.
      XDG_DATA_HOME: path.join(stateDir, "data"),
      XDG_CACHE_HOME: path.join(stateDir, "cache"),
      GASHO_AGY_BIN: o.antigravity ? this.agy.bin : NO_AGY,
      ...o.env,
    });
    await runScript("gasho-daemon register", gashoCli("daemon"), ["register", "--server", this.url, "--code", await this.pairingCode(), "--name", name], env);
    const creds = JSON.parse(await fsp.readFile(path.join(stateDir, "daemon.json"), "utf8")) as { machineId: string };
    const proc = new Proc(`gasho-daemon ${name}`, gashoCli("daemon"), ["run"], env);
    const d = new RealDaemon(name, creds.machineId, stateDir, proc, env);
    this.daemons.push(d);
    await proc.waitForLog(/hub: connected to/, START_MS);
    return d;
  }

  /** Makes the folder and records it in ~/.claude.json as one Claude Code trusts, where gasho-daemon reads it. */
  async trustFolder(dir: string): Promise<void> {
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(this.home, ".claude.json");
    const data = JSON.parse(await fsp.readFile(file, "utf8").catch(() => "{}")) as { projects?: Record<string, unknown> };
    data.projects = { ...data.projects, [dir]: { hasTrustDialogAccepted: true } };
    await fsp.writeFile(file, JSON.stringify(data, null, 2));
  }

  /**
   * How the Gasho server's update to `version` (HubOptions.service) gets it: published, missing, or slow to download.
   * The TypeScript one installs it with npm (the fake npm's answer to its npm install, beside the latest versions); the
   * Go one downloads its release from the fake gasho.4rtofl.org/hub/ (releases.ts).
   */
  async offerHubUpdate(version: string, o: { missing?: boolean; delayMs?: number } = {}): Promise<void> {
    if (runsGo("hub")) {
      await setHubRelease(this.home, version, o);
      return;
    }
    const latest = ((await this.npm.table()).answers ?? []).filter((a) => a.args[0] === "view");
    const install = await hubInstallAnswer(version);
    const answer = o.missing
      ? { args: install.args, exitCode: 1, stderr: "npm error code E404\nnpm error 404 Not Found - GET https://npm.pkg.github.com/@4rtofl%2fgasho-hub" }
      : { ...install, ...(o.delayMs ? { delayMs: o.delayMs } : {}) };
    await this.npm.set({ answers: [...latest, answer] });
  }

  /** Stops the Gasho server, as one that ended; its folder and its port are kept for startServer. */
  async stopServer(): Promise<void> {
    this.releasePort ??= keepPort(this.port);
    await this.proc.stop();
  }

  /** Starts the Gasho server again after stopServer, on the same port, with the same database and plugins. */
  async startServer(): Promise<void> {
    if (this.proc.alive) throw new Error("the Gasho server is running");
    for (let attempt = 1; ; attempt++) {
      this.earlier.push(this.proc);
      this.proc = new Proc("gasho-hub", gashoCli("hub"), ["start"], this.env);
      try {
        await this.proc.waitForLog(/listening on /, START_MS);
        break;
      } catch (e) {
        await this.proc.stop();
        // freePort of another worker had the port for a moment, before it found the port kept.
        if (attempt < 3 && PORT_TAKEN.test(this.proc.log())) continue;
        throw e;
      }
    }
    this.releasePort?.();
    this.releasePort = undefined;
  }

  /** What the Gasho server and the real gasho-daemons printed, for a test that failed. */
  logs(): string {
    return [...this.earlier, this.proc, ...(this.web ? [this.web] : []), ...this.daemons.map((d) => d.proc)].map((p) => `===== ${p.name}\n${p.log()}`).join("\n\n");
  }

  async stop(): Promise<void> {
    await Promise.all(this.fakeDaemons.map((d) => d.disconnect()));
    await Promise.all(this.daemons.map((d) => d.stop()));
    await this.proc.stop();
    await this.web?.stop();
    await this.releases?.stop();
    this.releasePort?.();
    await fsp.rm(this.root, { recursive: true, force: true, maxRetries: 5 });
    this.forget();
  }

  private async pair(kind: "browser" | "machine", name: string): Promise<Response> {
    const code = await this.pairingCode();
    const res = await fetch(`${this.url}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, kind, name }) });
    if (res.status !== 201) throw new Error(`registering ${name} failed: ${res.status} ${await res.text()}`);
    return res;
  }
}

export async function startHub(o: HubOptions = {}): Promise<GashoHub> {
  const webDist = o.webDist ?? path.join(GASHO_DIR, "apps/web/dist");
  if (!fs.existsSync(path.join(webDist, "index.html"))) throw new Error(`${webDist}/index.html がありません。先に npm run web:build を流してください。`);
  // Under /tmp, not the longer os.tmpdir() of macOS: the sockets of a real gasho-daemon's terminals are in it.
  const root = await fsp.realpath(await fsp.mkdtemp("/tmp/ge2e-"));
  const forget = onExit(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const gh = new FakeCommand("gh", home);
  const npm = new FakeCommand("npm", home);
  const claude = new FakeCommand<ClaudeTable>("claude", home);
  await gh.set({ answers: o.gh ?? [catalogAnswer({ plugins: [] })] });
  await npm.set({
    answers: o.npm ?? [npmLatestAnswer("@4rtofl/gasho-daemon", gashoVersion("daemon")), npmLatestAnswer("@4rtofl/gasho-hub", gashoVersion("hub"))],
  });
  await claude.set(o.claude ?? {});
  // The Go Gasho server's update gets gasho-web's latest release ready (hub-service-go.ts).
  const goHubService = runsGo("hub") && !!o.service;
  const releases = runsGo("hub")
    ? await FakeReleases.start(home, o.service && (await goReleases()).releases, o.webService || goHubService ? (await webReleases(webDist)).releases : undefined)
    : undefined;
  const base = isolatedEnv(home, {
    GASHO_HUB_ENV: "off",
    GASHO_HUB_HOST: "127.0.0.1",
    GASHO_DB: path.join(root, "hub", "hub.db"),
    GASHO_PLUGINS_DIR: path.join(root, "hub", "plugins"),
    GASHO_PLUGIN_CACHE: path.join(root, "hub", "plugin-cache"),
    GASHO_WEB_DIST: webDist,
    GASHO_GH_BIN: gh.bin,
    GASHO_NPM_BIN: npm.bin,
    ...releases?.env,
    ...o.env,
  });
  await fsp.mkdir(path.join(root, "hub"), { recursive: true });
  for (const dir of o.plugins ?? []) await runScript("gasho-hub plugin add", gashoCli("hub"), ["plugin", "add", "--link", path.resolve(dir)], base);
  const service = o.service && (await serviceOf(root, o.service, base, forget));
  // gasho-web beside it, but not for the tests of the TypeScript Gasho server's updates, whose versions serve their own
  // screens. The Go one's (1.2.0 and after) serve none: gasho-web installed as its service does, as install.sh has it.
  const withWeb = goHubService || (runsWeb() && !service);
  const webService = o.webService ?? (goHubService ? { version: LATEST_WEB_VERSION } : undefined);
  for (let attempt = 1; ; attempt++) {
    const port = await freePort();
    // Started again by the service after an update or a crash, while nothing listens on the port.
    const releasePort = service ? keepPort(port) : undefined;
    // gasho-hub lets the page of gasho-web's port use it (GASHO_WEB_PORT).
    const webPort = withWeb ? await freePort() : undefined;
    const env = { ...(service?.env ?? base), GASHO_HUB_PORT: String(port), ...(webPort ? { GASHO_WEB_PORT: String(webPort) } : {}) };
    let web: { proc: Proc; port: number } | undefined;
    const proc = service ? new Proc("gasho-hub (service)", SERVICE_BIN, service.args, env) : new Proc("gasho-hub", gashoCli("hub"), ["start"], env);
    const hubUrl = `http://127.0.0.1:${port}`;
    const startWebServer = async () => {
      if (!webPort) return undefined;
      const webProc = webService
        ? await startWebService({ root, home, port: webPort, hub: hubUrl, releases: releases?.env.GASHO_WEB_RELEASES ?? "", webDist, base, options: webService })
        : await startWeb({ port: webPort, hub: hubUrl, webDist, home });
      return { proc: webProc, port: webPort };
    };
    try {
      // gasho-web first, beside the Go one, as install.sh installs it: the version on trial of an update has it serve
      // the screen before it is confirmed, the one `service use` switches to too.
      if (goHubService) web = await startWebServer();
      // The Go one is installed now, by its `gasho-hub install`, which has the service start it.
      await service?.install?.(env);
      await proc.waitForLog(service?.listening ?? /listening on /, START_MS);
      const hubService = service && new HubService({ root: service.layout, control: service.control, proc });
      web ??= await startWebServer();
      return new GashoHub({ root, port, env, proc, fakes: [gh, npm, claude], forget: service?.forget ?? forget, service: hubService, releasePort, releases, web });
    } catch (e) {
      await proc.stop();
      await web?.proc.stop();
      releasePort?.();
      // Another process took the port (gasho-hub's, or gasho-web's) after freePort let it go.
      // (The Go one, and gasho-web of webService, are installed in the test's HOME already: not again.)
      if (attempt < 3 && (PORT_TAKEN.test(proc.log()) || PORT_TAKEN.test(String(e))) && !service?.install && !webService) continue;
      await releases?.stop();
      await fsp.rm(root, { recursive: true, force: true });
      (service?.forget ?? forget)();
      throw e;
    }
  }
}

/**
 * The layout of HubOptions.service in the test's folder, and the environment the service manager gives the launcher
 * (none of the shell's: XPC_SERVICE_NAME is set in a terminal of macOS too).
 */
async function serviceOf(root: string, o: HubServiceOptions, base: Record<string, string>, forgetRoot: () => void) {
  const layout = path.join(root, "hub", "service");
  const control = path.join(root, "hub", "service.json");
  await fsp.mkdir(layout, { recursive: true });
  if (runsGo("hub")) {
    const systemd = systemdDir(root);
    await fsp.mkdir(systemd, { recursive: true });
    const built = await goService({ layout, systemd, control, base, options: o });
    // A Gasho server left running when the test runner ended before the test did: found by its layout's path.
    const forgetProcs = onExit(() => spawnSync("pkill", ["-f", layout]));
    const forget = () => {
      forgetProcs();
      forgetRoot();
    };
    return { layout, control, env: built.env, args: built.serviceArgs, install: built.install, listening: built.listening, forget };
  }
  const launcher = await makeLayout(layout, o);
  const env: Record<string, string> = { ...base, GASHO_HUB_HOME: layout };
  // The screen beside the running version (its web/), which a page reloads to after an update.
  delete env.GASHO_WEB_DIST;
  delete env.XPC_SERVICE_NAME;
  delete env.INVOCATION_ID;
  if (o.asService !== false) Object.assign(env, { XPC_SERVICE_NAME: "local.gasho.hub", INVOCATION_ID: "gasho-e2e" });
  // A Gasho server left running when the test runner ended before the test did: found by its launcher's path.
  const forgetProcs = onExit(() => spawnSync("pkill", ["-f", launcher]));
  const forget = () => {
    forgetProcs();
    forgetRoot();
  };
  return { layout, control, env, args: [launcher, control], install: undefined, listening: undefined, forget };
}
