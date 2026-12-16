// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The menu of a "＋" that starts a session at once: a right-click (a long press on a touch screen) picks the agent for this
// session, and leaves the default agent as it is; where gasho-daemon can start the agent with another
// account (4rtofl/Gasho.Epic#498, #499), also another account of the agent. Where only Claude Code with its default account is offered, the "＋" has no menu.
import type { AgentKind, MachineInfo } from "@gasho/protocol";
import { ContextMenu } from "radix-ui";
import type { ReactElement } from "react";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { accountChoiceName, pickableAccounts } from "@/lib/accounts";
import { UNIFIED_ACCOUNTS } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";
import { AGENT_NAME, agentProblem, agentUsable, otherAgentsOffered } from "@/lib/agents";

/** The accounts other than the default of an agent that can be started, which the menu offers. */
const accountsOf = (machine: MachineInfo, agent: AgentKind) =>
  agent === "claude" || agentUsable(machine, agent) ? pickableAccounts(machine, agent).filter((a) => !a.default) : [];

/**
 * All the menu shows of the working server, as one string: a heading of the sidebar with a "＋" in it is drawn again only
 * when it changes (lib/sidebar-rows.ts).
 */
export function launchMenuKey(machine: MachineInfo): string {
  const agents = ["claude", ...otherAgentsOffered(machine)] as AgentKind[];
  return JSON.stringify(agents.map((a) => [a, agentProblem(machine, a) ?? null, accountsOf(machine, a).map((x) => [x.id, accountChoiceName(x)])]));
}

export function LaunchMenu({
  machine,
  onPick,
  children,
}: {
  machine: MachineInfo;
  /** `account`: one other than the agent's default, picked from the menu. */
  onPick: (agent: AgentKind, account?: string) => void;
  children: ReactElement;
}) {
  const others = otherAgentsOffered(machine);
  // The accounts other than the default, of each agent that can be started.
  const accounts = (agent: AgentKind) => accountsOf(machine, agent);
  const withAccounts = (["claude", ...others] as AgentKind[]).some((a) => accounts(a).length > 0);
  if (others.length === 0 && !withAccounts) return children;
  const problems = others.map((a) => agentProblem(machine, a)).filter((p) => p !== undefined);
  const accountItems = (agent: AgentKind) =>
    accounts(agent).map((a) => (
      <ContextMenu.Item key={`${agent}/${a.id}`} onSelect={() => onPick(agent, a.id)} className={MENU_ITEM}>
        <span className="min-w-0 truncate">
          {AGENT_NAME[agent]}
          <span className="text-muted-foreground"> · {accountChoiceName(a)}</span>
        </span>
      </ContextMenu.Item>
    ));
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content collisionPadding={8} className={MENU}>
          <ContextMenu.Label className="px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground">
            {withAccounts ? "エージェントとアカウントを選んで起動" : "エージェントを選んで起動"}
          </ContextMenu.Label>
          <ContextMenu.Item onSelect={() => onPick("claude")} className={MENU_ITEM}>
            {AGENT_NAME.claude}
          </ContextMenu.Item>
          {accountItems("claude")}
          {others.map((agent) => [
            <ContextMenu.Item key={agent} disabled={agentProblem(machine, agent) !== undefined} onSelect={() => onPick(agent)} className={MENU_ITEM}>
              {AGENT_NAME[agent]}
            </ContextMenu.Item>,
            ...accountItems(agent),
          ])}
          {problems.map((problem) => (
            <p key={problem} className="max-w-60 px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
              {problem}
            </p>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
