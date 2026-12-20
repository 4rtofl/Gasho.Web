// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts of the agents on each working server (4rtofl/Gasho.Epic#161): what the sidebar's アカウント button and the
// #/accounts screen show of them, and how long their commands are waited for. With the Beta feature unified-accounts
// (4rtofl/Gasho.Epic#777), one list for each working server of the accounts of Claude Code, Codex, Antigravity and the
// API connections (UnifiedAccount).
import type { AgentAccount, AgentAccounts, AgentKind, MachineAccounts, MachineInfo, SessionInfo } from "@gasho/protocol";

/** An agent whose accounts Gasho manages: Claude Code, Codex, or (unified-accounts) Antigravity. */
export type AccountAgent = keyof MachineAccounts;

/** The agents whose accounts Gasho manages without unified-accounts (whose usage it reads), in the order they are shown. */
export const ACCOUNT_AGENTS: readonly ("claude" | "codex")[] = ["claude", "codex"];

/** account.login.start: gasho-daemon answers within 10 s, the Gasho server waits 20 s; this, a little longer. */
export const LOGIN_START_WAIT_MS = 25_000;
/** account.login.code: answered once Claude Code's login is done or has failed (up to 30 s). */
export const LOGIN_CODE_WAIT_MS = 45_000;
/** account.default.set: Codex's app-server starts again (up to 60 s). */
export const DEFAULT_SET_WAIT_MS = 75_000;
/** account.logout, account.login.cancel. */
export const ACCOUNT_WAIT_MS = 30_000;

/**
 * What an account is called: an API connection's name, its address, or for one that does not tell it, where it is.
 * With unified-accounts (`unified`), "home" is called as any other: it is not told apart.
 */
export function accountName(a: AgentAccount, unified = false): string {
  if (a.api) return a.api.name;
  if (a.email) return a.email;
  return a.id === "home" && !unified ? "この機械の既存のログイン" : "アドレスの分からないアカウント";
}

/** What an account is called among those to pick from: an API connection, also by its model. */
export const accountChoiceName = (a: AgentAccount, unified = false): string => (a.api ? `${a.api.name} · ${a.api.model}` : accountName(a, unified));

/** A plan as Claude Code (subscriptionType) and Codex (planType) name it, as people call it. */
export function planLabel(plan: string | undefined): string | undefined {
  if (!plan) return undefined;
  const known: Record<string, string> = { ultra: "Ultra", max: "Max", pro: "Pro", team: "Team", enterprise: "Enterprise", plus: "Plus", free: "Free", business: "Business" };
  return known[plan.toLowerCase()] ?? plan;
}

/** The default account first, then as gasho-daemon listed them. */
export function sortedAccounts(accounts: readonly AgentAccount[]): AgentAccount[] {
  return [...accounts].sort((a, b) => Number(b.default) - Number(a.default));
}

/** The agents of a working server that the accounts screen shows: those installed, and those that have accounts. */
export function accountAgents(m: MachineInfo): ("claude" | "codex")[] {
  return ACCOUNT_AGENTS.filter((agent) => m.agents?.[agent] !== undefined || m.accounts?.[agent] !== undefined);
}

/** Whether a working server's gasho-daemon logs its agents in and out and switches their accounts. */
export const managesAccounts = (m: MachineInfo): boolean => m.canManageAccounts === true;

/** An agent's accounts on a working server, none when gasho-daemon sent none. */
export const agentAccounts = (m: MachineInfo, agent: AccountAgent): AgentAccounts => m.accounts?.[agent] ?? { accounts: [] };

/** gasho-daemon starts a session of the agent with an account other than the default (as its capabilities say). */
function picksAccount(m: MachineInfo, agent: AccountAgent): boolean {
  return (agent === "claude" ? m.canPickAccount : m.canPickCodexAccount) === true;
}

const isAccountAgent = (agent: AgentKind): agent is AccountAgent => (ACCOUNT_AGENTS as readonly AgentKind[]).includes(agent);

/**
 * The accounts a session of `agent` can be started with on a working server, the default first: its logged-in ones,
 * when there are two or more or an API connection (never the default, so also the only usable one is picked),
 * and gasho-daemon can start the agent with one of them.
 * None otherwise, and the session runs with the agent's default account, as it always did.
 */
export function pickableAccounts(m: MachineInfo, agent: AgentKind): AgentAccount[] {
  if (!isAccountAgent(agent) || !picksAccount(m, agent)) return [];
  const usable = sortedAccounts(agentAccounts(m, agent).accounts).filter((a) => a.status === "available");
  return usable.length > 1 || usable.some((a) => a.api) ? usable : [];
}

