// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Data shapes and messages shared by gasho-daemon, gasho-hub and gasho-web.
// This package contains types only, so every import of it must be `import type`.

import type { PluginAppInfo, PluginScreenAction, PluginTree, PluginUiEvent, PluginViewContext } from "./parts.ts";

export type * from "./parts.ts";

/**
 * Status reported by `claude agents --json`. Claude Code reports "busy" also after Claude's turn has ended while work
 * it started runs on in the background; gasho-daemon reports "idle" when only shells and monitors run on then (see
 * SessionInfo.background).
 */
export type SessionStatus = "busy" | "waiting" | "idle" | "unknown";

/** What a background task is: a shell command, a monitor (a command whose output wakes Claude), a subagent, a workflow. */
export type BackgroundTaskKind = "shell" | "monitor" | "agent" | "workflow";

/**
 * Where a session's state of the Cyber Verification Program comes from (4rtofl/Gasho.Epic#1069). account: the setting
 * of its account (AgentAccount.cvp); refusal: the latest refusal of the API its transcript records with the program's
 * state (Claude Code's stop_details.cyber_verification), which goes before the setting for this session only and never
 * changes it. "refusal" and SessionCvp.tier are sent from 4rtofl/Gasho.Epic#1080 on: gasho-daemon sends only "account"
 * for now, without a tier.
 */
export type CvpSource = "account" | "refusal";

/** A session's state of the Cyber Verification Program (SessionInfo.cvp). */
export interface SessionCvp {
  /** Whether the program covers the session: the screens show "CVP" after the model's name. */
  enabled: boolean;
  /**
   * The access it has (source "refusal" only, when the API told it and gasho-daemon knows it): "defense" (Defense
   * Access), "red_team" (Red Team Access) or "specialized" (Specialized Access). The screens show their own words for
   * it, never the value, and nothing for one they do not know. Sent from 4rtofl/Gasho.Epic#1080 on: gasho-daemon sends
   * none for now.
   */
  tier?: string;
  source: CvpSource;
}

/** What an agent waits for before it goes on by itself (SessionInfo.awaiting), as `gasho-daemon session wait` was told. */
export interface SessionAwaiting {
  /** What the agent waits for (--for). */
  for: string;
  /** What it does once that ends (--then). */
  then: string;
  /** When it said so (ms). */
  at: number;
}

/**
 * Work that Claude Code runs in the background for a session (a tool called with `run_in_background`, a monitor, a
 * subagent, a workflow). It runs on after Claude's turn has ended, until it finishes or is stopped.
 */
export interface BackgroundTask {
  /** Claude Code's id for it (a shell's task id, a subagent's agentId). */
  id: string;
  kind: BackgroundTaskKind;
  /** What it is for: the description Claude gave it, or else what it runs. */
  title: string;
  /** Shells and monitors: the command. */
  command?: string;
  /** When Claude started it (ms). */
  startedAt?: number;
}

/**
 * How the session is reachable from the official apps.
 * - server: spawned by `claude remote-control` (server mode)
 * - interactive: an interactive session with Remote Control enabled
 * - none: a local session without Remote Control
 */
export type RcMode = "server" | "interactive" | "none";

export interface GitHubRepo {
  owner: string;
  name: string;
  url: string;
}

export interface PrLink {
  number: number;
  url: string;
  repository: string;
}

/** A Git repository inside a session's folder, for a folder that is not itself in a repository. */
export interface SessionRepo {
  /** Path from the session's folder, such as "app" or "org/app". */
  path: string;
  branch?: string;
  github?: GitHubRepo;
}

/** The git worktree a session's folder is in. Older gasho-daemons do not tell it. */
export interface SessionWorktree {
  /** The worktree's top folder. */
  path: string;
  /** The repository: the folder of its main worktree (of the repository itself, when bare). Its worktrees share it. */
  repo: string;
  /** Absent when HEAD is detached. */
  branch?: string;
}

/** A repository registered with a working server (repo.register): the sidebar lists its worktrees, also without sessions. */
export interface RegisteredRepo {
  /** Its folder, as SessionWorktree.repo names it. */
  path: string;
  github?: GitHubRepo;
  /** Its worktrees whose folder is there, as `git worktree list` gives them (the main one first). */
  worktrees: RepoWorktree[];
  /** Why its worktrees could not be read (its folder is gone, or is no longer a repository). */
  error?: string;
}

export interface RepoWorktree {
  /** Its top folder, as SessionWorktree.path names it. */
  path: string;
  /** Absent when HEAD is detached. */
  branch?: string;
}

/**
 * A repository that MachineInfo.folders are in (or, for a folder outside any repository, whose worktrees are directly
 * inside it): one that repo.register would register for one of those folders.
 */
export interface FolderRepo {
  /** Its folder, as SessionWorktree.repo names it. */
  path: string;
  /** How many worktrees `git worktree list` gives it (the main one too), as RegisteredRepo.worktrees counts them. */
  worktreeCount: number;
}

export interface SessionInfo {
  /** Local session id (UUID); for Codex, the id of its thread; for Antigravity, the sessionId agy gives its conversation. */
  sessionId: string;
  /** The agent that runs the session. Absent means Claude Code. */
  agent?: AgentKind;
  pid?: number;
  cwd: string;
  name?: string;
  /** Title generated by Claude Code (`ai-title` in the transcript). */
  title?: string;
  kind?: string;
  /**
   * The kind of session it was started as (session.launch's `profile`): "chat" for a conversation that belongs to no
   * folder (the plugin Just Chat, 4rtofl/Gasho.Epic#176), which the lists of worktrees and sessions leave out. Absent
   * for an ordinary session. Not `kind`, which says something else.
   */
  profile?: SessionProfile;
  /**
   * The session's tab is pinned (session.pin): the tabs put it at the left end, with its status and its agent only.
   * gasho-daemon keeps it across restarts, the same for every screen. Only while the Beta feature session-tab-pin is
   * enabled; absent otherwise, when not pinned, and from a gasho-daemon before it was added.
   */
  pinned?: boolean;
  status: SessionStatus;
  waitingFor?: string;
  startedAt?: number;
  /** `session_…` id used in https://claude.ai/code/<id>. */
  bridgeSessionId?: string;
  rcMode: RcMode;
  gitBranch?: string;
  github?: GitHubRepo;
  prLinks: PrLink[];
  costUSD?: number;
  lastActivityAt?: number;
  /** Started by Gasho (in a terminal of gasho-daemon's), so Gasho can send input to it. */
  managed?: boolean;
  /**
   * The name of the session's terminal, as `gasho-daemon attach` takes it: sessions started from Gasho only. Absent
   * for the rest, and from a gasho-daemon that does not send it.
   */
  terminal?: string;
  /** Inputs waiting until the session is idle. */
  pendingInputs?: number;
  /**
   * The inputs waiting (those pendingInputs counts), oldest first: sessions started from Gasho, from a gasho-daemon that
   * keeps them (Gasho.Hub's docs/session-paging.md, 4rtofl/Gasho.Epic#312).
   */
  queuedInputs?: WaitingInput[];
  /**
   * Sessions started from Gasho: the ids the session had before, oldest first. /clear (and /resume) make Claude Code go
   * on in the same process under a new id; a page still open on an earlier id goes to this session.
   */
  previousSessionIds?: string[];
  /**
   * The agent's account the session runs with (AgentAccount.id), kept while it hibernates and wakes, and given to a fork
   * and to a conversation opened again: sessions started from Gasho by a gasho-daemon that picks accounts
   * (canPickAccount, canPickCodexAccount). Absent for the rest.
   */
  account?: string;
  /** Repositories inside the folder, when the folder is not in a repository but holds some (a workspace of repos). */
  repos?: SessionRepo[];
  /** Absent when the folder is not in a repository. */
  worktree?: SessionWorktree;
  /**
   * The model the session uses, as Claude Code names it ("Opus 5.5"); from the transcript. A session of an agent that
   * lists its models (AgentInfo.models): the model's id.
   */
  model?: string;
  /** Sessions started from Gasho: the effort level and ultracode as Claude Code shows them above the prompt. */
  effort?: EffortLevel;
  ultracode?: boolean;
  /**
   * Sessions started from Gasho: whether Claude Code's fast mode (/fast) is on, for this session only (gasho-daemon
   * starts Claude Code with fastModePerSessionOptIn, so it starts off).
   */
  fast?: boolean;
  /**
   * Sessions of Claude Code: whether the Cyber Verification Program (CVP) is on for the session (4rtofl/Gasho.Epic#1069).
   * Present when the session's account has it on (AgentAccount.cvp; sessions started from Gasho); absent otherwise, and
   * from a gasho-daemon before it was added (canSetAccountCvp). The state read from a refusal of the API (source
   * "refusal", with its tier) comes with 4rtofl/Gasho.Epic#1080.
   */
  cvp?: SessionCvp;
  /** A session of an agent that lists its models (AgentInfo.models): the effort level it uses, as the agent names it. */
  agentEffort?: string;
  /**
   * Sessions started from Gasho: the tokens used so far. Claude Code: by the session's replies and its subagents'.
   * Codex: what the thread's total gained at each thread/tokenUsage/updated of its app-server (the total starts again
   * when a context overflows), without its subagents; absent until Codex reports it.
   */
  tokens?: TokenUsage;
  /**
   * While the session is at work (busy, or waiting for an answer: the same work goes on), when that work started and
   * the tokens the session had written then; absent out of work. Added by gasho-hub (1.27.1 and later), not sent by
   * gasho-daemon. Gasho.Hub docs/sessions.md.
   */
  work?: SessionWork;
  /** …and per hour over the last 48 hours, oldest first: [start of the hour (ms), use]. Hours without use are left out. */
  tokenHours?: [number, TokenUsage][];
  /**
   * Sessions started from Gasho by a gasho-daemon of plugin API 1.4 or later: the context window, as the session's agent
   * last reported it (Claude Code's status line, Codex's thread/tokenUsage/updated). Absent until it does, and for
   * Codex when it does not tell the size of the model's window.
   */
  context?: ContextWindow;
  /**
   * …and the Claude.ai plan's usage limits, as of the session's latest reply. Absent until then, and when the session
   * does not use a Claude.ai plan (an API key).
   */
  limits?: PlanLimits;
  /**
   * Sessions of Codex: the usage limits of the ChatGPT plan Codex uses, as its app-server last told them
   * (account/rateLimits/read each time gasho-daemon connects to it, then account/rateLimits/updated). They are the
   * account's, the same for every session of Codex on the working server. Absent until Codex tells them, and when it
   * tells none (an API key and the like).
   */
  codexLimits?: CodexLimits;
  /**
   * Permission requests waiting for an answer, oldest first (Claude Code's PermissionRequest hook). They can be
   * answered from Gasho (`permission.answer`), or in the terminal or the official apps, which removes them here.
   */
  permissionRequests?: PermissionRequestInfo[];
  /**
   * Work Claude Code runs in the background for the session, oldest first, as its transcript records it; absent when
   * none runs, and from a gasho-daemon that does not read it. Sessions started from Gasho can stop it
   * (`session.stopTask`).
   */
  background?: BackgroundTask[];
  /**
   * The agent said it ends its turn to go on later by itself (`gasho-daemon session wait --for … --then …`): what it waits
   * for and what it does then. Cleared when the next turn starts (4rtofl/Gasho.Epic#548). Absent otherwise, and from a
   * gasho-daemon that does not send it.
   */
  awaiting?: SessionAwaiting;
  /**
   * Sessions started from Gasho that nobody used for a while: "hibernated" while their Claude Code does not run (their
   * conversation can still be read, and `status` stays "idle"), "resuming" while it starts again. An input sent to the
   * session brings it back and is typed then. Absent while the session runs.
   */
  hibernation?: "hibernated" | "resuming";
  /** Why a hibernated session could not be brought back; `session.wake` tries again. Inputs sent to it are kept. */
  resumeError?: string;
  /**
   * Sessions started with `gasho-daemon session launch` from another session's Claude Code (a session's Agent sets
   * up a worktree and starts a session in it; see the skill gasho:launch-gasho-session): that session. Absent for
   * the rest, and from a gasho-daemon before it was added.
   */
  launchedBy?: SessionParent;
  /**
   * The screens of Senjus the session may use now (the Beta feature senju): one per Senju, granted by the person in
   * Gasho (an answer "always" to a question with `screen`, or screen.grant). gasho-daemon keeps them in memory only,
   * until the session ends, the person takes them back (screen.revoke), another session is given the Senju to operate,
   * the Senju stops, or gasho-daemon restarts. For the session's card to show: the Gasho server does not take them as
   * leave to pass a call on, but records the person's answers and grants it relays itself. Absent when there are none,
   * and from a gasho-daemon before it was added.
   */
  screenGrants?: ScreenGrant[];
  /**
   * The automation whose conversation this session is (Automation.chatSessionId; a Reaction's, 4rtofl/Gasho.Epic#823):
   * the screens show it in the Reactions, not on the home nor among the worktrees. It stays with the session when it
   * hibernates and comes back, and when it is opened again (automation.chat). Absent for the rest, and from a
   * gasho-daemon before it was added.
   */
  automationId?: string;
  /**
   * The automation (a Reaction, 4rtofl/Gasho.Epic#823) that started this session when it ran (AutomationRun.sessionId):
   * the screens put its tab apart from those of the sessions a person started (4rtofl/Gasho.Epic#955). Not the
   * automation whose conversation the session is (`automationId`): that one has no reactionId. gasho-daemon keeps it
   * with the session when it hibernates and comes back, is opened again (session.resume), and when gasho-daemon
   * restarts; the automation may have been removed since. A session this one starts (`launchedBy`), and a fork of it,
   * have none. Absent for the rest, and from a gasho-daemon before it was added.
   */
  reactionId?: string;
}

/**
 * The session whose Claude Code started a session with `gasho-daemon session launch`, as it was then. A parent's id
 * changes with /clear: `sessionId` is its id now while gasho-daemon keeps the parent (one of the sessions it started),
 * and the id it had then otherwise (the parent may be gone). `cwd` stays: the worktree of the parent can outlive it.
 */
export interface SessionParent {
  sessionId: string;
  /** The parent's folder when it started the session. */
  cwd: string;
}

/** A permission Claude Code asks for before using a tool. */
export interface PermissionRequestInfo {
  /** Given by gasho-daemon; answers name it. */
  id: string;
  toolName: string;
  /** The tool's input as pretty JSON, clipped. */
  input: string;
  /** Its most telling field (the command, the file, …). */
  summary?: string;
  at: number;
  /**
   * What "allow from now on" would allow, in Claude Code's notation ("Bash(npm test:*)"), when Claude Code suggests
   * a permanent rule for this request; absent when it does not, and "always" cannot be answered. A request that
   * gasho-daemon asks itself (one with `screen`) says it in Gasho's words instead ("このセッションのあいだ、画面を見る").
   */
  always?: string;
  /**
   * AskUserQuestion: the questions Claude asks the person. "allow" answers them with `answers`; without answers,
   * Claude Code would keep its own dialog open. Absent when gasho-daemon cannot pass answers on (before this field).
   */
  questions?: AskedQuestion[];
  /**
   * ExitPlanMode: the plan Claude asks to go ahead with (Markdown, clipped). "allow" approves it (and the session goes
   * on in the `mode` given); "deny" with a `message` sends it back for Claude to plan again. Absent when gasho-daemon
   * cannot approve a plan (before this field).
   */
  plan?: string;
  /**
   * A question that gasho-daemon holds no hook for (it restarted while the question was open, the hook timed out, or
   * it was spent): shown from the transcript, for a session started from Gasho. Answering it closes Claude Code's
   * dialog (Claude is told the person declined it) and sends the answers as the next message.
   */
  answerAsMessage?: boolean;
  /**
   * The question can no longer be answered from Gasho, and why: "expired", its hook timed out and Claude Code
   * switched to its own dialog in the terminal; "undelivered", the hook could not pass it to gasho-daemon. Answer it
   * in the terminal. Absent while Gasho can answer it.
   */
  unanswerable?: QuestionUnanswerable;
  /**
   * A question gasho-daemon asks itself before a session's screen tool uses a Senju (the Beta feature senju): the
   * Senju and the level asked for. "allow": this call only (screen.request names this question's `id`, for the Gasho
   * server to check). "always": this level on this Senju for the rest of the session (SessionInfo.screenGrants).
   * "deny": refused, and not asked again in this session; a `message` is told to the agent. With `screen.holder`,
   * "allow" is not offered, and "always" moves the grant to operate to this session (see ScreenAsk.holder). Absent for
   * the rest, and from a gasho-daemon before it was added.
   */
  screen?: ScreenAsk;
}

/** Why a question can no longer be answered from Gasho: Claude Code asks it in the terminal. */
export type QuestionUnanswerable = "expired" | "undelivered";

/** One question of an AskUserQuestion. */
export interface AskedQuestion {
  question: string;
  /** A short label for it ("Auth method"). */
  header?: string;
  options: AskedOption[];
  /** More than one option can be chosen. */
  multiSelect?: boolean;
}

export interface AskedOption {
  label: string;
  description?: string;
  /** Something to look at when the option is chosen (a mockup, a code snippet), shown in a monospace box. */
  preview?: string;
}

/**
 * The answer to one question of an AskUserQuestion: the options chosen (indexes into its `options`; at most one when
 * it is not multiSelect) and what the person wrote instead of an option, or besides them.
 */
export interface QuestionAnswer {
  picked: number[];
  text?: string;
}

/** The permission mode a session goes on in once its plan is approved: auto mode, or asking before each edit. */
export type PlanMode = "auto" | "default";

/**
 * allow: this once. always: this time and from now on, as Claude Code suggests (a question with `screen`: for the rest
 * of the session). deny: Claude stops and waits.
 */
export type PermissionDecision = "allow" | "always" | "deny";

/**
 * A session's context window, from Claude Code's status line (its `context_window`) or Codex's
 * thread/tokenUsage/updated (its `last` and `modelContextWindow`).
 */
export interface SessionWork {
  /** When the work started (ms, gasho-hub's clock): when gasho-hub first saw the session at work. */
  startedAt: number;
  /**
   * The session's tokens.output then. Absent when the session had no tokens then (Claude Code's not counted yet, an
   * agent without them); for Codex, which has none until it reports some, 0.
   */
  outputTokens?: number;
}

export interface ContextWindow {
  /**
   * Tokens in the context now. Claude Code: the latest reply's input, cache writes and cache reads. Codex: the latest
   * reply's tokens (`last.totalTokens`), an estimate after a compaction.
   */
  used: number;
  /** The size of the model's context window (200000, 1000000). */
  size: number;
  /** The share used, 0-100, as Claude Code works it out (a whole number). */
  percent: number;
  /** When the agent reported it (ms since the epoch, the working server's clock). */
  at: number;
}

/** A usage limit of the Claude.ai plan: the share of it used, and when it starts again. */
export interface UsageWindow {
  /** 0-100 */
  percent: number;
  /** ms since the epoch */
  resetsAt: number;
}

/**
 * The Claude.ai plan's usage limits, from Claude Code's status line (its `rate_limits`, which Claude Code reads from
 * the headers of the API's replies). They are the account's, the same for every session that uses its login.
 */
