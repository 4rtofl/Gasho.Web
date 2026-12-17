// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { execFileSync, fork, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import type net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { FromHost, SessionWire, ToHost } from "@gasho/protocol";

const sdk = path.resolve(import.meta.dirname, "..");
const repo = path.resolve(sdk, "../..");

/**
 * What gasho-daemon's plugin-host (plugin-host.ts in 4rtofl/Gasho.Legacy, as of gasho-daemon 0.41.0) does with a
 * daemon.js: forked with Node.js's IPC channel (at fd 3), it imports daemon.js on "init" and takes its default export,
 * runs `start`, answers a "call" with what the method returned, and runs `stop` on "stop" before it ends. Only what the
 * test below needs of it: a session's repo(), and no gh nor events.
 */
const PLUGIN_HOST = `
import path from "node:path";
import { pathToFileURL } from "node:url";
let def;
let ctx;
process.on("message", async (m) => {
  if (m.t === "init") {
    def = (await import(pathToFileURL(process.argv[2]).href)).default;
    if (!def || typeof def !== "object" || typeof def.methods !== "object" || def.methods === null) throw new Error("daemon.js does not export a plugin");
    ctx = { machine: m.machine, settings: m.settings, dataDir: m.local.dataDir, folders: () => [...m.local.folders], log: console.log, emit() {} };
    await def.start?.(ctx);
    process.send({ t: "ready" });
  } else if (m.t === "call") {
    const w = m.session;
    const session = { ...w, repo: (p) => ({ dir: path.join(w.cwd, w.repos.find((r) => r.path === p).path) }) };
    const data = await def.methods[m.method](m.params, { ...ctx, settings: m.settings, session, signal: new AbortController().signal });
    process.send({ t: "result", id: m.id, ok: true, data });
  } else if (m.t === "stop") {
    await def.stop?.();
    process.exit(0);
  }
});
`;

// A daemon part that uses what it is given: start tells what it sees of the settings and the folders whenever that
// changes (event "seen"); stop writes "stopped" in its folder, and with the setting "stuck" never ends.
const PLUGIN = `
import fs from "node:fs";
import path from "node:path";
import { defineDaemonPlugin, PluginError } from "@gasho/plugin-sdk/daemon";

let started;
export default defineDaemonPlugin({
  start(ctx) {
    started = ctx;
    ctx.emit("state", { up: true }, { retain: true });
    let last;
    globalThis.watch = setInterval(() => {
      const now = JSON.stringify([ctx.settings, ctx.folders()]);
      if (now !== last) { last = now; ctx.emit("seen", { settings: ctx.settings, folders: ctx.folders() }); }
    }, 20);
  },
  async stop() {
    clearInterval(globalThis.watch);
    if (started.settings.stuck) return new Promise(() => setInterval(() => {}, 1000));
    await new Promise((r) => setTimeout(r, 100));
    fs.writeFileSync(path.join(started.dataDir, "stopped"), "yes");
  },
  methods: {
    echo: (params, ctx) => ({
      params,
      machine: ctx.machine,
      settings: ctx.settings,
      folders: ctx.folders(),
      dataDir: ctx.dataDir,
      cwd: ctx.session?.cwd,
      app: ctx.session?.repo("app").dir,
    }),
    outside: (params, ctx) => ctx.session.repo("../etc"),
    oops: () => { throw new PluginError("見せてよい理由"); },
    crash: () => { throw new Error("secret detail"); },
    slow: (params, ctx) => new Promise((resolve) => ctx.signal.addEventListener("abort", () => resolve("aborted"))),
    sh: async (params, ctx) => (await ctx.exec("echo", ["hi"])).stdout.trim(),
    gh: async (params, ctx) => (await ctx.github.read(["pr", "list"], { repo: "o/n", maxAgeSeconds: 0 })).stdout,
    ghOdd: async (params, ctx) => (await ctx.github.read(["pr", "view"], { maxAgeSeconds: 2.5, timeoutMs: 1500.4, maxBuffer: Number.NaN })).stdout,
    ghWrite: async (params, ctx) => (await ctx.github.write(["issue", "edit", "1"], { repo: "o/n" })).stdout,
    ghFail: async (params, ctx) => {
      try { await ctx.github.read(["fail"]); } catch (e) { return { message: e.message, code: e.code, stderr: e.stderr }; }
    },
    burst: (params, ctx) => { ctx.emit("progress", { i: 1 }); return "ok"; },
    big: (params, ctx) => ctx.emit("big", "a".repeat(300 * 1024)),
    noTopic: (params, ctx) => ctx.emit("", 1),
    huge: () => "a".repeat(16 * 1024 * 1024),
    // ctx.session.run: what the agent wrote and how it ended, or why it did not run.
    run: async (params, ctx) => {
      const text = (s) => new Promise((resolve) => { let t = ""; s.setEncoding("utf8"); s.on("data", (d) => (t += d)); s.on("end", () => resolve(t)); });
      const p = ctx.session.run(params.args, params.options);
      if (params.input !== undefined) {
        // Cut in the middle of a character: it goes to gasho-daemon whole.
        const bytes = Buffer.from(params.input);
        p.stdin.write(bytes.subarray(0, 1));
        p.stdin.write(bytes.subarray(1));
        p.stdin.end();
      }
      if (params.stop) p.stop();
      try {
        const [code, stdout, stderr] = await Promise.all([p.exited, text(p.stdout), text(p.stderr)]);
        return { code, stdout, stderr, runnable: ctx.session.runnable ?? null };
      } catch (e) {
        return { error: e.message, user: e.gashoPluginError === true, runnable: ctx.session.runnable ?? null };
      }
    },
  },
});
`;

