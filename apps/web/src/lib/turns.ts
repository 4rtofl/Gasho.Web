// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The conversation a turn at a time, for the session screen (4rtofl/Gasho.Epic#312;
// Gasho.Hub's docs/session-paging.md). gasho-daemon lists the turns of the whole conversation (TranscriptTurn): where
// each starts, its instruction, and its title once its work is done. The entries loaded are cut where the turns start;
// a turn whose entries are not all loaded is read by loading older pages. The skills used in a turn are found in its
// entries, for their tags (4rtofl/Gasho.Epic#322).
import type { MachineHookEvent, SessionInfo, SkillInfo, TranscriptBlock, TranscriptTurn } from "@gasho/protocol";
import type { LoadedEntry } from "./transcript-page.ts";

/**
 * What a turn's tick and page show. work: the latest turn, while Claude works on it. wait: the latest turn, while
 * Claude waits for the person's answer (a permission, a question). none: one without a title (from before the titles,
 * or one Haiku could not title).
 */
/** `post`: not a turn, but a post among them (a Reaction's run in its conversation, 4rtofl/Gasho.Epic#823). */
export type TurnState = "done" | "ask" | "progress" | "work" | "wait" | "none" | "post";

export const TURN_COLORS: Record<TurnState, string> = {
  done: "#56d364",
  ask: "#79b8ff",
  wait: "#79b8ff",
  work: "#e3b341",
  progress: "#e3b341",
  none: "#8a8a93",
  post: "#79c0ff",
};

export const TURN_LABELS: Record<TurnState, string> = {
  done: "完了",
  ask: "確認",
  wait: "確認",
  work: "作業中",
  progress: "途中",
  none: "",
  post: "投稿",
};

/** Turns told one by one (transcript.turn) join the list: one of the same instruction, or starting at the same entry, is replaced. */
export function withTurn(turns: readonly TranscriptTurn[], turn: TranscriptTurn): TranscriptTurn[] {
  const rest = turns.filter((t) => t.uuid !== turn.uuid && t.index !== turn.index);
  const at = rest.findIndex((t) => t.index > turn.index);
  return at < 0 ? [...rest, turn] : [...rest.slice(0, at), turn, ...rest.slice(at)];
}

export function turnState(turn: TranscriptTurn, latest: boolean, status: SessionInfo["status"] | undefined): TurnState {
  if (latest && status === "busy") return "work";
  if (latest && status === "waiting") return "wait";
  return turn.title?.state ?? "none";
}

/**
 * Slash commands that begin no turn when sent alone: gasho-daemon begins the next instruction's turn at the notes of
 * /model and /effort (Gasho.Daemon's turns.rs) and shows nothing of /rename and /name (transcript.rs); /clear goes on
 * in a new conversation.
 */
const NO_TURN = new Set(["/model", "/effort", "/rename", "/name", "/clear"]);

/** Whether a message sent to a stopped session begins a turn of its own. */
export function beginsTurn(text: string): boolean {
  return !NO_TURN.has(text.trim().split(/\s+/, 1)[0] ?? "");
}

/** What a turn is called in the ticks and the list: its title, else the first sentence of its reply, else its instruction. */
export function headingOf(turn: TranscriptTurn): string {
  return turn.title?.text ?? turn.answer ?? turn.prompt;
}

/** A pause of this long before a turn shows as a gap among the ticks, and as a line in the list. */
export const GAP_MS = 3600_000;

const timeOf = (ts: string | undefined): number | undefined => {
  const t = ts ? Date.parse(ts) : Number.NaN;
  return Number.isFinite(t) ? t : undefined;
};

/** Whether the person paused an hour or more before turn `i`. */
export function gapBefore(turns: readonly TranscriptTurn[], i: number): boolean {
  const before = timeOf(turns[i - 1]?.endTs ?? turns[i - 1]?.ts);
  const at = timeOf(turns[i]?.ts);
  return before !== undefined && at !== undefined && at - before >= GAP_MS;
}

/** Minutes from a turn's instruction to its last entry (at least 1). */
export function minutesOf(turn: TranscriptTurn): number | undefined {
  const from = timeOf(turn.ts);
  const to = timeOf(turn.endTs);
  return from === undefined || to === undefined ? undefined : Math.max(1, Math.round((to - from) / 60_000));
}

/**
 * The entries of turn `i`, from those loaded (`start` is the index of entries[0]); undefined while some of them are
 * not loaded. The latest turn has all the entries after its start.
 */
export function turnEntries(
  turns: readonly TranscriptTurn[],
  i: number,
  entries: readonly LoadedEntry[],
  start: number,
): LoadedEntry[] | undefined {
  const turn = turns[i];
  if (!turn || turn.index < start) return undefined;
  const end = turns[i + 1]?.index;
  return entries.slice(turn.index - start, end === undefined ? undefined : end - start);
}

const texts = (blocks: readonly TranscriptBlock[]): string =>
  blocks
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim();

