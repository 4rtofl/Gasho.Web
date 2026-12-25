// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Starting a session from Gasho's screen, by every way there is: the launch form, a worktree's "＋", a category's "＋" and
// a plugin's useLaunchSession; and opening a conversation again, from "過去の会話" and a plugin's useResumeSession.
import { useSyncExternalStore } from "react";
import type { AgentKind, CommandResult, EffortLevel, SessionModel, SessionProfile } from "@gasho/protocol";
import { launchAgentField } from "./agents.ts";
import { go, pageOf, parseHash, type Route, useRoute } from "./route.ts";
import { getAppState, sendCommand } from "./store.ts";

/** How long to wait for a new session, a little longer than the Gasho server does. */
const LAUNCH_WAIT_MS = 60_000;

export interface LaunchInput {
  cwd: string;
  name?: string;
  trust?: boolean;
  /** The agent to start: Claude Code when absent. */
  agent?: AgentKind;
  /** The model and the effort level to start with: the Gasho server's defaults when absent. */
  model?: SessionModel;
  effort?: EffortLevel;
  /** The kind of session to start (a chat): an ordinary one when absent. */
  profile?: SessionProfile;
  /** The agent's account to start with: its default when absent. */
  account?: string;
}

const takesTables = (machine: string): boolean => getAppState().machines.find((m) => m.id === machine)?.canLaunchTables === true;

function launchSession(machine: string, input: LaunchInput): Promise<CommandResult> {
  return sendCommand(
    machine,
    {
      type: "session.launch",
      cwd: input.cwd,
      name: input.name,
      ...(input.trust ? { trust: true } : {}),
      ...launchAgentField(input.agent ?? "claude"),
      ...(input.model ? { model: input.model } : {}),
      ...(input.effort ? { effort: input.effort } : {}),
      ...(input.profile ? { profile: input.profile } : {}),
      ...(input.account ? { account: input.account } : {}),
      // The screen draws gasho-ui's data-table in replies: the session is told it may answer with one. Only where
      // gasho-daemon says it takes it: an older one refuses a session.launch with a field it does not know.
      ...(takesTables(machine) ? { tables: true } : {}),
    },
    LAUNCH_WAIT_MS,
  );
}

/** How long to wait for a conversation opened again (session.resume): a little longer than the Gasho server waits for Claude Code to start. */
const RESUME_WAIT_MS = 50_000;

/**
 * Opens a conversation again (session.resume), as "過去の会話" and a plugin's useResumeSession do. `account`: the
 * account it runs with; without it, the one it ran with, if gasho-daemon knows it.
 */
export function resumeSession(machine: string, sessionId: string, account?: string): Promise<CommandResult> {
  return sendCommand(machine, { type: "session.resume", sessionId, ...(account ? { account } : {}) }, RESUME_WAIT_MS);
}

/** The one way the screen starts a session. */
export const useSessionLauncher = () => launchSession;

/**
 * A launch under way from a worktree's "＋" (useWorktreeLaunch), from that of a heading of the sidebar (App's
 * launchIn) or from the launch form (views/launch.tsx), with the page it was begun on (pageOf): the session it starts
 * opens only while that page is shown. Once another page opens, the launch is dropped: the worktree's "＋" no longer
 * spins, and the session it starts does not open. When the page goes because the session open on it, or its worktree,
 * was removed (leaveRemovedSession), the launch moves to the page shown in its place, and goes on there.
 */
interface WorktreeLaunch {
  id: number;
  /** The worktree whose "＋" spins (its id): absent for a heading's and the form's, which tell themselves that it is under way. */
  worktree?: string;
  page: string;
}

let worktreeLaunches: readonly WorktreeLaunch[] = [];
const launchListeners = new Set<() => void>();
let lastLaunch = 0;

const pageShown = () => pageOf(parseHash(location.hash));

function setLaunches(next: readonly WorktreeLaunch[]): void {
  worktreeLaunches = next;
  for (const l of launchListeners) l();
}

function subscribeLaunches(l: () => void): () => void {
  launchListeners.add(l);
  return () => launchListeners.delete(l);
}

function dropHidden(): void {
  const page = pageShown();
  if (worktreeLaunches.some((l) => l.page !== page)) setLaunches(worktreeLaunches.filter((l) => l.page === page));
}

/** Begins a launch from the page shown, from the "＋" of the worktree `worktree` (its id) if given: its id, for endWorktreeLaunch. */
export function beginWorktreeLaunch(worktree?: string): number {
  if (lastLaunch === 0) window.addEventListener("hashchange", dropHidden);
  const id = ++lastLaunch;
  setLaunches([...worktreeLaunches, { id, worktree, page: pageShown() }]);
  return id;
}

/** Ends the launch `id`: whether its page is still shown, so that what it started opens there. */
export function endWorktreeLaunch(id: number): boolean {
  const launch = worktreeLaunches.find((l) => l.id === id);
  if (!launch) return false;
  setLaunches(worktreeLaunches.filter((l) => l !== launch));
  return launch.page === pageShown();
}

/** Whether a launch from the "＋" of the worktree `worktree` (its id) is under way from the page shown. */
export function useWorktreeLaunching(worktree: string): boolean {
  const page = pageOf(useRoute());
  return useSyncExternalStore(subscribeLaunches, () => worktreeLaunches).some((l) => l.worktree === worktree && l.page === page);
}

/**
 * Opens `to` in place of the page of the session or the worktree just removed, as the history's current entry: the
 * launches under way from that page go on in `to`.
 */
export function leaveRemovedSession(to: Route): void {
  const from = pageShown();
  const page = pageOf(to);
  if (worktreeLaunches.some((l) => l.page === from)) setLaunches(worktreeLaunches.map((l) => (l.page === from ? { ...l, page } : l)));
  go(to, { replace: true });
}
