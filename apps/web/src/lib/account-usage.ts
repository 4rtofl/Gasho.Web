// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The usage limits of each account of Claude Code and Codex on a working server
// (4rtofl/Gasho.Epic#500), and of Antigravity where gasho-daemon reads them (the Beta feature antigravity-usage,
// 4rtofl/Gasho.Epic#1053): read when the accounts or the launch form open, and in a session's footer those of the account
// it runs with. The Gasho server keeps them by working server, agent and account, and tells those of an account it names
// only to the pages that asked for one (State.accountUsage). Those of Claude Code's default account, which it tells
// every page without naming it, stay where they always were (State.usage).
import { useEffect } from "react";
import type { MachineInfo, MachineUsage, PlanLimits, SessionInfo, UsageAgent } from "@gasho/protocol";
import { agentAccounts } from "./accounts.ts";
import { sessionAgent } from "./agents.ts";
import { antigravityRows, codexLimitRows, latestStatusLineLimits, limitsView, shortLabel, shownPercent, type LimitRow } from "./plan-usage.ts";
import { sendToHub, useAppSelector, usageKey } from "./store.ts";

/** How old the usage of the accounts may be when the accounts or the launch form open (as the footer's). */
export const ACCOUNT_USAGE_MAX_AGE_MS = 5 * 60_000;

/** Whether the page reads the usage of each account of a working server: where gasho-daemon can. */
export const readsAccountUsage = (m: MachineInfo): boolean => m.canReadAccountUsage === true;

/**
 * Whether the page reads the usage of Antigravity's accounts of a working server: where gasho-daemon can, which it says
 * while the Beta feature antigravity-usage is enabled. `enabled`: the feature is, for this page.
 */
export const readsAntigravityUsage = (m: MachineInfo, enabled: boolean): boolean => enabled && m.canReadAntigravityUsage === true;

const defaultAccount = (m: MachineInfo, agent: UsageAgent): string | undefined => agentAccounts(m, agent).accounts.find((a) => a.default)?.id;

/** The account a session runs with: the one it names, else its agent's default. */
export function sessionAccount(m: MachineInfo, s: SessionInfo): string | undefined {
  const agent = sessionAgent(s);
  return s.account ?? (agent === "claude" || agent === "codex" || agent === "antigravity" ? defaultAccount(m, agent) : undefined);
}

/** The account to name in usage.get for the usage of `account`: none for Claude Code's default, which every page is told. */
export const namedAccount = (m: MachineInfo, account: string | undefined): string | undefined =>
  account !== undefined && account !== defaultAccount(m, "claude") ? account : undefined;

const readAt = (u: MachineUsage) => u.usage?.at ?? u.codex?.at ?? u.antigravity?.at ?? -Infinity;

/**
 * What the Gasho server knows of the usage of an account of the agent (its default one when none is named): as told
 * naming it, or for the default one also as told naming none, whichever was read last. Usage read with another account
 * (the default has changed since) is not this one's.
 */
export function accountUsageOf(
  usage: Record<string, MachineUsage>,
  accountUsage: Record<string, MachineUsage>,
  m: MachineInfo,
  agent: UsageAgent,
  account: string | undefined,
): MachineUsage | undefined {
  const def = defaultAccount(m, agent);
  const id = account ?? def;
  const known = [id !== undefined ? accountUsage[usageKey(m.id, agent, id)] : undefined];
  if (id === def) known.push(accountUsage[usageKey(m.id, agent)], agent === "claude" ? usage[m.id] : undefined);
  let best: MachineUsage | undefined;
  for (const u of known) {
    const readWith = u?.usage?.account;
    if (u && (id === undefined || readWith === undefined || readWith === id) && (!best || readAt(u) > readAt(best))) best = u;
  }
  return best;
}

/** The latest limits that the status line of the sessions of Claude Code with this account reported: they are its. */
export function accountStatusLineLimits(m: MachineInfo, account: string | undefined): PlanLimits | undefined {
  return latestStatusLineLimits({ sessions: m.sessions.filter((s) => sessionAgent(s) === "claude" && sessionAccount(m, s) === account) });
}

/**
 * An account's usage in a line, as its row in the accounts and its choice in the launch form show it ("5時間 12% · 週
 * 40%"): Claude.ai's 5-hour and weekly limits, Codex's windows. None when none is known, or each has been reset since.
 */
export function accountUsageLine(known: MachineUsage | undefined, agent: UsageAgent, now: number): string | undefined {
  let rows: LimitRow[];
  if (agent === "codex") rows = codexLimitRows(known?.codex);
  else {
    const view = limitsView(known?.usage, undefined);
    rows = view && view.source !== "none" ? view.rows.filter((r) => r.kind === "five-hour" || r.kind === "seven-day") : [];
  }
  const parts = rows.flatMap((r) => {
    const percent = shownPercent(r.window, now);
    return percent === undefined ? [] : [`${shortLabel(r, false)} ${percent}%`];
  });
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/**
 * An account of Antigravity's usage, a line for each group of models: "Gemini Models 5時間 12% · 週 40%". None when agy
 * told no group (not logged in), or the limits of each have been reset since.
 */
export function antigravityUsageLines(known: MachineUsage | undefined, now: number): string[] {
  return (known?.antigravity?.groups ?? []).flatMap((g) => {
    const parts = antigravityRows({ at: 0, groups: [g] }).flatMap((r) => {
      const percent = shownPercent(r.window, now);
      return percent === undefined ? [] : [`${shortLabel(r, false)} ${percent}%`];
    });
    return parts.length > 0 ? [`${g.name} ${parts.join(" · ")}`] : [];
  });
}

/** An account whose usage the page asks for. */
export interface UsageTarget {
  machine: string;
  agent: UsageAgent;
  account: string;
}

/** The logged-in accounts of the agent on a working server whose usage the page reads, as readsAccountUsage says: no API connection, which has no plan. */
export function usageTargets(m: MachineInfo, agent: UsageAgent, antigravity = false): UsageTarget[] {
  if (!m.connected || !(agent === "antigravity" ? readsAntigravityUsage(m, antigravity) : readsAccountUsage(m))) return [];
  return agentAccounts(m, agent)
    .accounts.filter((a) => a.status === "available" && !a.api)
    .map((a) => ({ machine: m.id, agent, account: a.id }));
}

/**
 * Asks the Gasho server for the usage of the accounts when the page shows them, unless it knows what is younger than
 * ACCOUNT_USAGE_MAX_AGE_MS: again when they change, and once connected again.
 */
export function useAccountUsageReads(targets: readonly UsageTarget[]): void {
  const connected = useAppSelector((s) => s.connected, Object.is);
  const wanted = JSON.stringify(targets);
  useEffect(() => {
    if (!connected) return;
    for (const t of JSON.parse(wanted) as UsageTarget[]) {
      sendToHub({ type: "usage.get", machine: t.machine, maxAgeMs: ACCOUNT_USAGE_MAX_AGE_MS, agent: t.agent, account: t.account });
    }
  }, [wanted, connected]);
}
