// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Removing a worktree with its sessions (worktree.remove): whether it can be, which sessions end with it, and whether
// the screen shows it (it then goes to the home screen). Shared by the sidebar's menu and the plugin SDK. With the Beta
// feature worktree-remove-background, the sidebar's menu removes in the background (removeInTurn).
import { useSyncExternalStore } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import type { Route } from "./route.ts";

/** The worktrees (their worktreeKey) being removed in the background, from when it was asked until it is over. */
let removing: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
/** Each working server's last removal, settled: the next one starts once it is. */
const turns = new Map<string, Promise<void>>();

function setRemoving(next: ReadonlySet<string>): void {
  removing = next;
  for (const l of listeners) l();
}

/**
 * Runs `remove` once the removals asked before it on the same working server are over: two git commands at once in one
 * repository can find its lock files taken. The worktree `key` is being removed until it is over, failed or not.
 */
export function removeInTurn<T>(machine: string, key: string, remove: () => Promise<T>): Promise<T> {
  setRemoving(new Set([...removing, key]));
  // Over before the caller is answered: a dialog it opens again finds the worktree no longer being removed.
  const run = (turns.get(machine) ?? Promise.resolve()).then(remove).finally(() => {
    const next = new Set(removing);
    next.delete(key);
    setRemoving(next);
  });
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  turns.set(machine, settled);
  void settled.then(() => {
    if (turns.get(machine) === settled) turns.delete(machine);
  });
  return run;
}

/** Whether the worktree `key` is being removed in the background. */
export const isRemoving = (key: string): boolean => removing.has(key);

export function useRemovingWorktrees(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => removing,
  );
}

/** Why the worktree cannot be removed, for people; undefined when it can. `repo`: its repository's folder. */
export function removeWorktreeProblem(machine: MachineInfo, worktree: { path: string; repo?: string }): string | undefined {
  if (!worktree.repo) return "git のリポジトリの外のフォルダーは、Gasho からは削除できません。";
  if (worktree.path === worktree.repo) return "リポジトリの main の worktree（リポジトリのフォルダーそのもの）は削除できません。";
  if (!machine.connected) return `${machine.name} はオフラインです。`;
  if (!machine.canRemoveWorktree) return `${machine.name} の gasho-daemon は古いため、worktree を削除できません。gasho-daemon を更新してください。`;
  return undefined;
}

export const isInsideFolder = (dir: string, root: string): boolean => dir === root || dir.startsWith(root.endsWith("/") ? root : `${root}/`);

/** The sessions that end with the worktree: those whose folder is in it, started from Gasho or outside it. */
export function sessionsInWorktree(machine: MachineInfo, path: string): SessionInfo[] {
  return machine.sessions.filter((s) => isInsideFolder(s.cwd, path));
}

/** Whether `route` shows the worktree: its page or tabs, or one of `sessions` (those in it, as they were before it went). */
export function showsWorktree(route: Route, machine: string, path: string, sessions: readonly string[]): boolean {
  if (route.name === "worktree") return route.machine === machine && route.path === path;
  if (route.name === "session") return route.machine === machine && sessions.includes(route.sessionId);
  return false;
}
