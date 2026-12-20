// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What runs a plugin's daemon part when Node.js runs its daemon.js itself (`node daemon.js`, docs/plugins.md):
// gasho-plugin build puts it into daemon.js. It does what gasho-daemon's plugin-host does for a daemon.js it imports
// (plugin-host.ts of gasho-daemon), over a Unix socket at fd 3 instead of Node.js's IPC: gasho-daemon tells
// it the plugin and its settings ("init") and sends it the calls of the plugin's web part ("call"), one message per
// line of JSON (ToHost, FromHost of @gasho/protocol). It runs `start`, answers each call with what the method returned,
// and runs `stop` before it ends, also when the socket closes (gasho-daemon is gone). What the plugin asks gh for
// (ctx.github) goes to gasho-daemon ("github"), and so do its events for the plugin's web parts (ctx.emit, "event"), and
// the agents it runs for a session (ctx.session.run, "run"): gasho-daemon starts them with the session's account and
// connection, and passes on what they write ("run.output") and their end ("run.exit").
// Imported, daemon.js only exports the plugin, so that gasho-daemon's plugin-host runs it as it always has.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { pathToFileURL } from "node:url";
import type { FromHost, GitHubAnswer, GitHubAsk, SessionWire, ToHost } from "@gasho/protocol";
import type {
  DaemonContext,
  DaemonPluginDefinition,
  DaemonSession,
  DaemonStartContext,
  ExecOptions,
  ExecResult,
  SessionProcess,
  SessionRunOptions,
  SessionStopContext,
} from "./daemon.ts";
import { exec } from "./exec.ts";

let given: unknown;
let socket: net.Socket | undefined;
let plugin = "?";
let machine = { id: "", name: "" };
/**
 * One object for the life of the process, its contents replaced when the settings change: what `start` got reads them
 * as they are now, without waiting for a call.
 */
const settings: Record<string, unknown> = {};
let folders: string[] = [];
let dataDir = "";
let def: DaemonPluginDefinition | undefined;
const aborts = new Map<number, AbortController>();
const asked = new Map<number, (a: GitHubAnswer) => void>();
let nextAsk = 1;
/** The agents of ctx.session.run that run, by their id: what gasho-daemon tells of them goes there. */
const runs = new Map<number, { stdout: PassThrough; stderr: PassThrough; end: (code: number | null, error?: string) => void }>();
let nextRun = 1;
let ending = false;
/** How long `stop` may take before this process ends anyway (as long as gasho-daemon waits). */
const STOP_MS = 5000;

function send(m: FromHost): void {
  // Once gasho-daemon is gone, writing fails (as an "error" event) in the middle of `stop`.
  if (socket?.writable) socket.write(`${JSON.stringify(m)}\n`);
}

/** An error the person is shown as it is (what the plugin's PluginError is, made here). */
function userError(message: string): Error {
  return Object.assign(new Error(message), { gashoPluginError: true });
}

const log = (...args: unknown[]) => console.log(...args);

function takeSettings(next: Record<string, unknown>): void {
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, next);
}

/** A topic of an event, at most (characters). */
const MAX_TOPIC = 100;
/** The data of an event, at most (as JSON, in bytes). */
const MAX_EVENT_BYTES = 256 * 1024;
/**
 * The result of a call, at most (as JSON, in bytes). It goes to the Gasho server in one WebSocket message, which may be
 * 16 MB at most (maxPayload): one over it closes the connection of the working server, and every session's with it.
 */
const MAX_RESULT_BYTES = 15 * 1024 * 1024;

/** ctx.emit: checks the event (a PluginError when it is not right) and hands it to gasho-daemon. */
function emit(topic: unknown, data: unknown, options?: { retain?: boolean }): void {
  if (typeof topic !== "string" || topic.length === 0 || topic.length > MAX_TOPIC || /[\u0000-\u001f]/.test(topic)) {
    throw userError(`イベントの topic は、${MAX_TOPIC}文字までの文字列にしてください。`);
  }
  let json: string | undefined;
  try {
    json = JSON.stringify(data);
  } catch {
    throw userError("イベントのデータを JSON にできません。");
  }
  if (json !== undefined && Buffer.byteLength(json) > MAX_EVENT_BYTES) throw userError(`イベントのデータが大きすぎます（${MAX_EVENT_BYTES / 1024}KB まで）。`);
  send({ t: "event", topic, data: json === undefined ? null : (JSON.parse(json) as unknown), retain: options?.retain === true });
}

