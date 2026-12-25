// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The usage limits of each account of Claude Code and Codex on a working server
// (4rtofl/Gasho.Epic#500), and of Antigravity where gasho-daemon reads them
// (4rtofl/Gasho.Epic#1053): read when the accounts or the launch form open, and in a session's footer those of the account
// it runs with. The Gasho server keeps them by working server, agent and account, and tells those of an account it names
// only to the pages that asked for one (State.accountUsage). Those of Claude Code's default account, which it tells
// every page without naming it, stay where they always were (State.usage).
import { useEffect } from "react";
import type { MachineInfo, MachineUsage, PlanLimits, SessionInfo, UsageAgent } from "@gasho/protocol";
import { agentAccounts, otherAccount } from "./accounts.ts";
import { sessionAgent } from "./agents.ts";
import { antigravityRows, codexLimitRows, latestStatusLineLimits, limitsView, shortLabel, shownPercent, type LimitRow, type LimitsView } from "./plan-usage.ts";
import { sendToHub, useAppSelector, usageKey, type State } from "./store.ts";

/** How old the usage of the accounts may be when the accounts or the launch form open (as the footer's). */
export const ACCOUNT_USAGE_MAX_AGE_MS = 5 * 60_000;

/** Whether the page reads the usage of each account of a working server: where gasho-daemon can. */
export const readsAccountUsage = (m: MachineInfo): boolean => m.canReadAccountUsage === true;

/** Whether the page reads the usage of Antigravity's accounts of a working server: where gasho-daemon says it can. */
export const readsAntigravityUsage = (m: MachineInfo): boolean => m.canReadAntigravityUsage === true;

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

/** The name of the model a session of Antigravity runs on, as agy names it (as its groups of models name it too). */
const agyModelName = (machine: MachineInfo, session: SessionInfo) =>
  session.model !== undefined ? (machine.agents?.antigravity?.models?.find((m) => m.id === session.model)?.name ?? session.model) : undefined;

/** The usage limits of the plan a session runs with, and what they were told by. */
export interface SessionLimits {
  /** The session runs with an API connection (4rtofl/Gasho.Epic#715), which has no Claude.ai plan. */
  api: boolean;
  /** Claude.ai's limits are the session's. */
  claude: boolean;
  /** Those of its account of Antigravity are. */
  agy: boolean;
  /** The session's account, where the limits are read per account. */
  account: string | undefined;
  /** What the Gasho server knows of the usage: the account's, else the working server's. */
  known: MachineUsage | undefined;
  /** Claude.ai's limits, in a session of Claude Code. */
  view: LimitsView | undefined;
  /** Every limit of the session's: in one of Antigravity, those of its model's group. */
  rows: LimitRow[];
}

/** The usage limits of a session, of its own agent and account: those its footer shows. */
export function sessionLimits(st: Pick<State, "machines" | "usage" | "accountUsage">, machine: MachineInfo, session: SessionInfo): SessionLimits {
  const agent = sessionAgent(session);
  const api = otherAccount(machine, session)?.api !== undefined;
  const claude = agent === "claude" && !api;
  const agy = agent === "antigravity" && readsAntigravityUsage(machine);
  // The limits of the session's own account, where they are read per account; else the working server's, as before.
  const perAccount = claude && readsAccountUsage(machine);
  const account = perAccount || agy ? sessionAccount(machine, session) : undefined;
  const known = agy
    ? accountUsageOf(st.usage, st.accountUsage, machine, "antigravity", account)
    : perAccount
      ? accountUsageOf(st.usage, st.accountUsage, machine, "claude", account)
      : st.usage[machine.id];
  // From the working server as the store has it: the limits are the latest that any of its sessions reported, and the
  // session's screen keeps its working server while only the sessions of other worktrees change (views/session.tsx).
  const latest = st.machines.find((x) => x.id === machine.id) ?? machine;
  const view = claude ? limitsView(known?.usage, perAccount ? accountStatusLineLimits(latest, account) : latestStatusLineLimits(latest)) : undefined;
  const rows = claude
    ? view && view.source !== "none"
      ? view.rows
      : []
    : agy
      ? antigravityRows(known?.antigravity, agyModelName(machine, session))
      : codexLimitRows(agent === "codex" ? session.codexLimits : undefined);
  return { api, claude, agy, account, known, view, rows };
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
export function usageTargets(m: MachineInfo, agent: UsageAgent): UsageTarget[] {
  if (!m.connected || !(agent === "antigravity" ? readsAntigravityUsage(m) : readsAccountUsage(m))) return [];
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
