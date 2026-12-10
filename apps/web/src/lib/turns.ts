// The conversation a turn at a time, for the session screen of the Beta feature session-paging (4rtofl/Gasho.Epic#312;
// Gasho.Hub's docs/session-paging.md). gasho-daemon lists the turns of the whole conversation (TranscriptTurn): where
// each starts, its instruction, and its title once its work is done. The entries loaded are cut where the turns start;
// a turn whose entries are not all loaded is read by loading older pages.
import type { MachineHookEvent, SessionInfo, TranscriptBlock, TranscriptTurn } from "@gasho/protocol";
import type { LoadedEntry } from "./transcript-page.ts";

/**
 * What a turn's tick and page show. work: the latest turn, while Claude works on it. wait: the latest turn, while
 * Claude waits for the person's answer (a permission, a question). none: one without a title (from before the titles,
 * or one Haiku could not title).
 */
export type TurnState = "done" | "ask" | "progress" | "work" | "wait" | "none";

export const TURN_COLORS: Record<TurnState, string> = {
  done: "#56d364",
  ask: "#79b8ff",
  wait: "#79b8ff",
  work: "#e3b341",
  progress: "#e3b341",
  none: "#8a8a93",
};

export const TURN_LABELS: Record<TurnState, string> = {
  done: "完了",
  ask: "確認",
  wait: "確認",
  work: "作業中",
  progress: "途中",
  none: "",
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
  /** Claude's last text: the answer the page shows whole. */
  answer?: LoadedEntry;
  /** The rest, in order: what 「途中の発言を見る」 opens. */
  steps: LoadedEntry[];
  /** How many of the rest are Claude's texts, and how many tool calls Claude made. */
  said: number;
  tools: number;
  /** The tool call made last, while the turn is at work. */
  lastTool?: Extract<TranscriptBlock, { type: "tool_use" }>;
}

export function pageParts(entries: readonly LoadedEntry[], uuid: string): PageParts {
  const own = (e: LoadedEntry) => !e.isSidechain && !e.unreadable;
  const first = entries.find((e) => e.uuid === uuid);
  const prompt = first?.role === "user" && !first.blocks.some((b) => b.type === "text" && b.text.trimStart().startsWith("<bash-")) ? first : undefined;
  const added = entries.filter((e) => own(e) && e.role === "user" && e.queued === true);
  let answer: LoadedEntry | undefined;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (own(e) && e.role === "assistant" && texts(e.blocks)) {
      answer = e;
      break;
    }
  }
  const steps = entries.filter((e) => e !== prompt && e !== answer && !added.includes(e));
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
  return { prompt, added, answer, steps, said, tools, lastTool };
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
