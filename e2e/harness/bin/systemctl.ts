#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// The fake `systemctl --user` of the Go Gasho server's service (hub-service.ts) and gasho-web's (web-service.ts), first on the PATH of what the test
// runs (fake-systemd/systemctl), as scripts/fake-systemd/ of 4rtofl/Gasho.Hub is in its checks: `gasho-hub install` and
// `service use` reach no systemd of the person's. It runs nothing itself: it records each call, and says what the
// service manager is to do in a file that the test's service (bin/service.ts, run by the test) follows: start the unit
// (`start`, `restart`: restarts counts each), or stop it.
//
//   GASHO_E2E_SYSTEMD (required): the folder of calls.jsonl and state.json ({ active, restarts }), one for each
//   service (gasho-hub's and gasho-web's are each run with a folder of its own).
import fs from "node:fs";
import path from "node:path";

export interface SystemdState {
  active: boolean;
  restarts: number;
}

export const STATE_FILE = "state.json";

export function readState(dir: string): SystemdState {
  try {
    return { active: false, restarts: 0, ...(JSON.parse(fs.readFileSync(path.join(dir, STATE_FILE), "utf8")) as Partial<SystemdState>) };
  } catch {
    return { active: false, restarts: 0 };
  }
}

function writeState(dir: string, state: SystemdState): void {
  const file = path.join(dir, STATE_FILE);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(state));
  fs.renameSync(`${file}.tmp`, file);
}

function main(argv: string[]): number {
  const dir = process.env.GASHO_E2E_SYSTEMD;
  if (!dir) {
    console.error("fake systemctl: GASHO_E2E_SYSTEMD is not set");
    return 1;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "calls.jsonl"), `${JSON.stringify({ args: argv, at: Date.now() })}\n`);
  const [command, unit] = argv.filter((a) => !a.startsWith("--"));
  if (!argv.includes("--user")) {
    console.error(`fake systemctl: only --user is faked: ${argv.join(" ")}`);
    return 1;
  }
  if (command === "daemon-reload" || command === "enable" || command === "disable") return 0;
  if (!["gasho-hub", "gasho-web"].includes((unit ?? "").replace(/\.service$/, ""))) {
    console.error(`fake systemctl: no unit ${unit ?? ""}`);
    return 5;
  }
  const state = readState(dir);
  switch (command) {
    case "start":
      if (!state.active) writeState(dir, { active: true, restarts: state.restarts + 1 });
      return 0;
    case "restart":
      writeState(dir, { active: true, restarts: state.restarts + 1 });
      return 0;
    case "stop":
      writeState(dir, { ...state, active: false });
      return 0;
    case "is-active":
      return state.active ? 0 : 3;
    default:
      console.error(`fake systemctl: ${argv.join(" ")} is not supported`);
      return 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
