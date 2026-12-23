// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The conversations open outside Gasho that were open in a worktree when the banner above its tabs was closed (see
// outside-sessions), by worktree: while only they are open, the banner stays closed. Kept in this browser's
// localStorage (lib/stored); a private window or blocked storage keeps them for this page view only.
import { useCallback } from "react";
import { changeStored, readStored, useStored } from "./stored.ts";

const KEY = "gasho.outsideSessions.dismissed";
/** Worktrees kept at most: the one closed longest ago goes first. */
const MAX = 100;

interface Dismissed {
  /** See worktreeId. */
  worktree: string;
  sessions: string[];
}

const valid = (x: unknown): x is Dismissed => {
  const d = x as Partial<Dismissed> | null;
  return typeof d?.worktree === "string" && Array.isArray(d.sessions) && d.sessions.every((id) => typeof id === "string");
};

const parse = (saved: unknown): Dismissed[] => (Array.isArray(saved) ? saved.filter(valid) : []);

const NONE: string[] = [];

const sessionsOf = (list: Dismissed[], worktree: string): string[] => list.find((d) => d.worktree === worktree)?.sessions ?? NONE;

/** The conversations open when the banner of this worktree was last closed (none: it was not). */
export const dismissedOutside = (worktree: string): string[] => sessionsOf(readStored(KEY, parse), worktree);

export function dismissOutside(worktree: string, sessions: string[]): void {
  changeStored(KEY, parse, (list) => [{ worktree, sessions }, ...list.filter((d) => d.worktree !== worktree)].slice(0, MAX));
}

/** dismissedOutside of this worktree, and a way to close its banner over the conversations open now. */
export function useDismissedOutside(worktree: string): [string[], (sessions: string[]) => void] {
  const sessions = sessionsOf(useStored(KEY, parse), worktree);
  return [sessions, useCallback((ids: string[]) => dismissOutside(worktree, ids), [worktree])];
}