/** ctx.github of a call (`call`: its id), or of `start` (none): gh, run by gasho-daemon. */
/** A finite number rounded to a whole one (the protocol's counts and lengths are whole numbers); undefined otherwise. */
const whole = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined);

function githubOf(call?: number, signal?: AbortSignal) {
  const ask =
    (write: boolean) =>
    (args: string[], o: Omit<GitHubAsk, "args"> = {}): Promise<ExecResult> =>
      new Promise((resolve, reject) => {
        const id = nextAsk++;
        const onAbort = () => answer({ ok: false, error: `gh ${args.join(" ")}: stopped (the call was aborted)`, killed: true, stdout: "", stderr: "" });
        const answer = (a: GitHubAnswer) => {
          asked.delete(id);
          signal?.removeEventListener("abort", onAbort);
          if (a.ok) resolve({ stdout: a.stdout, stderr: a.stderr });
          else {
            const { ok: _, error, user, ...rest } = a;
            reject(Object.assign(user ? userError(error) : new Error(error), rest));
          }
        };
        if (signal?.aborted) return onAbort();
        asked.set(id, answer);
        signal?.addEventListener("abort", onAbort, { once: true });
        const { repo } = o ?? {};
        const [maxAgeSeconds, timeoutMs, maxBuffer] = [o?.maxAgeSeconds, o?.timeoutMs, o?.maxBuffer].map(whole);
        send({ t: "github", id, ...(call !== undefined ? { call } : {}), write, args, repo, maxAgeSeconds, timeoutMs, maxBuffer });
      });
  return { read: ask(false), write: ask(true) };
}

/** What ctx.session.run fails with when gasho-daemon does not run agents for plugins (SessionWire.run is absent). */
const NO_RUN =
  "この working server の gasho-daemon では、プラグインからセッションのエージェントを動かせません（Beta 機能 plugin-session-run と Plugin API 1.31 が要ります）。";
/** What ctx.session.run fails with when it was aborted before it started (as gasho-daemon says it). */
const RUN_STOPPED = "動かす前に止められました。";

/** ctx.session.run of the session `w`, stopped by `callSignal` (the call's) unless the plugin gives a signal. */
function runOf(w: SessionWire, callSignal?: AbortSignal) {
  return (args: string[], options: SessionRunOptions = {}): SessionProcess => {
    const id = nextRun++;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let settle!: { resolve: (code: number | null) => void; reject: (e: unknown) => void };
    const exited = new Promise<number | null>((resolve, reject) => (settle = { resolve, reject }));
    // A plugin that only stops it, without waiting for its end, is not told of a rejection nobody handled.
    exited.catch(() => undefined);
    const signal = options.signal ?? callSignal;
    let ended = false;
    const stop = () => {
      if (!ended && runs.has(id)) send({ t: "run.stop", id });
    };
    const end = (code: number | null, error?: string, user = true) => {
      if (ended) return;
      ended = true;
      runs.delete(id);
      signal?.removeEventListener("abort", stop);
      stdout.end();
      stderr.end();
      if (error === undefined) settle.resolve(code);
      else settle.reject(user ? userError(error) : new Error(error));
    };
    const decoder = new StringDecoder("utf8");
    const stdin = new Writable({
      write(chunk: Buffer | string, _encoding, done) {
        const data = typeof chunk === "string" ? chunk : decoder.write(chunk);
        if (!ended && data) send({ t: "run.input", id, data });
        done();
      },
      final(done) {
        const data = decoder.end();
        if (!ended) send({ t: "run.input", id, ...(data ? { data } : {}), end: true });
        done();
      },
    });
    // What is written once it has ended goes nowhere, as to a process whose stdin is closed.
    stdin.on("error", () => undefined);
    const proc: SessionProcess = { stdin, stdout, stderr, exited, stop };
    if (!Array.isArray(args) || !args.every((a) => typeof a === "string") || (options.cwd !== undefined && typeof options.cwd !== "string")) {
      end(null, "session.run: give the arguments and the folder as strings", false);
    } else if (!w.run) {
      end(null, NO_RUN);
    } else if (signal?.aborted) {
      end(null, RUN_STOPPED);
    } else {
      runs.set(id, { stdout, stderr, end });
      signal?.addEventListener("abort", stop, { once: true });
      send({ t: "run", id, sessionId: w.sessionId, args, cwd: options.cwd, stdin: options.stdin === true, timeoutMs: whole(options.timeoutMs) });
    }
    return proc;
  };
}

