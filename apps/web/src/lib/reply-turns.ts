// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Claude's replies as cards, a turn to a card (4rtofl/Gasho.Epic#361): what the
// conversation shows from one message the person sent to the next goes in one card, its tool calls summed up at the
// end of it. Here: how the rows of the conversation are put into turns, and what a card says of its turn.
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import type { ToolUse, TranscriptItem } from "./transcript-items.ts";
import type { LoadedEntry } from "./transcript-page.ts";

/** What a card's header says of its turn. */
export type ReplyStatus = "generating" | "complete" | "cancelled" | "error";

/**
 * The rows of the conversation, with those of a turn in one card. `prompt`: the message the turn answers; absent for
 * a turn whose message is on a page not loaded yet.
 */
export type ReplySegment = { kind: "row"; item: TranscriptItem } | { kind: "turn"; key: string; prompt?: LoadedEntry; items: TranscriptItem[] };

/**
 * A message the person sent, which starts a turn: not the results of tool calls, nor what Claude told a subagent, nor
 * a message taken in while Claude worked (queued: more of the same turn), nor the mark of an interruption.
 */
export function startsTurn(item: TranscriptItem): LoadedEntry | undefined {
  if (item.kind !== "entry") return undefined;
  const e = item.entry;
  if (e.unreadable || e.interrupted || e.queued || e.isSidechain || e.role !== "user") return undefined;
  return e.blocks.every((b) => b.type === "tool_result") ? undefined : e;
}

/**
 * The rows put into turns. A message the person sent stays a row of its own, and the rows after it, up to the next
 * one, are its turn; a shell command and a compaction stay rows of their own, between turns. A message with nothing
 * after it yet has a turn with no rows, which shows only while Claude works on it.
 */
export function replySegments(items: readonly TranscriptItem[]): ReplySegment[] {
  const out: ReplySegment[] = [];
  let turn: Extract<ReplySegment, { kind: "turn" }> | undefined;
  for (const item of items) {
    const prompt = startsTurn(item);
    if (prompt) {
      out.push({ kind: "row", item });
      turn = { kind: "turn", key: `turn:${item.key}`, prompt, items: [] };
      out.push(turn);
    } else if (item.kind === "shell" || item.kind === "compaction") {
      turn = undefined;
      out.push({ kind: "row", item });
    } else {
      if (!turn) {
        turn = { kind: "turn", key: `turn:${item.key}`, items: [] };
        out.push(turn);
      }
      turn.items.push(item);
    }
  }
  return out;
}

/** A tool call shown in the card's summary: not files Claude sent, nor a subagent's (those show with the subagent's). */
const ownCall = (b: TranscriptBlock, e: { isSidechain?: boolean }): b is ToolUse => b.type === "tool_use" && !b.sent && !e.isSidechain;

/** The rows a card shows in its body: all but Claude's own tool calls, which its summary holds. */
export function replyBody(items: readonly TranscriptItem[]): TranscriptItem[] {
  return items.filter((item) => {
    if (item.kind === "tools") return item.isSidechain;
    if (item.kind !== "entry" || item.entry.unreadable) return true;
    const e = item.entry;
    return !(e.blocks.length > 0 && e.blocks.every((b) => ownCall(b, e)));
  });
}

/**
 * The rows that show under the activity while the agent works (4rtofl/Gasho.Epic#548): those of
 * replyBody, but for its own entries of texts and calls only, which are all steps then (replySteps with `trailing`).
 */
export function workingBody(items: readonly TranscriptItem[]): TranscriptItem[] {
  return replyBody(items).filter((item) => {
    if (item.kind !== "entry" || item.entry.unreadable || !ownEntry(item.entry)) return true;
    const e = item.entry;
    return !e.blocks.every((b) => b.type === "text" || ownCall(b, e));
  });
}

/** Claude's own tool calls in the turn, oldest first. */
export function replyCalls(items: readonly TranscriptItem[]): ToolUse[] {
  const calls: ToolUse[] = [];
  for (const item of items) {
    if (item.kind === "tools") {
      if (!item.isSidechain) calls.push(...item.calls);
    } else if (item.kind === "entry") {
      for (const b of item.entry.blocks) if (ownCall(b, item.entry)) calls.push(b);
    }
  }
  return calls;
}

/**
 * A step of what Claude did in a turn, for the card's activity (4rtofl/Gasho.Epic#471): what it said on the way, or one
 * of its own tool calls (a skill's too).
 */
export type ReplyStep = { kind: "text"; key: string; text: string } | { kind: "call"; key: string; call: ToolUse };

