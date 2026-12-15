#!/usr/bin/env -S node --disable-warning=ExperimentalWarning

// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The fake `systemctl --user` of the Go Gasho server's service (hub-service-go.ts) and gasho-web's (web-service.ts),
// first on the PATH of what the test runs (fake-systemd/systemctl), as scripts/fake-systemd/ of 4rtofl/Gasho.Hub is in
// its checks: `gasho-hub install`, `service use`, `gasho-web install`, and gasho-hub as it has gasho-web take the screen
// over (1.2.0 and after) reach no systemd of the person's. It runs nothing itself: it records each call, and says what
// the service manager is to do with each unit in a file that the test's service of that unit (bin/service.ts, run by
// the test) follows: start the unit (`start`, `restart`: restarts counts each), or stop it.
//
//   E2E_FAKE_SYSTEMD (required): the folder of calls.jsonl and <unit>.json ({ active, restarts }) of each unit, one for
//   the test. Not GASHO_*: gasho-hub runs gasho-web's commands without its own settings (GASHO_*), and they reach this.
import fs from "node:fs";
import path from "node:path";

export interface SystemdState {
  active: boolean;
  restarts: number;
}

/** The units faked: gasho-hub's and gasho-web's. */
export const UNITS = ["gasho-hub", "gasho-web"] as const;
export type UnitName = (typeof UNITS)[number];

export const SYSTEMD_ENV = "E2E_FAKE_SYSTEMD";

/** The unit's name (gasho-hub, gasho-web) of a unit or its file (…/gasho-hub.service); undefined for another. */
export function unitName(unit: string): UnitName | undefined {
  const name = path.basename(unit).replace(/\.service$/, "");
  return UNITS.find((u) => u === name);
}

function stateFile(dir: string, unit: UnitName): string {
  return path.join(dir, `${unit}.json`);
}

export function readState(dir: string, unit: UnitName): SystemdState {
  try {
    return { active: false, restarts: 0, ...(JSON.parse(fs.readFileSync(stateFile(dir, unit), "utf8")) as Partial<SystemdState>) };
  } catch {
    return { active: false, restarts: 0 };
  }
}

function writeState(dir: string, unit: UnitName, state: SystemdState): void {
  const file = stateFile(dir, unit);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(state));
  fs.renameSync(`${file}.tmp`, file);
}

function main(argv: string[]): number {
  const dir = process.env[SYSTEMD_ENV];
  if (!dir) {
    console.error(`fake systemctl: ${SYSTEMD_ENV} is not set`);
    return 1;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "calls.jsonl"), `${JSON.stringify({ args: argv, at: Date.now() })}\n`);
  const [command, given] = argv.filter((a) => !a.startsWith("--"));
  if (!argv.includes("--user")) {
    console.error(`fake systemctl: only --user is faked: ${argv.join(" ")}`);
    return 1;
  }
  if (command === "daemon-reload" || command === "enable" || command === "disable") return 0;
  const unit = unitName(given ?? "");
  if (!unit) {
    console.error(`fake systemctl: no unit ${given ?? ""}`);
    return 5;
  }
  const state = readState(dir, unit);
  switch (command) {
    case "start":
      if (!state.active) writeState(dir, unit, { active: true, restarts: state.restarts + 1 });
      return 0;
    case "restart":
      writeState(dir, unit, { active: true, restarts: state.restarts + 1 });
      return 0;
    case "stop":
      writeState(dir, unit, { ...state, active: false });
      return 0;
    case "is-active":
      return state.active ? 0 : 3;
    default:
      console.error(`fake systemctl: ${argv.join(" ")} is not supported`);
      return 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