export interface PlanLimits {
  /** The 5-hour limit; some plans have none. */
  fiveHour?: UsageWindow;
  /** The weekly limit, all models together. */
  sevenDay?: UsageWindow;
  /** When Claude Code reported them (ms since the epoch, the working server's clock). */
  at: number;
}

/** A usage limit of the plan Codex uses: the share of it used, how long its window is, and when it starts again. */
export interface CodexLimitWindow {
  /** 0-100 */
  percent: number;
  /** The window's length in minutes (300: 5 hours, 10080: a week), when Codex tells it. */
  minutes?: number;
  /** When it starts again (ms since the epoch), when Codex tells it. */
  resetsAt?: number;
}

/**
 * The usage limits of the ChatGPT plan Codex uses, as its app-server tells them (the `rateLimits` of its limit
 * `codex`). The windows depend on the plan: the free plan has a single one of 30 days.
 */
export interface CodexLimits {
  /** Codex's primary limit, and its secondary one; Codex tells either or both. */
  primary?: CodexLimitWindow;
  secondary?: CodexLimitWindow;
  /** The plan as Codex names it ("free", "plus", "pro", …). */
  plan?: string;
  /** When gasho-daemon was told them (ms since the epoch, the working server's clock). */
  at: number;
}

/**
 * A usage limit as Claude Code's get_usage reads it: the share used (0-100), and when it starts again (ms since the
 * epoch). Claude.ai gives some without a time (a window nothing has been used in yet).
 */
export interface PlanUsageWindow {
  percent: number;
  resetsAt?: number;
}

/**
 * The Claude.ai plan's usage limits, as gasho-daemon read them with Claude Code's get_usage (as its /usage does). Unlike
 * PlanLimits, they hold the weekly limits of single models (Fable, …). They are the account's: the same for every
 * session that uses the working server's Claude Code login.
 */
export interface PlanUsage {
  /** When they were read (ms since the epoch, the working server's clock). */
  at: number;
  /**
   * false: get_usage cannot read them with the working server's Claude Code login: it does not use a Claude.ai plan
   * (an API key and the like), or its token may not read the account's usage (claude setup-token).
   */
  available: boolean;
  /** The 5-hour limit; some plans have none. */
  fiveHour?: PlanUsageWindow;
  /** The weekly limit, all models together. */
  sevenDay?: PlanUsageWindow;
  /** The weekly limit of the Sonnet models ("Current week (Sonnet only)" of /usage), on the plans /usage shows it for. */
  sevenDaySonnet?: PlanUsageWindow;
  /** The weekly limits of single models, named as Claude.ai names them. */
  models: (PlanUsageWindow & { name: string })[];
  /**
   * The account of Claude Code they were read with (an id of MachineAccounts' claude: "home" or one added from Gasho).
   * Absent from an older gasho-daemon: the default account.
   */
  account?: string;
}

/** A group of Antigravity's models, which share a 5-hour limit and a weekly one (a group of `agy usage`). */
export interface AntigravityUsageGroup {
  /** The group's name, as agy names it ("Gemini Models", …). */
  name: string;
  /** The names of the group's models, as agy names them (those of its models' list); empty when agy does not tell them. */
  models: string[];
  /** The 5-hour limit (window "5h"); `resetsAt` absent when agy tells no time. */
  fiveHour?: PlanUsageWindow;
  /** The weekly limit (window "weekly"). */
  weekly?: PlanUsageWindow;
}

/**
 * The usage limits of an account of Antigravity, as gasho-daemon read them with `agy usage --json`: each group of
 * models has limits of its own. `groups` is empty when agy could not tell them (not installed, or not logged in).
 */
export interface AntigravityUsage {
  /** When they were read (ms since the epoch, the working server's clock). */
  at: number;
  groups: AntigravityUsageGroup[];
}

/** The agents whose accounts' usage limits usage.get reads. */
export type UsageAgent = "claude" | "codex" | "antigravity";

/** What the Gasho server knows of a working server's plan usage (usage.get): kept in memory, also while it is offline. */
export interface MachineUsage {
  /** The latest limits read. */
  usage?: PlanUsage;
  /** Codex's: the usage limits of the account, as its app-server told them (usage.get with agent codex). */
  codex?: CodexLimits;
  /** Antigravity's: the usage limits of the account, as `agy usage` told them (usage.get with agent antigravity). */
  antigravity?: AntigravityUsage;
  /** Why the latest read failed, when it did (after `usage`, if any). */
  error?: string;
  /** A read is under way. */
  reading?: boolean;
}

/**
 * Tokens of the kinds Claude Code records for each reply, which do not overlap. Codex's input tokens hold its cached
 * ones and those written to the cache: they are taken out of `input`.
 */
export interface TokenUsage {
  input: number;
  output: number;
  /** Written to the prompt cache. */
  cacheWrite: number;
  /** Read from the prompt cache (the conversation so far, read again at every turn). */
  cacheRead: number;
}

/**
 * What a file Claude sent to the person is shown as, by the extension of its name: an image or a video in the
 * conversation, any other file by its name, to download.
 */
export type SentFileKind = "image" | "video" | "file";

/** A file Claude sent to the person (Claude Code's SendUserFile tool). */
export interface SentFile {
  /**
   * Where it is on the working server: an absolute path (one the call gave from the session's folder is made absolute).
   * A path that could not be made absolute stays as the call gave it, as a "file".
   */
  path: string;
  kind: SentFileKind;
}

/** The files Claude sent to the person with a call of Claude Code's SendUserFile tool. */
export interface SentFiles {
  files: SentFile[];
  caption?: string;
  /** Claude asked for them to be offered as files rather than shown (display "attach"). */
  attach?: boolean;
}

export type TranscriptBlock =
  | { type: "text"; text: string }
  /**
   * `sent`: the call sent files to the person (SendUserFile), which the screen shows instead of the call's fold (an
   * older screen shows the fold, as for any call; an older gasho-daemon does not say). The files are read from the working
   * server when they are shown or downloaded (media.get), so they give what the files hold then.
   */
  | { type: "tool_use"; id?: string; name: string; input: string; summary?: string; sent?: SentFiles }
  | { type: "tool_result"; toolUseId?: string; content: string; isError: boolean }
  | { type: "image" };

/** Part of a file Claude sent to the person in a session (media.get). */
export interface MediaPart {
  /**
   * Its type, by the extension of its name ("image/png", "video/mp4"); "application/octet-stream" for a file that is
   * neither an image nor a video.
   */
  mime: string;
  /** The whole file: its size in bytes, and when it was last changed (ms since the epoch). */
  size: number;
  mtime: number;
  /** Where the part starts in the file, and its bytes, base64-encoded: fewer than asked for at the end of the file. */
  offset: number;
  data: string;
}

export interface TranscriptEntry {
  uuid: string;
  ts?: string;
  role: "user" | "assistant" | "system";
  blocks: TranscriptBlock[];
  isSidechain?: boolean;
  /** True when the entry is Claude Code's "[Request interrupted by user]" marker. */
  interrupted?: boolean;
  /**
   * Set on the two system entries of a compaction, when Claude Code summarized the conversation to free its context:
   * "mark" is where it did ("Conversation compacted"), "summary" is the summary the conversation goes on from (Claude
   * Code records it as a user message, which the user did not write). The summary follows its mark.
   */
  compaction?: "mark" | "summary";
  /**
   * A message the person sent while Claude worked, which Claude took in before that work ended (Claude Code's
   * queued_command): more of the same turn, not a new one.
   */
  queued?: boolean;
  /**
   * Set on a system entry with no blocks: where a Stop hook kept Claude from ending its turn, and Claude went on (Claude
   * Code's "Stop hook feedback:" message to Claude, whether the hook blocked by exit code 2 or by a "block" decision).
   * The pages of a conversation (4rtofl/Gasho.Epic#312) show Claude's answer before it whole; a screen that does not know it
   * shows nothing for it, as for any entry with no blocks. Older gasho-daemon versions do not send it.
   */
  stopBlocked?: boolean;
}

/** An input sent but not typed into Claude Code yet (SessionInfo.queuedInputs). */
export interface WaitingInput {
  /** What session.cancelInput takes. */
  id: string;
  /** What was sent, its first 500 characters. */
  text: string;
  /** The names of the files sent with it. */
  files?: string[];
  /**
   * Typed once the session's work is done, as an instruction of its own (a slash or shell command, or an input that
   * switches the model or the effort level). False: typed into the work going on once Claude Code can take it (after a
   * confirmation is answered), and read by Claude as more of that work.
   */
  next: boolean;
}

/**
 * A turn of a conversation: one instruction of the person's, and what came of it until the next (a page of the
 * conversation, 4rtofl/Gasho.Epic#312).
 */
export interface TranscriptTurn {
  /**
   * The index of the entry it starts at, as TranscriptPage counts: the instruction, or the notes of a model or effort
   * switch typed just before it.
   */
  index: number;
  /** The uuid of the instruction's entry; its title goes with it. */
  uuid: string;
  /** When the instruction was written. */
  ts?: string;
  /** The instruction, its first 300 characters: a slash command as noted ("/compact"), a shell command with its "!". */
  prompt: string;
  /** When its last entry was written. */
  endTs?: string;
  /** The first sentence of its last reply, its first 120 characters; absent while there is none. */
  answer?: string;
  /** Its title, made once its work was done. */
  title?: TurnTitle;
}

/** The title of a turn, made once its work was done. */
export interface TurnTitle {
  /** Some 20 characters. */
  text: string;
  /** done: the work is done. ask: Claude asks the person something. progress: work goes on (the reply's "⏳ 途中:"). */
  state: "done" | "ask" | "progress";
  /** haiku: made from the reply by Claude Code's Haiku. mark: taken from the ✅, ⏳ or ❓ the reply's first line began with. */
  by: "haiku" | "mark";
}

/** A Claude Code hook event, reduced to what the dashboard shows. */
export interface HookEvent {
  sessionId: string;
  event: string;
  at: number;
  cwd?: string;
  toolName?: string;
  notificationType?: string;
  summary?: string;
  /**
   * On a UserPromptSubmit that Claude Code sent by itself, not for something the user typed: a background task or a
   * subagent ended (`<task-notification>`), or another session or agent sent a message. The turn it starts ends in a
   * Stop like any other. Older gasho-daemon versions do not set it.
   */
  automatic?: boolean;
  /**
   * On a Stop: what a plugin's daemon part says of the end of this turn (onSessionStop, plugin API 1.15), in place of
   * Gasho's own "の応答が終わりました". Older gasho-daemon versions do not set it.
   */
  notification?: PluginStopNotification;
}

/** What a plugin's daemon part says when a session stops (onSessionStop, plugin API 1.15). */
export interface PluginStopNotification {
  /** The plugin's id. */
  plugin: string;
  title: string;
  body?: string;
}

// In the messages below, `machine` is always a machine id (the id of its registered device), never its name.

export interface MachineHookEvent extends HookEvent {
  machine: string;
}

export type NotificationKind = "done" | "permission" | "idle" | "error";

export interface GashoNotification {
  id: string;
  machine: string;
  sessionId: string;
  at: number;
  kind: NotificationKind;
  title: string;
  body?: string;
  read: boolean;
  /**
   * The plugin that wrote the title (onSessionStop, plugin API 1.15): the lock screen then shows the title. Only on the
   * notification as it is made; the Gasho server does not keep it.
   */
  plugin?: string;
}

/** A browser's Web Push subscription, as PushSubscription.toJSON() gives it. */
export interface PushSubscriptionInfo {
  /** The push service's URL for this subscription (https). */
  endpoint: string;
  /** base64url: the browser's P-256 public key (p256dh) and its 16-byte secret (auth). */
  keys: { p256dh: string; auth: string };
}

/** Web Push on the Gasho server, as one browser sees it (docs/iphone.md). */
export interface PushInfo {
  /** The VAPID public key to subscribe with (applicationServerKey), base64url. */
  publicKey: string;
  /** This browser's subscriptions (one per Service Worker), each with the kinds of notification it is sent. */
  subscriptions: { endpoint: string; kinds: NotificationKind[] }[];
}

/**
 * What a Web Push carries, as JSON, for the Service Worker to show. Only the session's name and the kind of
 * notification: the lock screen shows it, so nothing of the conversation goes in.
 */
export interface PushPayload {
  /** The session's name. */
  title: string;
  /** What happened ("応答が終わりました"). */
  body: string;
  kind: NotificationKind;
  /** One notification per session: a newer one replaces it. */
  tag: string;
  /** The page to open when it is tapped ("/#/s/<machine>/<session>"). */
  url: string;
  /** How many sessions wait for a confirmation, for the app icon's badge. */
  badge: number;
}

/** The tokens a working server's sessions started from Gasho used on a day: [YYYY-MM-DD in Japan Standard Time, tokens]. */
export type TokenDay = [day: string, tokens: number];

/** A working server's memory as a whole, in bytes. `used` leaves out what the system can take back at once (the page cache). */
export interface MachineMemory {
  total: number;
  used: number;
}

/**
 * The coding agents Gasho knows. antigravity: Antigravity CLI (`agy acp`, the Agent Client Protocol). qwen: Qwen Code
 * (`qwen --acp`), told only while the Beta feature qwen-code is on (4rtofl/Gasho.Epic#793).
 */
export type AgentKind = "claude" | "codex" | "antigravity" | "qwen";

/**
 * Whether an agent can be used on a working server. available: it is logged in. loginRequired: it is installed but not
 * logged in. unknown: it is installed, but it could not tell (its settings cannot be read, or it did not answer).
 */
export type AgentStatus = "available" | "loginRequired" | "unknown";

/**
 * What a session of an agent can do besides talking: switch the model, the effort level, ultracode and fast mode, carry files, be
 * forked, list its work in the background, offer skills after "/", and run shell commands after "!". chat: its sessions
 * can be started as chats (session.launch's `profile: "chat"`), for an agent whose chats are told by this rather than by
 * MachineInfo.profiles (Antigravity's, 4rtofl/Gasho.Epic#649).
 */
export type AgentOperation = "model" | "effort" | "ultracode" | "fast" | "files" | "fork" | "background" | "skills" | "shell" | "chat";

/** An agent installed on a working server. */
export interface AgentInfo {
  status: AgentStatus;
  /** Its version (x.y.z), when it told it. */
  version?: string;
  /** gasho-daemon starts sessions of this agent (session.launch's `agent`). Absent from one that only reports the agent. */
  canLaunch?: boolean;
  /** What its sessions can do. Absent from a gasho-daemon that does not tell: there, only Claude Code runs, and it can do all of it. */
  operations?: AgentOperation[];
  /**
   * The models its sessions can switch to (session.input's `agentModel`), as the agent lists them. Absent from an agent
   * whose sessions switch among Claude Code's models (SessionModel), and while gasho-daemon has not read them.
   */
  models?: AgentModel[];
}

/** A model of an agent's list (AgentInfo.models). */
export interface AgentModel {
  /** What the agent is given to switch to it. */
  id: string;
  /** Its name for people ("GPT-6-Luna"). */
  name: string;
  /** The effort levels it can be switched to, as the agent names them, lowest first. */
  efforts: string[];
  /** The one it takes when none is given. */
  defaultEffort?: string;
}

/** The agents gasho-daemon looked for and found on its working server: one that is not installed is not listed. */
export type MachineAgents = Partial<Record<AgentKind, AgentInfo>>;

/**
 * What a new session of an agent that lists its models (AgentInfo.models) starts with: one of its models (AgentModel.id)
 * and an effort level, as the agent names them. Absent: the agent's own default. gasho-daemon leaves out one the agent on
 * its working server does not offer, and says why (CommandResult.warning).
 */
export interface AgentDefault {
  model?: string;
  effort?: string;
}

/** The defaults of the agents that list their models. Claude Code's are ServerInfo.defaultModel and defaultEffort. */
export type AgentDefaults = Partial<Record<AgentKind, AgentDefault>>;

/**
 * An account of an agent that gasho-daemon keeps on its working server (4rtofl/Gasho.Epic#161). Its tokens
 * (.credentials.json, auth.json) are never sent: only who it is, its plan and whether it is logged in.
 */
export interface AgentAccount {
  /**
   * "home": the login of ~/.claude, ~/.codex or ~/.gemini (Antigravity's), which is always listed. Another: one added
   * from Gasho (a random id).
   */
  id: string;
  status: AgentStatus;
  email?: string;
  /** Claude Code's subscriptionType, Codex's planType. */
  plan?: string;
  /** The account that sessions started from now on use (one per agent). */
  default: boolean;
  /**
   * An API connection's (4rtofl/Gasho.Epic#715): what it is called (1 to 64 characters) and the model it runs (1 to 200),
   * neither with control characters, as it was added on the working server (`gasho-daemon account add-api`). Only such
   * an account of Claude Code has it, from a gasho-daemon that knows them: its status is "available", it has
   * no email nor plan, and it is never the default. Its URL and API key stay on the working server.
   */
  api?: { name: string; model: string };
  /**
   * The models Claude Code offers this account (an account of Claude Code's), as gasho-daemon read them from its
   * initialize reply (4rtofl/Gasho.Epic#1159). Absent while it has not read them, and from an older gasho-daemon.
   */
  modelCatalog?: CatalogModel[];
  /**
   * An account of Claude Code (not an API connection): whether the person set it as one that the Cyber Verification
   * Program (CVP) is on for (account.cvp.set, 4rtofl/Gasho.Epic#1069), from a gasho-daemon that keeps it
   * (canSetAccountCvp). Its sessions are then CVP from their start (SessionInfo.cvp).
   */
  cvp?: boolean;
}

/** A login under way (account.login.start), until it is done, fails or is cancelled. */
export interface AccountLogin {
  loginId: string;
  /** The page the person opens to log in. */
  url: string;
  /** Codex's device code, which the page asks for. */
  userCode?: string;
  /**
   * Claude Code and Antigravity: the code the page shows after the login (Antigravity's authorization code) is typed
   * into Gasho (account.login.code).
   */
  needsCode: boolean;
  /** ms since the epoch. */
  startedAt: number;
  /** Why the last code did not work (Claude Code); the login goes on, and another code can be sent. */
  error?: string;
}

/** An agent's accounts on a working server, and its login under way (one per agent). */
export interface AgentAccounts {
  accounts: AgentAccount[];
  login?: AccountLogin;
}

/**
 * The accounts of the agents of a working server: Claude Code's, Codex's, and Antigravity's (canManageAntigravityAccounts,
 * 4rtofl/Gasho.Epic#777).
 */
export type MachineAccounts = { claude?: AgentAccounts; codex?: AgentAccounts; antigravity?: AgentAccounts };

