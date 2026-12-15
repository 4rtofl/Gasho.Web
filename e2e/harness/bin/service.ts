#!/usr/bin/env -S node --disable-warning=ExperimentalWarning

// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What systemd (Restart=on-failure) and launchd do for the Gasho server's service, or gasho-web's, for a test
// (hub-service.ts, web-service.ts): runs it, and starts it again a second after it ends with anything but 0 (an update
// ends with 75), unless the test holds the restarts (the control file). SIGUSR2 kills it at once, as a crash; SIGTERM
// stops it and this. One that never listened (its port was taken meanwhile) is not started again: this ends with it,
// for the test to start it on another port.
//
//   service.ts <launcher> <control>
//       The TypeScript gasho-hub: `node <launcher> start`, at once.
//   service.ts --unit <unit file> <systemd folder> <control>
//       The Go gasho-hub as `gasho-hub install` set it up, or gasho-web as `gasho-web install` did (the unit is named
//       by its file): the unit's ExecStart, with its Environment and WorkingDirectory and INVOCATION_ID, as systemd runs
//       it, once the fake systemctl has been told to start it (systemctl.ts, its state in <systemd folder>), again each
//       time it is told to restart it, and not while it is told to stop. The fake systemctl stays first on its PATH
//       (the unit's PATH is the one it was installed with, after the folder of Node.js): what it runs reaches no
//       systemd of the person's.
//   service.ts --by-hand <program> <systemd folder> <control>
//       The Go gasho-hub installed but not run by the service manager: `<program> start`, when the fake systemctl
//       has been told to start the service (by `gasho-hub install`), and with nothing that marks a service.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readState, type UnitName, unitName } from "./systemctl.ts";

const FAKE_SYSTEMD = fileURLToPath(new URL("./fake-systemd", import.meta.url));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => console.log(`${new Date().toISOString()} [service] ${s}`);

/** The words of a line of a unit, as systemd splits them: quotes, C escapes, `$$` and `%%` (as in Gasho.Hub's fake). */
export function words(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  const escapes: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'", s: " " };
  while (i < line.length) {
    while (line[i] === " " || line[i] === "\t") i++;
    if (i >= line.length) break;
    let w = "";
    const q = line[i] === '"' || line[i] === "'" ? line[i++] : undefined;
    for (; i < line.length; i++) {
      const c = line[i];
      if (q ? c === q : c === " " || c === "\t") {
        if (q) i++;
        break;
      }
      if (c === "\\" && i + 1 < line.length) {
        const e = line[++i] ?? "";
        w += escapes[e] ?? e;
      } else {
        w += c;
      }
    }
    out.push(w.replaceAll("$$", "$").replaceAll("%%", "%"));
  }
  return out;
}

export interface Unit {
  exec: string[];
  env: Record<string, string>;
  cwd?: string;
}

export function parseUnit(text: string): Unit {
  const unit: Unit = { exec: [], env: {} };
  for (const raw of text.split("\n")) {
    const m = /^([A-Za-z]+)=(.*)$/.exec(raw.trim());
    if (!m) continue;
    const [, key = "", value = ""] = m;
    if (key === "ExecStart") unit.exec = words(value);
    if (key === "Environment") {
      for (const w of words(value)) {
        const eq = w.indexOf("=");
        if (eq > 0) unit.env[w.slice(0, eq)] = w.slice(eq + 1);
      }
    }
    if (key === "WorkingDirectory") unit.cwd = value.replaceAll("%%", "%");
  }
  return unit;
}

type Mode =
  | { kind: "launcher"; launcher: string }
  | { kind: "unit"; file: string; systemd: string; unit: UnitName }
  | { kind: "by-hand"; program: string; systemd: string; unit: UnitName };

function parseArgs(argv: string[]): { mode: Mode; control: string } {
  const [first = "", a = "", b = "", c = ""] = argv;
  if (first === "--unit" && a && b && c) {
    const unit = unitName(a);
    if (!unit) throw new Error(`service.ts: no unit faked for ${a}`);
    return { mode: { kind: "unit", file: a, systemd: b, unit }, control: c };
  }
  if (first === "--by-hand" && a && b && c) return { mode: { kind: "by-hand", program: a, systemd: b, unit: "gasho-hub" }, control: c };
  if (first && a && !first.startsWith("--")) return { mode: { kind: "launcher", launcher: first }, control: a };
  throw new Error("usage: service.ts <launcher> <control> | --unit <unit file> <systemd folder> <control> | --by-hand <program> <systemd folder> <control>");
}