/**
 * The session of a call, with `repo(path)`: its folder, or a repository gasho-daemon found inside it; and `run`, its
 * agent run by gasho-daemon (stopped by `signal`, the call's, unless the plugin gives one).
 */
function sessionOf(w: SessionWire, signal?: AbortSignal): DaemonSession {
  const { run: can, ...rest } = w;
  const repos = w.repos.map((r) => ({ path: r.path, dir: path.join(w.cwd, r.path), github: r.github, branch: r.branch }));
  return {
    ...rest,
    repos,
    ...(can ? { runnable: can.ok ? { ok: true as const } : { ok: false as const, reason: can.reason ?? "" } } : {}),
    repo(p?: string) {
      if (p === undefined || p === "") return { dir: w.cwd, github: w.github, branch: w.gitBranch };
      const r = repos.find((x) => x.path === p);
      if (!r) throw userError("このリポジトリは見つかりません。");
      return { dir: r.dir, github: r.github, branch: r.branch };
    },
    run: runOf(w, signal),
  };
}

function baseContext(): DaemonStartContext {
  return {
    machine,
    settings,
    dataDir,
    folders: () => [...folders],
    log,
    exec: (c: string, a: string[], o?: ExecOptions) => exec(c, a, o),
    github: githubOf(),
    emit,
  };
}

function isDefinition(d: unknown): d is DaemonPluginDefinition {
  return typeof d === "object" && d !== null && typeof (d as { methods?: unknown }).methods === "object" && (d as { methods?: unknown }).methods !== null;
}

async function init(m: Extract<ToHost, { t: "init" }>): Promise<void> {
  plugin = m.plugin;
  machine = m.machine;
  takeSettings(m.settings);
  folders = m.local.folders;
  dataDir = m.local.dataDir;
  try {
    if (!isDefinition(given)) throw new Error("daemon.js does not export a plugin (export default defineDaemonPlugin({ methods }))");
    def = given;
    await def.start?.(baseContext());
    send({ t: "ready" });
  } catch (e) {
    send({ t: "failed", error: e instanceof Error ? e.message : String(e) });
    setTimeout(() => process.exit(1), 100);
  }
}

async function call(m: Extract<ToHost, { t: "call" }>): Promise<void> {
  const controller = new AbortController();
  aborts.set(m.id, controller);
  takeSettings(m.settings);
  try {
    const method = def && Object.hasOwn(def.methods, m.method) ? def.methods[m.method] : undefined;
    if (!m.hook && typeof method !== "function") throw userError(`${plugin} に ${m.method} という処理はありません。`);
    const ctx: DaemonContext = {
      ...baseContext(),
      session: m.session ? sessionOf(m.session, controller.signal) : undefined,
      signal: controller.signal,
      exec: (c: string, a: string[], o?: ExecOptions) => exec(c, a, o, controller.signal),
      github: githubOf(m.id, controller.signal),
    };
    const data = m.hook ? await def?.onSessionStop?.(ctx as SessionStopContext) : await method?.(m.params, ctx);
    const json = JSON.stringify(data);
    if (json !== undefined && Buffer.byteLength(json) > MAX_RESULT_BYTES) {
      throw userError(`${m.method} の答えが大きすぎます（JSON にして ${MAX_RESULT_BYTES / 1024 / 1024}MB まで）。`);
    }
    send({ t: "result", id: m.id, ok: true, data });
  } catch (e) {
    const user = (e as { gashoPluginError?: unknown } | null)?.gashoPluginError === true;
    const error = e instanceof Error ? e.message : String(e);
    if (!user) console.error(`${m.method} failed:`, e);
    send({ t: "result", id: m.id, ok: false, error, user });
  } finally {
    aborts.delete(m.id);
  }
}

