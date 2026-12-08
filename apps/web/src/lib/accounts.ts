// The accounts of the agents on each working server (4rtofl/Gasho.Epic#161): what the sidebar's アカウント button and the
// #/accounts screen show of them, and how long their commands are waited for.
import type { AgentAccount, AgentAccounts, MachineAccounts, MachineInfo } from "@gasho/protocol";

/** An agent whose accounts Gasho manages: Claude Code or Codex. */
export type AccountAgent = keyof MachineAccounts;

/** The agents whose accounts Gasho manages, in the order they are shown. */
export const ACCOUNT_AGENTS: readonly AccountAgent[] = ["claude", "codex"];

/** account.login.start: gasho-daemon answers within 10 s, the Gasho server waits 20 s; this, a little longer. */
export const LOGIN_START_WAIT_MS = 25_000;
/** account.login.code: answered once Claude Code's login is done or has failed (up to 30 s). */
export const LOGIN_CODE_WAIT_MS = 45_000;
/** account.default.set: Codex's app-server starts again (up to 60 s). */
export const DEFAULT_SET_WAIT_MS = 75_000;
/** account.logout, account.login.cancel. */
export const ACCOUNT_WAIT_MS = 30_000;

/** What an account is called: its address, or for one that does not tell it, where it is. */
export function accountName(a: AgentAccount): string {
  if (a.email) return a.email;
  return a.id === "home" ? "この機械の既存のログイン" : "アドレスの分からないアカウント";
}

/** A plan as Claude Code (subscriptionType) and Codex (planType) name it, as people call it. */
export function planLabel(plan: string | undefined): string | undefined {
  if (!plan) return undefined;
  const known: Record<string, string> = { max: "Max", pro: "Pro", team: "Team", enterprise: "Enterprise", plus: "Plus", free: "Free", business: "Business" };
  return known[plan.toLowerCase()] ?? plan;
}

/** The default account first, then as gasho-daemon listed them. */
export function sortedAccounts(accounts: readonly AgentAccount[]): AgentAccount[] {
  return [...accounts].sort((a, b) => Number(b.default) - Number(a.default));
}

/** The agents of a working server that the accounts screen shows: those installed, and those that have accounts. */
export function accountAgents(m: MachineInfo): AccountAgent[] {
  return ACCOUNT_AGENTS.filter((agent) => m.agents?.[agent] !== undefined || m.accounts?.[agent] !== undefined);
}

/** Whether a working server's gasho-daemon logs its agents in and out and switches their accounts. */
export const managesAccounts = (m: MachineInfo): boolean => m.canManageAccounts === true;

/** An agent's accounts on a working server, none when gasho-daemon sent none. */
export const agentAccounts = (m: MachineInfo, agent: AccountAgent): AgentAccounts => m.accounts?.[agent] ?? { accounts: [] };

/**
 * The turns of Codex that switching its default account stops (its app-server starts again): its sessions that are
 * working, or waiting for an answer to a permission or a question.
 */
export function codexTurnsToStop(m: MachineInfo): number {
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

/** Whether a URL that gasho-daemon relays may be opened as a link: only an https page (the Gasho server lets no other through). */
export function safeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}