/** A row's blocks (or an entry's), and whether they are Claude's own texts and calls (not a subagent's). */
interface Unit {
  key: string;
  blocks: readonly TranscriptBlock[];
  isSidechain: boolean;
  /** Claude's own entry (texts it wrote are steps or its answer). */
  own: boolean;
}

const ownEntry = (e: LoadedEntry): boolean => e.role === "assistant" && !e.isSidechain && !e.unreadable;

const unitOfItem = (item: TranscriptItem): Unit =>
  item.kind === "entry"
    ? { key: item.key, blocks: item.entry.blocks, isSidechain: item.entry.isSidechain === true, own: ownEntry(item.entry) }
    : item.kind === "tools"
      ? { key: item.key, blocks: item.calls, isSidechain: item.isSidechain, own: false }
      : { key: item.key, blocks: [], isSidechain: false, own: false };

const unitOfEntry = (e: LoadedEntry, i: number): Unit => ({ key: e.uuid || `i${i}`, blocks: e.blocks, isSidechain: e.isSidechain === true, own: ownEntry(e) });

/** Where the last own tool call is (but for those `skipped`): the unit's index and the block's index in it. */
function lastCallOf(units: readonly Unit[], skipped?: (call: ToolUse) => boolean): { unit: number; block: number } | undefined {
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i]!;
    for (let j = u.blocks.length - 1; j >= 0; j--) {
      const b = u.blocks[j]!;
      if (ownCall(b, u) && !skipped?.(b)) return { unit: i, block: j };
    }
  }
  return undefined;
}

function stepsOf(units: readonly Unit[], trailing: boolean): ReplyStep[] {
  const last = lastCallOf(units);
  const steps: ReplyStep[] = [];
  units.forEach((u, i) => {
    u.blocks.forEach((b, j) => {
      if (ownCall(b, u)) steps.push({ kind: "call", key: b.id ?? `${u.key}:${j}`, call: b });
      else if (b.type === "text" && u.own && b.text.trim()) {
        const before = last !== undefined && (i < last.unit || (i === last.unit && j < last.block));
        if (before || trailing) steps.push({ kind: "text", key: `${u.key}:${j}`, text: b.text });
      }
    });
  });
  return steps;
}

/**
 * The steps of a turn's rows, oldest first: Claude's own tool calls, and its texts before the last of them (what it
 * said on the way). Its texts after the last call are its answer, which the card's body shows (activityBody).
 */
export function replySteps(items: readonly TranscriptItem[], trailing = false): ReplyStep[] {
  return stepsOf(items.map(unitOfItem), trailing);
}

/** `gasho-daemon session wait …` in a command, wherever it starts (after `cd … &&`, a path, a pipe). */
const WAIT_COMMAND = /(^|[\s;&|/])gasho-daemon\s+session\s+wait\b/;

/**
 * Whether a call tells Gasho that the agent waits to go on by itself (`gasho-daemon session wait`, which sets
 * SessionInfo.awaiting; 4rtofl/Gasho.Epic#548): a command run in a shell (Claude Code's Bash, Codex's and Antigravity's
 * commands), whatever came of it. It only says the turn is not done: the activity neither shows nor counts it.
 */
export function isWaitCall(call: ToolUse): boolean {
  let input: unknown;
  try {
    input = JSON.parse(call.input);
  } catch {
    // An input that is not JSON: the command as it is.
    return WAIT_COMMAND.test(call.input);
  }
  if (typeof input !== "object" || input === null) return false;
  const command = (input as { command?: unknown }).command;
  const text = typeof command === "string" ? command : Array.isArray(command) ? command.filter((c) => typeof c === "string").join(" ") : undefined;
  return text !== undefined && WAIT_COMMAND.test(text);
}

/** The steps an activity while the agent works shows: all but its calls of `gasho-daemon session wait`. */
export function workingSteps(steps: readonly ReplyStep[]): ReplyStep[] {
  return steps.filter((s) => s.kind !== "call" || !isWaitCall(s.call));
}

/**
 * What the agent wrote after its last call among the steps (those of workingSteps): while it waits to go on, what it
 * wants the person to read (what it decided, what to tell it), which 「いまの様子」 shows whole. Empty when it wrote nothing.
 */
export function saidAfterCalls(steps: readonly ReplyStep[]): string[] {
  const texts: string[] = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i]!;
    if (s.kind === "call") break;
    texts.unshift(s.text);
  }
  return texts;
}

/**
 * The first line of a Markdown text as words, for a fold's heading (「いまの様子」's text while the agent waits): its first
 * line that says something, without the marks of a heading, a list, a quote, emphasis, code or a link. Fences and rules
 * are skipped. Empty when there is none.
 */
