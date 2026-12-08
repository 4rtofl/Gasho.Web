// The agents that run sessions (Claude Code, Codex, Antigravity): what the screen calls them, what a session of each can
// do, and which one a new session starts with.
import type { AgentInfo, AgentKind, AgentOperation, AgentStatus, MachineInfo } from "@gasho/protocol";
import { compareVersions } from "./daemon-update.ts";

/** The version of Codex that Gasho was checked with (docs/research.md). */
export const CODEX_CHECKED_VERSION = "0.170.0";

/** The first gasho-daemon that knows Antigravity (4rtofl/Gasho.Daemon#130): an older one never lists it. */
export const ANTIGRAVITY_DAEMON_VERSION = "1.23.2";

export const AGENT_NAME: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity" };
/** The agent as the one who works and answers in a session ("Claude からの質問"). */
export const AGENT_SPEAKER: Record<AgentKind, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" };
/** What to run on the working server to log in. */
export const AGENT_LOGIN_COMMAND: Record<AgentKind, string> = { claude: "claude auth login", codex: "codex login", antigravity: "agy acp --login" };

/** The agents besides Claude Code, which every gasho-daemon starts, in the order the screen offers them. */
export const OTHER_AGENTS: readonly Exclude<AgentKind, "claude">[] = ["codex", "antigravity"];

export const AGENT_STATUS_LABEL: Record<AgentStatus, string> = {
  available: "使えます",
  loginRequired: "ログインしていません",
  unknown: "状態を確かめられませんでした",
};

/** Whether this Codex is older than the version Gasho was checked with; an unknown version is not said to be. */
export function codexOutdated(codex: AgentInfo): boolean {
  return codex.version !== undefined && compareVersions(codex.version, CODEX_CHECKED_VERSION) < 0;
}

/** The agent of a session: one that names none is Claude Code's. */
export const sessionAgent = (session: { agent?: AgentKind }): AgentKind => session.agent ?? "claude";

/** Whether a session can do this. A gasho-daemon that does not list what its agents can do runs only Claude Code. */
export function canDo(machine: MachineInfo, session: { agent?: AgentKind }, operation: AgentOperation): boolean {
  const agent = sessionAgent(session);
  const operations = machine.agents?.[agent]?.operations;
  return operations ? operations.includes(operation) : agent === "claude";
}

/**
 * Whether the composer offers Claude Code's models and effort levels to a session of this agent. Antigravity has models
 * and thinking levels of its own (AgentInfo.models of gasho-daemon), which the screen does not offer yet: its sessions
 * start with Gasho's defaults for it and keep them.
 */
export const offersClaudeChoices = (agent: AgentKind): boolean => agent !== "antigravity";

/** The agent is offered on this working server: it is installed, and its gasho-daemon can start it. Claude Code always is. */
export const agentOffered = (machine: MachineInfo, agent: AgentKind): boolean =>
  agent === "claude" || machine.agents?.[agent]?.canLaunch === true;

/** Why an agent cannot be picked on a working server that offers it. */
export function agentProblem(machine: MachineInfo, agent: AgentKind): string | undefined {
  if (agent === "claude") return undefined;
  const status = machine.agents?.[agent]?.status;
  if (status === "available") return undefined;
  return status === "loginRequired"
    ? `${machine.name} で ${AGENT_LOGIN_COMMAND[agent]} を実行すると使えます。`
    : `${machine.name} の ${AGENT_NAME[agent]} の状態を確かめられません。`;
}

export const agentUsable = (machine: MachineInfo, agent: AgentKind): boolean => agentOffered(machine, agent) && agentProblem(machine, agent) === undefined;

/** The agents besides Claude Code that this working server offers (each may still need a login). */
export const otherAgentsOffered = (machine: MachineInfo): Exclude<AgentKind, "claude">[] => OTHER_AGENTS.filter((a) => agentOffered(machine, a));

/** Whether there is an agent to choose besides Claude Code on this working server. */
export const offersChoice = (machine: MachineInfo): boolean => otherAgentsOffered(machine).length > 0;

/** Codex is offered on this working server: it is installed, and its gasho-daemon can start it. */
export const codexOffered = (machine: MachineInfo): boolean => agentOffered(machine, "codex");

/** Why Codex cannot be picked on a working server that offers it. */
export const codexProblem = (machine: MachineInfo): string | undefined => agentProblem(machine, "codex");

export const codexUsable = (machine: MachineInfo): boolean => agentUsable(machine, "codex");

/**
 * Whether this gasho-daemon knows Antigravity but did not find agy on its working server: it lists no Antigravity then,
 * as an older one does, which is told apart by its version.
 */
export function antigravityMissing(machine: MachineInfo): boolean {
  if (machine.agents?.antigravity) return false;
  const version = machine.daemonVersion;
  return version !== undefined && compareVersions(version, ANTIGRAVITY_DAEMON_VERSION) >= 0;
}

/** The agent a new session starts with on a working server: the default one, or Claude Code where that cannot be used. */
export function launchAgentFor(machine: MachineInfo, defaultAgent: AgentKind | undefined): AgentKind {
  return defaultAgent !== undefined && defaultAgent !== "claude" && agentUsable(machine, defaultAgent) ? defaultAgent : "claude";
}

/** What session.launch says about the agent: nothing for Claude Code, which every gasho-daemon starts. */
export const launchAgentField = (agent: AgentKind): { agent?: AgentKind } => (agent === "claude" ? {} : { agent });

/** What a "＋" says it does. Where only Claude Code can be started, it says what it always said. */
export function launchTitle(machine: MachineInfo, defaultAgent: AgentKind | undefined, what: string): string {
  if (!offersChoice(machine)) return what;
  return `${what}：${AGENT_NAME[launchAgentFor(machine, defaultAgent)]}（右クリックか長押しで、エージェントを選べます）`;
}

/** Sessions show which agent runs them once an agent besides Claude Code can be used somewhere. */
export const showsAgents = (machines: readonly MachineInfo[]): boolean => machines.some((m) => OTHER_AGENTS.some((a) => agentUsable(m, a)));
