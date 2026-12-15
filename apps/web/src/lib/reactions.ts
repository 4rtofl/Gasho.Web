// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the Reactions screen and the sidebar's AvatarStack say of the automations (4rtofl/Gasho.Epic#823, Beta feature
// reactions): the screen calls an automation a Reaction, shows its emoji or its name's initials, puts them in the order
// they ran (the latest first), splits them into drafts, enabled and paused ones, and marks those with posts not read in
// this browser. Plain functions, tested with node --test (test/reactions.test.ts).
import type { Automation, AutomationRun, MachineInfo } from "@gasho/protocol";
import { conditionTexts, folderText, triggerText } from "./automations.ts";

/** The emoji offered for a Reaction, after 「絵文字なし」: 24 cells in all. */
export const REACTION_EMOJIS: readonly string[] = [
  "👀",
  "🩹",
  "🔧",
  "☀️",
  "🚀",
  "💬",
  "🧪",
  "📝",
  "🔔",
  "🧹",
  "🐛",
  "✅",
  "📦",
  "🛰️",
  "🧭",
  "🌙",
  "⚡",
  "🔍",
  "📣",
  "🧯",
  "🗂️",
  "⏰",
  "🤝",
];

/** A Reaction's name: 1 to 80 characters, as gasho-daemon takes it. */
export const MAX_REACTION_NAME = 80;

/** The initials of a name, as EasyUI's AvatarStack takes them: the first letter of its first two words, capitalized. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  // By code point: a word may begin with a letter outside the BMP.
  const out = words.map((w) => (Array.from(w)[0] ?? "").toUpperCase()).join("");
  return out || "?";
}

/** What shows for a Reaction: its emoji, or its name's initials. */
export const glyphOf = (a: Pick<Automation, "name" | "emoji">): { text: string; emoji: boolean } =>
  a.emoji ? { text: a.emoji, emoji: true } : { text: initials(a.name), emoji: false };

/** A Reaction with its working server, and the key it is known by in this browser. */
export interface ListedReaction {
  machine: MachineInfo;
  automation: Automation;
  /** `<machine id>/<automation id>`. */
  key: string;
}

export const reactionKey = (machine: string, id: string): string => `${machine}/${id}`;

/** The working servers whose gasho-daemon keeps the automations as Reactions (canReactions). */
export const reactionMachines = (machines: readonly MachineInfo[]): MachineInfo[] => machines.filter((m) => m.canReactions === true && m.automations !== undefined);

/**
 * The working servers whose gasho-daemon has automations but keeps them as Reactions no more than as automations
 * (canAutomations without canReactions): the Reactions screen leaves their automations out, and says so.
 */
export const olderMachines = (machines: readonly MachineInfo[]): MachineInfo[] =>
  machines.filter((m) => m.canReactions !== true && m.canAutomations === true && (m.automations?.length ?? 0) > 0);

/** Whether the screen shows Reactions: the Beta feature is on, and a working server's gasho-daemon keeps them. */
export const showsReactions = (on: boolean, machines: readonly MachineInfo[]): boolean => on && machines.some((m) => m.canReactions === true);

/** The Reactions of the working servers that keep them, the working servers' in their order, each's as it lists them. */
export function listReactions(machines: readonly MachineInfo[]): ListedReaction[] {
  return reactionMachines(machines).flatMap((m) => (m.automations ?? []).map((a) => ({ machine: m, automation: a, key: reactionKey(m.id, a.id) })));
}

/** The Reactions in the order they last ran, the latest first; those that never ran after them, as they were listed. */
export function byLastRun<T extends { automation: Pick<Automation, "lastRunAt"> }>(list: readonly T[]): T[] {
  return list
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (b.r.automation.lastRunAt ?? -1) - (a.r.automation.lastRunAt ?? -1) || a.i - b.i)
    .map(({ r }) => r);
}

export type ReactionGroup = "draft" | "enabled" | "paused";

export const GROUP_TITLES: Record<ReactionGroup, string> = { draft: "作りかけ", enabled: "有効", paused: "停止中" };

export const groupOf = (a: Pick<Automation, "draft" | "enabled">): ReactionGroup => (a.draft ? "draft" : a.enabled ? "enabled" : "paused");