/** A working server: a machine that runs Claude Code and gasho-daemon. */
export interface MachineInfo {
  /** Id issued when the machine was registered. */
  id: string;
  /** Display name; can be changed on the Gasho server. */
  name: string;
  connected: boolean;
  lastSeen: number;
  daemonVersion?: string;
  /** The plugin API gasho-daemon serves (plugin.status). Absent until it says it, while offline, and from one that knows no plugins. */
  pluginApi?: string;
  /**
   * The plugin API 2 whose daemon parts (components) gasho-daemon runs ("2.0"; plugin.status `wasmApi`): those built
   * for it or an older 2.x. Absent while the Beta feature wasm-plugins is off for it, and from an older one.
   */
  wasmApi?: string;
  sessions: SessionInfo[];
  /**
   * Counts the lists of `sessions` the Gasho server took: one more with each machine.sessions. Absent from an older Gasho
   * server, which sends no machine.sessions.
   */
  sessionsSeq?: number;
  /** Whether Gasho can start sessions on this machine (gasho-daemon can make their terminals). */
  canLaunch?: boolean;
  /** Folders a session can be started in (already trusted by Claude Code). */
  folders?: string[];
  /**
   * The repositories of `folders`, by their folder (each once): offered to register. Absent for a gasho-daemon that does
   * not tell them.
   */
  folderRepos?: FolderRepo[];
  /** Models as Claude Code's /model picker names them on this machine, once gasho-daemon has seen the picker. */
  models?: ModelOption[];
  /** When gasho-daemon read `models` from the picker (ms since the epoch). */
  modelsAt?: number;
  /**
   * The models Claude Code offers the default account, which new sessions use (AgentAccount.modelCatalog of it,
   * 4rtofl/Gasho.Epic#1159). Absent while gasho-daemon has not read them, and from an older one: the screens then offer
   * the five of `models`.
   */
  modelCatalog?: CatalogModel[];
  /** Claude Code's subscription type, when auth status reports one. */
  claudeSubscriptionType?: string;
  /**
   * What gasho-daemon can switch or carry with an input to a session started from Gasho. Absent for a gasho-daemon
   * older than 0.6.0, which can switch the model and carry files, but not the effort level or ultracode. One without
   * "fast" refuses an input with `fast`: it is sent only to one that lists it.
   */
  features?: InputFeature[];
  /** Whether gasho-daemon lists a folder's past conversations and opens one again (session.history, session.resume). */
  canResume?: boolean;
  /** Whether gasho-daemon ends the Claude Codes started outside Gasho (session.end). */
  canEnd?: boolean;
  /** Whether gasho-daemon takes back an input waiting (session.cancelInput). */
  canCancelInput?: boolean;
  /** Whether gasho-daemon pins a session's tab and unpins it (session.pin). */
  canPinSessions?: boolean;
  /**
   * Whether gasho-daemon switches a running session of Claude Code to another account (session.switchAccount): sent only
   * while the Beta feature session-account-switch is enabled.
   */
  canSwitchAccount?: boolean;
  /** Whether gasho-daemon lists the GitHub repositories its GitHub CLI can clone (repo.cloneable). */
  canListCloneable?: boolean;
  /** Whether gasho-daemon removes a worktree with its sessions (worktree.remove). */
  canRemoveWorktree?: boolean;
  /** Whether gasho-daemon lists the skills and custom commands a session's Claude Code reads (session.skills). */
  canListSkills?: boolean;
  /** Whether gasho-daemon reads the Claude.ai plan's usage limits with Claude Code's get_usage (usage.get). */
  canReadUsage?: boolean;
  /**
   * Whether gasho-daemon opens the terminals of sessions' folders (terminal.open): a login shell in the folder, which a
   * plugin with the permission "terminal" draws. Absent from an older one.
   */
  canTerminal?: boolean;
  /**
   * The kinds of session (session.launch's `profile`) gasho-daemon starts. Absent from an older one, which starts only
   * ordinary sessions: the Gasho server refuses a launch with a profile it does not list.
   */
  profiles?: SessionProfile[];
  /**
   * Whether gasho-daemon finds the Gasho server again at /.well-known/gasho-hub when the URL it registered with opens no
   * WebSocket, and keeps the new URL in daemon.json (4rtofl/Gasho.Epic#4). False when GASHO_HUB_URL names the connection.
   */
  canFollowHub?: boolean;
  /** The agents found on this working server (absent from a gasho-daemon that does not look for them). */
  agents?: MachineAgents;
  /** The accounts of its agents (canManageAccounts). Absent from a gasho-daemon that does not keep them. */
  accounts?: MachineAccounts;
  /** Whether gasho-daemon logs its agents in and out and switches their accounts (account.*). Absent from an older one. */
  canManageAccounts?: boolean;
  /**
   * Whether gasho-daemon starts a session of Claude Code with one of its accounts other than the default (session.launch,
   * session.fork and session.resume's `account`, 4rtofl/Gasho.Epic#498). Absent from
   * an older one: the Gasho server refuses an `account` for it.
   */
  canPickAccount?: boolean;
  /** …and a session of Codex (one app-server per account, 4rtofl/Gasho.Epic#499). */
  canPickCodexAccount?: boolean;
  /**
   * Whether gasho-daemon keeps Antigravity's accounts: answers account.* with `agent: "antigravity"` and sends
   * `accounts.antigravity` (4rtofl/Gasho.Epic#777). Absent from an older one.
   */
  canManageAntigravityAccounts?: boolean;
  /** …and starts a session of Antigravity with one of them other than the default (session.launch, session.fork, session.resume's `account`). */
  canPickAntigravityAccount?: boolean;
  /** Whether gasho-daemon adds an API connection sent from Gasho (account.api.add, 4rtofl/Gasho.Epic#777). Absent from an older one. */
  canAddApiAccount?: boolean;
  /**
   * Whether gasho-daemon keeps whether CVP is on for an account of Claude Code (account.cvp.set, AgentAccount.cvp,
   * 4rtofl/Gasho.Epic#1069) and sends SessionInfo.cvp. Absent from an older one.
   */
  canSetAccountCvp?: boolean;
  /**
   * Whether gasho-daemon reads the usage limits of each saved account of Claude Code and Codex (usage.get's agent,
   * account, 4rtofl/Gasho.Epic#500). Absent from an older one: the Gasho server refuses
   * a usage.get with agent or account for it.
   */
  canReadAccountUsage?: boolean;
  /**
   * Whether gasho-daemon reads the usage limits of Antigravity's accounts too (usage.get with agent antigravity): while
   * the Beta feature antigravity-usage is enabled and agy is found. Absent from an older one.
   */
  canReadAntigravityUsage?: boolean;
  /** Whether Gasho can update this gasho-daemon, and how an update goes (absent from one older than updates from Gasho). */
  update?: DaemonUpdateInfo;
  /**
   * The repositories registered with this working server, in the order they were registered. Absent for a gasho-daemon
   * that cannot register them, and until gasho-daemon has sent them since the Gasho server started.
   */
  repos?: RegisteredRepo[];
  /**
   * The names given to its worktrees, shown in the sidebar in place of the branch (worktree.name), by the worktree's top
   * folder (SessionWorktree.path; for a folder outside any repository, the session's folder). The Gasho server keeps
   * them, also while the working server is offline. Absent when none is named, and from an older Gasho server.
   */
  worktreeNames?: Record<string, string>;
  /**
   * The heading each worktree was put under (worktree.place), by the worktree's top folder (as worktreeNames): the id of
   * one of ServerInfo.headings. Absent when no worktree is put under one (they show under "Other"), and from an older
   * Gasho server.
   */
  worktreeHeadings?: Record<string, string>;
  /** Whether gasho-daemon answers automation.set and automation.runs (Gasho.Hub's docs/automations.md). */
  canAutomations?: boolean;
  /**
   * Whether gasho-daemon answers automation.create, automation.edit, automation.remove, automation.run and
   * automation.chat, and sends automation.run: the screens' Reactions (4rtofl/Gasho.Epic#823). Absent from an older one,
   * which answers automation.set and automation.runs only (canAutomations).
   */
  canReactions?: true;
  /**
   * The automations of this working server, in the order they were added (Gasho.Hub's docs/automations.md). Absent from
   * an older gasho-daemon.
   */
  automations?: Automation[];
  /**
   * Whether gasho-daemon keeps messages to send at a time (schedule.create, schedule.edit, schedule.cancel): while the
   * Beta feature scheduled-messages is enabled for it (4rtofl/Gasho.Epic#849). Absent otherwise, and from an older one.
   */
  canScheduleMessages?: boolean;
  /**
   * The messages to be sent at a time and those that could not be sent (ScheduledMessage), the earliest made first.
   * Told only while the Beta feature scheduled-messages is enabled for its gasho-daemon.
   */
  scheduledMessages?: ScheduledMessage[];
}

/**
 * A message gasho-daemon sends to a session at a time (4rtofl/Gasho.Epic#849, the Beta feature scheduled-messages). At
 * `sendAt` gasho-daemon sends `text` as `gasho-daemon session send` does, and the message leaves the list. One that
 * could not be sent stays, "failed" with why (`error`), until it is cancelled (schedule.cancel).
 */
export interface ScheduledMessage {
  id: string;
  /** The session it goes to. */
  sessionId: string;
  text: string;
  /** When it is sent: ms since the epoch (UTC), as chosen in the screen's time zone. */
  sendAt: number;
  /** When it was made (ms since the epoch). */
  createdAt: number;
  state: ScheduledMessageState;
  /** Why it was not sent: only when `state` is "failed". */
  error?: string;
}

/** waiting: to be sent at its time. failed: not sent (ScheduledMessage.error says why). */
export type ScheduledMessageState = "waiting" | "failed";

/**
 * What starts an automation's session: an event on GitHub, or a time (Gasho.Hub's docs/automations.md). `repo`: the
 * repository on GitHub ("owner/name"). `author`: by this login only. `body`: whose text has this in it, as written.
 */
export type AutomationTrigger =
  /** A review submitted on a pull request. `state`: of this verdict only. */
  | { type: "review"; repo: string; author?: string; state?: AutomationReviewState; body?: string }
  /** The checks of a pull request's head commit have all ended. `conclusion`: ending so only. */
  | { type: "checks"; repo: string; conclusion?: AutomationChecksConclusion }
  /** A comment on an issue or a pull request (its conversation, not a review's). `on`: on these only. */
  | { type: "comment"; repo: string; on?: AutomationCommentOn; author?: string; body?: string }
  /** Every day at `at` ("HH:MM", the working server's local time), or on the days `days` only. */
  | { type: "schedule"; at: string; days?: AutomationDay[] }
  /**
   * A review requested of a person on a pull request, and each request made again: not one of a team. `reviewer`: of this login only, or "@me" (the login `gh` is signed in
   * as, kept as written). `author`: on the pull requests of this login only.
   */
  | { type: "reviewRequest"; repo: string; reviewer?: string; author?: string };

export type AutomationReviewState = "approved" | "changes_requested" | "commented";
export type AutomationChecksConclusion = "success" | "failure";
export type AutomationCommentOn = "issue" | "pr";
export type AutomationDay = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

/**
 * Where an automation starts its session: the worktree that has the pull request's branch checked out, among those of
 * the repositories registered with the working server (MachineInfo.repos); or the folder `path`.
 */
export type AutomationFolder = { type: "worktree" } | { type: "path"; path: string };

/**
 * An automation: when its trigger happens, gasho-daemon starts a session in its folder and sends it its prompt. The
 * screens call it a Reaction (4rtofl/Gasho.Epic#823).
 */
export interface Automation {
  id: string;
  /** 1 to 80 characters, one of a kind on its working server. */
  name: string;
  /**
   * One emoji, shown in place of the name's initials: 1 to 32 UTF-16 code units without spaces nor control characters,
   * one grapheme of an emoji (with its ZWJ sequences, variation selectors, skin tones, keycaps, tags and flags). Absent
   * when none is chosen.
   */
  emoji?: string;
  /**
   * true: made from a screen (automation.create) and not defined yet: it has no `trigger`, `folder` nor `prompt`, and
   * `enabled` is false. Its conversation defines it (`gasho-daemon automation edit` with `--on`): it is a draft no
   * more, and enabled. Absent once it is defined, and for those added with `gasho-daemon automation add`.
   */
  draft?: true;
  /** Absent while it is a draft (only then). */
  trigger?: AutomationTrigger;
  /** Absent while it is a draft (only then). */
  folder?: AutomationFolder;
  /**
   * The text sent: {number}, {repo}, {branch}, {url}, {author} and {title} are filled in with the event's (with nothing
   * when it is run from a screen, automation.run). Absent while it is a draft (only then).
   */
  prompt?: string;
  /** false: paused. */
  enabled: boolean;
  createdAt: number;
  /** Only the events from this time on start it: when it was added, changed or resumed. */
  activeSince: number;
  /** When it last started a session or let an event pass. */
  lastRunAt?: number;
  /** Why GitHub could not be read for it the last time; absent once it is read. */
  error?: string;
  /** Its sessions start with Claude in Chrome. Only true is told: absent for one without it. */
  chrome?: boolean;
  /**
   * The session of its conversation, a Claude Code's that gasho-daemon started (SessionInfo.automationId): told the
   * automation's id, it changes this automation only, with the skill manage-gasho-automations. Made with it by
   * automation.create, and by automation.chat for one that has none (those added with `gasho-daemon automation add`);
   * automation.chat opens it again when it is gone (gasho-daemon or the working server restarted) and changes this id.
   * The session may be gone while this says it.
   */
  chatSessionId?: string;
}

/** manual: run from a screen (automation.run), shown as such ("今すぐ動かした"); its event has `at` only. */
export type AutomationEventKind = "review" | "checks" | "comment" | "schedule" | "reviewRequest" | "manual";

/** The event that ran an automation. */
export interface AutomationEvent {
  kind: AutomationEventKind;
  /** When it happened: a review's or comment's submission, the end of the last check, the time of a schedule. */
  at: number;
  repo?: string;
  /** The pull request's (or the issue's, for a comment). */
  number?: number;
  title?: string;
  /** The review's, comment's or pull request's page on GitHub. */
  url?: string;
  /** Who reviewed or commented; for a reviewRequest, who opened the pull request. */
  author?: string;
  /** For a reviewRequest: the login of whom the review was requested (the login itself, never "@me"). */
  reviewer?: string;
  /** A review's verdict (AutomationReviewState), or how the checks ended (AutomationChecksConclusion). */
  state?: string;
  /** The pull request's branch. */
  branch?: string;
}

/**
 * Why an automation did not start a session: no worktree has the pull request's branch checked out, the day's limit of
 * sessions started was reached, or the launch failed (`error`).
 */
export type AutomationSkip = "noWorktree" | "dailyLimit" | "launchFailed";

/** What an event of an automation started, or why it started nothing. */
export interface AutomationRun {
  id: string;
  automationId: string;
  /** The automation's name then. */
  name: string;
  at: number;
  event: AutomationEvent;
  /** The folder the session was started in. */
  cwd?: string;
  /** The session started. */
  sessionId?: string;
  skipped?: AutomationSkip;
  /** What went wrong, or why there is no worktree. */
  error?: string;
  /**
   * The session's last reply to the prompt, as its turn ended (Claude Code's Stop): at most 4000 characters, cut with
   * "…". Absent until then, when the reply had no text, for a run that started nothing, and from an older gasho-daemon.
   */
  summary?: string;
  /**
   * When the session's turn on the prompt ended (with `summary`), or when the session ended or was removed before it
   * did (without one). Absent while it works, for a run that started nothing, and from an older gasho-daemon.
   */
  finishedAt?: number;
}

/** A heading of the sidebar's worktrees, grouped by hand (ServerInfo.headings). */
export interface WorktreeHeading {
  /** Stays the same when it is renamed: the screen remembers its order and whether it is folded by it. */
  id: string;
  /** 1 to 80 characters, without spaces before and after. */
  title: string;
}

/**
 * The order of the items at the top of the sidebar and the ones put away in 「その他のツール」 (ServerInfo.sidebarItems,
 * 4rtofl/Gasho.Epic#768), the same for every browser and screen (Web and GPUI). The items' ids are "home", "devices",
 * "plugins", "automations", "beta", and a plugin's "plugin:<plugin id>:<item id>"; 「設定」 (and a phone's 「アカウント」)
 * is never in them and stays last. An item not in `order` (a plugin installed since) goes right after the item before it
 * in the default order; an id in `order` that no screen shows now (a plugin removed, an item of one screen only) is kept.
 * Both empty: the default order, every item shown.
 */
export interface SidebarItemsPrefs {
  order: string[];
  /** Only plugins' items ("plugin:" first): Gasho's own are always shown. */
  hidden: string[];
}

/**
 * A step of an update of gasho-daemon (daemon.update), in order: installing the version beside the running one,
 * checking that it starts, waiting for the inputs still to be typed, restarting, and the trial of the new version (it
 * goes back to the previous one by itself when it ends before the trial is over).
 */
export type DaemonUpdateStep = "install" | "check" | "wait" | "restart" | "trial";

/**
 * Updating gasho-daemon from Gasho (daemon.update). gasho-daemon installs each version in a folder of its own beside
 * the others, and its service (systemd, launchd) runs the one chosen; it can be updated from Gasho only when it runs
 * that way (`gasho-daemon service install`).
 */
export interface DaemonUpdateInfo {
  /** Whether daemon.update can be sent. */
  canUpdate: boolean;
  /** Why it cannot, for people. */
  reason?: string;
  /** What to run on the working server to update it by hand, or to make it updatable from Gasho. */
  command?: string;
  /** The versions installed beside the running one, which daemon.update switches to without downloading them. */
  installed?: string[];
  /** The version this one replaced, when it was started by an update: the one to go back to. */
  previous?: string;
  /**
   * An update under way: the version it goes to, and its step (since `at`, ms since the epoch); or the trial of this
   * version after one (step "trial").
   */
  progress?: { version: string; step: DaemonUpdateStep; at: number };
  /** The last update, when it failed before the switch; nothing was changed. */
  failed?: { version: string; error: string; at: number };
  /** The last update that went back by itself: the version that did not start, and why. */
  rolledBack?: { from: string; to: string; error?: string; at: number };
  /**
   * How long (ms) a version started by an update is on trial: one that ends sooner goes back to the version before by
   * itself. Absent from a gasho-daemon that does not go back.
   */
  trialMs?: number;
}

/**
 * A step of an update of the Gasho server (hub.update), in order: installing the version beside the running one,
 * checking it (it starts, and migrates a copy of the database), waiting for the commands under way, restarting, and the
 * trial of the new version (it goes back to the previous one by itself when it ends before the trial is over).
 */
export type HubUpdateStep = "install" | "check" | "drain" | "restart" | "trial";

/**
 * Updating the Gasho server from Gasho (hub.update), as gasho-daemon is updated: each version in a folder of its own,
 * the service (systemd, launchd) running the one chosen (`gasho-hub service install`, docs/hub-setup.md).
 */
export interface HubUpdateInfo {
  /** Whether hub.update can be sent. */
  canUpdate: boolean;
  /** Why it cannot, for people. */
  reason?: string;
  /** What to run on the Gasho server's machine to make it updatable from Gasho. */
  command?: string;
  /** The versions installed beside the running one, which hub.update switches to without downloading them. */
  installed?: string[];
  /** The version this one replaced, when it was started by an update: the one to go back to. */
  previous?: string;
  /** An update under way, or the trial of this version after one (step "trial"). */
  progress?: { version: string; step: HubUpdateStep; at: number };
  /** The last update, when it failed before the switch; nothing was changed. */
  failed?: { version: string; error: string; at: number };
  /** The last update that went back by itself: the version that did not start, and why. */
  rolledBack?: { from: string; to: string; error?: string; at: number };
}

/**
 * A step of an update of gasho-web (POST /web/update), in order: installing the version beside the running one,
 * checking it, restarting, and the trial of the new version, as hub.update's (gasho-web has no commands to wait for).
 */
