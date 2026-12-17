// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the tests of the agents' reply cards share: the session screen opened on a conversation with its turns, as
// gasho-daemon lists them, so that it shows the pages (SessionPages), where the cards are.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { MachineInfo, PluginInfo, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { App } from "@/App";
import { connectHub, type Hub, machine, session } from "./hub";

/** The text of an entry's text blocks, as a turn's prompt holds it. */
const textOf = (e: TranscriptEntry) =>
  e.blocks
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .slice(0, 300);

/**
 * The turns gasho-daemon lists for a conversation: one at each message the person sent (not the results of tool
 * calls, nor a message taken in while the agent worked, nor the mark of an interruption, nor a subagent's, nor what a
 * shell command printed), a shell command with its "!".
 */
export function turnsOf(entries: readonly TranscriptEntry[]): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];
  entries.forEach((e, index) => {
    if (e.role !== "user" || e.interrupted || e.queued || e.isSidechain) return;
    if (e.blocks.every((b) => b.type === "tool_result")) return;
    const text = textOf(e);
    if (text.startsWith("<bash-stdout>")) return;
    const shell = /^<bash-input>([\s\S]*)<\/bash-input>$/.exec(text);
    turns.push({ index, uuid: e.uuid, prompt: shell ? `!${shell[1]}` : text });
  });
  return turns;
}

export interface PagesOptions {
  /**
   * The session's id, "s1" if not given: another for another conversation in the same test, as the store keeps what
   * it read of each.
   */
  sessionId?: string;
  /** The session's fields over those of a session named 作業 with Opus 5.5. */
  session?: Partial<SessionInfo>;
  machine?: Partial<MachineInfo>;
  plugins?: PluginInfo[];
  /** The turns, if not those turnsOf lists. */
  turns?: TranscriptTurn[];
}

/** The session of machine "m1", as PagesOptions says. */
export const pagesSession = (o: PagesOptions = {}) => session(o.sessionId ?? "s1", { name: "作業", model: "Opus 5.5", ...o.session });

/**
 * Opens the session screen on the conversation, with its turns: its latest page shows. Whatever was drawn before is
 * taken away first, so that a test can open another conversation.
 */
export async function openPages(entries: TranscriptEntry[], o: PagesOptions = {}): Promise<Hub> {
  cleanup();
  const sessionId = o.sessionId ?? "s1";
  location.hash = `#/s/m1/${sessionId}`;
  const hub = await connectHub({ machines: [machine("m1", [pagesSession(o)], o.machine)], ...(o.plugins ? { plugins: o.plugins } : {}) });
  render(<App />);
  const turns = o.turns ?? turnsOf(entries);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId, entries, start: 0, total: entries.length, turns });
  if (turns.length > 0) await screen.findByText(`${turns.length} / ${turns.length}`);
  return hub;
}

/** Changes the session as gasho-daemon tells it (its state, what it waits for). */
export async function changeSession(hub: Hub, change: Partial<SessionInfo>, o: PagesOptions = {}): Promise<void> {
  await hub.say({ type: "machine", machine: machine("m1", [pagesSession({ ...o, session: { ...o.session, ...change } })], o.machine) });
}

/** Adds entries to the conversation, with the turns they begin, as gasho-daemon sends them. */
export async function appendEntries(hub: Hub, before: readonly TranscriptEntry[], entries: TranscriptEntry[], sessionId = "s1"): Promise<void> {
  await hub.say({ type: "transcript.append", machine: "m1", sessionId, entries });
  const known = turnsOf(before).length;
  for (const turn of turnsOf([...before, ...entries]).slice(known)) {
    await hub.say({ type: "transcript.turn", machine: "m1", sessionId, turn });
  }
  await act(async () => {});
}