/** daemon.js as gasho-daemon has it: the one file the Gasho server hands over, alone in a folder. */
let daemonJs = "";

// Every process the tests start. A test that times out does not run its finally, and a process left running would keep
// this file, and node --test, from ending.
const children = new Set<ChildProcess>();
after(() => {
  for (const c of children) c.kill("SIGKILL");
});

before(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-host-"));
  fs.mkdirSync(path.join(root, "src/daemon"), { recursive: true });
  fs.writeFileSync(path.join(root, "gasho-plugin.json"), JSON.stringify({ id: "hello", name: "Hello", version: "0.1.0", api: "1.0", daemon: {} }));
  fs.writeFileSync(path.join(root, "src/daemon/index.ts"), PLUGIN);
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(root, "node_modules"));
  execFileSync(process.execPath, [path.join(sdk, "bin/gasho-plugin.mjs"), "build", root], { stdio: "pipe" });
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-daemon-js-"));
  daemonJs = path.join(alone, "daemon.mjs");
  fs.copyFileSync(path.join(root, "dist/daemon.js"), daemonJs);
});

/** Waits for the messages of a daemon part, in the order they come. */
function inbox() {
  const got: FromHost[] = [];
  let wake = () => undefined as void;
  return {
    put(m: FromHost) {
      got.push(m);
      wake();
    },
    /** The first message (not taken yet) for which `is` holds. */
    async take(is: (m: FromHost) => boolean, ms = 10_000): Promise<FromHost> {
      const until = Date.now() + ms;
      for (;;) {
        const i = got.findIndex(is);
        if (i !== -1) return got.splice(i, 1)[0]!;
        if (Date.now() > until) throw new Error(`no such message; got ${JSON.stringify(got).slice(0, 500)}`);
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 50);
        });
      }
    },
  };
}

/** Each line `from` sends, as gasho-daemon reads them: ended by "\n" only (readline also ends one at U+2028). */
function lines(from: net.Socket, on: (line: string) => void): void {
  from.setEncoding("utf8");
  let head = "";
  from.on("data", (chunk: string) => {
    const parts = chunk.split("\n");
    if (parts.length === 1) return void (head += chunk);
    on(head + parts[0]);
    for (const l of parts.slice(1, -1)) on(l);
    head = parts.at(-1)!;
  });
}

const SESSION: SessionWire = { sessionId: "s1", cwd: "/work/zen", managed: true, repos: [{ path: "app" }] };