export type WebUpdateStep = "install" | "check" | "restart" | "trial";

/**
 * gasho-web, which serves the screen, and updating it (GET /web/update; POST /web/update with { version }, which
 * answers as a CommandResult). The same names and meanings as HubUpdateInfo, and what the release asks of gasho-hub.
 * gasho-web answers it to a registered browser only: it asks gasho-hub's /api/me with the browser's cookie.
 */
export interface WebUpdateInfo {
  /** The running gasho-web. */
  version: string;
  canUpdate: boolean;
  reason?: string;
  /** What to run on gasho-web's machine to make it updatable from Gasho (install.sh). */
  command?: string;
  installed?: string[];
  previous?: string;
  progress?: { version: string; step: WebUpdateStep; at: number };
  failed?: { version: string; error: string; at: number };
  rolledBack?: { from: string; to: string; error?: string; at: number };
  /** How long a new version is on trial. */
  trialMs?: number;
  /** The latest release (its latest.json), with the protocol of gasho-hub it needs. Absent while there is none. */
  latest?: { version: string; hubProtocol?: number };
  /** Why the latest release could not be looked up. */
  latestError?: string;
  /** The protocol of the gasho-hub it goes with (its /api/health). */
  hubProtocol?: number;
  /** Why the latest release is not offered: it needs a newer gasho-hub. */
  blocked?: string;
  /**
   * The channel the latest release is of: the channel of gasho-hub (its /api/health). On stable, latest is the release
   * stable.json names, which may be older than the running one. Absent from an older gasho-web: beta.
   */
  channel?: ReleaseChannel;
  /** On stable: the running gasho-web is newer than stable's (latest). It stays as it is until stable catches up. */
  ahead?: boolean;
}

/** The Gasho server itself, as browsers see it. */
export interface ServerInfo {
  /** Its version (a clone says the version of its source). */
  version: string;
  /** The commit it runs (short SHA, "-dirty" after it with changes not committed), when it runs from a clone: as it was when it started. */
  commit?: string;
  /** The plugin API it serves (plugins written for the same major, up to this minor, load). */
  pluginApi?: string;
  /**
   * The build of the screen it serves (web/build.json). A page whose own build differs is out of date: it reloads, or
   * says so while something is being written in it.
   */
  web?: string;
  update: HubUpdateInfo;
  /** The agent a new session starts with, the same for every browser (absent from an older Gasho server: Claude Code). */
  defaultAgent?: AgentKind;
  /**
   * The effort level a new session of Claude Code starts with (`--effort`, for that session only), the same for every
   * browser. Absent: Claude Code's own default (the working server's effortLevel).
   */
  defaultEffort?: EffortLevel;
  /**
   * The model a new session of Claude Code starts with (`--model`, for that session only), the same for every browser.
   * Absent: Claude Code's own default model.
   */
  defaultModel?: SessionModel;
  /**
   * What a new session of Codex or Antigravity starts with (from the screen, a plugin, or gasho-daemon session launch),
   * the same for every browser. Absent from an older Gasho server, which keeps none.
   */
  agentDefaults?: AgentDefaults;
  /**
   * The kinds of notification the home lists and counts, and the bells of the sidebar and the tabs ring for, the same
   * for every browser. Notifications of the other kinds are still made, kept and read as before. Absent from an older
   * Gasho server: all.
   */
  homeNotificationKinds?: NotificationKind[];
  /**
   * Its writes to its database (hub.db) fail (a full disk, an I/O error, no permission): what it relays still goes on,
   * but the events, notifications, records of operations and working servers as last seen are not kept meanwhile.
   * Absent while the writes work, and from an older Gasho server.
   */
  dbWriteFailed?: DbWriteFailure;
  /**
   * The headings the sidebar's worktrees are put under (MachineInfo.worktreeHeadings), in their order, the same for
   * every browser. At first "in-progress" and "in-review"; empty when all were removed. Absent from an older Gasho server.
   */
  headings?: WorktreeHeading[];
  /**
   * The release channel (4rtofl/Gasho.Epic#261), the same for every browser: beta (the default, the latest releases) or
   * stable (the versions 4rtofl/Gasho.Epic's stable.json names). Set with server.channel.set. Absent from an older
   * Gasho server: beta.
   */
  releaseChannel?: ReleaseChannel;
  /**
   * The order of the sidebar's items and the ones in 「その他のツール」 (Beta feature sidebar-items), the same for every
   * browser. Set with sidebarItems.set. Absent from an older Gasho server: the default order, every item shown.
   */
  sidebarItems?: SidebarItemsPrefs;
}

// The Beta features (4rtofl/Gasho.Epic#262): the list of them is gasho-hub's (go/internal/beta/features.json of
// 4rtofl/Gasho.Hub), and so is whether each is enabled. docs/beta-features.md of 4rtofl/Gasho.Hub is the source of these.

/** A part of Gasho a Beta feature may require. */
export type BetaPart = "web" | "daemon";

/** A Beta feature on trial, as the Gasho server tells a page of it. */
export interface BetaFeature {
  /** a-z first, then a-z, 0-9 and -, up to 64. */
  id: string;
  name: string;
  description: string;
  /** The Issue of Gasho.Epic it came from ("4rtofl/Gasho.Epic#262"). */
  epic: string;
  /** The Issue where it is judged (4rtofl/Gasho.Epic#263): absent until it is made. */
  judge?: string;
  /** trial (試用中) or iterate (改善中). */
  status: "trial" | "iterate";
  /** Whether it is On while the person has not chosen. */
  default: boolean;
  /** The least version of each part it needs ("x.y.z"); a part not there is not needed. */
  requires: Partial<Record<BetaPart, string>>;
  /** What the person chose, or `default` when they did not. */
  on: boolean;
  /** Whether the person chose (false: it follows `default`). */
  chosen: boolean;
  /** On the Beta channel, `on`, and nothing `missing`: for this page. */
  enabled: boolean;
  /** The parts that are not there, whatever the channel and `on`. */
  missing: BetaMissing[];
}

/** A part a Beta feature needs that is not there. */
export interface BetaMissing {
  part: BetaPart;
  /** The version it needs. */
  need: string;
  /**
   * version: the part is older (or did not say its version). undeclared: new enough, but it does not say it knows the
   * feature. offline: no gasho-daemon is connected.
   */
  reason: "version" | "undeclared" | "offline";
  /** The part's version now, when it said one. */
  have?: string;
  /** daemon: the working server's id and name. */
  machine?: string;
  name?: string;
}

/** A Beta feature whose trial is over: what became of it, and why. */
export interface BetaConcluded {
  id: string;
  name: string;
  description: string;
  epic: string;
  judge?: string;
  /** ga (正規版), plugin (プラグイン) or drop (廃止). */
  result: "ga" | "plugin" | "drop";
  reason: string;
  /** result plugin: the id of the plugin it became. */
  plugin?: string;
}

/** The Beta features as the Gasho server tells a page of them. */
export interface BetaInfo {
  /** The release channel (4rtofl/Gasho.Epic#261): on stable, none is enabled. */
  channel: ReleaseChannel;
  features: BetaFeature[];
  concluded: BetaConcluded[];
}

/**
 * The release channel (4rtofl/Gasho.Epic#261): beta, the latest releases, or stable, the set of them raised by hand
 * (4rtofl/Gasho.Epic's stable.json). No version is taken back on stable: while the running one is newer, it stays.
 */
export type ReleaseChannel = "beta" | "stable";

/** How the writes of the Gasho server to its database fail. */
export interface DbWriteFailure {
  /** When they began to fail (ms since the epoch). */
  since: number;
  /** When one last failed (ms since the epoch); told again a minute after the last time at the earliest. */
  at: number;
  /** Why it failed (the database's error). */
  error: string;
}

/** The latest published versions, as the Gasho server last looked them up on the package registry. */
export interface LatestVersions {
  /** The channel the versions are of (ServerInfo.releaseChannel). Absent from an older Gasho server: beta. */
  channel?: ReleaseChannel;
  /**
   * gasho-daemon (@4rtofl/gasho-daemon). On stable, the version stable.json names, which may be older than the one
   * running: offer an update only for a newer one.
   */
  daemon?: string;
  /** The Gasho server (@4rtofl/gasho-hub). */
  hub?: string;
  /** Why the Gasho server's version could not be looked up (it is published later than gasho-daemon). */
  hubError?: string;
  /** On stable: the running Gasho server is newer than stable's (hub). It stays as it is until stable catches up. */
  hubAhead?: boolean;
  /** When they were last looked up (ms since the epoch). */
  checkedAt?: number;
  /** Why the last look-up failed. */
  error?: string;
  /** A look-up is under way. */
  checking?: boolean;
}

/**
 * Something registered with the Gasho server: a browser, a working server, or a Senju (gasho-senju, which shows its
 * machine's screens to sessions: the Beta feature senju).
 */
export type DeviceKind = "browser" | "machine" | "senju";

export interface DeviceInfo {
  id: string;
  kind: DeviceKind;
  name: string;
  createdAt: number;
  lastSeenAt?: number;
  /** True for the browser making the request. */
  current?: boolean;
}

/** POST /api/pair */
export interface PairRequest {
  code: string;
  kind: DeviceKind;
  name: string;
}

/** Response of POST /api/pair. `token` is returned to machines and Senjus only; browsers get it as a cookie. */
export interface PairResponse {
  deviceId: string;
  name: string;
  token?: string;
}

/** Response of POST /api/pairing-codes. */
export interface PairingCode {
  code: string;
  expiresAt: number;
}

/** A branch or tag that points at a commit. */
export interface GitRef {
  name: string;
  kind: "local" | "remote" | "tag";
}

export interface GitCommit {
  hash: string;
  parents: string[];
  subject: string;
  author: string;
  /** Commit time, ms since the epoch. */
  at: number;
  refs: GitRef[];
}

export interface GitBranch {
  /** "main" for a local branch, "origin/main" for a remote one. */
  name: string;
  remote: boolean;
  hash: string;
  upstream?: string;
  /** Commits on the branch that its upstream does not have (not pushed yet), and the other way round. */
  ahead?: number;
  behind?: number;
  /** The upstream branch was deleted. */
  upstreamGone?: boolean;
}

/** Branches and recent history of the repository a session works in. */
export interface GitGraph {
  /** Top folder of the repository (or of the worktree). */
  root: string;
  /** Checked-out branch; undefined when HEAD is detached. */
  head?: string;
  headHash?: string;
  branches: GitBranch[];
  /** Newest first, children before their parents. */
  commits: GitCommit[];
  /** More commits exist than were sent. */
  truncated: boolean;
  /** Uncommitted changes in the session's folder. */
  changes?: { staged: number; unstaged: number; untracked: number };
  github?: GitHubRepo;
}

/**
 * Something in a folder inside a session's folder. A symbolic link is what it points to (`link`), and is not opened
 * when it points outside the session's folder (`outside`). "other": anything else, such as a socket or a broken link.
 */
export interface DirEntry {
  name: string;
  kind: "dir" | "file" | "other";
  /** Files: their size in bytes, and when they were last changed (ms since the epoch). */
  size?: number;
  mtime?: number;
  link?: boolean;
  outside?: boolean;
}

/** The entries of a folder inside a session's folder, folders first, then by name. Git's own `.git` is left out. */
export interface DirListing {
  /** From the session's folder, "/"-separated: "" for the folder itself, "src/lib" for one inside it. */
  path: string;
  entries: DirEntry[];
  /** More entries are there than were sent. */
  truncated: boolean;
}

/** A text file as it was just written, to tell whether it changes again. */
export interface FileStamp {
  /** SHA-256 of its bytes, in hex. */
  hash: string;
  size: number;
  /** When it was last changed (ms since the epoch). */
  mtime: number;
}

/**
 * A file inside a session's folder, as gasho-daemon read it: a UTF-8 text file's text (up to 1 MB), or an image's
 * data to show (up to 5 MB). Otherwise neither, with why: the file is binary (or text in another encoding than
 * UTF-8), or too large to send.
 */
export interface FileContent {
  /** As asked for: from the session's folder, "/"-separated. */
  path: string;
  size: number;
  mtime: number;
  /** SHA-256 of the bytes that were read, in hex; saving sends it back, so that changes made meanwhile are not lost. */
  hash?: string;
  /** The text as it is in the file, with its line endings and byte order mark. */
  text?: string;
  image?: { mime: string; data: string };
  binary?: boolean;
  tooLarge?: boolean;
  /** gasho-daemon may write it (the file's permissions). */
  writable: boolean;
}

/** A page of transcript entries. `start` is the index of entries[0]; `total` counts all entries. */
export interface TranscriptPage {
  entries: TranscriptEntry[];
  start: number;
  total: number;
  error?: string;
  /** All the turns of the conversation, oldest first: when transcript.get asked for them (turns). */
  turns?: TranscriptTurn[];
}

// ---- Senju: the screens of a machine with a desktop, for sessions' screen tools (the Beta feature senju) ----
// gasho-senju runs on a machine with a desktop and connects to the Gasho server only (it opens no port of its own).
// A session's screen tool goes gasho-daemon -> Gasho server -> gasho-senju (screen.request) and back (screen.result).
// gasho-daemon decides whether a call may go (the Senju's policy, the session's grants, else a question with
// `screen`); the Gasho server passes on only the calls the policy or a grant of the person's allows, as it recorded
// them from the person's operations it relayed (answers to questions with `screen`, screen.grant, screen.revoke).
// gasho-daemon and gasho-senju drop a message with a field they do not know (as every message gasho-daemon reads): the
// Gasho server sends each only the fields its version (hello's daemonVersion, senjuVersion) knows.

/** What a call of a screen tool needs: view (screenshot, zoom), or operate (input too; it includes view). */
export type ScreenLevel = "view" | "operate";

/**
 * What a Senju lets sessions do without asking, as set in Gasho (kept by the Gasho server, with the Senju's device).
 * off: nothing, not even asked. ask: every level is asked for (the default). view: viewing is not asked for, operating
 * is. operate: neither is asked for.
 */
export type SenjuPolicy = "off" | "ask" | "view" | "operate";

/** The desktop a Senju runs on. */
export type SenjuPlatform = "windows" | "macos" | "x11" | "wayland";

/** A screen (a display) of a Senju's machine. */
export interface SenjuScreen {
  /** Senju's id for it, which commands name (ScreenCommand's `screen`). */
  id: string;
  /** As the system names it ("DELL U2723QE"). */
  name?: string;
  /** The system's main screen: the one a command without `screen` is for. */
  primary?: boolean;
  /** The size of its screenshots, in pixels: what commands' coordinates are in. */
  width: number;
  height: number;
  /** The system's scale for it (2 on a Retina display), when it has one. */
  scale?: number;
}

/** A session that uses a Senju, as the Gasho server and gasho-senju name it. */
export interface ScreenSession {
  /** The working server's id. */
  machine: string;
  sessionId: string;
  /** The session's name, when it has one. */
  name?: string;
}

/** A Senju, as the Gasho server tells gasho-daemon (senju) and browsers (snapshot's `senju`, senju). */
export interface SenjuInfo {
  /** The id of its registered device. */
  id: string;
  name: string;
  connected: boolean;
  lastSeen?: number;
  /** Its version (x.y.z), and the desktop it runs on, as it told them when it connected. */
  version?: string;
  platform?: SenjuPlatform;
  /**
   * Its stop switch is on: every call is refused, and every grant of its screens is gone, both those the Gasho server
   * recorded and those of gasho-daemons (SessionInfo.screenGrants); they are asked for again once it is back.
   */
  stopped?: boolean;
  /**
   * It waits for the person (a system's question such as UAC, the lock screen, a permission of macOS or of the
   * portal): what to do, for people. Calls are refused until it is gone.
   */
  needsHuman?: string;
  /** Its screens, as it last told them; empty while it is not connected. */
  screens: SenjuScreen[];
  /** The commands it can do (some desktops cannot do them all), as it last told them; absent: all of them. */
  commands?: ScreenAction[];
  policy: SenjuPolicy;
  /**
   * The session that may operate it now (only one at a time), as the Gasho server recorded the person's grant. When
   * the grant moves to another session, the Gasho server sends senju again, and the gasho-daemon of the session that
   * had it drops that session's grant to operate.
   */
  operator?: ScreenSession;
}

/** A level of a Senju's screens a session may use (SessionInfo.screenGrants). */
export interface ScreenGrant {
  /** The Senju (SenjuInfo.id), and its name then. */
  device: string;
  deviceName: string;
  level: ScreenLevel;
}

/** What a question with `screen` asks for (PermissionRequestInfo.screen). */
export interface ScreenAsk {
  /** The Senju (SenjuInfo.id), and its name then. */
  device: string;
  deviceName: string;
  level: ScreenLevel;
  /**
   * Operating: the session that may operate the Senju now (SenjuInfo.operator), when another one may. The question is
   * then whether to move the grant to this session: "allow" is not offered, and "always" moves it (the Gasho server
   * changes the Senju's operator and sends senju again; the gasho-daemon of the session that had it drops its grant to
   * operate). "deny" leaves it where it is.
   */
  holder?: ScreenSession;
}

/** A mouse button. */
export type MouseButton = "left" | "right" | "middle";

/** The commands of the screen tools (ScreenCommand's `type`). */
export type ScreenAction = "screenshot" | "zoom" | "click" | "type_text" | "key" | "scroll" | "move" | "drag";

/**
 * A command of a screen tool (ScreenAction). `screen`: one of the Senju's screens (SenjuScreen.id); its primary screen
 * when absent. `x`, `y`: pixels of that screen's screenshot (SenjuScreen.width and height, also after a zoom), which
 * gasho-senju turns into the system's coordinates. screenshot and zoom need the level view, the rest operate.
 * `screenshot`: after an operation, gasho-senju waits until the screen settles and answers with a new screenshot,
 * unless this is false. `modifiers`: keys held down meanwhile, named as `key` names them ("shift", "ctrl+alt").
 * gasho-daemon and gasho-senju drop a command with a field they do not know: the Gasho server sends a Senju only the
 * fields its version knows, and gasho-senju refuses (ScreenRefusalKind "unsupported") a command it cannot read.
 */
export type ScreenCommand =
  | { type: "screenshot"; screen?: string }
  /** Part of the screen (`width` × `height` from `x`, `y`), larger. */
  | { type: "zoom"; screen?: string; x: number; y: number; width: number; height: number }
  /** `button`: left when absent. `count`: 2 for a double click (1 when absent). */
  | {
      type: "click";
      screen?: string;
      x: number;
      y: number;
      button?: MouseButton;
      count?: number;
      modifiers?: string;
      screenshot?: boolean;
    }
  /** Types the text as it is (Japanese too), where the keyboard's focus is. */
  | { type: "type_text"; text: string; screenshot?: boolean }
  /** Presses keys together, as "ctrl+s", "Return" or "alt+Tab" name them; `count` times (1 when absent). */
  | { type: "key"; keys: string; count?: number; screenshot?: boolean }
  /** Scrolls at `x`, `y` by `dx`, `dy` notches (down and right are positive). */
  | { type: "scroll"; screen?: string; x: number; y: number; dx: number; dy: number; modifiers?: string; screenshot?: boolean }
  | { type: "move"; screen?: string; x: number; y: number; screenshot?: boolean }
  /** Presses the button (left when absent) at `x`, `y`, moves to `toX`, `toY` and lets it go. */
  | {
      type: "drag";
      screen?: string;
      x: number;
      y: number;
      toX: number;
      toY: number;
      button?: MouseButton;
      modifiers?: string;
      screenshot?: boolean;
    };

