// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sessions whose tab still owes its bubble 「✋質問」 (components/question-bubble; the Beta feature
// tab-question-bubble, 4rtofl/Gasho.Epic#958). A session owes one when it comes to wait for an answer (a question of
// Claude's, or a permission it asks for) while this page is open: not when it was already waiting as the page first saw
// it, its orange dot tells. It owes it until its tab has shown it, on whichever worktree's tabs, once in view; and no
// longer once it stops waiting. So it shows once each time the session comes to wait. While the Beta feature is Off, none
// owes one.
import { useSyncExternalStore } from "react";
import { betaEnabled, TAB_QUESTION_BUBBLE } from "@/lib/beta";
import { getAppState, subscribeAppState } from "@/lib/store";

const key = (machine: string, sessionId: string) => `${machine}\u001f${sessionId}`;

/** Whether each session was waiting at the last state seen; a session not in it was not seen (or has gone). */
const waitedBefore = new Map<string, boolean>();
const owed = new Set<string>();
const listeners = new Set<() => void>();
let following = 0;
let unsubscribe: (() => void) | undefined;

function follow(): void {
  const state = getAppState();
  const on = betaEnabled(state.beta, TAB_QUESTION_BUBBLE);
  const seen = new Set<string>();
  let moved = false;
  for (const m of state.machines) {
    for (const s of m.sessions) {
      const k = key(m.id, s.sessionId);
      seen.add(k);
      const was = waitedBefore.get(k);
      // Not while its working server is away: what it said last may be stale. Its status as said is still kept, so that
      // a session that waited on while the working server was away does not owe a bubble when it is back.
      const waiting = m.connected && s.status === "waiting";
      if (waiting && was === false && on && !owed.has(k)) {
        owed.add(k);
        moved = true;
      } else if (!waiting && owed.delete(k)) moved = true;
      waitedBefore.set(k, s.status === "waiting");
    }
  }
  for (const k of waitedBefore.keys()) if (!seen.has(k)) waitedBefore.delete(k);
  for (const k of owed) {
    if (on && seen.has(k)) continue;
    owed.delete(k);
    moved = true;
  }
  if (moved) for (const l of listeners) l();
}

/**
 * Starts following the sessions' state, as the app starts (App): a session may come to wait before its tab is drawn,
 * on a worktree not open. Returns what stops it, once each start has been stopped.
 */
export function followQuestionBubbles(): () => void {
  if (following++ === 0) {
    follow();
    unsubscribe = subscribeAppState(follow);
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--following > 0) return;
    unsubscribe?.();
    unsubscribe = undefined;
  };
}

/** Whether the session's tab owes its bubble. */
export function owesQuestionBubble(machine: string, sessionId: string): boolean {
  return owed.has(key(machine, sessionId));
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** owesQuestionBubble, drawn again when it changes. */
export function useOwesQuestionBubble(machine: string, sessionId: string): boolean {
  return useSyncExternalStore(subscribe, () => owesQuestionBubble(machine, sessionId));
}

/** The tab has shown it: it is not owed again until the session comes to wait once more. */
export function questionBubbleShown(machine: string, sessionId: string): void {
  if (!owed.delete(key(machine, sessionId))) return;
  for (const l of listeners) l();
}