const { mode, control } = parseArgs(process.argv.slice(2));
/** What it runs, in what this says. */
const NAME = mode.kind === "launcher" ? "gasho-hub" : mode.unit;

function held(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(control, "utf8")) as { hold?: unknown }).hold === true;
  } catch {
    return false;
  }
}

/** The command to run, and how: read again at each start, as systemd does after daemon-reload. */
function command(): { file: string; args: string[]; env: NodeJS.ProcessEnv; cwd?: string } {
  if (mode.kind === "launcher") return { file: process.execPath, args: [mode.launcher, "start"], env: process.env };
  if (mode.kind === "by-hand") return { file: mode.program, args: ["start"], env: process.env };
  const unit = parseUnit(fs.readFileSync(mode.file, "utf8"));
  const [file = "", ...args] = unit.exec;
  const env: NodeJS.ProcessEnv = { ...process.env, ...unit.env, INVOCATION_ID: `gasho-e2e-${Date.now()}` };
  env.PATH = [FAKE_SYSTEMD, ...(env.PATH ?? "").split(path.delimiter).filter((d) => d && d !== FAKE_SYSTEMD)].join(path.delimiter);
  return { file, args, env, cwd: unit.cwd };
}

let child: ChildProcess | undefined;
let stopping = false;
let listened = false;
/** Ended to be started again at once (the fake systemctl's restart), whatever it ends with. */
let restarting = false;
/** The fake systemctl told it to stop: it is not started again until told to start. */
let told: "stop" | undefined;

function start(): void {
  const how = command();
  const c = spawn(how.file, how.args, { stdio: ["ignore", "pipe", "pipe"], env: how.env, cwd: how.cwd });
  child = c;
  // The TypeScript gasho-hub logs to its standard output, the Go one to its standard error.
  for (const [from, to] of [
    [c.stdout, process.stdout],
    [c.stderr, process.stderr],
  ] as const) {
    let tail = "";
    from?.on("data", (chunk: Buffer) => {
      to.write(chunk);
      // With the end of the chunk before, for a line split between two.
      const text = tail + chunk.toString("utf8");
      if (/listening on /.test(text)) listened = true;
      tail = text.slice(-100);
    });
  }
  c.on("exit", (code, signal) => {
    child = undefined;
    if (restarting) {
      restarting = false;
      log(`${NAME} ended (${signal ?? code}); restarting it as told`);
      start();
      return;
    }
    if (stopping) process.exit(0);
    // Kept, to be started again when told to.
    if (told === "stop") {
      log(`${NAME} ended (${signal ?? code}) as told to stop`);
      return;
    }
    if (code === 0) process.exit(0);
    if (!listened) process.exit(code ?? 1);
    log(`${NAME} ended (${signal ?? code}); starting it again`);
    void again();
  });
}

async function again(): Promise<void> {
  await sleep(1000);
  while (held() && !stopping) await sleep(200);
  if (!stopping && told !== "stop" && !child) start();
}

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    stopping = true;
    if (child) child.kill("SIGTERM");
    else process.exit(0);
  });
}
process.on("SIGUSR2", () => child?.kill("SIGKILL"));

// The test runner ended without stopping this (killed): the Gasho server goes with it.
const parent = process.ppid;
setInterval(() => {
  if (process.ppid === parent) return;
  child?.kill("SIGKILL");
  process.exit(1);
}, 1000).unref();

if (mode.kind === "launcher") {
  start();
} else {
  // Follows what the fake systemctl was told: the first start, each restart after it, and a stop.
  const { systemd, unit } = mode;
  let seen = 0;
  const follow = async () => {
    for (;;) {
      const state = readState(systemd, unit);
      if (state.active && state.restarts > seen) {
        seen = state.restarts;
        told = undefined;
        if (!child) start();
        else {
          restarting = true;
          child.kill("SIGTERM");
        }
      } else if (!state.active && seen > 0 && told !== "stop") {
        told = "stop";
        child?.kill("SIGTERM");
      }
      await sleep(200);
    }
  };
  void follow();
}