/** A screenshot, base64-encoded. */
export interface ScreenImage {
  /** "image/png", "image/jpeg". */
  mime: string;
  data: string;
  width: number;
  height: number;
  /** The screen it is of (SenjuScreen.id). */
  screen?: string;
}

/**
 * Why a call of a screen tool was refused. stopped: the Senju's stop switch is on. offline: it is not connected.
 * policy: its policy is "off". denied: the person refused it. held: another session may operate it. needsHuman: it
 * waits for the person (SenjuInfo.needsHuman), who must be asked; the agent is not to try again by itself.
 * unsupported: it cannot do this command (SenjuInfo.commands), or could not read it. notAllowed: the Gasho server has
 * no grant of the person's for it (gasho-daemon asks again). failed: anything else (`reason` says what).
 */
export type ScreenRefusalKind =
  | "stopped"
  | "offline"
  | "policy"
  | "denied"
  | "held"
  | "needsHuman"
  | "unsupported"
  | "notAllowed"
  | "failed";

/** Why a call of a screen tool was refused, for the agent: what happened and what to do next. */
export interface ScreenRefusal {
  kind: ScreenRefusalKind;
  reason: string;
}

/**
 * The answer to a screen command: a screenshot and some text, or why it was refused (by gasho-senju, or by the Gasho
 * server: the Senju is not connected, stopped, or the call is not allowed).
 */
export interface ScreenResult {
  image?: ScreenImage;
  text?: string;
  refused?: ScreenRefusal;
}

// gasho-senju -> gasho-hub (over the WebSocket it connects with its device's token, as gasho-daemon does)
export type SenjuToHub =
  | { type: "hello"; deviceId: string; token: string; senjuVersion: string; platform: SenjuPlatform }
  /** Its state: sent after welcome, and whenever it changes. `commands`: as SenjuInfo.commands. */
  | { type: "status"; stopped: boolean; needsHuman?: string; screens: SenjuScreen[]; commands?: ScreenAction[] }
  | { type: "screen.result"; requestId: string; result: ScreenResult };

// gasho-hub -> gasho-senju
export type HubToSenju =
  | { type: "welcome" }
  /** A call of a session's screen tool, allowed by the Senju's policy or a grant of the person's: `session` makes it. */
  | { type: "screen.request"; requestId: string; session: ScreenSession; command: ScreenCommand };

// ---- plugins (docs/plugins.md) ----

/**
 * What a plugin's web part may do besides reading and showing: send messages to sessions, start them, remove worktrees
 * with their sessions, open the terminal of a session's folder ("terminal", plugin API 1.22).
 */
export type PluginPermission =
  | "session.input"
  | "session.launch"
  | "session.remove"
  | "worktree.remove"
  | "session.notification"
  | "terminal"
  /**
   * Runs the commands gasho-plugin.json `wasm.commands` names (the `process` interface of a daemon part of plugin API
   * 2). Only in `wasm.permissions`, which a Gasho server that knows no plugin API 2 does not read.
   */
  | "process";

/** A method of a plugin's daemon part, which its web part can call. */
export interface PluginMethodSpec {
  /** read: only reads. write: changes something; the operations log records the call. */
  kind: "read" | "write";
  /** How long to wait for it, in seconds (15 by default, at most 120). */
  timeoutSeconds?: number;
}

/** A setting of a plugin, shown on the settings screen. */
export type PluginSettingSpec = {
  label: string;
  description?: string;
  /** browser: this browser only (its localStorage). server: the same for every browser, kept by the Gasho server. */
  scope: "browser" | "server";
} & (
  | { type: "boolean"; default?: boolean }
  | { type: "number"; default?: number; min?: number; max?: number; step?: number }
  | { type: "string"; default?: string; maxLength?: number }
  | { type: "select"; default?: string; options: { value: string; label: string }[] }
);

/** A plugin's gasho-plugin.json. */
export interface PluginManifest {
  /** 2-32 of a-z, 0-9 and "-", starting with a letter; also the name of its folder. */
  id: string;
  name: string;
  version: string;
  description?: string;
  /**
   * The id of its genre, one of the genres of the catalog (PluginCatalog `genres`; GashoPlugins lists them in its
   * genres.json, and its CI makes every plugin name one). Like `id`: 2-32 of a-z, 0-9 and "-", starting with a letter.
   */
  genre?: string;
  /** The version of the plugin API it is written for ("1.0"). */
  api: string;
  /** Its files, relative to its folder. */
  web?: { js: string; css?: string };
  daemon?: { js: string };
  methods?: Record<string, PluginMethodSpec>;
  permissions?: PluginPermission[];
  settings?: Record<string, PluginSettingSpec>;
  /** A theme (P16, API 1.6): CSS values by name; the names left out keep Gasho's own. */
  theme?: Partial<Record<PluginThemeName, string>>;
  /**
   * Its parts of plugin API 2 (WebAssembly components, WIT package gasho:plugin@2): beside the parts of plugin API 1
   * (`web`, `daemon`) while plugins move to it (4rtofl/Gasho.Epic#1174). What knows no plugin API 2 reads none of it,
   * and runs the plugin as before.
   */
  wasm?: PluginWasmSpec;
}

/** A part of a plugin of plugin API 2: where its component runs, and which views it can draw. */
export type PluginPartKind =
  /** world gasho:plugin/daemon-plugin (daemon.wasm): run by gasho-daemon on every working server. */
  | "daemon"
  /** world gasho:plugin/hub-plugin (hub.wasm): run by gasho-plugin-host beside gasho-hub. */
  | "hub"
  /** world gasho:plugin/app-plugin (app.wasm): run by an app (Gasho.GPUI) on the person's machine. */
  | "app";

/** The parts of plugin API 2 of a plugin (gasho-plugin.json `wasm`). */
export interface PluginWasmSpec {
  /** The plugin API 2 its components are built for ("2.0"): a host that serves an older one does not run them. */
  api: string;
  /** Its components, relative to its folder; each may be left out. */
  daemon?: string;
  hub?: string;
  app?: string;
  /** The permissions of plugin API 2 only ("process"), besides `permissions`. */
  permissions?: PluginPermission[];
  /** The commands the permission "process" may run (names, found on the working server's PATH). */
  commands?: string[];
  /**
   * What it adds to Gasho's screens, by place: "answerSelection", "sessionPanel", "conversationEnd", "replyCardEnd",
   * "composerFooter", "sessionFooter", "worktreeView", "fileViewer", "attachmentViewer" (the daemon part's), "page",
   * "pagePanel", "homeTile", "settings" (the hub part's). An app reads it without running any code.
   */
  contributes?: Record<string, PluginContribution[]>;
}

/** A view a plugin of plugin API 2 adds to a place (PluginWasmSpec `contributes`). */
export interface PluginContribution {
  /** Its id in its place (the view-context's id): 1-64 of a-z, 0-9 and "-". */
  id: string;
  /** Its name where Gasho lists it: an item of the selection's menu, a page in the sidebar, a tab. */
  label?: string;
  /** One of Gasho's icons, by name. */
  icon?: string;
  /**
   * The parts that draw it, in the order an app tries them (Gasho.Web skips "app"); absent: the part its place belongs
   * to.
   */
  parts?: PluginPartKind[];
  /** A file viewer or an attachment viewer: the extensions it shows, without ".". */
  extensions?: string[];
  /** A page, a page panel or a home tile drawn by the daemon part: on one working server the person picks, or on each. */
  machines?: "pick" | "each";
}

/** A component of a plugin (plugin API 2), as the Gasho server keeps and serves it. */
export interface PluginComponent {
  part: PluginPartKind;
  /**
   * The SHA-256 of its bytes (64 lowercase hex digits), which names it: it is got with GET
   * /plugins/<id>/components/<sha256> (PluginComponentFetch), and checked before it runs.
   */
  sha256: string;
  /** Its size in bytes. */
  size: number;
}


/**
 * What a theme (P16) may set: Gasho's theme variables (--background, …, --radius) and the steps of Tailwind CSS's
 * neutral gray (--color-neutral-50 … 950), which the screen's gray classes (bg-neutral-950, …) read.
 */
export type PluginThemeName =
  | "background"
  | "foreground"
  | "card"
  | "card-foreground"
  | "popover"
  | "popover-foreground"
  | "surface"
  | "surface-raised"
  | "surface-hover"
  | "primary"
  | "primary-foreground"
  | "secondary"
  | "secondary-foreground"
  | "muted"
  | "muted-foreground"
  | "accent"
  | "accent-foreground"
  | "destructive"
  | "border"
  | "border-hover"
  | "input"
  | "ring"
  | "sidebar"
  | "sidebar-foreground"
  | "sidebar-primary"
  | "sidebar-primary-foreground"
  | "sidebar-accent"
  | "sidebar-accent-foreground"
  | "sidebar-border"
  | "sidebar-ring"
  | "chart-1"
  | "chart-2"
  | "chart-3"
  | "chart-4"
  | "chart-5"
  | "neutral-50"
  | "neutral-100"
  | "neutral-200"
  | "neutral-300"
  | "neutral-400"
  | "neutral-500"
  | "neutral-600"
  | "neutral-700"
  | "neutral-800"
  | "neutral-900"
  | "neutral-950"
  | "radius";

/**
 * A plugin's daemon part on one working server (it runs on every working server while the plugin is enabled).
 * running: it runs. stopped: it is not running (yet, or any more). off: the plugin is disabled, or its gasho-daemon
 * runs no plugins (GASHO_PLUGINS). old: its gasho-daemon is too old for plugins. failed: it failed (`error` says why).
 * offline: the working server is not connected.
 */
export type PluginDaemonState = "running" | "stopped" | "off" | "old" | "failed" | "offline";

/** A plugin installed on the Gasho server, as browsers see it. */
export interface PluginInfo {
  id: string;
  manifest: PluginManifest;
  /** Linked from a folder being developed (hub:plugin add --link). */
  dev: boolean;
  enabled: boolean;
  /** The version in use: the hash of its files. Absent while no version of it can be used. */
  hash?: string;
  /** Where its web part is served (for that version). */
  web?: { js: string; css?: string };
  /** The values of its settings that the Gasho server keeps (scope "server"), defaults included. */
  values: Record<string, unknown>;
  /** The JSON values its web part keeps on the Gasho server for every browser (useSharedState, plugin API 1.9), by key. */
  shared: Record<string, unknown>;
  /** Why the plugin, or its newest files, cannot be used. */
  error?: string;
  /**
   * Plugins with a daemon part: its state on each working server, by machine id. `wasm`: what runs there is its
   * component (plugin API 2), whose views the screen draws from their trees; absent: daemon.js, with the web part.
   */
  daemon?: Record<string, { state: PluginDaemonState; error?: string; wasm?: boolean }>;
  /** Its components (plugin API 2), for an app that runs a part itself (Gasho.GPUI, the app part). */
  components?: PluginComponent[];
}

/**
 * Managing the plugins from a browser (answered with plugin.result). plugin.install: adds a plugin of the catalog and
 * enables it. plugin.update: replaces an installed plugin with the catalog's newer version. plugin.remove: removes its
 * files (only the link, for one being developed) and the settings the Gasho server keeps for it. plugin.shared: keeps a
 * JSON value of the plugin's web part for every browser (useSharedState).
 */
export type PluginCommand =
  | { type: "plugin.enable"; plugin: string; enabled: boolean }
  | { type: "plugin.setting"; plugin: string; key: string; value: unknown }
  | { type: "plugin.shared"; plugin: string; key: string; value: unknown }
  | { type: "plugin.install"; plugin: string }
  | { type: "plugin.update"; plugin: string }
  | { type: "plugin.remove"; plugin: string };

/** A plugin in the catalog of GashoPlugins (catalog.json): its newest version, released by GashoPlugins' Actions. */
export interface CatalogPlugin {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** The id of its genre (PluginManifest `genre`), one of the catalog's `genres`. */
  genre?: string;
  /** The version of the plugin API it is written for. */
  api: string;
  permissions?: PluginPermission[];
  /** Whether it has a daemon part. */
  daemon: boolean;
  /** Its parts of plugin API 2 (gasho-plugin.json `wasm`), for the screen to show before it is installed. */
  wasm?: { api: string; permissions?: PluginPermission[]; commands?: string[] };
  /** The release ("github-v1.2.0") and its file ("github-1.2.0.tgz", the files of the plugin's dist/). */
  release: string;
  file: string;
  /** The file's SHA-256 (hex) and size in bytes. */
  sha256: string;
  size: number;
}

/** A genre of the catalog's plugins: the plugins screen shows its name on the cards and lists the plugins by genre. */
export interface PluginGenre {
  /** Like a plugin's id: 2-32 of a-z, 0-9 and "-", starting with a letter. */
  id: string;
  /** Its name on the plugins screen (up to 40 characters). */
  name: string;
}

/** The catalog of plugins, as the Gasho server last read it (gh release download catalog). */
export interface PluginCatalog {
  /** The repository it is read from (GASHO_PLUGIN_REPO). */
  repo: string;
  /** When the Gasho server last read it (ms since the epoch); absent until it could. */
  checkedAt?: number;
  /** When GashoPlugins made it (its updatedAt, ISO 8601). */
  updatedAt?: string;
  plugins: CatalogPlugin[];
  /** The genres of its plugins, in the order the plugins screen lists them; absent when the catalog names none. */
  genres?: PluginGenre[];
  /** Why the last reading failed; `plugins` are then those read before, if any. */
  error?: string;
  /** Being read now. */
  loading?: boolean;
}

/** A plugin whose daemon part gasho-daemon may have to run, as the Gasho server tells it. */
export interface DaemonPluginEntry {
  id: string;
  /** The version of daemon.js to run (its hash); gasho-daemon asks for the code it does not have (plugin.code.get). */
  hash: string;
  /** Whether to run it (it is enabled): on every working server alike. */
  run: boolean;
  /** The values of its settings with scope "server". */
  settings: Record<string, unknown>;
  /** It has the permission "session.notification": its onSessionStop is asked when a session stops (plugin API 1.15). */
  sessionStop?: boolean;
  /**
   * Its daemon part of plugin API 2, from a Gasho server that knows it. gasho-daemon runs it in place of daemon.js while
   * the Beta feature wasm-plugins is enabled for it and it serves `wasm.api` (MachineInfo.wasmApi); daemon.js otherwise,
   * as before. Absent for a plugin with no daemon component.
   */
  wasm?: DaemonPluginWasm;
  /**
   * The JSON values the plugin keeps on the Gasho server (PluginInfo.shared), for the `shared` interface of plugin API 2:
   * told only with `wasm`, and whenever one changes.
   */
  shared?: Record<string, unknown>;
}

/**
 * A plugin's parts of plugin API 2, as the Gasho server tells gasho-daemon (DaemonPluginEntry.wasm): told only while the
 * Beta feature wasm-plugins is enabled.
 */
export interface DaemonPluginWasm {
  /** gasho-plugin.json wasm.api ("2.0"). */
  api: string;
  /** Its components: gasho-daemon runs the one of part "daemon". */
  components: PluginComponent[];
  /**
   * All its permissions: those of gasho-plugin.json `permissions` (session.input, …, which the interfaces sessions and
   * worktrees need) and of wasm.permissions (process).
   */
  permissions?: PluginPermission[];
  /** wasm.commands: what the permission "process" may run. */
  commands?: string[];
}

/**
 * How a component is got (PluginComponent), as raw bytes rather than in a message: GET <the Gasho server's
 * origin>/plugins/<plugin id>/components/<sha256>. gasho-daemon says `Authorization: Bearer <machine id>.<token>`, with
 * the id and token of its hello; a screen sends its cookie, as for /plugins/. 200: the component (application/wasm,
 * Content-Length). 401: no credentials, or wrong ones. 404: no component of that SHA-256 for that plugin.
 */
export interface PluginComponentFetch {
  sha256: string;
}

/**
 * What a plugin's daemon part told the plugin's web parts about one working server (ctx.emit, useEvent; plugin API
 * 1.5): the last data of a topic.
 */
export interface PluginEvent {
  plugin: string;
  machine: string;
  topic: string;
  data: unknown;
}

/** A plugin's daemon part, as gasho-daemon tells the Gasho server. */
export interface DaemonPluginStatus {
  id: string;
  /** The version that runs. */
  hash?: string;
  /** What runs is its component (DaemonPluginEntry.wasm, plugin API 2): its SHA-256. Absent: daemon.js. */
  sha256?: string;
  state: "running" | "stopped" | "off" | "failed";
  error?: string;
}

// ---- a plugin's daemon part <-> gasho-daemon (docs/plugins.md) ----
// gasho-daemon (plugins.ts) and the process of a daemon part say these to each other: over Node.js's IPC channel with
// the TS gasho-daemon's plugin-host, which imports daemon.js; one message per line of JSON over the Unix socket at fd 3
// when daemon.js runs as `node daemon.js` (what gasho-plugin build puts into it, plugin SDK 1.32).

/** The session a call is about, as gasho-daemon tracks it. */
export interface SessionWire {
  sessionId: string;
  /** The agent that runs it (plugin API 1.16). */
  agent?: AgentKind;
  cwd: string;
  name?: string;
  managed: boolean;
  github?: GitHubRepo;
  gitBranch?: string;
  /** Repositories gasho-daemon found inside the folder (when it is not itself in one). */
  repos: { path: string; github?: GitHubRepo; branch?: string }[];
  /**
   * Whether the daemon part may run the session's agent with the session's account and connection (ctx.session.run,
   * plugin API 1.31), and why not. Absent while the Beta feature plugin-session-run is off, and from an older
   * gasho-daemon.
   */
  run?: SessionRunWire;
}

/** Whether a session's agent can be run for a daemon part (SessionWire.run). `reason`: why not, for the person. */
export interface SessionRunWire {
  ok: boolean;
  reason?: string;
}

/**
 * What a daemon part asks to run (ctx.session.run, plugin API 1.31): the agent of the session `sessionId` (claude,
 * codex or agy, as gasho-daemon finds it), with `args`, in the environment of the session's account and connection,
 * which the daemon part never sees. `cwd`: an absolute folder; the plugin's own data folder when absent. `stdin`: kept
 * open for run.input, else closed at once. `timeoutMs`: stopped after this long (10 minutes when absent, at most 1
 * hour).
 */
export interface SessionRunAsk {
  sessionId: string;
  args: string[];
  cwd?: string;
  stdin: boolean;
  timeoutMs?: number;
}

export interface MachineWire {
  id: string;
  name: string;
}

/** What a daemon part may read of its working server (plugin API 1.1). */
export interface LocalWire {
  /** The folders Gasho offers to start sessions in (MachineInfo.folders). */
  folders: string[];
  /** A folder of the plugin's own on this working server, kept across versions (made before the process starts). */
  dataDir: string;
}

/** What a daemon part asks gh for (ctx.github, plugin API 1.3). gasho-daemon runs gh itself (github.ts). */
export interface GitHubAsk {
  args: string[];
  /** owner/name. */
  repo?: string;
  maxAgeSeconds?: number;
  timeoutMs?: number;
  maxBuffer?: number;
}