/** The account to send for the one picked (`account`): none when it is the one the session would run with anyway. */
export const accountField = (picked: string | undefined, otherwise: string | undefined): { account?: string } =>
  picked !== undefined && picked !== otherwise ? { account: picked } : {};

/**
 * The account a session runs with, when it is not its agent's default: the session's header and its tab name it. None
 * for a session of the default account, and of an account no longer listed.
 */
export function otherAccount(m: MachineInfo, s: SessionInfo): AgentAccount | undefined {
  const agent = s.agent ?? "claude";
  if (!s.account || !isAccountAgent(agent)) return undefined;
  const a = agentAccounts(m, agent).accounts.find((x) => x.id === s.account);
  return a && !a.default ? a : undefined;
}

/**
 * The turns of Codex that switching its default account stops (its app-server starts again): its sessions that are
 * working, or waiting for an answer to a permission or a question. None where each account has an app-server of its
 * own (canPickCodexAccount): the sessions under way go on with theirs.
 */
export function codexTurnsToStop(m: MachineInfo): number {
  if (m.canPickCodexAccount === true) return 0;
  return m.sessions.filter((s) => s.agent === "codex" && (s.status === "busy" || s.status === "waiting")).length;
}

/**
 * Whether an agent on a connected working server cannot be used until someone logs in: the sidebar's アカウント button
 * shows a dot then.
 */
export function needsLogin(machines: readonly MachineInfo[]): boolean {
  return machines.some(
    (m) =>
      m.connected &&
      accountAgents(m).some((agent) => {
        const def = m.accounts?.[agent]?.accounts.find((a) => a.default);
        return (def?.status ?? m.agents?.[agent]?.status) === "loginRequired";
      }),
  );
}

/** A kind of account in the one list of unified-accounts: an agent's, or an API connection (Claude Code's). */
export type AccountProvider = "claude" | "codex" | "antigravity" | "api";

/** The kinds, in the order the list and the + menu show them. */
export const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ["claude", "codex", "antigravity", "api"];

export const PROVIDER_NAME: Record<AccountProvider, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", api: "API 接続" };

/** How an account of the kind is added, in a word, under its name in the + menu. */
export const PROVIDER_HOW: Record<AccountProvider, string> = {
  claude: "ブラウザーでログインし、コードを貼る",
  codex: "ブラウザーでデバイスコードを入れる",
  antigravity: "Google でログインし、コードを貼る",
  api: "URL・モデル・API キーで登録する",
};

/** The agent whose accounts the kind is among: an API connection is one of Claude Code's. */
export const providerAgent = (p: AccountProvider): AccountAgent => (p === "api" ? "claude" : p);

/** An account in the one list: of which agent and kind. */
export interface UnifiedAccount {
  agent: AccountAgent;
  provider: AccountProvider;
  account: AgentAccount;
}

/** The agents whose accounts the one list has. */
const UNIFIED_AGENTS: readonly AccountAgent[] = ["claude", "codex", "antigravity"];

/**
 * A working server's accounts as the one list shows them: by kind (Claude Code, Codex, Antigravity, API 接続), the default
 * first in each. "home" is listed as any other, and not while it is not logged in.
 */
export function unifiedAccounts(m: MachineInfo): UnifiedAccount[] {
  const all = UNIFIED_AGENTS.flatMap((agent) =>
    agentAccounts(m, agent)
      .accounts.filter((a) => !(a.id === "home" && a.status === "loginRequired"))
      .map((account): UnifiedAccount => ({ agent, provider: account.api ? "api" : agent, account })),
  );
  return all.sort((a, b) => ACCOUNT_PROVIDERS.indexOf(a.provider) - ACCOUNT_PROVIDERS.indexOf(b.provider) || Number(b.account.default) - Number(a.account.default));
}

/** Whether a working server's gasho-daemon adds accounts of the kind from Gasho (as its capabilities say). */
export function addsProvider(m: MachineInfo, p: AccountProvider): boolean {
  switch (p) {
    case "claude":
    case "codex":
      return managesAccounts(m);
    case "antigravity":
      return m.canManageAntigravityAccounts === true;
    case "api":
      return m.canAddApiAccount === true;
  }
}

/**
 * needsLogin with unified-accounts: an account listed that is not logged in, on a connected working server ("home" is
 * not listed while it is not). A gasho-daemon that does not keep accounts: one of its agents not logged in.
 */
export function needsLoginUnified(machines: readonly MachineInfo[]): boolean {
  return machines.some((m) =>
    !m.connected
      ? false
      : managesAccounts(m)
        ? unifiedAccounts(m).some((u) => u.account.status === "loginRequired")
        : accountAgents(m).some((agent) => m.agents?.[agent]?.status === "loginRequired"),
  );
}

/** Whether a URL that gasho-daemon relays may be opened as a link: only an https page (the Gasho server lets no other through). */
export function safeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}