/** What a page shows of its turn's entries. */
export interface PageParts {
  /** The instruction: the person's message. Absent for a slash or shell command, whose page shows its entries as they are. */
  prompt?: LoadedEntry;
  /** What the person sent during the work, which Claude took in (TranscriptEntry.queued). */
  added: LoadedEntry[];
  /**
   * Where a Stop hook kept Claude from ending the turn and Claude went on (TranscriptEntry.stopBlocked), oldest first,
   * each with Claude's last text before it: shown whole before the answer.
   */
  stops: { answer?: LoadedEntry }[];
  /** Claude's last text (after the last stop): the answer the page shows whole. */
  answer?: LoadedEntry;
  /** The rest, in order: what 「途中の発言を見る」 opens. */
  steps: LoadedEntry[];
  /** How many of the rest are Claude's texts, and how many tool calls Claude made. */
  said: number;
  tools: number;
  /** The tool call made last, while the turn is at work. */
  lastTool?: Extract<TranscriptBlock, { type: "tool_use" }>;
  /**
   * The files Claude sent in the turn (its calls of SendUserFile, not a subagent's), shown with the answer as the
   * conversation shows them: `sent` those sent before the answer, `sentAfter` those sent with it or after it.
   */
  sent: SentCall[];
  sentAfter: SentCall[];
}

/** A call of SendUserFile, with the files it sent. */
export type SentCall = Extract<TranscriptBlock, { type: "tool_use" }> & { sent: NonNullable<Extract<TranscriptBlock, { type: "tool_use" }>["sent"]> };

/** `typed`: the turn began with a skill typed after "/" (typedSkill), whose note is its instruction. */
export function pageParts(entries: readonly LoadedEntry[], uuid: string, typed = false): PageParts {
  const own = (e: LoadedEntry) => !e.isSidechain && !e.unreadable;
  const first = entries.find((e) => e.uuid === uuid);
  const message = first?.role === "user" && !first.blocks.some((b) => b.type === "text" && b.text.trimStart().startsWith("<bash-"));
  const prompt = message || (typed && first?.role === "system") ? first : undefined;
  const added = entries.filter((e) => own(e) && e.role === "user" && e.queued === true);
  const stops: PageParts["stops"] = [];
  let answer: LoadedEntry | undefined;
  for (const e of entries) {
    if (!own(e)) continue;
    if (e.stopBlocked) {
      // Stops with no text of Claude's between are one.
      if (answer || stops.length === 0) stops.push({ answer });
      answer = undefined;
    } else if (e.role === "assistant" && texts(e.blocks)) {
      answer = e;
    }
  }
  const steps = entries.filter((e) => e !== prompt && e !== answer && !added.includes(e) && !stops.some((s) => s.answer === e));
  let said = 0;
  let tools = 0;
  let lastTool: PageParts["lastTool"];
  for (const e of steps) {
    if (e.role === "assistant" && own(e) && texts(e.blocks)) said++;
    for (const b of e.blocks) {
      if (b.type === "tool_use" && !b.sent) {
        tools++;
        lastTool = b;
      }
    }
  }
  const sent: SentCall[] = [];
  const sentAfter: SentCall[] = [];
  let past = false;
  for (const e of entries) {
    if (e === answer) past = true;
    if (!own(e) || e.role !== "assistant") continue;
    for (const b of e.blocks) if (b.type === "tool_use" && b.sent) (past ? sentAfter : sent).push(b as SentCall);
  }
  return { prompt, added, stops, answer, steps, said, tools, lastTool, sent, sentAfter };
}

/** The tool Claude Code runs a skill with: its input is { skill, args }, its result "Launching skill: <name>". */
export const SKILL_TOOL = "Skill";

/**
 * The skill and its arguments in the input of a call of SKILL_TOOL. An input longer than gasho-daemon's limit is cut
 * and no longer parses: the name is read from what is left.
 */
export function skillCall(input: string): { skill: string; args: string } | undefined {
  try {
    const o = JSON.parse(input) as { skill?: unknown; args?: unknown };
    if (typeof o.skill === "string" && o.skill) return { skill: o.skill, args: typeof o.args === "string" ? o.args.trim() : "" };
    return undefined;
  } catch {
    const m = /"skill"\s*:\s*"([^"\\]+)"/.exec(input);
    return m ? { skill: m[1]!, args: "" } : undefined;
  }
}

/** What a call of SKILL_TOOL says on its line, in place of its input: "pr-draft --repo Gasho.Web". None for another tool. */
export function skillLine(call: { name: string; input: string }): string | undefined {
  const c = call.name === SKILL_TOOL ? skillCall(call.input) : undefined;
  return c && (c.args ? `${c.skill} ${c.args}` : c.skill);
}

/** What the result of a call of SKILL_TOOL says ("Launching skill: pr-draft"), in words: "pr-draft を始めました". */
export function skillResultText(content: string): string {
  const m = /^\s*Launching skill:\s*(\S[\s\S]*?)\s*$/.exec(content);
  return m ? `${m[1]} を始めました` : content;
}

/** A session's skills by name (session.skills), as the pages look them up. */
export type SkillIndex = ReadonlyMap<string, SkillInfo>;

export function skillIndex(skills: readonly SkillInfo[]): SkillIndex {
  return new Map(skills.map((k) => [k.name, k]));
}