/** How gh answered: its output, or why it failed (as exec throws, so that a plugin reads it as from ctx.exec). */
export type GitHubAnswer =
  | { ok: true; stdout: string; stderr: string }
  | { ok: false; error: string; code?: number | string; killed?: boolean; stdout: string; stderr: string; user?: boolean };

/** gasho-daemon -> the plugin's process. */
export type ToHost =
  | { t: "init"; plugin: string; machine: MachineWire; settings: Record<string, unknown>; local: LocalWire }
  /** `hook`: not a method of the web part, but the daemon part's onSessionStop (plugin API 1.15). */
  | { t: "call"; id: number; method: string; params: unknown; session?: SessionWire; settings: Record<string, unknown>; hook?: "sessionStop" }
  | { t: "abort"; id: number }
  | { t: "settings"; settings: Record<string, unknown> }
  | { t: "folders"; folders: string[] }
  | ({ t: "github.result"; id: number } & GitHubAnswer)
  /** What a process of ctx.session.run wrote (plugin API 1.31), as text (UTF-8; a character is never cut in two). */
  | { t: "run.output"; id: number; stream: "stdout" | "stderr"; data: string }
  /**
   * A process of ctx.session.run ended, once all it wrote was sent: its exit code, none when a signal ended it. `error`:
   * it did not start, and why, for the person (the session is not found, its account is logged out, …).
   */
  | { t: "run.exit"; id: number; code?: number; error?: string }
  | { t: "stop" };

/** The plugin's process -> gasho-daemon. `user`: the message is for the person (a PluginError). */
export type FromHost =
  | { t: "ready" }
  | { t: "failed"; error: string }
  | { t: "result"; id: number; ok: true; data?: unknown }
  | { t: "result"; id: number; ok: false; error: string; user: boolean }
  /** `call`: the call it is made in (none from `start`); a write is allowed only in a call of a write method. */
  | ({ t: "github"; id: number; call?: number; write: boolean } & GitHubAsk)
  /** An event for the plugin's web parts (ctx.emit, plugin API 1.5), checked here already (topic, size). */
  | { t: "event"; topic: string; data: unknown; retain: boolean }
  /** Runs a session's agent (ctx.session.run, plugin API 1.31): answered with run.output and, at its end, run.exit. */
  | ({ t: "run"; id: number } & SessionRunAsk)
  /** Writes `data` to the stdin of the run `id`, and closes it with `end`. */
  | { t: "run.input"; id: number; data?: string; end?: boolean }
  /** Stops the run `id`: SIGTERM to its process group, SIGKILL 5 s later. */
  | { t: "run.stop"; id: number };

// gasho-daemon -> gasho-hub
export type DaemonToHub =
  | { type: "hello"; machineId: string; token: string; daemonVersion: string }
  /** The working server's whole list of sessions: always to a Gasho server that did not say it takes sessions.changed. */
  | { type: "sessions"; sessions: SessionInfo[] }
  /**
   * Only the sessions that changed or were added since the list sent last (sessions or sessions.changed), to a Gasho
   * server that said it takes it (hub.features); the first list on a connection is a whole sessions. `ids`: every
   * session's id in the list's order, sent only when the order or the set changed (those not in it are gone); when it
   * is absent, the order and the set stay as they were. A Gasho server that finds in `ids` one it has no session for
   * keeps its list and asks for the whole of it (sessions.get). 4rtofl/Gasho.Epic#927.
   */
  | { type: "sessions.changed"; ids?: string[]; sessions: SessionInfo[] }
  | { type: "transcript.append"; sessionId: string; entries: TranscriptEntry[] }
  /**
   * A turn of a conversation that began (sent after the transcript.append with its instruction) or changed (its title
   * made), for the pages of the conversation (4rtofl/Gasho.Epic#312).
   */
  | { type: "transcript.turn"; sessionId: string; turn: TranscriptTurn }
  | ({ type: "transcript.page"; requestId: string; sessionId: string } & TranscriptPage)
  | { type: "hook"; event: HookEvent }
  | {
      type: "capabilities";
      canLaunch: boolean;
      folders: string[];
      folderRepos?: FolderRepo[];
      models?: ModelOption[];
      modelsAt?: number;
      /** MachineInfo.modelCatalog. */
      modelCatalog?: CatalogModel[];
      claudeSubscriptionType?: string;
      features?: InputFeature[];
      /** Answers session.history and session.resume. */
      canResume?: boolean;
      /** Answers session.end. */
      canEnd?: boolean;
      /** Answers session.cancelInput. */
      canCancelInput?: boolean;
      /** Answers session.pin. */
      canPinSessions?: boolean;
      /** Answers session.switchAccount. */
      canSwitchAccount?: boolean;
      /** Answers repo.cloneable. */
      canListCloneable?: boolean;
      /** Answers worktree.remove. */
      canRemoveWorktree?: boolean;
      /** Answers session.skills. */
      canListSkills?: boolean;
      /** Answers usage.get. */
      canReadUsage?: boolean;
      /** Answers terminal.open (and the other terminal.* messages). */
      canTerminal?: boolean;
      /** The kinds of session session.launch's `profile` starts. */
      profiles?: SessionProfile[];
      /**
       * Finds the Gasho server again at /.well-known/gasho-hub when the URL it registered with opens no WebSocket, and
       * keeps the new URL (4rtofl/Gasho.Epic#4).
       */
      canFollowHub?: boolean;
      /** The agents found on the working server (sent again when they change). */
      agents?: MachineAgents;
      /** The accounts of its agents (sent again when they change, and when a login starts, ends or fails). */
      accounts?: MachineAccounts;
      /** Answers account.*. */
      canManageAccounts?: boolean;
      /** Takes session.launch, session.fork and session.resume's `account` for Claude Code. */
      canPickAccount?: boolean;
      /** …and for Codex. */
      canPickCodexAccount?: boolean;
      /** Answers account.* for Antigravity, and sends accounts.antigravity. */
      canManageAntigravityAccounts?: boolean;
      /** Takes session.launch, session.fork and session.resume's `account` for Antigravity. */
      canPickAntigravityAccount?: boolean;
      /** Answers account.api.add. */
      canAddApiAccount?: boolean;
      /** Answers account.cvp.set, and sends AgentAccount.cvp and SessionInfo.cvp. */
      canSetAccountCvp?: boolean;
      /** Answers usage.get with agent and account. */
      canReadAccountUsage?: boolean;
      /** Answers usage.get with agent antigravity (while the Beta feature antigravity-usage is enabled). */
      canReadAntigravityUsage?: boolean;
      /** Whether Gasho can update it, and the update under way (sent again at each step). */
      update?: DaemonUpdateInfo;
      /**
       * The ids of the Beta features this gasho-daemon knows (4rtofl/Gasho.Epic#262; Gasho.Hub's docs/beta-features.md):
       * `[]` when it knows none. Once it says them, the Gasho server sends it beta. Its version is hello's daemonVersion.
       */
      betaFeatures?: string[];
      /** Answers automation.set and automation.runs. */
      canAutomations?: boolean;
      /** Answers automation.create, automation.edit, automation.remove, automation.run and automation.chat. */
      canReactions?: true;
    }
  | { type: "command.result"; requestId: string; result: CommandResult }
  /** The registered repositories and their worktrees: sent once connected, and whenever they change. */
  | { type: "repos"; repos: RegisteredRepo[] }
  /**
   * The automations (MachineInfo.automations): sent once connected, and whenever they change.
   */
  | { type: "automations"; automations: Automation[] }
  /**
   * A run recorded (a session started, or an event let pass), or its `summary` and `finishedAt` filled in as the
   * session's turn ended (canReactions). The Gasho server sends it to the screens of this working server, and keeps
   * nothing of it.
   */
  | { type: "automationRun"; run: AutomationRun }
  | { type: "git.graph"; requestId: string; sessionId: string; repo?: string; graph?: GitGraph; error?: string }
  | { type: "dir"; requestId: string; sessionId: string; path: string; dir?: DirListing; error?: string }
  | { type: "file"; requestId: string; sessionId: string; path: string; file?: FileContent; error?: string }
  /** The part of a file that media.get asked for, or why it cannot be read (`notFound`: neither the session nor the file is there). */
  | { type: "media"; requestId: string; media?: MediaPart; error?: string; notFound?: boolean }
  /**
   * The plugin API this gasho-daemon runs plugins for ("1.0"), and its plugins' daemon parts. Sent when they change.
   * `wasmApi`: the plugin API 2 whose components it runs (MachineInfo.wasmApi), while the Beta feature wasm-plugins is
   * enabled for it.
   */
  | { type: "plugin.status"; api: string; wasmApi?: string; plugins: DaemonPluginStatus[] }
  /** The code of a plugin's daemon part that gasho-daemon does not have yet. */
  | { type: "plugin.code.get"; plugin: string; hash: string }
  | { type: "plugin.response"; requestId: string; result?: unknown; error?: string }
  /**
   * An event of a plugin's daemon part (ctx.emit): at most one per second for each topic, the last one when there were
   * more. `retain`: the Gasho server keeps it for browsers that connect later.
   */
  | { type: "plugin.event"; plugin: string; topic: string; data?: unknown; retain?: boolean }
  /**
   * The tree plugin.view.render or plugin.view.contributions asked for, with the revision of its parts (1: interface
   * parts); or why there is none (for the person). The contributions of a place where the plugin adds nothing are a
   * tree with no nodes.
   */
  | { type: "plugin.view.tree"; requestId: string; revision?: number; tree?: PluginTree; error?: string }
  /** How plugin.view.event was handled: what to do on the screen (`screen`, in order), or why it failed. */
  | { type: "plugin.view.result"; requestId: string; screen?: PluginScreenAction[]; error?: string }
  /** The view `instance` of the plugin is to be drawn again (ui-host.invalidate): the screen showing it asks again. */
  | { type: "plugin.view.invalidate"; plugin: string; instance: string }
  /** The plugin's contributions are to be read again, in every app (ui-host.refresh). */
  | { type: "plugin.view.refresh"; plugin: string }
  /** Keeps a JSON value of the plugin on the Gasho server (the `shared` interface): answered with plugin.shared.result. */
  | { type: "plugin.shared.set"; requestId: string; plugin: string; key: string; value: unknown }
  /**
   * The server's memory: sent once connected, then every 15 seconds; `memory` is absent when it could not be read. Apart
   * from `sessions` and `capabilities` because it changes every time: the Gasho server keeps it in memory only.
   */
  | { type: "memory"; memory?: MachineMemory }
  /**
   * The answer to usage.get: the plan's usage limits, or why they could not be read. `agent` and `account` are those of
   * usage.get, absent when it had none (the default account of Claude Code). Claude Code's limits are in `usage`,
   * Codex's in `codex`, Antigravity's in `antigravity`.
   */
  | {
      type: "usage";
      agent?: UsageAgent;
      account?: string;
      usage?: PlanUsage;
      codex?: CodexLimits;
      antigravity?: AntigravityUsage;
      error?: string;
    }
  /**
   * The tokens used per day: the whole last year once connected, then the days whose totals changed, at most once a
   * minute. Each is the day's total, so that telling it again changes nothing.
   */
  | { type: "token.days"; days: TokenDay[] }
  /**
   * Names a worktree of this working server (MachineInfo.worktreeNames), or takes its name away (no `name`), for
   * `gasho-daemon worktree name`; answered with worktree.name.result. An older Gasho server does not answer.
   */
  | { type: "worktree.name"; requestId: string; path: string; name?: string }
  /** The answer to terminal.open: the terminal is attached, or why not (no such session, too many shells, failed to start). */
  | { type: "terminal.opened"; terminal: string; error?: string }
  /**
   * What the terminal wrote: UTF-8 text (a character cut between two reads waits for the next), gathered for 16 to 30 ms,
   * up to 64 KB each. `reset`: the screen is to be cleared and drawn from here (the screen of an attach, and the lines
   * above it, at the open and after terminal.redraw).
   */
  | { type: "terminal.output"; terminal: string; data: string; reset?: true }
  /** The terminal ended: its shell exited (`code`), was ended (terminal.end), or failed (`error`). */
  | { type: "terminal.exit"; terminal: string; code?: number; error?: string }
  /**
   * A call of a session's screen tool, once gasho-daemon allowed it, for the Senju `device` (answered with
   * screen.result). `permissionId`: the question (PermissionRequestInfo.id) the person answered "allow" for this call,
   * for the Gasho server to check against the answer it relayed. The Beta feature senju.
   */
  | {
      type: "screen.request";
      requestId: string;
      sessionId: string;
      device: string;
      command: ScreenCommand;
      permissionId?: string;
    };

// gasho-hub -> gasho-daemon
export type HubToDaemon =
  | { type: "welcome" }
  /**
   * What this Gasho server takes beyond what every one does, sent after welcome: "sessions.changed" (only the sessions
   * that changed, rather than the whole list each time). gasho-daemon forgets it at each welcome; an older one ignores
   * this, and an older Gasho server does not send it, so it gets the whole list (sessions). 4rtofl/Gasho.Epic#927.
   */
  | { type: "hub.features"; features: "sessions.changed"[] }
  /** Sends the whole list of sessions again (sessions): a Gasho server that could not apply a sessions.changed. */
  | { type: "sessions.get" }
  /**
   * What the working server's own launches of Claude Code (`gasho-daemon session launch`, which do not pass through the
   * Gasho server) start with: its default effort level and model (ServerInfo.defaultEffort, defaultModel). Sent after
   * welcome when one is set, and whenever one changes. gasho-daemon forgets them at each welcome; an older one ignores
   * this, and an older Gasho server does not send it.
   */
  | { type: "launch.defaults"; effort?: EffortLevel; model?: SessionModel }
  /**
   * What every new session of Codex starts with, from the Gasho server and from the control socket alike
   * (ServerInfo.agentDefaults). Sent after welcome when one is set, and whenever one changes; gasho-daemon forgets them
   * at each welcome. A message of its own: an older gasho-daemon drops a launch.defaults or a session.launch with a
   * field it does not know, and ignores a type it does not know.
   */
  | { type: "agent.defaults"; defaults: AgentDefaults }
  /** `turns`: the page carries all the turns of the conversation (TranscriptPage.turns). */
  | { type: "transcript.get"; requestId: string; sessionId: string; before?: number; limit: number; turns?: boolean }
  | { type: "git.graph.get"; requestId: string; sessionId: string; repo?: string }
  | { type: "dir.get"; requestId: string; sessionId: string; path: string }
  | { type: "file.get"; requestId: string; sessionId: string; path: string }
  /**
   * Part of a file that Claude sent to the person in a session (a "files" block's `path`): `length` bytes from
   * `offset`, at most 1 MB; 0 asks only what the file is. gasho-daemon reads only the files that the session's
   * conversation sent. The Gasho server asks for them part by part as a browser reads them (GET /media/…).
   */
  | { type: "media.get"; requestId: string; sessionId: string; path: string; offset: number; length: number }
  | ({ requestId: string } & SessionCommand)
  /** The plugins with a daemon part: sent once connected, and whenever they change. */
  | { type: "plugins"; plugins: DaemonPluginEntry[] }
  /** The code of a plugin's daemon part (daemon.js), as asked for; `error` when that version is gone. */
  | { type: "plugin.code"; plugin: string; hash: string; code?: string; error?: string }
  /**
   * A call of a method of a plugin's daemon part, from a browser. `sessionId`: the session it is about, if any. `write`:
   * a write method (gasho-plugin.json), recorded in the operations log; only it may change GitHub (ctx.github.write).
   */
  | { type: "plugin.request"; requestId: string; plugin: string; sessionId?: string; method: string; params?: unknown; timeoutMs: number; write?: boolean }
  /**
   * A view of a plugin's component (plugin API 2), drawn: answered with plugin.view.tree. `instance`: the view's id (up
   * to 100 characters), which the Gasho server makes unique among the screens. A render of an instance gasho-daemon does
   * not have makes the view with `view` (also after it reconnected); later ones draw it again.
   */
  | { type: "plugin.view.render"; requestId: string; plugin: string; instance: string; view: PluginViewContext }
  /**
   * The contributions of the plugin's component to `place` ("session-header" with `sessionId`, "worktree-tabs" with
   * `worktree`): answered with plugin.view.tree.
   */
  | { type: "plugin.view.contributions"; requestId: string; plugin: string; place: string; sessionId?: string; worktree?: string; app: PluginAppInfo }
  /**
   * What the person did in the view `instance`, or in a contribution to `place` (with its `sessionId` or `worktree`):
   * answered with plugin.view.result.
   */
  | { type: "plugin.view.event"; requestId: string; plugin: string; instance?: string; place?: string; sessionId?: string; worktree?: string; event: PluginUiEvent }
  /** The screen no longer shows the view `instance`: it is dropped. The Gasho server sends it also for a screen gone. */
  | { type: "plugin.view.close"; plugin: string; instance: string }
  /** The answer to plugin.shared.set: `error` when it was not kept. */
  | { type: "plugin.shared.result"; requestId: string; error?: string }
  /** The answer to worktree.name. */
  | { type: "worktree.name.result"; requestId: string; result: CommandResult }
  /**
   * Reads the Claude.ai plan's usage limits with Claude Code's get_usage (answered with usage). A read of the last 30
   * seconds is told again rather than read anew. With `agent` and `account` (canReadAccountUsage), the limits of that
   * account of that agent: Codex's are read with its app-server's account/rateLimits/read, Antigravity's with
   * `agy usage --json` (canReadAntigravityUsage). Absent: the default account of Claude Code.
   */
  | { type: "usage.get"; agent?: UsageAgent; account?: string }
  /**
   * Attaches to the terminal of the session's folder (TerminalId: one per open in a browser), starting its login shell
   * when there is none: one shell per folder, which every attach shares. Answered with terminal.opened.
   */
  | { type: "terminal.open"; terminal: string; sessionId: string; cols: number; rows: number }
  /** Keys typed in the terminal (as the browser sent them). */
  | { type: "terminal.input"; terminal: string; data: string }
  | { type: "terminal.resize"; terminal: string; cols: number; rows: number }
  /** Detaches: the shell goes on. */
  | { type: "terminal.close"; terminal: string }
  /** Ends the shell: every attach of it gets terminal.exit. */
  | { type: "terminal.end"; terminal: string }
  /**
   * Output to this attach was dropped (its browser was slow): send the screen and the 1,000 lines above it again, with
   * `reset: true`.
   */
  | { type: "terminal.redraw"; terminal: string }
  /** The answer to screen.request: from gasho-senju, or from the Gasho server when it refused it. */
  | { type: "screen.result"; requestId: string; result: ScreenResult }
  /**
   * The Senjus (registered devices of the kind "senju"), with their state and policy: sent after welcome while the
   * Beta feature senju is enabled for this gasho-daemon, and whenever one changes. An older gasho-daemon ignores it.
   */
  | { type: "senju"; devices: SenjuInfo[] };