export function firstPlainLine(text: string): string {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || /^(`{3,}|~{3,})/.test(line) || /^([-*_])(\s*\1){2,}$/.test(line)) continue;
    const plain = line
      .replace(/^(>\s*)+/, "")
      .replace(/^#{1,6}\s+/, "")
      .replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(`+)(.+?)\1/g, "$2")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(?<![\w*])\*(?!\s)(.+?)\*(?![\w*])/g, "$1")
      .replace(/(?<!\w)_(?!\s)(.+?)_(?!\w)/g, "$1")
      .replace(/~~(.+?)~~/g, "$1")
      .trim();
    if (plain) return plain;
  }
  return "";
}

/** What the agent said last in the steps (the activity's 「いまの様子」 while it works): undefined when it said nothing. */
export function lastSaid(steps: readonly ReplyStep[]): string | undefined {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i]!;
    if (s.kind === "text") return s.text.trim();
  }
  return undefined;
}

/**
 * The steps of a page's entries, as replySteps. `trailing`: the texts after the last call are steps too (a page while
 * Claude works, whose answer is not shown yet).
 */
export function pageSteps(entries: readonly LoadedEntry[], trailing = false): ReplyStep[] {
  return stepsOf(entries.map(unitOfEntry), trailing);
}

/**
 * The rows a card shows in its body under the activity (4rtofl/Gasho.Epic#471): those of replyBody, but for Claude's
 * own entries whose texts all come before its last tool call (the activity shows them as steps). What else an entry
 * holds (an image, files sent) keeps it in the body. `waited`: the turn ended waiting to go on, and what it wrote before
 * its calls of `gasho-daemon session wait` (the last calls of a turn, as the agents are told) is its answer.
 */
export function activityBody(items: readonly TranscriptItem[], waited = false): TranscriptItem[] {
  const units = items.map(unitOfItem);
  const last = lastCallOf(units, waited ? isWaitCall : undefined);
  const body = replyBody(items);
  if (!last) return body;
  const at = new Map(items.map((item, i) => [item, i]));
  return body.filter((item) => {
    const i = at.get(item)!;
    const u = units[i]!;
    if (!u.own || i > last.unit) return true;
    const stepsOnly = u.blocks.every((b, j) => (b.type === "text" ? i < last.unit || j < last.block : ownCall(b, u)));
    return !stepsOnly;
  });
}

/** Claude's own tool calls among entries (a page's). */
export function callsOf(entries: readonly TranscriptEntry[]): ToolUse[] {
  return entries.flatMap((e) => e.blocks.filter((b): b is ToolUse => ownCall(b, e)));
}

/** The entries of a turn's rows. */
export function entriesOf(items: readonly TranscriptItem[]): LoadedEntry[] {
  return items.flatMap((item) => (item.kind === "entry" ? [item.entry] : []));
}

/** Claude's own texts, in order (not its subagents'). */
function replyTexts(entries: readonly TranscriptEntry[]): string[] {
  return entries.flatMap((e) =>
    e.role === "assistant" && !e.isSidechain ? e.blocks.flatMap((b) => (b.type === "text" && b.text.trim() ? [b.text] : [])) : [],
  );
}

/** What the copy button copies: the Markdown of Claude's texts in the turn, a blank line between them. */
export function replyMarkdown(entries: readonly TranscriptEntry[]): string {
  return replyTexts(entries).join("\n\n");
}

/** Claude Code writes an error of the API (a model overloaded, a request refused) as Claude's text, beginning so. */
const API_ERROR = /^\s*API Error\b/;

/**
 * The state of a turn. `generating`: it is the latest and the session is at its work. Otherwise, cancelled once the
 * person interrupted it (Claude Code's "[Request interrupted by user]"), an error when Claude's last text is an error of
 * the API, and complete.
 */
export function replyStatus(entries: readonly TranscriptEntry[], generating: boolean): ReplyStatus {
  if (generating) return "generating";
  if (entries.some((e) => e.interrupted)) return "cancelled";
  const last = replyTexts(entries).at(-1);
  return last !== undefined && API_ERROR.test(last) ? "error" : "complete";
}

/** What regenerating sends again: the text the person sent; undefined when it had no text (only images). */
export function promptText(entry: TranscriptEntry | undefined): string | undefined {
  const text = entry?.blocks
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n\n")
    .trim();
  return text || undefined;
}

/** The model's name for a card: Claude Code's ("Opus 5.5"), without "(default)". */
export function modelLabel(model: string | undefined): string | undefined {
  const name = model?.replace(/\s*\(default\)\s*$/i, "").trim();
  return name || undefined;
}
