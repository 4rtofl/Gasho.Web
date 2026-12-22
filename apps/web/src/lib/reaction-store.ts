// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the Reactions screen keeps of the automations (4rtofl/Gasho.Epic#823) apart from the Gasho server's state: the
// records of their runs of each working server, read once with automation.runs and then added to or replaced as
// automationRun tells them; and, in this browser's localStorage, when each conversation was last opened (its posts are
// unread until then) and which conversation was opened last. A private window or blocked storage keeps those for this
// page view only.
import { useSyncExternalStore } from "react";
import type { AutomationRun } from "@gasho/protocol";
import { withRun, withSeen } from "./reactions.ts";
import { onConnected, onHubMessage, sendCommand } from "./store.ts";

/** The records read from each working server: as many as gasho-daemon gives at most. */
const RUNS = 500;

/** A working server's records: absent until they were asked for. */
export interface RunsState {
  runs: AutomationRun[];
  loading: boolean;
  /** Read with automation.runs once (since this page connected): automationRun adds to them since. */
  read: boolean;
  error?: string;
}

const listeners = new Set<() => void>();
let runs: Record<string, RunsState> = {};
const notify = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function setRuns(machine: string, next: RunsState): void {
  runs = { ...runs, [machine]: next };
  notify();
}

// A record told by gasho-daemon (a session started, an event let pass, a reply done) goes in at once, also before the
// records were read: reading them keeps it.
onHubMessage((m) => {
  if (m.type !== "automationRun") return;
  const cur = runs[m.machine];
  setRuns(m.machine, { ...cur, runs: withRun(cur?.runs ?? [], m.run), loading: cur?.loading ?? false, read: cur?.read ?? false });
});

// Connected again to the Gasho server: what was told while the page was not is read again, and what could not be read
// (the connection dropped on the way) too.
onConnected(() => {
  for (const [machine, r] of Object.entries(runs)) if (r.read || r.error !== undefined) void loadRuns(machine, true);
});

/** Reads a working server's records (again: `again`, once it connected again). */
export async function loadRuns(machine: string, again = false): Promise<void> {
  const cur = runs[machine];
  if (cur?.loading || (cur?.read && !again)) return;
  setRuns(machine, { runs: cur?.runs ?? [], loading: true, read: cur?.read ?? false });
  const r = await sendCommand(machine, { type: "automation.runs", limit: RUNS });
  const now = runs[machine];
  // The records told while they were being read are newer than what was read.
  const told = (now?.runs ?? []).filter((x) => !(cur?.runs ?? []).includes(x));
  if (!r.ok) {
    setRuns(machine, { runs: now?.runs ?? [], loading: false, read: false, error: r.error ?? "記録を読めませんでした。" });
    return;
  }
  setRuns(machine, { runs: told.reduce(withRun, [...(r.automationRuns ?? [])].sort((a, b) => b.at - a.at)), loading: false, read: true });
}

const NO_RUNS: Record<string, RunsState> = {};

/** The records of every working server read so far, by its id. */
export function useRuns(): Record<string, RunsState> {
  return useSyncExternalStore(subscribe, () => runs, () => NO_RUNS);
}

/** Forgets every record (the tests). */
export function resetRuns(): void {
  runs = {};
  notify();
}

const OPENED = "gasho.reactions.opened";
const LAST = "gasho.reactions.last";

let opened: Record<string, number> | undefined;
let last: string | null | undefined;

function readOpened(): Record<string, number> {
  if (opened) return opened;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OPENED) ?? "{}");
    opened =
      saved && typeof saved === "object" && !Array.isArray(saved)
        ? Object.fromEntries(Object.entries(saved).filter((e): e is [string, number] => typeof e[1] === "number"))
        : {};
  } catch {
    opened = {};
  }
  return opened;
}

function writeOpened(next: Record<string, number>): void {
  if (next === opened) return;
  opened = next;
  try {
    localStorage.setItem(OPENED, JSON.stringify(next));
  } catch {
    // kept for this page view only
  }
  notify();
}

/** When the conversations were last opened in this browser, by reactionKey. */
export function useOpened(): Record<string, number> {
  return useSyncExternalStore(subscribe, readOpened);
}

/** The Reactions seen for the first time are taken as read: what they posted before is not new. */
export function seeReactions(keys: readonly string[], now = Date.now()): void {
  writeOpened(withSeen(readOpened(), keys, now));
}

/** The conversation `key` is open: what was posted in it up to now is read; it is the one opened last. */
export function openedNow(key: string, now = Date.now()): void {
  writeOpened({ ...readOpened(), [key]: now });
  if (readLast() === key) return;
  last = key;
  try {
    localStorage.setItem(LAST, key);
  } catch {
    // kept for this page view only
  }
  notify();
}

function readLast(): string | null {
  if (last !== undefined) return last;
  try {
    last = localStorage.getItem(LAST);
  } catch {
    last = null;
  }
  return last;
}

/** The conversation opened last in this browser (its reactionKey), if any. */
export function useLastOpened(): string | null {
  return useSyncExternalStore(subscribe, readLast);
}

/** Forgets what was read from localStorage (the tests). */
export function forgetReads(): void {
  opened = undefined;
  last = undefined;
  notify();
}