// gasho-hub -> browser
export type HubToClient =
  | {
      type: "snapshot";
      machines: MachineInfo[];
      notifications: GashoNotification[];
      events: MachineHookEvent[];
      /**
       * The Gasho server's records of what it was asked to do (the events named Gasho:…) of the last 48 hours, or the
       * latest ones when fewer, oldest first; `events` holds only the latest of them among the hooks (absent from an
       * older Gasho server). Only the latest 20 to a screen that asked for them (/ws/client?operations=latest) of a
       * Gasho server that tells `sentAt`.
       */
      operations?: MachineHookEvent[];
      /**
       * The times of the instructions sent from Gasho (Gasho:session.input) of the last 48 hours, the latest 2000 at
       * most, oldest first: to a screen that asked for the latest operations only, which counts the instructions from
       * them (absent from an older Gasho server, whose operations hold them).
       */
      sentAt?: number[];
      /** The installed plugins (absent from a Gasho server without plugins). */
      plugins?: PluginInfo[];
      /** The catalog of plugins that can be added, as last read (absent from a Gasho server without plugins). */
      catalog?: PluginCatalog;
      /** The events of plugins' daemon parts that the Gasho server keeps (retain), the last of each topic. */
      pluginEvents?: PluginEvent[];
      /** The latest published versions (absent from a Gasho server that does not look them up). */
      latest?: LatestVersions;
      /** The Gasho server itself (absent from one older than updates from Gasho). */
      server?: ServerInfo;
      /** Web Push for this browser (absent from a Gasho server older than Web Push). */
      push?: PushInfo;
      /** The Gasho server answers ping with pong (absent from an older one, which ignores ping). */
      heartbeat?: boolean;
      /** The latest memory of the connected working servers that tell it, by machine id (absent from an older Gasho server). */
      memory?: Record<string, MachineMemory>;
      /** What it knows of the working servers' plan usage, by machine id (absent from an older Gasho server). */
      usage?: Record<string, MachineUsage>;
      /** The Senjus (the Beta feature senju; absent while it is disabled, and from an older Gasho server). */
      senju?: SenjuInfo[];
      /**
       * The Beta features (absent from an older Gasho server). Until the page says what it is (features: web, beta),
       * those that need the screen are missing it: beta follows.
       */
      beta?: BetaInfo;
    }
  | { type: "machine"; machine: MachineInfo }
  /**
   * What changed in a working server's sessions, to a page that said it takes it (features), instead of machine: `ids`
   * is every session's id in the list's order (those not in it are gone), `sessions` those added or changed. `seq` is
   * the machine's sessionsSeq after it; a page that finds one missing asks for the machine again (machine.get).
   */
  | { type: "machine.sessions"; machine: string; seq: number; ids: string[]; sessions: SessionInfo[] }
  /**
   * What the Gasho server knows of a working server's plan usage, whenever it changed; absent once the server is removed.
   * `agent` and `account` say whose it is; absent, the default account of Claude Code. Those of other accounts go only to
   * the browsers that asked for one (usage.get with agent or account).
   */
  | { type: "machine.usage"; machine: string; agent?: UsageAgent; account?: string; usage?: MachineUsage }
  /** A working server's latest memory; `memory` is absent once it is no longer known (the server went offline, or cannot read it). */
  | { type: "machine.memory"; machine: string; memory?: MachineMemory }
  /**
   * The answer to token.days.get: the last year's tokens per day, by machine id. `reported`: a working server has told
   * its days (an older gasho-daemon does not).
   */
  | { type: "token.days"; days: Record<string, TokenDay[]>; reported: boolean }
  /** The days of a working server whose totals changed. */
  | { type: "token.days.update"; machine: string; days: TokenDay[] }
  /**
   * The Beta features, to a page that said the ones it knows (features: beta): once it said them, and whenever what it
   * is told changes (beta.set, the channel, a gasho-daemon connecting or going).
   */
  | { type: "beta"; beta: BetaInfo }
  /** The Gasho server itself, whenever its update or the build of the screen it serves changed. */
  | { type: "server"; server: ServerInfo }
  /** The answer to hub.update: whether the update has begun (its steps follow with server). */
  | { type: "server.result"; requestId: string; result: CommandResult }
  /** The latest published versions, whenever they were looked up again. */
  | { type: "latest"; latest: LatestVersions }
  /**
   * A run of an automation of the working server `machine` (DaemonToHub's automationRun, canReactions,
   * 4rtofl/Gasho.Epic#823): recorded, or its `summary` and `finishedAt` filled in. A screen replaces the one of the same
   * id it has.
   */
  | { type: "automationRun"; machine: string; run: AutomationRun }
  | { type: "machine.removed"; id: string }
  | ({ type: "transcript.page"; machine: string; sessionId: string } & TranscriptPage)
  | { type: "transcript.append"; machine: string; sessionId: string; entries: TranscriptEntry[] }
  | { type: "transcript.turn"; machine: string; sessionId: string; turn: TranscriptTurn }
  | { type: "notification"; notification: GashoNotification }
  | { type: "notification.read"; ids: string[] }
  | { type: "event"; event: MachineHookEvent }
  | { type: "command.result"; requestId: string; machine: string; result: CommandResult }
  | { type: "git.graph"; machine: string; sessionId: string; repo?: string; graph?: GitGraph; error?: string }
  | { type: "dir"; machine: string; sessionId: string; path: string; dir?: DirListing; error?: string }
  | { type: "file"; machine: string; sessionId: string; path: string; file?: FileContent; error?: string }
  /** The installed plugins, whenever one of them changes (files, state, settings, its daemon parts). */
  | { type: "plugins"; plugins: PluginInfo[] }
  | { type: "plugin.response"; requestId: string; result?: unknown; error?: string }
  | { type: "plugin.result"; requestId: string; result: CommandResult }
  /** The catalog of plugins, whenever it was read again or is being read. */
  | { type: "plugin.catalog"; catalog: PluginCatalog }
  /** An event of a plugin's daemon part on a working server (useEvent), to every browser. */
  | { type: "plugin.event"; event: PluginEvent }
  /** The answers to plugin.view.render and plugin.view.contributions (plugin.view.tree), and to plugin.view.event. */
  | { type: "plugin.view.tree"; requestId: string; revision?: number; tree?: PluginTree; error?: string }
  | { type: "plugin.view.result"; requestId: string; screen?: PluginScreenAction[]; error?: string }
  /** The view `instance` (the screen's id) of a plugin's part on `machine` to be drawn again: to the screen showing it. */
  | { type: "plugin.view.invalidate"; plugin: string; machine: string; instance: string }
  /** A plugin's contributions to be read again (plugin.view.contributions), to every screen; `machine`: its daemon part's. */
  | { type: "plugin.view.refresh"; plugin: string; machine?: string }
  /** Web Push for this browser, whenever its subscriptions changed (to every connection of the browser). */
  | { type: "push"; push: PushInfo }
  /** The answer to ping. */
  | { type: "pong" }
  /**
   * The answer to terminal.open: the terminal's id, or why it was not opened (no permission "terminal", a gasho-daemon
   * that cannot, too many open in this connection, the session gone, …).
   */
  | { type: "terminal.opened"; requestId: string; machine: string; terminal?: string; error?: string }
  /**
   * What the terminal wrote, only to the connection that opened it. `reset`: clear the screen and draw from here (the
   * screen at the open, and again after output was dropped because this browser was slow).
   */
  | { type: "terminal.output"; terminal: string; data: string; reset?: true }
  /** The terminal ended (its shell exited, was ended, or its working server went away): it takes no more input. */
  | { type: "terminal.exit"; terminal: string; code?: number; error?: string }
  /** The Senjus, whenever one changes (the Beta feature senju). */
  | { type: "senju"; devices: SenjuInfo[] };

// browser -> gasho-hub
export type ClientToHub =
  | { type: "transcript.get"; machine: string; sessionId: string; before?: number; limit: number; turns?: boolean }
  /**
   * The conversations the page shows now (up to 100), in place of those it said before: the Gasho server sends it the
   * transcript.append of these only (gasho-hub 1.12.0 and later; 4rtofl/Gasho.Hub docs/transcripts.md). A page that
   * never says it is sent every transcript.append, as is one connected again until it says it again.
   */
  | { type: "transcript.watch"; sessions: { machine: string; sessionId: string }[] }
  /** `repo`: one of the session's `repos` (its path); omitted for the repository of the session's folder. */
  | { type: "git.graph.get"; machine: string; sessionId: string; repo?: string }
  /**
   * The entries of a folder inside the session's folder (gasho-daemon 0.11.0 and later). `path`: from the session's
   * folder, "/"-separated, without "." or ".." ("" for the folder itself, "src/lib").
   */
  | { type: "dir.get"; machine: string; sessionId: string; path: string }
  /** A file inside the session's folder ("src/app.ts"): its text, or what kind of file it is. */
  | { type: "file.get"; machine: string; sessionId: string; path: string }
  | { type: "notification.read"; ids: string[] }
  /** Looks up the latest published versions now (answered with latest). */
  | { type: "latest.check" }
  /** The last year's tokens per day (answered with token.days; token.days.update follows what changes). */
  | { type: "token.days.get" }
  /**
   * Reads a working server's plan usage limits again (get_usage), unless those known are younger than `maxAgeMs` or a
   * read is under way: answered with machine.usage, to every browser. With `agent` and `account`, those of that account
   * of that agent (the machine's canReadAccountUsage); absent, the default account of Claude Code.
   */
  | { type: "usage.get"; machine: string; maxAgeMs: number; agent?: UsageAgent; account?: string }
  /** Updates the Gasho server to `version`, or goes back to it (answered with server.result). */
  | { type: "hub.update"; requestId: string; version: string }
  /** Changes the agent a new session starts with (answered with server.result; every browser gets the new server). */
  | { type: "defaultAgent.set"; requestId: string; agent: AgentKind }
  /**
   * Changes the release channel (ServerInfo.releaseChannel; answered with server.result). Every browser gets the new
   * server, the Beta features again and the latest versions of the channel. An older Gasho server does not answer this.
   */
  | { type: "server.channel.set"; requestId: string; channel: ReleaseChannel }
  /** Changes the effort level a new session of Claude Code starts with; without `effort`, Claude Code's own default (as defaultAgent.set). */
  | { type: "defaultEffort.set"; requestId: string; effort?: EffortLevel }
  /** Changes the model a new session of Claude Code starts with; without `model` (or "default"), Claude Code's own default. */
  | { type: "defaultModel.set"; requestId: string; model?: SessionModel }
  /** Changes the kinds of notification the home shows, for every browser (ServerInfo.homeNotificationKinds; as defaultAgent.set). */
  | { type: "homeNotificationKinds.set"; requestId: string; kinds: NotificationKind[] }
  /**
   * Changes the model or the effort level a new session of an agent that lists its models starts with
   * (ServerInfo.agentDefaults); without `value`, the agent's own default. Claude Code's are defaultModel.set and
   * defaultEffort.set.
   */
  | { type: "agentDefault.set"; requestId: string; agent: AgentKind; field: "model" | "effort"; value?: string }
  /**
   * Names a worktree of a working server, for every browser (MachineInfo.worktreeNames), or takes its name away (no
   * `name`, or only spaces): it shows its branch again. Answered with server.result. Also while the working server is offline.
   */
  | { type: "worktree.name"; requestId: string; machine: string; path: string; name?: string }
  /**
   * Adds a heading of the sidebar's worktrees at the end (ServerInfo.headings); answered with server.result, whose
   * `headingId` is the new heading's. Every browser gets the new server. An older Gasho server does not answer this,
   * nor the heading and worktree.place messages below.
   */
  | { type: "heading.add"; requestId: string; title: string }
  /**
   * Changes the order of the sidebar's items and the ones in 「その他のツール」 (ServerInfo.sidebarItems): the whole of
   * both, ids not shown now included. Both empty: back to the default. `hidden` holds "plugin:" ids only. Answered with
   * server.result; every browser gets the new server. An older Gasho server does not answer this.
   */
  | { type: "sidebarItems.set"; requestId: string; order: string[]; hidden: string[] }
  /** Renames a heading; its id stays. Answered with server.result. */
  | { type: "heading.rename"; requestId: string; id: string; title: string }
  /** Moves a heading one up (-1) or down (1); not past either end. Answered with server.result. */
  | { type: "heading.move"; requestId: string; id: string; delta: -1 | 1 }
  /** Removes a heading; the worktrees put under it are under none ("Other"). Answered with server.result. */
  | { type: "heading.remove"; requestId: string; id: string }
  /**
   * Puts a worktree of a working server under a heading (MachineInfo.worktreeHeadings), or under none (no `heading`, or
   * null). Answered with server.result; every browser gets the machine again.
   */
  | { type: "worktree.place"; requestId: string; machine: string; path: string; heading?: string | null }
  | ({ requestId: string; machine: string } & SessionCommand)
  /**
   * Calls a method of a plugin's daemon part on a working server (answered with plugin.response). `summary`: what the
   * operations log records for a `write` method.
   */
  | {
      type: "plugin.request";
      requestId: string;
      plugin: string;
      machine: string;
      sessionId?: string;
      method: string;
      params?: unknown;
      summary?: string;
    }
  /**
   * A view of a plugin's component on a working server (plugin API 2): answered with plugin.view.tree. `instance`: the
   * screen's id for it (up to 100 characters).
   */
  | { type: "plugin.view.render"; requestId: string; plugin: string; machine: string; instance: string; view: PluginViewContext }
  /** Answered with plugin.view.tree. */
  | { type: "plugin.view.contributions"; requestId: string; plugin: string; machine: string; place: string; sessionId?: string; worktree?: string; app: PluginAppInfo }
  /** Answered with plugin.view.result. */
  | { type: "plugin.view.event"; requestId: string; plugin: string; machine: string; instance?: string; place?: string; sessionId?: string; worktree?: string; event: PluginUiEvent }
  | { type: "plugin.view.close"; plugin: string; machine: string; instance: string }
  | ({ requestId: string } & PluginCommand)
  /**
   * Reads the catalog of plugins again if it is older than 10 minutes, or at once with `refresh` (answered with
   * plugin.catalog, to every browser).
   */
  | { type: "plugin.catalog.get"; refresh?: boolean }
  /** Asks whether the connection still works (answered with pong by a Gasho server that says heartbeat). */
  | { type: "ping" }
  /**
   * Whether the page is on screen (document.visibilityState), said when it connects and whenever it changes. Web Push
   * is not sent to a browser while one of its pages is on screen.
   */
  | { type: "presence"; visible: boolean }
  /**
   * What this page takes beyond what every page does, said when it connects: "machine.sessions" (only the sessions that
   * changed, rather than the whole machine). An older Gasho server ignores it.
   */
  | {
      type: "features";
      features: "machine.sessions"[];
      /** The version of gasho-web that served the page (/web/config.json), for the Beta features that need the screen. */
      web?: string;
      /** The ids of the Beta features the page knows (none: []): from then on it is sent beta. */
      beta?: string[];
    }
  /**
   * Turns a Beta feature On or Off for every device, or back to its default (null). Answered with server.result once
   * every page and gasho-daemon was told (beta). An older Gasho server does not answer.
   */
  | { type: "beta.set"; requestId: string; id: string; on: boolean | null }
  /** Sends the working server again with machine (a page that missed a machine.sessions). */
  | { type: "machine.get"; machine: string }
  /** Sends Web Push to this browser's subscription, for `kinds` (answered with push); again to change the kinds. */
  | { type: "push.subscribe"; subscription: PushSubscriptionInfo; kinds: NotificationKind[] }
  /** Stops sending Web Push to this subscription (answered with push). */
  | { type: "push.unsubscribe"; endpoint: string }
  /**
   * Opens the terminal of a session's folder for a plugin with the permission "terminal" (plugin API 1.22): a login shell
   * in the folder, one per folder, which goes on after the terminal is closed. Answered with terminal.opened; output
   * follows with terminal.output. Up to 8 open per connection. When the connection drops, the Gasho server closes its
   * terminals: open them again.
   */
  | { type: "terminal.open"; requestId: string; plugin: string; machine: string; sessionId: string; cols: number; rows: number }
  /** Keys typed in the terminal: up to 64 KB. */
  | { type: "terminal.input"; terminal: string; data: string }
  /** The terminal's size: cols 2 to 500, rows 1 to 200. */
  | { type: "terminal.resize"; terminal: string; cols: number; rows: number }
  /** The terminal is no longer shown here (its panel closed): the shell goes on. */
  | { type: "terminal.close"; terminal: string }
  /** Ends the shell ("終了"): every terminal open on it gets terminal.exit. */
  | { type: "terminal.end"; terminal: string }
  /**
   * Changes what a Senju lets sessions do without asking (SenjuInfo.policy; the Beta feature senju). Answered with
   * server.result; every browser and gasho-daemon gets senju again. An older Gasho server does not answer this.
   */
  | { type: "senju.policy.set"; requestId: string; device: string; policy: SenjuPolicy };

/**
 * Models a session started from Gasho can switch to: one of Claude Code's /model picker's five aliases, or, from
 * a modelCatalog (4rtofl/Gasho.Epic#1159), any `value` Claude Code gives (CatalogModel.value, "claude-mythos-5-2"). The
 * screens send one that is not an alias only while the Beta feature model-catalog is enabled: an older gasho-daemon
 * takes none.
 */
export type SessionModel = "default" | "opus" | "fable" | "sonnet" | "haiku" | (string & {});

/** A model Claude Code offers for an account: one of its initialize reply's `models` (4rtofl/Gasho.Epic#1159). */
export interface CatalogModel {
  /** What `--model` and `/model` take: an alias ("default", "opus") or a model ID ("claude-mythos-5-2"). */
  value: string;
  /** The model ID it runs on ("claude-opus-5-5"). */
  resolvedModel?: string;
  /** Claude Code's name: "Opus 5.5", "Mythos 5.2"; for "default", "Default (recommended)". */
  displayName: string;
  description?: string;
  /** Claude Code lists it among the other models (claude.ai's 「その他のモデル」). */
  overflow?: boolean;
  /** supportedEffortLevels; absent where the model takes no effort. */
  effortLevels?: EffortLevel[];
  /** supportsFastMode. */
  fast?: boolean;
}

/**
 * A kind of session other than the ordinary one, as session.launch starts it and SessionInfo marks it. "chat": a
 * conversation that belongs to no folder, with only searching and reading the Web (4rtofl/Gasho.Epic#176). A name of
 * its own, so that more kinds can be added.
 */
export type SessionProfile = "chat";

/** Claude Code's effort levels, lowest first. */
export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";

/** What can be switched with an input, for this session only. */
export type SwitchField = "model" | "effort" | "ultracode" | "fast";

/** What gasho-daemon can do with an input besides typing it: switch these, and carry files. */
export type InputFeature = SwitchField | "files";

/** A model as Claude Code's /model picker names it on a working server ("Opus 5.5"; for "default", the model it stands for). */
export interface ModelOption {
  id: SessionModel;
  name: string;
}

/** A file sent with an input, base64-encoded. The Gasho server allows 5 files and 10 MB in all per input. */
export interface InputFile {
  name: string;
  data: string;
}