/** The Reactions under 作りかけ, 有効 and 停止中, as they were listed; a group with none is left out. */
export function groupReactions<T extends { automation: Pick<Automation, "draft" | "enabled"> }>(list: readonly T[]): { group: ReactionGroup; title: string; items: T[] }[] {
  return (["draft", "enabled", "paused"] as const).flatMap((group) => {
    const items = list.filter((r) => groupOf(r.automation) === group);
    return items.length > 0 ? [{ group, title: GROUP_TITLES[group], items }] : [];
  });
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A time as the tooltips and the lists say it: 「12/15 14:04」. */
export function monthDayTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The tooltip of a Reaction in the AvatarStack: 「ci-fix · 12/15 14:04」, its name alone while it never ran. */
export const stackTip = (a: Pick<Automation, "name" | "lastRunAt">): string => (a.lastRunAt ? `${a.name} · ${monthDayTime(a.lastRunAt)}` : a.name);

/**
 * Why ▷ cannot run a Reaction now; undefined when it can. A draft has nothing to do yet, and one that starts in the
 * pull request's worktree has no pull request to run for.
 */
export function cannotRunText(a: Pick<Automation, "draft" | "folder">): string | undefined {
  if (a.draft) return "いつ何をするかが決まると動かせます";
  if (a.folder?.type === "worktree") return "PR のブランチの worktree で動く Reaction は、動かす PR が決まらないので、今すぐは動かせません";
  return undefined;
}

/** What the band under a conversation's heading says of what was decided: the event, its conditions, folder and prompt. */
export function decidedTexts(a: Automation): { label?: string; text: string; mono?: boolean }[] {
  if (a.draft || !a.trigger || !a.folder) return [{ text: "いつ何をするかは、まだ決まっていません。下の会話で決めます。" }];
  const conditions = conditionTexts(a.trigger);
  return [
    { text: triggerText(a.trigger) },
    ...(conditions.length > 0 ? [{ label: "条件", text: conditions.join("、") }] : []),
    { label: "フォルダー", text: `${folderText(a)}${a.chrome ? "（Chrome つき）" : ""}`, mono: a.folder.type === "path" },
    ...(a.prompt !== undefined ? [{ label: "送る文", text: a.prompt, mono: true }] : []),
  ];
}

/**
 * Whether a Reaction has posts not read in this browser: one ran after its conversation was last opened. One never seen
 * here has none (`opened` absent): it is taken as read when first seen.
 */
export const isUnread = (opened: number | undefined, a: Pick<Automation, "lastRunAt">): boolean =>
  opened !== undefined && a.lastRunAt !== undefined && a.lastRunAt > opened;

/** The times the conversations were last opened, with those of `keys` never seen before taken as read `now`. */
export function withSeen(opened: Readonly<Record<string, number>>, keys: readonly string[], now: number): Record<string, number> {
  const missing = keys.filter((k) => opened[k] === undefined);
  if (missing.length === 0) return opened as Record<string, number>;
  return { ...opened, ...Object.fromEntries(missing.map((k) => [k, now])) };
}

/** A name taken by another Reaction of the working server (names are one of a kind on each). */
export function nameTaken(name: string, automations: readonly Pick<Automation, "id" | "name">[], except?: string): boolean {
  const n = name.trim();
  return automations.some((a) => a.id !== except && a.name === n);
}

/** Why a name cannot be given to a Reaction; undefined when it can. */
export function nameProblem(name: string, automations: readonly Pick<Automation, "id" | "name">[], except?: string): string | undefined {
  const n = name.trim();
  if (!n) return "名前を書いてください。";
  if (Array.from(n).length > MAX_REACTION_NAME) return `名前は ${MAX_REACTION_NAME} 文字までです。`;
  if (nameTaken(n, automations, except)) return "この working server に、同じ名前の Reaction があります。";
  return undefined;
}

/** The runs with `run` added, or put in place of the one with its id; the latest first. */
export function withRun(runs: readonly AutomationRun[], run: AutomationRun): AutomationRun[] {
  const rest = runs.filter((r) => r.id !== run.id);
  return [...rest, run].sort((a, b) => b.at - a.at);
}

/** A Reaction's runs, the oldest first: its posts, as its conversation shows them among its turns. */
export const postsOf = (runs: readonly AutomationRun[], id: string): AutomationRun[] => runs.filter((r) => r.automationId === id).sort((a, b) => a.at - b.at);

/** Whether a run's session is still at its reply: it started one, and gasho-daemon has not said it ended. */
export const runWorking = (r: Pick<AutomationRun, "sessionId" | "skipped" | "finishedAt">): boolean => r.sessionId !== undefined && !r.skipped && r.finishedAt === undefined;

/**
 * The pages of a conversation and the posts among them, in the order of time (4rtofl/Gasho.Epic#823): each turn (`turns`:
 * when its instruction was written, undefined when it is not known) in its own order, and before it the posts that came
 * before it; the rest at the end.
 */
export function interleave(turns: readonly (number | undefined)[], posts: readonly number[]): ({ kind: "turn"; i: number } | { kind: "post"; i: number })[] {
  const order = posts.map((at, i) => ({ at, i })).sort((a, b) => a.at - b.at || a.i - b.i);
  const out: ({ kind: "turn"; i: number } | { kind: "post"; i: number })[] = [];
  let p = 0;
  turns.forEach((at, i) => {
    if (at !== undefined) while (p < order.length && order[p]!.at < at) out.push({ kind: "post", i: order[p++]!.i });
    out.push({ kind: "turn", i });
  });
  while (p < order.length) out.push({ kind: "post", i: order[p++]!.i });
  return out;
}
