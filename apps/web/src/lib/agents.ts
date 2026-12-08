// The agents that run sessions (Claude Code, Codex): what the screen calls them, what a session of each can do, and which
// one a new session starts with.
import type { AgentDefault, AgentInfo, AgentKind, AgentModel, AgentOperation, AgentStatus, MachineInfo } from "@gasho/protocol";
import { compareVersions } from "./daemon-update.ts";

/** The version of Codex that Gasho was checked with (docs/research.md). */
export const CODEX_CHECKED_VERSION = "0.170.0";

export const AGENT_NAME: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex" };
/** The agent as the one who works and answers in a session ("Claude からの質問"). */
export const AGENT_SPEAKER: Record<AgentKind, string> = { claude: "Claude", codex: "Codex" };
/** What to run on the working server to log in. */
export const AGENT_LOGIN_COMMAND: Record<AgentKind, string> = { claude: "claude auth login", codex: "codex login" };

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
 * The models a session switches among when its agent lists its own (Codex's), in place of Claude Code's. None for
 * Claude Code, and for an agent its gasho-daemon does not list models of.
 */
export const ownModels = (machine: MachineInfo, session: { agent?: AgentKind }): AgentModel[] | undefined =>
  machine.agents?.[sessionAgent(session)]?.models;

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
 * default, so as not to send one it cannot take; the session's own stays while its model does.
 */
export function nextModel(
  models: readonly AgentModel[],
  session: { model?: string; agentEffort?: string },
  picks: { agentModel?: string; agentEffort?: string },
): NextModel {
  const model = picks.agentModel ?? session.model;
  const listed = models.find((m) => m.id === model);
  if (!listed) return { model, effort: picks.agentEffort ?? session.agentEffort };
  const takes = (e: string | undefined) => e !== undefined && listed.efforts.includes(e);
  const kept = model === session.model ? session.agentEffort : [session.agentEffort, listed.defaultEffort].find(takes);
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
 * Why a saved default of an agent (AgentDefault) will not be used: gasho-daemon starts the session without one its
 * working server's agent does not offer. Nothing is said while no working server lists the agent's models.
 */
export function agentDefaultProblems(agent: AgentKind, models: readonly AgentModel[], saved: AgentDefault | undefined): string[] {
  if (!saved || models.length === 0) return [];
  const name = AGENT_NAME[agent];
  const listed = models.find((m) => m.id === saved.model);
  const problems: string[] = [];
  if (saved.model !== undefined && !listed) {
    problems.push(`既定のモデル「${saved.model}」は、どの working server の ${name} の一覧にもありません。起動では使わず、${name} の既定のモデルで始めます。`);
  }
  if (saved.effort !== undefined && !defaultEfforts(models, listed?.id).includes(saved.effort)) {
    const on = listed ? `${listed.name} では` : `${name} のどのモデルでも`;
    problems.push(`既定の Effort「${saved.effort}」は、${on}選べません。起動では使わず、${name} の既定の Effort で始めます。`);
  }
  return problems;
}

/** Codex is offered on this working server: it is installed, and its gasho-daemon can start it. */
export const codexOffered = (machine: MachineInfo): boolean => machine.agents?.codex?.canLaunch === true;

/** Why Codex cannot be picked on a working server that offers it. */
export function codexProblem(machine: MachineInfo): string | undefined {
  const status = machine.agents?.codex?.status;
  if (status === "available") return undefined;
  return status === "loginRequired"
    ? `${machine.name} で codex login を実行すると使えます。`
    : `${machine.name} の Codex の状態を確かめられません。`;
}

export const codexUsable = (machine: MachineInfo): boolean => codexOffered(machine) && codexProblem(machine) === undefined;

/** The agent a new session starts with on a working server: the default one, or Claude Code where that cannot be used. */
export function launchAgentFor(machine: MachineInfo, defaultAgent: AgentKind | undefined): AgentKind {
  return defaultAgent === "codex" && codexUsable(machine) ? "codex" : "claude";
}

/** What session.launch says about the agent: nothing for Claude Code, which every gasho-daemon starts. */
export const launchAgentField = (agent: AgentKind): { agent?: AgentKind } => (agent === "codex" ? { agent } : {});

/** What a "＋" says it does. Where only Claude Code can be started, it says what it always said. */
export function launchTitle(machine: MachineInfo, defaultAgent: AgentKind | undefined, what: string): string {
  if (!codexOffered(machine)) return what;
  return `${what}：${AGENT_NAME[launchAgentFor(machine, defaultAgent)]}（右クリックか長押しで、エージェントを選べます）`;
}

/** Sessions show which agent runs them once Codex can be used somewhere. */
export const showsAgents = (machines: readonly MachineInfo[]): boolean => machines.some(codexUsable);
