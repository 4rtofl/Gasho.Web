// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The agents' replies as cards, a turn to a card (4rtofl/Gasho.Epic#361): a page of the conversation (SessionPages)
// shows one instruction of the person's and the agent's answer to it in a card, with what it did on the way as steps.
// Here: what a card says of its turn.
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import type { ToolUse } from "./transcript-items.ts";
import type { LoadedEntry } from "./transcript-page.ts";

/** What a card's header says of its turn. */
export type ReplyStatus = "generating" | "complete" | "cancelled" | "error";

/** A tool call shown in the card's summary: not files Claude sent, nor a subagent's (those show with the subagent's). */
const ownCall = (b: TranscriptBlock, e: { isSidechain?: boolean }): b is ToolUse => b.type === "tool_use" && !b.sent && !e.isSidechain;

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

const unitOfEntry = (e: LoadedEntry, i: number): Unit => ({ key: e.uuid || `i${i}`, blocks: e.blocks, isSidechain: e.isSidechain === true, own: ownEntry(e) });

/** Where the last own tool call is: the unit's index and the block's index in it. */
function lastCallOf(units: readonly Unit[]): { unit: number; block: number } | undefined {
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i]!;
    for (let j = u.blocks.length - 1; j >= 0; j--) {
      const b = u.blocks[j]!;
      if (ownCall(b, u)) return { unit: i, block: j };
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
 * The steps of a page's entries, oldest first: the agent's own tool calls, and its texts before the last of them (what
 * it said on the way); its texts after the last call are its answer. `trailing`: those are steps too (a page while the
 * agent works, whose answer is not shown yet).
 */
export function pageSteps(entries: readonly LoadedEntry[], trailing = false): ReplyStep[] {
  return stepsOf(entries.map(unitOfEntry), trailing);
}

/** Claude's own tool calls among entries (a page's). */
export function callsOf(entries: readonly TranscriptEntry[]): ToolUse[] {
  return entries.flatMap((e) => e.blocks.filter((b): b is ToolUse => ownCall(b, e)));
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
