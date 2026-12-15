// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the chat box of each session holds, kept while Gasho is open: going to another screen and back (another
// session, the home screen, or a panel on a phone) finds the box as it was left. That is the text being written, the
// files attached, the texts sent before (↑ recalls them), the model, effort, ultracode and fast mode picked to switch
// when sending, and the messages sent whose result never came. Kept in memory only: reloading the page starts afresh.
import { useCallback, useEffect, useSyncExternalStore, type RefObject } from "react";
import type { EffortLevel, SessionModel } from "@gasho/protocol";
import { createPromptDraft, type PromptDraftStore } from "@/components/ui/prompt-input";
import { caretIn, putCaret } from "./markdown-editor";
import type { SentAs } from "./pending";

/** What is picked in the chat box, to switch (for this session only) when the next message is sent. */
export interface Picks {
  model?: SessionModel;
  effort?: EffortLevel;
  ultracode?: boolean;
  fast?: boolean;
  /** For a session of an agent with its own models (Codex): one of them, and one of its effort levels. */
  agentModel?: string;
  agentEffort?: string;
}

/**
 * A message sent from the chat box whose result never came: the connection to the Gasho server closed first. It may
 * have been typed into the session, so it is put back in the box only when asked.
 */
export interface Unsent {
  id: string;
  /** Its text that has not been put back in the box (empty once it has). */
  text: string;
  /** The files sent with it that have not been put back in the box. */
  files: File[];
  /** As it was sent: to find it in the conversation should it show there (see lib/pending's recordedAsSent). */
  sent: SentAs;
}

interface Draft {
  prompt: PromptDraftStore;
  picks: Picks;
  unsent: Unsent[];
  listeners: Set<() => void>;
  /** The chat box on screen (see useDraftBox). */
  box?: HTMLElement;
  /** Where the cursor was in the box when the session got its new id (see moveDraft). */
  caret?: [anchor: number, head: number];
}

/** Keyed by transcriptKey(machine, sessionId). */
const drafts = new Map<string, Draft>();

function draftOf(key: string): Draft {
  let d = drafts.get(key);
  if (!d) {
    d = { prompt: createPromptDraft(), picks: {}, unsent: [], listeners: new Set() };
    drafts.set(key, d);
  }
  return d;
}

/**
 * Whether some session's chat box holds something not sent: text or files, or a message whose result never came (what
 * was sent before and what is picked are kept elsewhere too, or cheap to pick again). Reloading the page would lose it
 * (lib/server-update.ts).
 */
export function hasDrafts(): boolean {
  for (const d of drafts.values()) {
    const v = d.prompt.get();
    if (v.text.trim() !== "" || v.attachments.length > 0 || d.unsent.length > 0) return true;
  }
  return false;
}

/**
 * After /clear the session goes on under a new id: so does its chat box. One kept under `to` before is of a session that
 * has ended (whose conversation this one opened again), so the box of the session that runs takes its place.
 */
export function moveDraft(from: string, to: string): void {
  const d = drafts.get(from);
  if (!d) return;
  // Being typed in: the box drawn for the new id takes the cursor where it was, and the typing goes on there.
  const caret = d.box && caretIn(d.box);
  if (caret) d.caret = caret;
  // A message whose result never came and that waited in the session is typed into the new conversation: it is looked
  // for from its first entry, as lib/pending's movePending does.
  if (d.unsent.length > 0) d.unsent = d.unsent.map((u) => ({ ...u, sent: { ...u.sent, after: 0 } }));
  drafts.delete(from);
  drafts.set(to, d);
}

/** Ties a session's chat box (the element of `ref`) to its draft, and puts the cursor back in it after moveDraft. */
export function useDraftBox(key: string, ref: RefObject<HTMLElement | null>): void {
  const d = draftOf(key);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    d.box = box;
    const caret = d.caret;
    delete d.caret;
    if (caret) putCaret(box, caret);
    return () => {
      if (d.box === box) delete d.box;
    };
  }, [d, ref]);
}

/** The text, files and sent texts of a session's chat box (PromptInput's `draft`). */
export function promptDraft(key: string): PromptDraftStore {
  return draftOf(key).prompt;
}

/** One of what a session's chat box holds, and how to change it, kept up to date in a component. */
function useDraftPart<K extends "picks" | "unsent">(key: string, part: K): [Draft[K], (change: (v: Draft[K]) => Draft[K]) => void] {
  const d = draftOf(key);
  const subscribe = useCallback(
    (l: () => void) => {
      d.listeners.add(l);
      return () => d.listeners.delete(l);
    },
    [d],
  );
  const value = useSyncExternalStore(subscribe, () => d[part]);
  const update = useCallback(
    (change: (v: Draft[K]) => Draft[K]) => {
      const next = change(d[part]);
      if (next === d[part]) return;
      d[part] = next;
      for (const l of d.listeners) l();
    },
    [d, part],
  );
  return [value, update];
}

/**
 * What is picked in a session's chat box, and how to change it. A change made after the box has gone (when the
 * answer to a message sent from it comes) is kept too.
 */
export function usePicks(key: string): [Picks, (change: (p: Picks) => Picks) => void] {
  return useDraftPart(key, "picks");
}

/**
 * The messages sent from a session's chat box whose result never came, oldest first, and how to change them. One
 * added after the box has gone (another session was opened while it was being sent) is kept too.
 */
export function useUnsent(key: string): [Unsent[], (change: (u: Unsent[]) => Unsent[]) => void] {
  return useDraftPart(key, "unsent");
}
