// The menu of a "＋" that starts a session at once: a right-click (a long press on a touch screen) picks the agent for this
// session, and leaves the default agent as it is. Where only Claude Code is offered, the "＋" has no menu.
import type { AgentKind, MachineInfo } from "@gasho/protocol";
import { ContextMenu } from "radix-ui";
import type { ReactElement } from "react";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { AGENT_NAME, agentProblem, otherAgentsOffered } from "@/lib/agents";

export function LaunchMenu({ machine, onPick, children }: { machine: MachineInfo; onPick: (agent: AgentKind) => void; children: ReactElement }) {
  const others = otherAgentsOffered(machine);
  if (others.length === 0) return children;
  const problems = others.map((a) => agentProblem(machine, a)).filter((p) => p !== undefined);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content collisionPadding={8} className={MENU}>
          <ContextMenu.Label className="px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground">エージェントを選んで起動</ContextMenu.Label>
          <ContextMenu.Item onSelect={() => onPick("claude")} className={MENU_ITEM}>
            {AGENT_NAME.claude}
          </ContextMenu.Item>
          {others.map((agent) => (
            <ContextMenu.Item key={agent} disabled={agentProblem(machine, agent) !== undefined} onSelect={() => onPick(agent)} className={MENU_ITEM}>
              {AGENT_NAME[agent]}
            </ContextMenu.Item>
          ))}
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
