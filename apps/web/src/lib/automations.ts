// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the 「自動処理」 screen says of an automation and of its runs (4rtofl/Gasho.Epic#251; docs/automations.md of
// 4rtofl/Gasho.Hub): its event, the conditions on it, its folder, and what a run started or why it let the event pass.
// The Reactions screen (4rtofl/Gasho.Epic#823) says the same of them, and of a run from its ▷ (`manual`).
import type { Automation, AutomationDay, AutomationEvent, AutomationRun, AutomationSkip, AutomationTrigger } from "@gasho/protocol";

const REVIEW_STATES: Record<string, string> = { approved: "承認", changes_requested: "変更の要求", commented: "コメント" };
const CONCLUSIONS: Record<string, string> = { success: "成功", failure: "失敗" };
const DAYS: Record<AutomationDay, string> = { sun: "日", mon: "月", tue: "火", wed: "水", thu: "木", fri: "金", sat: "土" };

/** The event that starts it: 「4rtofl/Gasho.Epic の PR にレビューが付いたとき」. */
export function triggerText(t: AutomationTrigger): string {
  switch (t.type) {
    case "review":
      return `${t.repo} の PR にレビューが付いたとき`;
    case "checks":
      return `${t.repo} の PR の CI が終わったとき`;
    case "comment":
      return `${t.repo} の ${t.on === "issue" ? "Issue" : t.on === "pr" ? "PR" : "Issue か PR"} にコメントが付いたとき`;
    case "reviewRequest":
      return `${t.repo} の PR にレビューの依頼が来たとき`;
    case "schedule":
      return `${t.days && t.days.length > 0 ? `${t.days.map((d) => DAYS[d]).join("・")}曜の` : "毎日 "}${t.at}`;
  }
}

/** The conditions on the event, each as the screen says it; none for one that has none. */
export function conditionTexts(t: AutomationTrigger): string[] {
  const out: string[] = [];
  if ((t.type === "review" || t.type === "comment") && t.author) out.push(`${t.author} の${t.type === "review" ? "レビュー" : "コメント"}`);
  if (t.type === "review" && t.state) out.push(`判定が${REVIEW_STATES[t.state] ?? t.state}`);
  if (t.type === "checks" && t.conclusion) out.push(`結果が${CONCLUSIONS[t.conclusion] ?? t.conclusion}`);
  if ((t.type === "review" || t.type === "comment") && t.body) out.push(`本文に「${t.body}」がある`);
  if (t.type === "reviewRequest" && t.reviewer) out.push(t.reviewer === "@me" ? "自分への依頼" : `${t.reviewer} への依頼`);
  if (t.type === "reviewRequest" && t.author) out.push(`${t.author} の PR`);
  return out;
}

/** Where its session starts (a draft has no folder yet). */
export const folderText = (a: Pick<Automation, "folder">): string => (!a.folder ? "まだ決まっていません" : a.folder.type === "path" ? a.folder.path : "PR のブランチの worktree");

const KINDS: Record<AutomationEvent["kind"], string> = {
  review: "レビュー",
  checks: "CI の終了",
  comment: "コメント",
  schedule: "時刻",
  reviewRequest: "レビューの依頼",
  manual: "今すぐ動かした",
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The event a run was for: 「レビュー #12 直す（approver・変更の要求）」, 「時刻 09:00」, and of whom a review was requested
 * on whose pull request: 「レビューの依頼 #12 直す（alice への依頼・bob の PR）」.
 */
export function eventText(e: AutomationEvent): string {
  if (e.kind === "manual") return KINDS.manual;
  if (e.kind === "schedule") return `${KINDS.schedule} ${pad(new Date(e.at).getHours())}:${pad(new Date(e.at).getMinutes())}`;
  const what = [KINDS[e.kind], e.number !== undefined ? `#${e.number}` : undefined, e.title].filter(Boolean).join(" ");
  const detail =
    e.kind === "reviewRequest"
      ? [e.reviewer ? `${e.reviewer} への依頼` : undefined, e.author ? `${e.author} の PR` : undefined].filter(Boolean)
      : [e.author, e.state ? (e.kind === "checks" ? CONCLUSIONS : REVIEW_STATES)[e.state] : undefined].filter(Boolean);
  return detail.length > 0 ? `${what}（${detail.join("・")}）` : what;
}

const SKIPS: Record<AutomationSkip, string> = {
  noWorktree: "worktree が無いので見送りました",
  dailyLimit: "1 日に起動できる数を超えたので見送りました",
  launchFailed: "起動できませんでした",
};

/** Why a run started nothing; undefined for one that started a session. */
export const skipText = (r: AutomationRun): string | undefined => (r.skipped ? SKIPS[r.skipped] : undefined);
