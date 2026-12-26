// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the footer of a session's screen shows of the context window and the Claude.ai plan's usage limits, worked out
// apart from React so that it can be tested: the tone of a share, which limits to show (those gasho-daemon read with
// get_usage, those the status line reported, or both), and how numbers and times are written. Taken over from the
// usage plugin of GashoPlugins (4rtofl/Gasho.Legacy#298). A session of Codex shows the limits of the plan Codex uses
// instead (4rtofl/Gasho.Epic#56), and one of Antigravity those of its model's group (4rtofl/Gasho.Epic#1053).
import type { AntigravityUsage, CodexLimits, MachineInfo, PlanLimits, PlanUsage, PlanUsageWindow } from "@gasho/protocol";

/** How a share looks: as the text around it, then amber from 70%, then red from 90%. */
export type Tone = "normal" | "warn" | "danger";

export function toneOf(percent: number): Tone {
  return percent >= 90 ? "danger" : percent >= 70 ? "warn" : "normal";
}

/** A share as a whole number from 0 to 100, cut as /usage cuts it (99.7% is 99%), so that 100% means used up. */
export function clampPercent(p: number): number {
  return Math.min(100, Math.max(0, Math.floor(p)));
}

/** "45,615" */
export function tokens(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** "72.4k", "200k", "1M": tokens in the footer's few characters. */
export function shortTokens(n: number): string {
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1000) return `${trim(n / 1000)}k`;
  return String(Math.round(n));
}

const trim = (v: number) => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, ""));

/**
 * The freshest usage limits that a session of the working server reported through its status line. They are the
 * account's, and the sessions of one working server use the same login; each knows them as of its latest reply.
 */
export function latestStatusLineLimits(machine: Pick<MachineInfo, "sessions">): PlanLimits | undefined {
  let best: PlanLimits | undefined;
  for (const s of machine.sessions) if (s.limits && (!best || s.limits.at > best.at)) best = s.limits;
  return best;
}

/** Which limit a row is: the footer names them shorter than the popover. */
export type LimitKind = "five-hour" | "seven-day" | "seven-day-sonnet" | "model" | "window";

/** One limit. */
export interface LimitRow {
  key: string;
  kind: LimitKind;
  /** The popover's name of it ("週の上限（Fable）"). */
  label: string;
  /** The model's name, for a model's weekly limit. */
  model?: string;
  /** The length of its window as the footer names it ("30日"), for a limit of Codex (kind "window"). */
  span?: string;
  /** The group of Antigravity's models it is of, when the footer names it (it shows more than one group). */
  group?: string;
  window: PlanUsageWindow;
  /** When get_usage read it, for a row older than the rest (`LimitsView.at`). */
  at?: number;
}

/**
 * The limits to show, as of `at`: read with get_usage (`usage`), or reported through the status line (`statusline`),
 * whichever is newer. The status line has no limits of single models: those get_usage read before stay, with the time
 * they were read. "none": no Claude.ai plan, so no limits.
 */
export type LimitsView = { source: "usage" | "statusline"; at: number; rows: LimitRow[] } | { source: "none" };

export function limitsView(read: PlanUsage | undefined, reported: PlanLimits | undefined): LimitsView | undefined {
  // Not available to get_usage: no plan, or a login whose token may not read the usage (setup-token), whose replies
  // still bring the limits to the status line.
  const usage = read?.available ? read : undefined;
  if (!usage && !reported) return read ? { source: "none" } : undefined;
  const line = usage && (!reported || usage.at >= reported.at) ? undefined : reported;
  // get_usage's rows are older than the rest while the status line is newer.
  const older = line ? usage?.at : undefined;
  const rows: LimitRow[] = [];
  const add = (row: Omit<LimitRow, "window" | "at">, w: PlanUsageWindow | undefined, fromUsage: boolean) => {
    if (w) rows.push({ ...row, window: w, ...(fromUsage && older !== undefined ? { at: older } : {}) });
  };
  add({ key: "five-hour", kind: "five-hour", label: "5時間の上限" }, line?.fiveHour ?? usage?.fiveHour, !line?.fiveHour);
  add({ key: "seven-day", kind: "seven-day", label: "週の上限（すべてのモデル）" }, line?.sevenDay ?? usage?.sevenDay, !line?.sevenDay);
  add({ key: "seven-day-sonnet", kind: "seven-day-sonnet", label: "週の上限（Sonnet）" }, usage?.sevenDaySonnet, true);
  for (const m of usage?.models ?? []) {
    add({ key: `model:${m.name}`, kind: "model", label: `週の上限（${m.name}）`, model: m.name }, { percent: m.percent, ...(m.resetsAt !== undefined ? { resetsAt: m.resetsAt } : {}) }, true);
  }
  return line ? { source: "statusline", at: line.at, rows } : { source: "usage", at: (usage as PlanUsage).at, rows };
}

/** A window's length in the footer's words: "5時間", "週", "30日". */
export function spanName(minutes: number): string {
  if (minutes === 7 * 1440) return "週";
  if (minutes % 1440 === 0) return `${minutes / 1440}日`;
  if (minutes % 60 === 0) return `${minutes / 60}時間`;
  return `${minutes}分`;
}

