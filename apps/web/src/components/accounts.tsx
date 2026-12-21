// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts of Claude Code and Codex on each working server (4rtofl/Gasho.Epic#161): who is logged in, logging in
// (the page to open, then Claude Code's code typed here, or Codex's device code waited for), logging out, and which
// saved account new sessions use. An account that sessions run with is logged out only once the person has seen which
// (gasho-daemon names them, CommandResult.inUse). One part, AccountsPanel, for the sidebar's アカウント popover (a
// computer) and the #/accounts screen (a phone). A gasho-daemon that does not keep accounts says only whether its agents
// are logged in, and what to run there to log in. Where gasho-daemon reads them, each logged-in
// account shows its plan's usage, read when the accounts open (4rtofl/Gasho.Epic#500). Claude Code's API connections
// (4rtofl/Gasho.Epic#715) show apart, by their names and models: they are added and removed on the
// working server, and are neither logged out, made the default, nor read the usage of here (4rtofl/Gasho.Epic#715).
// AccountsPanel is UnifiedAccountsPanel (unified-accounts.tsx, 4rtofl/Gasho.Epic#777): one list for each working server,
// with Antigravity's accounts and the API connections.
import { CircleUserRound } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import type { MachineInfo, UsageAgent } from "@gasho/protocol";
import { useSidebar } from "@/components/ui/sidebar";
import { CommandLine } from "@/components/command-line";
import { UnifiedAccountsPanel } from "@/components/unified-accounts";
import { type AccountAgent, needsLoginUnified, planLabel } from "@/lib/accounts";
import { accountUsageLine, accountUsageOf, antigravityUsageLines } from "@/lib/account-usage";
import { AGENT_LOGIN_COMMAND, AGENT_NAME, AGENT_STATUS_LABEL } from "@/lib/agents";
import { useAppSelector } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export const SMALL_BUTTON =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-xs outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";
export const PRIMARY_BUTTON =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

/** Every working server's accounts, those connected first. */
export function AccountsPanel() {
  return <UnifiedAccountsPanel />;
}

/** A gasho-daemon that does not keep accounts: whether the agent is logged in, and what to run to log in. */
export function AgentStateOnly({ machine: m, agent }: { machine: MachineInfo; agent: AccountAgent }) {
  const info = m.agents?.[agent];
  const plan = agent === "claude" ? planLabel(m.claudeSubscriptionType) : undefined;
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{AGENT_NAME[agent]}</p>
      <p className="mt-0.5 text-sm">
        {info ? AGENT_STATUS_LABEL[info.status] : "状態が分かりません"}
        {plan && <span className="ml-1.5 text-xs text-muted-foreground">{plan}</span>}
      </p>
      {info?.status === "loginRequired" && (
        <>
          <p className="mt-1 text-xs text-muted-foreground">working server でこのコマンドを実行して、ログインしてください。</p>
          <CommandLine command={AGENT_LOGIN_COMMAND[agent]} />
        </>
      )}
    </div>
  );
}

/**
 * The usage of an account's plan, as last read: its share of each limit, or that it is being read, or why it was not.
 * Antigravity's: a line for each group of models, and nothing when agy told none (not logged in).
 */
export function AccountUsage({ machine: m, agent, account }: { machine: MachineInfo; agent: UsageAgent; account: string }) {
  const known = useAppSelector((s) => accountUsageOf(s.usage, s.accountUsage, m, agent, account), Object.is);
  const now = useNow(60_000);
  if (agent === "antigravity") {
    const lines = antigravityUsageLines(known, now);
    if (lines.length === 0) return known?.error ? <span title={known.error} className="block truncate text-[11px] text-amber-600 dark:text-amber-400">{known.error}</span> : null;
    return (
      <>
        {lines.map((line) => (
          <span key={line} title={line} className="block truncate text-[11px] tabular-nums text-muted-foreground">
            {line}
          </span>
        ))}
      </>
    );
  }
  const line = accountUsageLine(known, agent, now);
  const none = agent === "claude" && known?.usage?.available === false;
  const text = line ?? (none ? "Claude.ai のプランではないので、使用量の上限はありません" : known?.reading ? "使用量を読んでいます…" : known?.error);
  if (!text) return null;
  return (
    <span
      title={text}
      className={cn("block truncate text-[11px] tabular-nums", !line && !none && !known?.reading ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}
    >
      {text}
    </span>
  );
}

/**
 * The sidebar's アカウント button, at its foot (a computer): opens AccountsPanel beside it. Collapsed, the icon alone,
 * named by a tooltip as the other items are. A dot: an agent of a connected working server needs a login.
 */
export function AccountsButton() {
  const { collapsed, tip } = useSidebar();
  // Only whether a dot is shown: the sidebar is not drawn again for other changes.
  const dot = useAppSelector((s) => needsLoginUnified(s.machines), Object.is);
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onMouseEnter={(e) => collapsed && !open && tip?.("アカウント", e.currentTarget)}
          onMouseLeave={() => tip?.(null)}
          onClick={() => tip?.(null)}
          aria-label={dot ? "アカウント（ログインが要ります）" : "アカウント"}
          className="relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-neutral-500 outline-none transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-neutral-100 data-[state=open]:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-white dark:data-[state=open]:bg-neutral-900 dark:data-[state=open]:text-white"
        >
          <span className="relative grid size-5 shrink-0 place-items-center">
            <CircleUserRound className="size-[18px]" />
            {dot && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-neutral-950" />}
          </span>
          {!collapsed && <span className="flex-1 whitespace-nowrap text-left">アカウント</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label="アカウント"
          // A height of its own, kept while what is in it grows or shrinks (a login, a question): the buttons stay where
          // they are, and the list scrolls in it.
          className="z-50 flex h-[min(36rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-24px)] flex-col rounded-xl border border-border bg-surface text-sm shadow-xl"
        >
          <div className="flex items-baseline justify-between gap-2 px-3.5 pt-3 pb-2">
            <h2 className="font-semibold">アカウント</h2>
          </div>
          <div className="min-h-0 overflow-y-auto px-3 pb-3">
            <AccountsPanel />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