/**
 * Ends this process: the calls under way are aborted and the plugin's `stop` runs, for at most STOP_MS. Once only:
 * gasho-daemon's "stop" and a signal sent to both may come one after the other.
 */
function end(): void {
  if (ending) return;
  ending = true;
  for (const a of aborts.values()) a.abort();
  setTimeout(() => process.exit(0), STOP_MS);
  void (async () => {
    try {
      await def?.stop?.();
    } catch (e) {
      console.error("stop failed:", e);
    }
    process.exit(0);
  })();
}

function receive(m: ToHost): void {
  switch (m.t) {
    case "init":
      void init(m);
      break;
    case "call":
      void call(m);
      break;
    case "abort":
      aborts.get(m.id)?.abort();
      break;
    case "settings":
      takeSettings(m.settings);
      break;
    case "folders":
      folders = m.folders;
      break;
    case "github.result": {
      const { t: _, id, ...answer } = m;
      asked.get(id)?.(answer);
      break;
    }
    case "run.output": {
      const r = runs.get(m.id);
      (m.stream === "stderr" ? r?.stderr : r?.stdout)?.write(m.data);
      break;
    }
    case "run.exit":
      runs.get(m.id)?.end(m.code ?? null, m.error);
      break;
    case "stop":
      end();
      break;
  }
}

/** A line from gasho-daemon: one message. */
function take(line: string): void {
  if (!line.trim()) return;
  let m: unknown;
  try {
    m = JSON.parse(line);
  } catch {
    console.error("not a message of gasho-daemon:", line.slice(0, 200));
    return;
  }
  if (typeof m === "object" && m !== null) receive(m as ToHost);
}

function serve(): void {
  try {
    socket = new net.Socket({ fd: 3, readable: true, writable: true });
  } catch (e) {
    console.error(`daemon.js is run by gasho-daemon, which gives it a Unix socket at fd 3 (${e instanceof Error ? e.message : String(e)})`);
    process.exit(1);
  }
  // A line ends at "\n" only. readline also ends one at U+2028 and U+2029, which JSON leaves as they are inside a string
  // (what gh printed, what the person typed). Only what came now is searched, so that an answer of many MB stays fast.
  socket.setEncoding("utf8");
  let head = "";
  socket.on("data", (chunk: string) => {
    let from = 0;
    for (let i = chunk.indexOf("\n"); i !== -1; i = chunk.indexOf("\n", from)) {
      take(head + chunk.slice(from, i));
      head = "";
      from = i + 1;
    }
    head += chunk.slice(from);
  });
  socket.on("error", () => undefined);
  // gasho-daemon is gone: so is this, once the plugin has stopped what it started.
  socket.on("close", end);
  // The service manager or Ctrl+C sends these to gasho-daemon's processes together (systemd to all of the service's).
  process.on("SIGTERM", end);
  process.on("SIGINT", end);
  // Once gasho-daemon is gone, writing to its pipes fails (EPIPE), which would end this in the middle of `stop`.
  for (const s of [process.stdout, process.stderr]) s.on("error", () => undefined);
  // A promise the plugin forgot about is reported; the process goes on.
  process.on("unhandledRejection", (e) => console.error("unhandled rejection:", e));
}

/** Whether Node.js runs this module's file itself, rather than importing it. */
function isMain(meta: { main?: boolean; url: string }): boolean {
  if (typeof meta.main === "boolean") return meta.main;
  // import.meta.main is there from Node.js 24.2 on. Before it, the file Node.js runs is argv[1], with its links resolved.
  try {
    return process.argv[1] !== undefined && meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

/** Runs the daemon part `plugin` (daemon.js's default export) when Node.js runs daemon.js itself (`meta`: its import.meta). */
export function runIfMain(plugin: unknown, meta: { main?: boolean; url: string }): void {
  if (!isMain(meta)) return;
  given = plugin;
  serve();
}