/** Commands a browser can send to a working server, relayed by the Gasho server. */
export type SessionCommand =
  /**
   * `name`: without one, the session is "<folder>-gasho" until its first message, and is then named after it, with the
   * title Claude Code gives the conversation (gasho-daemon 0.10.0 and later; older ones keep "<folder>-gasho").
   * `trust`: when Claude Code asks whether to trust the folder (one it does not trust yet), answer "Yes, I trust this
   * folder" (gasho-daemon 0.10.0 and later). Without it, the launch stops at the question and its result says so
   * (`needsTrust`), so that the person decides.
   */
  /**
   * `agent`: the agent to start; Claude Code when absent. `trust` is about Claude Code's question only. `effort`: Claude
   * Code starts with it (`--effort`, for this session only); the Gasho server gives its default effort level
   * (ServerInfo.defaultEffort) to a launch of Claude Code without one. A model that does not have it starts with one it
   * has, or none. `model`: likewise (`--model`, ServerInfo.defaultModel); "default" passes nothing. A launch from the
   * control socket gets them from launch.defaults. Codex and Antigravity start with their defaults of agent.defaults
   * (Antigravity: `effort` is one of Claude Code's levels, set as the nearest thinking level its model has). `profile`:
   * the kind of session to start (SessionProfile); an ordinary one when absent. Refused by a working server whose
   * `profiles` does not list it. `account`: the agent's account to start with (AgentAccount.id), on a working server that
   * can pick one (canPickAccount, canPickCodexAccount); the agent's default account when absent.
   */
  | {
      type: "session.launch";
      cwd: string;
      name?: string;
      trust?: boolean;
      agent?: AgentKind;
      effort?: EffortLevel;
      model?: SessionModel;
      profile?: SessionProfile;
      account?: string;
    }
  /** Makes the folder `name` inside the folder `parent` (gasho-daemon 0.10.0 and later). */
  | { type: "folder.create"; parent: string; name: string }
  /**
   * Clones a GitHub repository into the folder `parent` with the working server's GitHub CLI (`gh repo clone`, with its
   * login), as the folder `name` (by default, the repository's name). `repo`: "owner/name", "name" (a repository of the
   * account gh is logged in with), or its URL (gasho-daemon 0.10.0 and later).
   */
  | { type: "repo.clone"; parent: string; repo: string; name?: string }
  /**
   * Registers the repository that the folder `path` is in, so that the sidebar lists its worktrees. A folder in one of
   * its worktrees registers the repository's own folder (SessionWorktree.repo), which the result gives (`path`). So does
   * a folder outside any repository that has worktrees of only that repository directly inside it.
   */
  | { type: "repo.register"; path: string }
  /** Takes a registered repository (its folder, as MachineInfo.repos names it) off the list. */
  | { type: "repo.unregister"; path: string }
  /**
   * The GitHub repositories that repo.clone can clone with the working server's GitHub CLI (its login): those of the
   * account, those it collaborates on and those of its organizations, the latest pushed first (`cloneable`). Only reads;
   * the operations log does not record it.
   */
  | { type: "repo.cloneable" }
  /**
   * `model`, `effort`, `ultracode`, `fast`: switch the session (for this session only) before the text is sent; `fast`
   * turns Claude Code's fast mode on or off (/fast), only where MachineInfo.features has "fast".
   * `files`: saved on the working server and mentioned at the end of the text (`@path`), so Claude reads them.
   * `agentModel`, `agentEffort`: for a session of an agent that lists its models (AgentInfo.models), one of them (its
   * `id`) and one of that model's `efforts`, for this reply and the next ones. One the list does not have is refused.
   */
  | {
      type: "session.input";
      sessionId: string;
      text: string;
      model?: SessionModel;
      effort?: EffortLevel;
      ultracode?: boolean;
      fast?: boolean;
      agentModel?: string;
      agentEffort?: string;
      files?: InputFile[];
      /** Sent by a plugin (its id), for the operations log. */
      via?: string;
    }
  /**
   * Stops Claude's turn (Esc). When the turn has ended and Claude waits only for its subagents and workflows in the
   * background, stops those instead (Claude Code's "stop background agents").
   */
  | { type: "session.interrupt"; sessionId: string }
  /**
   * Stops work running in the background in a session started from Gasho: the task `taskId` (one of its `background`),
   * or without it, all of them. Done in Claude Code's list of background tasks, as when stopped there by hand.
   */
  | { type: "session.stopTask"; sessionId: string; taskId?: string }
  /**
   * Renames a session started from Gasho: in Gasho at once, and in Claude Code with `/rename` (also the name in the
   * official apps), typed like an input once the session is idle.
   */
  | { type: "session.rename"; sessionId: string; name: string }
  /**
   * Pins the session's tab (`pinned: true`) or unpins it (SessionInfo.pinned), for every screen. Any session listed can
   * be pinned. Refused while the Beta feature session-tab-pin is not enabled.
   */
  | { type: "session.pin"; sessionId: string; pinned: boolean }
  /**
   * Switches a session of Claude Code started from Gasho to another of its accounts (AgentAccount.id), going on with the
   * same conversation: gasho-daemon hibernates it and wakes it with the account. A hibernated session only takes the
   * account, for when it wakes. Refused mid-turn, while an input waits or work runs in it, and while the Beta feature
   * session-account-switch is not enabled (canSwitchAccount).
   */
  | { type: "session.switchAccount"; sessionId: string; account: string }
  /**
   * Starts a copy of a session started from Gasho, with its conversation so far, in the same folder
   * (`claude --resume <id> --fork-session`, or Codex's thread/fork). The session itself goes on as it was. `account`:
   * the account the copy runs with (as session.launch's); the session's own when absent.
   */
  | { type: "session.fork"; sessionId: string; name?: string; account?: string }
  /**
   * Ends a session started from Gasho (its Claude Code, then its terminal) and removes it from Gasho. Its
   * conversation stays on the working server: `claude --resume` lists it. `via`: sent by a plugin (its id), for the
   * operations log.
   */
  | { type: "session.remove"; sessionId: string; via?: string }
  /**
   * The conversations Claude Code and Codex keep for the folder `cwd` (with `subfolders`, also for the folders inside
   * it) that no session has open now, the latest first (`history`). Only reads; the operations log does not record it.
   */
  | { type: "session.history"; cwd: string; subfolders?: boolean }
  /**
   * The skills and custom commands that the session's Claude Code reads (`skills`): the person's own (~/.claude), its
   * folder's (.claude, up to the top of its repository), its plugins' and those synced from claude.ai. Claude Code's
   * built-in commands are not among them. Only reads; the operations log does not record it.
   */
  | { type: "session.skills"; sessionId: string }
  /**
   * Opens a conversation of session.history again in its folder, as a session started from Gasho
   * (`claude --remote-control=<name> --resume <id>`, or Codex's thread/resume for a thread of Codex). Its name is the
   * conversation's. `account`: the account it runs with (as session.launch's); when absent, the one the conversation
   * last ran with, if gasho-daemon knows it, else the agent's default.
   */
  | { type: "session.resume"; sessionId: string; account?: string }
  /** Brings a hibernated session back (`SessionInfo.hibernation`) without sending it anything. */
  | { type: "session.wake"; sessionId: string }
  /**
   * Ends the Claude Codes that have these sessions open, started outside Gasho (in Orca, a terminal), as on a shutdown
   * (SIGTERM), so that their conversations can be opened again from Gasho (session.history, session.resume). Their
   * terminals stay open. One that does not end is left running.
   */
  | { type: "session.end"; sessionIds: string[] }
  /**
   * Takes back an input waiting (one of the session's queuedInputs): it is not typed into the session. One already
   * typed is not taken back (an error says so).
   */
  | { type: "session.cancelInput"; sessionId: string; inputId: string }
  /**
   * Answers one of a session's `permissionRequests`. A request with `questions` takes "allow" with `answers` (one per
   * question, in order). A request with a `plan`: "allow" approves it and goes on in `mode` (when given). "deny" with
   * a `message`: Claude is told it and goes on from there (a plan: plans again), instead of stopping.
   */
  | {
      type: "permission.answer";
      sessionId: string;
      permissionId: string;
      decision: PermissionDecision;
      answers?: QuestionAnswer[];
      mode?: PlanMode;
      message?: string;
    }
  /**
   * Writes a text file inside the session's folder (`path` as in file.get), as UTF-8, up to 1 MB (gasho-daemon 0.11.0
   * and later). `baseHash`: the file's hash when it was read; if the file is no longer that, nothing is written and
   * the result says so (`conflict`). Without it, the file is overwritten. `create`: makes a new file instead, in a
   * folder that is there; nothing that is already there is overwritten.
   */
  | { type: "file.write"; sessionId: string; path: string; content: string; baseHash?: string; create?: boolean }
  /**
   * Updates gasho-daemon to `version`, or takes it back to an older one, when its `update.canUpdate` (gasho-daemon
   * says so only from the version that brought updates from Gasho on). gasho-daemon installs that version beside the running one, checks that it starts, waits for the
   * inputs it still has to send, switches to it and ends, for its service to start the new version. The result comes
   * as soon as the update has begun; `update.progress` follows it, and the new version's connection ends it (or
   * `update.failed`, with nothing changed).
   */
  | { type: "daemon.update"; version: string }
  /**
   * Removes a worktree of a repository (`git worktree remove`), with the sessions in it (canRemoveWorktree). `path`: its
   * top folder, one that `git worktree list` lists and not the repository's main worktree. Sessions whose folder is in
   * it end first: those started from Gasho as with session.remove, the others as with session.end; if one does not
   * end, nothing is removed. A worktree with uncommitted changes, or with commits that no remote has, is not removed
   * unless `force`: the result says how many (`changes`). `pushed`: commits counted as pushed (such as the head of a
   * merged pull request, whose branch on GitHub may be gone). `branch`: the branch the worktree has checked out, also
   * deleted (`git branch -D`) once the worktree is gone. `via`: sent by a plugin (its id), for the operations log.
   */
  | { type: "worktree.remove"; path: string; branch?: string; force?: boolean; pushed?: string[]; via?: string }
  /**
   * Starts the login of a new account of the agent (canManageAccounts; Antigravity's, canManageAntigravityAccounts):
   * answered once its URL is known, with `login`
   * (gasho-daemon gives up after 10 s). Codex's login ends by itself once the person has logged in: the next
   * capabilities show it (its `login` gone, one more account).
   */
  | { type: "account.login.start"; agent: AgentKind }
  /**
   * Claude Code and Antigravity: the code its page showed after the login. Answered once the login is done or has
   * failed (up to 30 s).
   */
  | { type: "account.login.code"; loginId: string; code: string }
  | { type: "account.login.cancel"; loginId: string }
  /**
   * Logs an account out. One added from Gasho leaves the list; "home" stays, not logged in. A default one gives way to "home".
   * An API connection (`agent: "claude"`) is removed, with its key.
   * An account that a session runs with (running or hibernated) is not logged out without `force`: the result names
   * those sessions (`inUse`). A gasho-daemon older than the accounts of sessions (4rtofl/Gasho.Epic#498) logs out at once.
   */
  | { type: "account.logout"; agent: AgentKind; account: string; force?: boolean }
  /**
   * Makes an account the agent's default, for the sessions started from now on. Claude Code's running sessions go on
   * as they are; Codex's app-server starts again, and the turns of its sessions under way stop (`stoppedTurns`).
   */
  | { type: "account.default.set"; agent: AgentKind; account: string }
  /**
   * Adds an API connection as an account of Claude Code (canAddApiAccount, 4rtofl/Gasho.Epic#777), checked as
   * `gasho-daemon account add-api` checks it: a name of 1 to 64 characters and a model of 1 to 200, neither with control
   * characters; an https URL, or an http one of this machine, a private address or Tailscale, with no user name nor
   * password in it. `contextTokens`: the tokens of the model's context, when told. `key`: its API key, which the Gasho
   * server keeps nowhere and puts in no log, error nor what it relays to other browsers; gasho-daemon keeps it as the
   * keys of the other API connections. Answered with the id of the account added (`account`); its name and model come in
   * the next capabilities (accounts.claude).
   */
  | { type: "account.api.add"; name: string; url: string; model: string; contextTokens?: number; key: string }
  /**
   * Sets whether CVP is on for an account of Claude Code (canSetAccountCvp, 4rtofl/Gasho.Epic#1069), kept on the working
   * server: sent with `agent: "claude"`; another agent's account, and an API connection, are refused. Answered as account.default.set: the next capabilities list the accounts
   * again (AgentAccount.cvp). Its sessions running and those started from now on show it (SessionInfo.cvp).
   */
  | { type: "account.cvp.set"; agent: AgentKind; account: string; enabled: boolean }
  /**
   * Pauses an automation (`enabled: false`) or resumes it (canAutomations). Resumed, it starts on the events from then
   * on only (Automation.activeSince).
   */
  | { type: "automation.set"; id: string; enabled: boolean }
  /**
   * What automations started or let pass, the latest first (`automationRuns`): of the automation `id`, or of all. At
   * most `limit` (100 when absent, up to 500). Only reads; the operations log does not record it.
   */
  | { type: "automation.runs"; id?: string; limit?: number }
  /**
   * Makes a draft automation (Automation.draft) named `name` (1 to 80 characters, one of a kind on the working server),
   * with `emoji` (as Automation.emoji), and starts the session of its conversation (canReactions). The result names the
   * automation (`automationId`) and its conversation's session (`sessionId`). Nothing is made when the session cannot
   * be started.
   */
  | { type: "automation.create"; name: string; emoji?: string }
  /**
   * Renames an automation and changes its emoji (null takes it away; absent keeps it) (canReactions). Its definition
   * stays, and so do the events it starts on.
   */
  | { type: "automation.edit"; id: string; name?: string; emoji?: string | null }
  /** Removes an automation and ends the session of its conversation, which goes from Gasho (canReactions). Its runs stay. */
  | { type: "automation.remove"; id: string }
  /**
   * Runs an automation now (canReactions), also a paused one: as an event of the kind "manual", its prompt's
   * placeholders filled in with nothing, within the day's limit. Refused for a draft, and for one whose folder is the
   * pull request's worktree (there is no pull request). The result names the session started (`sessionId`); one that
   * started nothing is recorded (AutomationRun.skipped) and answered with ok false and why.
   */
  | { type: "automation.run"; id: string }
  /**
   * The session of an automation's conversation (canReactions): the one it has (Automation.chatSessionId), else one
   * started for it, or its conversation opened again when its session is gone. The result names it (`sessionId`).
   * gasho-daemon starts none by itself.
   */
  | { type: "automation.chat"; id: string }
  /**
   * Keeps `text` to send to the session at `sendAt` (ms since the epoch; ScheduledMessage), as an input typed then would
   * be (canScheduleMessages). Refused when `sendAt` is not after gasho-daemon's clock. The result names it
   * (`scheduledId`).
   */
  | { type: "schedule.create"; sessionId: string; text: string; sendAt: number }
  /** Sends a message waiting at another time (as schedule.create's `sendAt`); one that failed waits again. */
  | { type: "schedule.edit"; id: string; sendAt: number }
  /** Takes a message back: one waiting is not sent, one that failed leaves the list. */
  | { type: "schedule.cancel"; id: string }
  /**
   * Lets a session use a Senju's screens at `level` for the rest of the session (SessionInfo.screenGrants), as an
   * answer "always" does; operate moves the grant from the session that had it (SenjuInfo.operator). The Beta feature
   * senju: only to a gasho-daemon that has it enabled (an older one does not answer).
   */
  | { type: "screen.grant"; sessionId: string; device: string; level: ScreenLevel }
  /** Takes a session's grant of a Senju's screens back: its next call is asked for again. As screen.grant. */
  | { type: "screen.revoke"; sessionId: string; device: string };

/** What keeps a worktree from being removed without `force` (worktree.remove). */
export interface WorktreeChanges {
  /** Uncommitted changes: files changed, staged or untracked (`git status --porcelain`). */
  uncommitted: number;
  /** Commits of its HEAD that no remote branch has, nor any of the commits given as `pushed`. */
  unpushed: number;
}

export interface CommandResult {
  ok: boolean;
  error?: string;
  /**
   * session.launch, session.fork, session.resume: the new session. automation.create, automation.chat: the session of
   * the automation's conversation; automation.run: the session started. session.input: whether the input waits for the
   * session to become idle; session.rename: whether `/rename` does.
   */
  sessionId?: string;
  queued?: boolean;
  /**
   * Sent, but something asked for did not happen (e.g. the model could not be switched). session.launch: a default of
   * the agent's (AgentDefault) was left out.
   */
  warning?: string;
  /** session.input: what was asked to switch but was not switched (the session keeps what it had). */
  unapplied?: SwitchField[];
  /** heading.add: the id of the heading added. */
  headingId?: string;
  /** folder.create, repo.clone: the folder that was made (an absolute path). repo.register: the repository's folder. */
  path?: string;
  /**
   * session.launch without `trust`: Claude Code asked whether to trust the folder, so nothing was started.
   * `trustWarnings`: what Claude Code pointed out about the folder's own settings while asking (as it wrote it, in
   * English), such as permissions the folder allows in advance.
   */
  needsTrust?: boolean;
  trustWarnings?: string[];
  /** file.write: the file as written. */
  written?: FileStamp;
  /** file.write with `baseHash`: the file changed after it was read (by Claude, or anyone else), so it was not written. */
  conflict?: boolean;
  /** session.history: the conversations, the latest first. */
  history?: PastConversation[];
  /**
   * session.end: the sessions whose Claude Code has ended (or had ended already). worktree.remove: the sessions it
   * ended (also when it then failed).
   */
  ended?: string[];
  /** worktree.remove without `force`: not removed because of these. */
  changes?: WorktreeChanges;
  /** session.skills: what can be typed after "/", by name. */
  skills?: SkillInfo[];
  /** repo.cloneable: the repositories, the latest pushed first. */
  cloneable?: CloneableRepo[];
  /** account.login.start: the login, with the URL to open. */
  login?: AccountLogin;
  /** account.default.set of Codex: the turns it stopped. */
  stoppedTurns?: number;
  /** account.logout without `force`: not logged out, because these sessions run with the account (their ids). */
  inUse?: string[];
  /** account.api.add: the id of the API connection added (an AgentAccount's id in accounts.claude). */
  account?: string;
  /** automation.runs: the records, the latest first. */
  automationRuns?: AutomationRun[];
  /** automation.create: the automation made. */
  automationId?: string;
  /** schedule.create: the message kept (ScheduledMessage.id). */
  scheduledId?: string;
}

/** A skill or custom command that a session's Claude Code takes after "/". */
export interface SkillInfo {
  /** What follows the "/" ("impl-review", "nakamaba:nakamaba", "anthropic-skills:pdf"). */
  name: string;
  /** The start of its description (or of its text, when it has none), on one line. */
  description?: string;
}

/** A GitHub repository that repo.clone can clone (repo.cloneable). */
export interface CloneableRepo {
  owner: string;
  name: string;
  description?: string;
  /** Its main language, as GitHub names it ("TypeScript"). */
  language?: string;
}

/** A conversation Claude Code or Codex keeps on a working server, which no session has open now. */
export interface PastConversation {
  /** Claude Code's session id, or Codex's thread id. */
  sessionId: string;
  /** Whose conversation it is. Absent from a gasho-daemon that lists only Claude Code's: it is Claude Code's. */
  agent?: AgentKind;
  /** Its name (/rename, or Codex's thread name), or the title Claude Code gave it, or the start of its first message. */
  title?: string;
  /** The folder it ran in. */
  cwd: string;
  /** When its transcript or thread was last written (ms since the epoch). */
  lastActivityAt: number;
}
