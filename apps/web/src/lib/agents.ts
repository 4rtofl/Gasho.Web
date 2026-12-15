// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The agents that run sessions (Claude Code, Codex, Antigravity, Qwen Code): what the screen calls them, what a session of each can
// do, and which one a new session starts with.
import type { AgentDefault, AgentInfo, AgentKind, AgentModel, AgentOperation, AgentStatus, MachineInfo, ServerInfo } from "@gasho/protocol";
import { compareVersions } from "./daemon-update.ts";

/** The version of Codex that Gasho was checked with (docs/research.md). */
export const CODEX_CHECKED_VERSION = "0.170.0";

/** The first gasho-daemon that knows Antigravity (4rtofl/Gasho.Daemon#130): an older one never lists it. */
export const ANTIGRAVITY_DAEMON_VERSION = "1.23.2";

/**
 * The first Gasho server that relays Antigravity (4rtofl/Gasho.Hub#101): an older one leaves it out of what a working
 * server has, so that it looks as if agy were not found there.
 */
export const ANTIGRAVITY_HUB_VERSION = "1.27.2";

export const AGENT_NAME: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", qwen: "Qwen Code" };
/** The agent as the one who works and answers in a session ("Claude からの質問"). */
export const AGENT_SPEAKER: Record<AgentKind, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity", qwen: "Qwen" };
/** What to run on the working server to log in. Qwen Code's: it asks for the model to use (/auth). */
export const AGENT_LOGIN_COMMAND: Record<AgentKind, string> = { claude: "claude auth login", codex: "codex login", antigravity: "agy acp --login", qwen: "qwen" };

/** The agents besides Claude Code, which every gasho-daemon starts, in the order the screen offers them. */
export const OTHER_AGENTS: readonly Exclude<AgentKind, "claude">[] = ["codex", "antigravity", "qwen"];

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
 * The models a session switches among when its agent lists its own (Codex's, Antigravity's), in place of Claude Code's.
 * None for Claude Code, and for an agent its gasho-daemon does not list models of (one that has not learned them yet).
 */
export const ownModels = (machine: MachineInfo, session: { agent?: AgentKind }): AgentModel[] | undefined =>
  machine.agents?.[sessionAgent(session)]?.models;

/**
 * Whether the agent's gasho-daemon moves an effort level that a model does not have to a near one the model has (the
 * nearest lower), rather than leaving it out: Antigravity's (and Qwen Code's) does, on switching the model and on a launch with Gasho's
 * default (4rtofl/Gasho.Daemon#147). For Codex, the screen picks the model's default itself.
 */
export const adjustsEffort = (agent: AgentKind): boolean => agent === "antigravity" || agent === "qwen";

/** What the next reply of a session of an agent with its own models runs on, with what is picked for it. */
export interface NextModel {
  model?: string;
  effort?: string;
  /** The effort levels of `model`: none when the list does not have it. */
  efforts?: string[];
}

/**
 * The model and effort level the next reply runs on: those picked, or the session's. A picked effort level the model
 * does not have is left out. Switching the model to one without the session's effort level switches to the model's
 * default, so as not to send one it cannot take; the session's own stays while its model does. Where gasho-daemon moves
 * the effort level itself (`adjusts`, adjustsEffort), the session's own stays and is not sent: the session then says
 * the one it moved to.
 */
export function nextModel(
  models: readonly AgentModel[],
  session: { model?: string; agentEffort?: string },
  picks: { agentModel?: string; agentEffort?: string },
  adjusts = false,
): NextModel {
  const model = picks.agentModel ?? session.model;
  const listed = models.find((m) => m.id === model);
  if (!listed) return { model, effort: picks.agentEffort ?? session.agentEffort };
  const takes = (e: string | undefined) => e !== undefined && listed.efforts.includes(e);
  const kept = model === session.model || adjusts ? session.agentEffort : [session.agentEffort, listed.defaultEffort].find(takes);
  return { model, effort: takes(picks.agentEffort) ? picks.agentEffort : kept, efforts: listed.efforts };
}

/** What session.input switches: what the next reply runs on that differs from what the session uses. */
export function ownModelSwitch(next: NextModel, session: { model?: string; agentEffort?: string }): { agentModel?: string; agentEffort?: string } {
  return {
    ...(next.model !== undefined && next.model !== session.model ? { agentModel: next.model } : {}),
    ...(next.effort !== undefined && next.effort !== session.agentEffort ? { agentEffort: next.effort } : {}),
  };
}