/** Runs daemon.js as `node daemon.js`, with a Unix socket at fd 3 (libuv makes a socketpair for a "pipe"). */
function run(file: string) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-data-"));
  const child = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "pipe", "pipe"] });
  children.add(child);
  const socket = child.stdio[3] as net.Socket;
  const box = inbox();
  lines(socket, (l) => box.put(JSON.parse(l) as FromHost));
  let stderr = "";
  child.stderr?.on("data", (b: Buffer) => (stderr += b.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  let nextId = 1;
  const send = (m: ToHost) => socket.write(`${JSON.stringify(m)}\n`);
  return {
    child,
    socket,
    box,
    send,
    exited,
    dataDir,
    stderr: () => stderr,
    stopped: () => fs.existsSync(path.join(dataDir, "stopped")),
    init(settings: Record<string, unknown> = {}) {
      send({ t: "init", plugin: "hello", machine: { id: "m1", name: "mac" }, settings, local: { folders: ["/work"], dataDir } });
    },
    /** Sends a call and returns its id. */
    call(method: string, params: unknown = null, settings: Record<string, unknown> = {}, session: SessionWire = SESSION): number {
      const id = nextId++;
      send({ t: "call", id, method, params, session, settings });
      return id;
    },
    result(id: number) {
      return box.take((m) => m.t === "result" && m.id === id) as Promise<Extract<FromHost, { t: "result" }>>;
    },
  };
}

async function started(file = daemonJs, settings: Record<string, unknown> = {}) {
  const p = run(file);
  p.init(settings);
  await p.box.take((m) => m.t === "ready");
  return p;
}

async function ask(p: ReturnType<typeof run>, method: string, params: unknown = null, settings: Record<string, unknown> = {}) {
  return p.result(p.call(method, params, settings));
}

/** Until what the child wrote to stderr matches `text`: it comes by a pipe of its own, at times after the answer. */
async function inStderr(p: ReturnType<typeof run>, text: RegExp, ms = 10_000): Promise<void> {
  const until = Date.now() + ms;
  while (!text.test(p.stderr()) && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
  assert.match(p.stderr(), text);
}

test("daemon.js run by itself starts the plugin and answers calls over the socket at fd 3", async () => {
  const p = run(daemonJs);
  try {
    p.init({ a: 1 });
    // What start emitted comes before "ready".
    assert.deepEqual(await p.box.take((m) => m.t === "event" && m.topic === "state"), { t: "event", topic: "state", data: { up: true }, retain: true });
    await p.box.take((m) => m.t === "ready");

    const echo = await ask(p, "echo", { x: 1 }, { a: 2 });
    assert.deepEqual(echo.ok && echo.data, {
      params: { x: 1 },
      machine: { id: "m1", name: "mac" },
      settings: { a: 2 },
      folders: ["/work"],
      dataDir: p.dataDir,
      cwd: "/work/zen",
      app: "/work/zen/app",
    });
    assert.equal(await ask(p, "sh").then((r) => r.ok && r.data), "hi");

    const outside = await ask(p, "outside");
    assert.deepEqual(outside, { t: "result", id: outside.id, ok: false, error: "このリポジトリは見つかりません。", user: true });
    assert.deepEqual(await ask(p, "oops").then((r) => !r.ok && [r.error, r.user]), ["見せてよい理由", true]);
    assert.deepEqual(await ask(p, "crash").then((r) => !r.ok && [r.error, r.user]), ["secret detail", false]);
    await inStderr(p, /crash failed:/);
    assert.deepEqual(await ask(p, "nope").then((r) => !r.ok && [r.error, r.user]), ["hello に nope という処理はありません。", true]);
    assert.match(await ask(p, "huge").then((r) => (!r.ok && r.user && r.error) || ""), /答えが大きすぎます/);
  } finally {
    p.child.kill("SIGKILL");
  }
});

const seen = (p: ReturnType<typeof run>, data: unknown) =>
  p.box.take((m) => m.t === "event" && m.topic === "seen" && JSON.stringify(m.data) === JSON.stringify(data));

test("a change of the settings and the folders reaches what start got, without a call", async () => {
  const p = await started(daemonJs, { a: 1 });
  try {
    await seen(p, { settings: { a: 1 }, folders: ["/work"] });
    p.send({ t: "settings", settings: { a: 3 } });
    await seen(p, { settings: { a: 3 }, folders: ["/work"] });
    p.send({ t: "folders", folders: ["/work", "/home/me"] });
    await seen(p, { settings: { a: 3 }, folders: ["/work", "/home/me"] });
  } finally {
    p.child.kill("SIGKILL");
  }
});

test("an aborted call is stopped, and the plugin's events go to gasho-daemon once checked", async () => {
  const p = await started();
  try {
    const slow = p.call("slow");
    p.send({ t: "abort", id: slow });
    const r = await p.result(slow);
    assert.ok(r.ok && r.data === "aborted");

    const burst = p.call("burst");
    assert.deepEqual(await p.box.take((m) => m.t === "event" && m.topic === "progress"), { t: "event", topic: "progress", data: { i: 1 }, retain: false });
    assert.equal((await p.result(burst)).ok, true);
    assert.match(await ask(p, "big").then((r) => (!r.ok && r.user && r.error) || ""), /大きすぎます/);
    assert.match(await ask(p, "noTopic").then((r) => (!r.ok && r.user && r.error) || ""), /topic/);
  } finally {
    p.child.kill("SIGKILL");
  }
});

test("what the plugin asks gh for goes to gasho-daemon, and its answer, however long, comes back", async () => {
  const p = await started();
  try {
    const gh = p.call("gh");
    const asked = await p.box.take((m) => m.t === "github");
    assert.deepEqual(asked, { t: "github", id: (asked as { id: number }).id, call: gh, write: false, args: ["pr", "list"], repo: "o/n", maxAgeSeconds: 0 });
    // Many MB, with characters of several bytes, comes in many pieces from the socket. U+2028 and U+2029 stay as they
    // are in JSON, and end no message.
    const long = "あい\u2028\u2029\n".repeat(1024 * 1024);
    p.send({ t: "github.result", id: (asked as { id: number }).id, ok: true, stdout: long, stderr: "" });
    const r = await p.result(gh);
    assert.ok(r.ok && r.data === long);

    const write = p.call("ghWrite");
    const w = await p.box.take((m) => m.t === "github");
    assert.ok(w.t === "github" && w.write && w.call === write);
    p.send({ t: "github.result", id: w.id, ok: true, stdout: "done", stderr: "" });
    assert.equal(await p.result(write).then((r) => r.ok && r.data), "done");

    // What goes to gasho-daemon is whole: a number with a fraction is rounded, and one that is not finite is left out.
    const odd = p.call("ghOdd");
    const o = await p.box.take((m) => m.t === "github");
    assert.deepEqual(o, { t: "github", id: (o as { id: number }).id, call: odd, write: false, args: ["pr", "view"], maxAgeSeconds: 3, timeoutMs: 1500 });
    p.send({ t: "github.result", id: (o as { id: number }).id, ok: true, stdout: "odd", stderr: "" });
    assert.equal(await p.result(odd).then((r) => r.ok && r.data), "odd");

    const fail = p.call("ghFail");
    const f = await p.box.take((m) => m.t === "github");
    p.send({ t: "github.result", id: (f as { id: number }).id, ok: false, error: "gh fail: exit code 1", code: 1, stdout: "", stderr: "bad" });
    const failed = await p.result(fail);
    assert.deepEqual(failed.ok && failed.data, { message: "gh fail: exit code 1", code: 1, stderr: "bad" });
  } finally {
    p.child.kill("SIGKILL");
  }
});

test("stop, and the socket closing (gasho-daemon is gone), run the plugin's stop and end the process", { timeout: 60_000 }, async () => {
  const runs: ReturnType<typeof run>[] = [];
  try {
    const told = await started();
    runs.push(told);
    told.send({ t: "stop" });
    assert.equal(await told.exited, 0);
    assert.ok(told.stopped());

    const gone = await started();
    runs.push(gone);
    gone.socket.destroy();
    assert.equal(await gone.exited, 0);
    assert.ok(gone.stopped());

    // A stop that never ends, and keeps the process busy: it would run on after gasho-daemon for good.
    const stuck = await started(daemonJs, { stuck: true });
    runs.push(stuck);
    const at = Date.now();
    stuck.socket.destroy();
    assert.equal(await stuck.exited, 0);
    assert.ok(Date.now() - at < 15_000);
  } finally {
    for (const r of runs) r.child.kill("SIGKILL");
  }
});

test("daemon.js run without gasho-daemon's socket says why and ends", { timeout: 30_000 }, async () => {
  const child = spawn(process.execPath, [daemonJs], { stdio: ["ignore", "pipe", "pipe"] });
  children.add(child);
  let stderr = "";
  child.stderr?.on("data", (b: Buffer) => (stderr += b.toString()));
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  assert.equal(code, 1);
  assert.match(stderr, /fd 3/);
});

test("imported, daemon.js only exports the plugin: gasho-daemon's plugin-host runs it as before", { timeout: 30_000 }, async () => {
  // plugin-host's fd 3 is its IPC channel: a daemon.js that took it for its socket would break the channel.
  const host = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-plugin-host-")), "plugin-host.mjs");
  fs.writeFileSync(host, PLUGIN_HOST);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-data-"));
  const child: ChildProcess = fork(host, [daemonJs], { stdio: ["ignore", "pipe", "pipe", "ipc"], serialization: "json" });
  children.add(child);
  const box = inbox();
  child.on("message", (m) => box.put(m as FromHost));
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  try {
    child.send({ t: "init", plugin: "hello", machine: { id: "m1", name: "mac" }, settings: { a: 1 }, local: { folders: ["/work"], dataDir } } satisfies ToHost);
    await box.take((m) => m.t === "ready");
    child.send({ t: "call", id: 1, method: "echo", params: { x: 1 }, session: SESSION, settings: { a: 1 } } satisfies ToHost);
    const r = await box.take((m) => m.t === "result");
    assert.ok(r.t === "result" && r.ok);
    assert.equal((r.data as { app: string }).app, "/work/zen/app");
    child.send({ t: "stop" } satisfies ToHost);
    assert.equal(await exited, 0);
    assert.ok(fs.existsSync(path.join(dataDir, "stopped")));
  } finally {
    child.kill("SIGKILL");
  }
});

/** A session whose agent gasho-daemon runs for plugins (plugin API 1.31, the Beta feature plugin-session-run on). */
const RUNNABLE: SessionWire = { ...SESSION, run: { ok: true } };

test("ctx.session.run asks gasho-daemon to run the session's agent, and gives what it wrote and its end", async () => {
  const p = await started();
  try {
    const call = p.call("run", { args: ["-p", "今どこ？"], options: { cwd: "/work/peek", timeoutMs: 1500.4 } }, {}, RUNNABLE);
    const asked = await p.box.take((m) => m.t === "run");
    assert.ok(asked.t === "run");
    // Whole numbers only; the session is the call's.
    assert.deepEqual(asked, { t: "run", id: asked.id, sessionId: "s1", args: ["-p", "今どこ？"], cwd: "/work/peek", stdin: false, timeoutMs: 1500 });
    p.send({ t: "run.output", id: asked.id, stream: "stdout", data: "あ" });
    p.send({ t: "run.output", id: asked.id, stream: "stderr", data: "warn\n" });
    p.send({ t: "run.output", id: asked.id, stream: "stdout", data: "い" });
    p.send({ t: "run.exit", id: asked.id, code: 3 });
    const r = await p.result(call);
    assert.deepEqual(r.ok && r.data, { code: 3, stdout: "あい", stderr: "warn\n", runnable: { ok: true } });

    // Its stdin, kept open with `stdin`, goes to gasho-daemon as text, then closes.
    const talk = p.call("run", { args: ["acp"], options: { stdin: true }, input: "あ\n" }, {}, RUNNABLE);
    const t = await p.box.take((m) => m.t === "run");
    assert.ok(t.t === "run" && t.stdin && t.cwd === undefined);
    assert.deepEqual(await p.box.take((m) => m.t === "run.input"), { t: "run.input", id: t.id, data: "あ\n" });
    assert.deepEqual(await p.box.take((m) => m.t === "run.input"), { t: "run.input", id: t.id, end: true });
    p.send({ t: "run.exit", id: t.id, code: 0 });
    assert.equal(await p.result(talk).then((r) => r.ok && (r.data as { code: number }).code), 0);

    // Why it did not start, as gasho-daemon says it, is for the person.
    const out = p.call("run", { args: [] }, {}, { ...SESSION, run: { ok: false, reason: "ログアウトしています。" } });
    const o = await p.box.take((m) => m.t === "run");
    p.send({ t: "run.exit", id: (o as { id: number }).id, error: "ログアウトしています。" });
    assert.deepEqual(await p.result(out).then((r) => r.ok && r.data), {
      error: "ログアウトしています。",
      user: true,
      runnable: { ok: false, reason: "ログアウトしています。" },
    });
  } finally {
    p.child.kill("SIGKILL");
  }
});

test("ctx.session.run is stopped by stop() and by the call's abort, and fails at once where gasho-daemon does not run agents", async () => {
  const p = await started();
  try {
    const stopped = p.call("run", { args: ["x"], stop: true }, {}, RUNNABLE);
    const s = await p.box.take((m) => m.t === "run");
    assert.deepEqual(await p.box.take((m) => m.t === "run.stop"), { t: "run.stop", id: (s as { id: number }).id });
    // Ended by the signal: no exit code.
    p.send({ t: "run.exit", id: (s as { id: number }).id });
    assert.deepEqual(await p.result(stopped).then((r) => r.ok && r.data), { code: null, stdout: "", stderr: "", runnable: { ok: true } });

    const aborted = p.call("run", { args: ["x"] }, {}, RUNNABLE);
    const a = await p.box.take((m) => m.t === "run");
    p.send({ t: "abort", id: aborted });
    assert.deepEqual(await p.box.take((m) => m.t === "run.stop"), { t: "run.stop", id: (a as { id: number }).id });
    p.send({ t: "run.exit", id: (a as { id: number }).id });
    assert.equal(await p.result(aborted).then((r) => r.ok && (r.data as { code: unknown }).code), null);

    // An older gasho-daemon, or the Beta feature off: SessionWire.run is absent, and nothing is asked of gasho-daemon.
    const old = await ask(p, "run", { args: ["x"] });
    const told = old.ok && (old.data as { error: string; user: boolean; runnable: unknown });
    assert.ok(told && told.user && told.runnable === null);
    assert.match(told.error, /plugin-session-run/);
    await assert.rejects(p.box.take((m) => m.t === "run", 300));
  } finally {
    p.child.kill("SIGKILL");
  }
});