/**
 * The skill called `name`. A plugin's skill is listed with its plugin's name before it ("gasho:launch-gasho-session"):
 * a name without it is the one listed skill that ends so, if only one does. A name not listed (a command of Claude
 * Code's own, "/model") is none.
 */
export function findSkill(skills: SkillIndex, name: string): SkillInfo | undefined {
  const listed = skills.get(name);
  if (listed || name.includes(":")) return listed;
  let found: SkillInfo | undefined;
  for (const [n, k] of skills) {
    if (!n.endsWith(`:${name}`)) continue;
    if (found) return undefined;
    found = k;
  }
  return found;
}

/** A skill used in a turn: typed after "/" by the person, or run by Claude. */
export interface SkillUse {
  skill: SkillInfo;
  args: string;
  by: "person" | "claude";
  /** When it began. */
  ts?: string;
  /**
   * The tool calls from it to the next skill (or the end of the turn): Claude Code records no end of a skill, so the
   * calls after one began are counted as its own until another begins.
   */
  tools: number;
}

/** The skill a note of a typed slash command ("/impl-review 245") ran, with its arguments; none for one not listed. */
export function typedSkill(entry: LoadedEntry, skills: SkillIndex): Omit<SkillUse, "tools"> | undefined {
  if (entry.role !== "system" || entry.blocks.length !== 1 || entry.blocks[0]!.type !== "text") return undefined;
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(entry.blocks[0]!.text.trim());
  const skill = m && findSkill(skills, m[1]!);
  return skill ? { skill, args: m[2]?.trim() ?? "", by: "person", ts: entry.ts } : undefined;
}

/** The skills used in a turn's entries, in order. */
export function skillUses(entries: readonly LoadedEntry[], skills: SkillIndex): SkillUse[] {
  const uses: SkillUse[] = [];
  for (const e of entries) {
    if (e.unreadable) continue;
    const typed = typedSkill(e, skills);
    if (typed && !e.isSidechain) {
      uses.push({ ...typed, tools: 0 });
      continue;
    }
    for (const b of e.blocks) {
      if (b.type !== "tool_use" || b.sent) continue;
      const call = b.name === SKILL_TOOL && !e.isSidechain ? skillCall(b.input) : undefined;
      const skill = call && findSkill(skills, call.skill);
      if (skill) uses.push({ skill, args: call.args, by: "claude", ts: e.ts, tools: 0 });
      else if (uses.length > 0) uses[uses.length - 1]!.tools++;
    }
  }
  return uses;
}

/**
 * An answer without its first line when that line is the mark its heading was taken from ("✅ 完了: 版を上げた"):
 * the page shows it as the heading already.
 */
export function withoutMarkLine(text: string): string {
  const m = /^\s*(?:\*\*)?[✅⏳❓]\uFE0F?[^\n]*(?:\n|$)/u.exec(text);
  return m ? text.slice(m[0].length).replace(/^\s*\n/, "") : text;
}

/** A turn of the list: those whose instruction or heading have the words, newest first. */
export function listed(turns: readonly TranscriptTurn[], query: string): number[] {
  const q = query.trim().toLowerCase();
  const rows: number[] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]!;
    if (!q || t.prompt.toLowerCase().includes(q) || headingOf(t).toLowerCase().includes(q)) rows.push(i);
  }
  return rows;
}

/** At most this many ticks: the older ones are in the list. */
export const MAX_TICKS = 100;

/** How wide a tick is drawn, for this many: the row is some 400 px, the ticks 16 px at most and 4 at least. */
export function tickWidth(count: number): number {
  return Math.max(4, Math.min(16, Math.floor(400 / Math.max(1, count))));
}

/**
 * What the person answered from Gasho during a turn (the Gasho server's records of permission.answer), as the page
 * says it: "gh pr create を許可".
 */
export function answeredLines(
  operations: readonly MachineHookEvent[],
  machine: string,
  sessionId: string,
  from: number | undefined,
  to: number | undefined,
): { at: number; text: string }[] {
  if (from === undefined) return [];
  return operations
    .filter((o) => o.machine === machine && o.sessionId === sessionId && o.event === "Gasho:permission.answer")
    .filter((o) => o.at >= from && (to === undefined || o.at <= to))
    .flatMap((o) => {
      const text = answerText(o.summary ?? "");
      return text ? [{ at: o.at, text }] : [];
    });
}

/** The Gasho server's summary of an answer ("[allow] Bash git push", " (by …)" after it) in words. */
export function answerText(summary: string): string | undefined {
  const m = /^\[(allow|always|deny|answer|approve|revise)\]\s*([\s\S]*?)(?:\s+\(by [^)]*\))?$/.exec(summary.trim());
  if (!m) return undefined;
  const what = m[2]!.trim();
  switch (m[1]) {
    case "allow":
      return `${what} を許可`;
    case "always":
      return `${what} を今後も許可`;
    case "deny":
      return `${what} を拒否`;
    case "answer":
      return `質問に答えた: ${what}`;
    case "approve":
      return "計画を承認";
    default:
      return `計画の直しを頼んだ: ${what}`;
  }
}
