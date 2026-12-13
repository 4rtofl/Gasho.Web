// Starting a session from Gasho's screen, by every way there is: the launch form, a worktree's "＋", a category's "＋" and
// a plugin's useLaunchSession; and opening a conversation again, from "過去の会話" and a plugin's useResumeSession.
import { useMemo } from "react";
import type { AgentKind, CommandResult, EffortLevel, SessionModel, SessionProfile } from "@gasho/protocol";
import type { AccountPicking } from "./accounts.ts";
import { launchAgentField } from "./agents.ts";
import { API_ACCOUNTS, CODEX_ACCOUNT_SERVERS, SESSION_ACCOUNTS } from "./beta.ts";
import { sendCommand, useBetaFeature } from "./store.ts";

/** How long to wait for a new session, a little longer than the Gasho server does. */
const LAUNCH_WAIT_MS = 60_000;

export interface LaunchInput {
  cwd: string;
  name?: string;
  trust?: boolean;
  /** The agent to start: Claude Code when absent. */
  agent?: AgentKind;
  /** The model and the effort level to start with: the Gasho server's defaults when absent. */
  model?: SessionModel;
  effort?: EffortLevel;
  /** The kind of session to start (a chat): an ordinary one when absent. */
  profile?: SessionProfile;
  /** The agent's account to start with: its default when absent. */
  account?: string;
}

function launchSession(machine: string, input: LaunchInput): Promise<CommandResult> {
  return sendCommand(
    machine,
    {
      type: "session.launch",
      cwd: input.cwd,
      name: input.name,
      ...(input.trust ? { trust: true } : {}),
      ...launchAgentField(input.agent ?? "claude"),
      ...(input.model ? { model: input.model } : {}),
      ...(input.effort ? { effort: input.effort } : {}),
      ...(input.profile ? { profile: input.profile } : {}),
      ...(input.account ? { account: input.account } : {}),
    },
    LAUNCH_WAIT_MS,
  );
}

/** How long to wait for a conversation opened again (session.resume): a little longer than the Gasho server waits for Claude Code to start. */
const RESUME_WAIT_MS = 50_000;

/**
 * Opens a conversation again (session.resume), as "過去の会話" and a plugin's useResumeSession do. `account`: the
 * account it runs with; without it, the one it ran with, if gasho-daemon knows it.
 */
export function resumeSession(machine: string, sessionId: string, account?: string): Promise<CommandResult> {
  return sendCommand(machine, { type: "session.resume", sessionId, ...(account ? { account } : {}) }, RESUME_WAIT_MS);
}

/** The one way the screen starts a session. */
export const useSessionLauncher = () => launchSession;

/** The agents whose accounts the person picks for a session here, as the Beta features say. */
export function useAccountPicking(): AccountPicking {
  const claude = useBetaFeature(SESSION_ACCOUNTS);
  const codex = useBetaFeature(CODEX_ACCOUNT_SERVERS);
  const api = useBetaFeature(API_ACCOUNTS) && claude;
  return useMemo(() => ({ claude, codex, api }), [claude, codex, api]);
}