/**
 * The limits of the plan Codex uses (SessionInfo.codexLimits), named by the length of their windows: the plans differ in
 * them (the free plan has a single one of 30 days, the paid ones of 5 hours and a week).
 */
export function codexLimitRows(limits: CodexLimits | undefined): LimitRow[] {
  const rows: LimitRow[] = [];
  for (const [key, w] of [["primary", limits?.primary], ["secondary", limits?.secondary]] as const) {
    if (!w) continue;
    const span = w.minutes !== undefined ? spanName(w.minutes) : undefined;
    rows.push({
      key,
      kind: w.minutes === 300 ? "five-hour" : "window",
      label: span ? `${span}の上限` : "使用量の上限",
      ...(span ? { span } : {}),
      window: { percent: w.percent, ...(w.resetsAt !== undefined ? { resetsAt: w.resetsAt } : {}) },
    });
  }
  return rows;
}

/**
 * The limits of an account of Antigravity: the 5-hour and weekly ones of each group of models, named with the group as
 * agy names it. With `model` (the name of the session's model), those of its group only; all, each named in the footer
 * too, when no group has it.
 */
export function antigravityRows(usage: AntigravityUsage | undefined, model?: string): LimitRow[] {
  const groups = usage?.groups ?? [];
  const own = model !== undefined ? groups.filter((g) => g.models.includes(model)) : [];
  const shown = own.length > 0 ? own : groups;
  const named = own.length === 0 && groups.length > 1;
  return shown.flatMap((g) => {
    const rows: LimitRow[] = [];
    const group = named ? { group: g.name } : {};
    if (g.fiveHour) rows.push({ key: `${g.name}:five-hour`, kind: "five-hour", label: `5時間の上限（${g.name}）`, ...group, window: g.fiveHour });
    if (g.weekly) rows.push({ key: `${g.name}:seven-day`, kind: "seven-day", label: `週の上限（${g.name}）`, ...group, window: g.weekly });
    return rows;
  });
}

const PLAN_NAMES: Record<string, string> = {
  free: "Free",
  go: "Go",
  plus: "Plus",
  pro: "Pro",
  prolite: "Pro Lite",
  team: "Team",
  business: "Business",
  enterprise: "Enterprise",
  edu: "Edu",
};

/** Codex's plan as ChatGPT names it ("Plus"); Codex's own word for a plan not known here, none for "unknown". */
export function codexPlanName(plan: string | undefined): string | undefined {
  if (!plan || plan === "unknown") return undefined;
  return PLAN_NAMES[plan] ?? plan;
}

/** The share of a limit to show: none once it has been reset, when the share read before no longer holds. */
export function shownPercent(w: PlanUsageWindow, now: number): number | undefined {
  return w.resetsAt !== undefined && w.resetsAt <= now ? undefined : clampPercent(w.percent);
}

const WEEKDAYS = "日月火水木金土";

/** A reset time to the nearest minute: Claude.ai gives one limit 13:59:59.7 and the next 14:00:00, which are the same. */
const toMinute = (ms: number) => new Date(Math.round(ms / 60_000) * 60_000);

/**
 * When a limit starts again, in the browser's time zone: "17:00 にリセット" today, "11月18日（水）17:00 にリセット" after.
 */
export function resetLabel(resetsAt: number, now: number): string {
  if (resetsAt <= now) return "リセット済み";
  const d = toMinute(resetsAt);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date(now).toDateString()) return `${time} にリセット`;
  return `${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS[d.getDay()]}）${time} にリセット`;
}

/**
 * The footer's short word on a reset: how long until it for the 5-hour limit ("2h00m 後"), the day of it for a weekly
 * one ("11/29 まで"; the time when it is today).
 */
export function shortReset(kind: LimitKind, resetsAt: number, now: number): string {
  if (kind === "five-hour") {
    const minutes = Math.max(0, Math.round((resetsAt - now) / 60_000));
    return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m 後`;
  }
  const d = toMinute(resetsAt);
  if (d.toDateString() === new Date(now).toDateString()) return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")} まで`;
  return `${d.getMonth() + 1}/${d.getDate()} まで`;
}

/**
 * The footer's name of a limit: "5時間", "週", "Fable 週", "30日" (and "5h", "週", "Fable", "30日" on a phone); one of a
 * group of Antigravity's models it names ("Gemini Models 5時間").
 */
export function shortLabel(row: Pick<LimitRow, "kind" | "model" | "span" | "group">, phone: boolean): string {
  return row.group !== undefined ? `${row.group} ${limitName(row, phone)}` : limitName(row, phone);
}

function limitName(row: Pick<LimitRow, "kind" | "model" | "span">, phone: boolean): string {
  switch (row.kind) {
    case "five-hour":
      return phone ? "5h" : "5時間";
    case "seven-day":
      return "週";
    case "seven-day-sonnet":
      return phone ? "Sonnet" : "Sonnet 週";
    case "model":
      return phone ? (row.model ?? "") : `${row.model ?? ""} 週`;
    case "window":
      return row.span ?? "上限";
  }
}

/** The limits the footer shows: the 5-hour one (where the plan has it), the weekly one, and those of single models. */
export function footerRows(view: LimitsView | undefined): LimitRow[] {
  if (!view || view.source === "none") return [];
  return view.rows.filter((r) => r.kind !== "seven-day-sonnet");
}