/** The models an agent lists on the working servers, each once (named as the first working server names it). */
export function agentModelsOf(machines: readonly MachineInfo[], agent: AgentKind): AgentModel[] {
  const seen = new Map<string, AgentModel>();
  for (const m of machines) for (const model of m.agents?.[agent]?.models ?? []) if (!seen.has(model.id)) seen.set(model.id, model);
  return [...seen.values()];
}

/**
 * The effort levels a default can be: those of `model`, or, for a model the lists do not have (the agent's own default
 * among them), any a listed model has.
 */
export function defaultEfforts(models: readonly AgentModel[], model: string | undefined): string[] {
  const listed = models.find((m) => m.id === model);
  return listed ? listed.efforts : [...new Set(models.flatMap((m) => m.efforts))];
}

/**
 * Why a saved default of an agent (AgentDefault) will not be used as it is: gasho-daemon starts the session without one
 * its working server's agent does not offer, or, where it moves effort levels (adjustsEffort), with a near one the
 * model has. Nothing is said while no working server lists the agent's models.
 */
export function agentDefaultProblems(agent: AgentKind, models: readonly AgentModel[], saved: AgentDefault | undefined): string[] {
  if (!saved || models.length === 0) return [];
  const name = AGENT_NAME[agent];
  const listed = models.find((m) => m.id === saved.model);
  const problems: string[] = [];
  if (saved.model !== undefined && !listed) {
    problems.push(`既定のモデル「${saved.model}」は、どの working server の ${name} の一覧にもありません。起動では使わず、${name} の既定のモデルで始めます。`);
  }
  if (saved.effort === undefined || defaultEfforts(models, listed?.id).includes(saved.effort)) return problems;
  if (adjustsEffort(agent) && listed && listed.efforts.length === 0) {
    // A model without effort levels (Antigravity's Orchestrator ones): gasho-daemon starts it without one.
    problems.push(`${listed.name} には Effort がありません。既定の Effort「${saved.effort}」は使わずに起動します。`);
  } else if (adjustsEffort(agent) && listed && defaultEfforts(models, undefined).includes(saved.effort)) {
    problems.push(`既定の Effort「${saved.effort}」は、${listed.name} にはありません。起動では、${listed.name} の近い Effort に寄せます。`);
  } else {
    const on = listed ? `${listed.name} では` : `${name} のどのモデルでも`;
    problems.push(`既定の Effort「${saved.effort}」は、${on}選べません。起動では使わず、${name} の既定の Effort で始めます。`);
  }
  return problems;
}

/** The agent is offered on this working server: it is installed, and its gasho-daemon can start it. Claude Code always is. */
export const agentOffered = (machine: MachineInfo, agent: AgentKind): boolean =>
  agent === "claude" || machine.agents?.[agent]?.canLaunch === true;

/** Why an agent cannot be picked on a working server that offers it. */
export function agentProblem(machine: MachineInfo, agent: AgentKind): string | undefined {
  if (agent === "claude") return undefined;
  const status = machine.agents?.[agent]?.status;
  if (status === "available") return undefined;
  // Qwen Code is "logged in" once a model is written in its settings: it said it had none when a session started.
  if (status === "loginRequired" && agent === "qwen") return `${machine.name} の ~/.qwen/settings.json に、使うモデルを書くと使えます。`;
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
 * Why a working server whose gasho-daemon knows Antigravity has none: "agy" when it did not find agy (it lists none then,
 * as an older gasho-daemon does, which is told apart by its version), "hub" when the Gasho server is too old to relay it
 * (whether agy is there cannot be told then). Nothing where it has Antigravity, or while the Gasho server is not known.
 */
export function antigravityAbsence(machine: MachineInfo, server: Pick<ServerInfo, "version"> | undefined): "agy" | "hub" | undefined {
  if (machine.agents?.antigravity || !server) return undefined;
  const version = machine.daemonVersion;
  if (version === undefined || compareVersions(version, ANTIGRAVITY_DAEMON_VERSION) < 0) return undefined;
  return compareVersions(server.version, ANTIGRAVITY_HUB_VERSION) >= 0 ? "agy" : "hub";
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
