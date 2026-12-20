// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugin SDK for the daemon part of a Gasho plugin (daemon.js). gasho-daemon runs the daemon part in a process of
// its own, as `node daemon.js` (host.ts) or in its plugin-host, which imports it, and calls its methods for the web
// part (useRequest, useCall). See docs/plugins.md of Gasho.
import type { Readable, Writable } from "node:stream";
import type { AgentKind, GitHubRepo } from "@gasho/protocol";

export type { AgentKind, GitHubRepo } from "@gasho/protocol";

/** A folder of the session a call is about: the session's own, or a repository gasho-daemon found inside it. */
export interface SessionFolder {
  /** An absolute path on the working server. */
  dir: string;
  github?: GitHubRepo;
  branch?: string;
}

/** The session a call is about (only one gasho-daemon tracks). */
export interface DaemonSession {
  sessionId: string;
  /** The agent that runs it. Plugin API 1.16; absent from an older gasho-daemon, whose sessions are Claude Code's. */
  agent?: AgentKind;
  /** The session's folder (an absolute path). */
  cwd: string;
  name?: string;
  /** Started from Gasho. */
  managed: boolean;
  github?: GitHubRepo;
  gitBranch?: string;
  /** Repositories inside the folder, when the folder is not itself in one. */
  repos: { path: string; dir: string; github?: GitHubRepo; branch?: string }[];
  /**
   * The session's folder (no `path`), or the repository inside it at `path` (as SessionRepo.path). Throws a
   * PluginError for a path gasho-daemon did not find, so that a path from a browser never reaches outside.
   */
  repo(path?: string): SessionFolder;
  /**
   * Whether `run` can run the session's agent now, and why not (for the person: its account is logged out, the key of
   * its API connection cannot be read, its agent is one gasho-daemon does not run for plugins). Plugin API 1.31; absent
   * while the Beta feature plugin-session-run is off, and from an older gasho-daemon, where `run` fails at once.
   */
  runnable?: { ok: true } | { ok: false; reason: string };
  /**
   * Runs the session's agent (Claude Code's claude, Codex's codex or Antigravity's agy: gasho-daemon picks the program)
   * with `args`, with the account the session runs with and its connection (plugin API 1.31). gasho-daemon makes its
   * environment (CLAUDE_CONFIG_DIR, CODEX_HOME, agy's HOME, an API connection's URL and key) and never tells it, so that
   * what runs uses the session's account and sends the conversation nowhere else. It runs without a terminal, in a
   * process group of its own, which stop() and `signal` end as a whole (SIGTERM, then SIGKILL after 5 s). Its output
   * comes as text (UTF-8).
   */
  run(args: string[], options?: SessionRunOptions): SessionProcess;
}

/** How ctx.session.run runs the agent (plugin API 1.31). */
export interface SessionRunOptions {
  /** An absolute folder on the working server; ctx.dataDir by default (gasho-daemon lists no session run there). */
  cwd?: string;
  /** Keeps its stdin open, to talk to it (agy acp); by default it is closed at once. */
  stdin?: boolean;
  /** Stops it once aborted: by default, ctx.signal of the call. */
  signal?: AbortSignal;
  /** Stopped after this long: 10 minutes by default, from 1 second to 1 hour. */
  timeoutMs?: number;
}

/** An agent run by ctx.session.run (plugin API 1.31). */
export interface SessionProcess {
  /** Its stdin, with `stdin`; without it, what is written goes nowhere. */
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  /**
   * Its exit code once it has ended, null when a signal ended it; by then all it wrote is in stdout and stderr, which
   * have ended. Rejects with a PluginError when it did not start, saying why (the session's account is logged out, the
   * program is not there, it was stopped before it started, …).
   */
  exited: Promise<number | null>;
  /** Stops it: SIGTERM to its process group, SIGKILL 5 s later. Nothing once it has ended. */
  stop(): void;
}

export interface ExecOptions {
  cwd?: string;
  /** Stopped after this long (its process group gets SIGTERM); 30 s by default. */
  timeoutMs?: number;
  /** Output kept per stream, in bytes; 8 MB by default. More fails the command. */
  maxBuffer?: number;
  /** Added to the environment. */
  env?: Record<string, string>;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
}

/**
 * What exec throws when the command could not run or failed: as Node.js's execFile does, with `code` (the exit code,
 * or "ENOENT" when the command is not there), `killed` (stopped for taking too long), `stdout` and `stderr`.
 */
export interface ExecError extends Error {
  code?: number | string;
  killed?: boolean;
  stdout: string;
  stderr: string;
}

export interface GitHubReadOptions {
  /**
   * How old an answer gasho-daemon kept for the same arguments may be, in seconds: 30 by default, at most 600. With 0,
   * gh runs again (still once for those asking the same, with the same timeoutMs and maxBuffer, at the same time).
   */
  maxAgeSeconds?: number;
  /**
   * The repository the answer is about (owner/name), when the arguments do not name it with --repo (-R) or as the path
   * of `gh api repos/<owner>/<name>/…`. A write to the repository drops the answer; one whose repository is not known
   * is dropped by any write.
   */
  repo?: string;
  /** Stopped after this long; 30 s by default, at most 120 s. */
  timeoutMs?: number;
  /** Output kept per stream, in bytes; 8 MB by default, at most 32 MB. More fails the command. */
  maxBuffer?: number;
}

export interface GitHubWriteOptions {
  /** The repository it changes (owner/name): what gasho-daemon kept of it is dropped, so the next read runs gh. */
  repo: string;
  timeoutMs?: number;
  maxBuffer?: number;
}

/**
 * The GitHub CLI (gh) of the working server, run by gasho-daemon for every plugin (plugin API 1.3). Give the arguments
 * of gh, without "gh"; there is no folder or environment of the plugin's own, so name the repository with --repo. It
 * answers and fails as exec does.
 */
export interface DaemonGitHub {
  /** Reads: answered from what gh said for the same arguments when that is new enough. */
  read(args: string[], options?: GitHubReadOptions): Promise<ExecResult>;
  /**
   * Changes GitHub (assign, comment, …). Only in a method whose kind is "write" (gasho-plugin.json), so that the
   * operations log has it; elsewhere it fails with a PluginError.
   */
  write(args: string[], options: GitHubWriteOptions): Promise<ExecResult>;
}

export interface EmitOptions {
  /**
   * The Gasho server keeps the last event of the topic (on this working server) and gives it to browsers that connect
   * later, until a new version of the plugin runs, or the plugin stops running here. For the state of what the daemon
   * part watches; send it again from `start`.
   */
  retain?: boolean;
}

/** What a method gets besides its params. */
export interface DaemonContext {
  machine: { id: string; name: string };
  /** The session the call is about, when it names one gasho-daemon tracks. */
  session?: DaemonSession;
  /** The values of the settings with scope "server". */
  settings: Record<string, unknown>;
  /**
   * The folders Gasho offers to start sessions in on this working server: those Claude Code trusts, and their parents
   * (as the screen's MachineInfo.folders). Plugin API 1.1.
   */
  folders(): string[];
  /**
   * A folder of this plugin's own on this working server, for what it keeps between calls (kept when the plugin is
   * updated, removed or added again). Plugin API 1.1.
   */
  dataDir: string;
  /** Aborted when the call takes too long, or the process is being stopped. */
  signal: AbortSignal;
  /**
   * Runs a command without a shell and without a terminal. GH_PROMPT_DISABLED=1 and GIT_TERMINAL_PROMPT=0 are set, so
   * that gh and git fail rather than wait for input.
   */
  exec(command: string, args: string[], options?: ExecOptions): Promise<ExecResult>;
  /** gh, run by gasho-daemon: use this rather than exec("gh", …) (plugin API 1.3). */
  github: DaemonGitHub;
  /**
   * Tells the plugin's web parts in every browser (useEvent) about this working server, without their asking (plugin
   * API 1.5): how a long task goes, how what the daemon part watches stands. `topic`: up to 100 characters. `data`:
   * JSON, up to 256 KB. A topic is passed on at most once a second: of the events in between, the last one follows when
   * the second is over. Throws a PluginError for a topic or data that is not right.
   */
  emit(topic: string, data?: unknown, options?: EmitOptions): void;
  /** Writes to gasho-daemon's log, with the plugin's id. */
  log(...args: unknown[]): void;
}

/** What start gets: the context without a session or a call. */
export type DaemonStartContext = Omit<DaemonContext, "session" | "signal">;

export type DaemonMethod = (params: unknown, ctx: DaemonContext) => unknown;

/** What onSessionStop gets: the context of a call, always with the session that stopped. */
export type SessionStopContext = DaemonContext & { session: DaemonSession };

/** The notification to send in place of Gasho's own "の応答が終わりました" (plugin API 1.15). */
export interface SessionStopNotification {
  /** Up to 120 characters; also what the lock screen shows, so keep what the conversation says out of it. */
  title: string;
  /** Up to 300 characters. Shown in Gasho only. */
  body?: string;
}

/** What the daemon part of a plugin does (its daemon.js exports it as default). */
export interface DaemonPluginDefinition {
  /** The methods the web part can call; gasho-plugin.json `methods` lists them. Results are JSON. */
  methods: Record<string, DaemonMethod>;
  /** Called when the process starts, for work that goes on without calls (watching files, timers). */
  start?(ctx: DaemonStartContext): void | Promise<void>;
  /** Called before the process is stopped (disabled, removed, replaced by a new version, gasho-daemon stopping). */
  stop?(): void | Promise<void>;
  /**
   * Called when a session started from Gasho ends a turn (needs the permission "session.notification", plugin API
   * 1.15). Return a notification to send it in place of Gasho's own, or nothing to leave Gasho's. Gasho's notification
   * waits for the answer, for at most 5 seconds (ctx.signal is then aborted): return at once for a session that is none
   * of the plugin's. A failure or a late answer leaves Gasho's own.
   */
  onSessionStop?(ctx: SessionStopContext): SessionStopNotification | undefined | void | Promise<SessionStopNotification | undefined | void>;
}

/** Returns `def`; for TypeScript. */
export function defineDaemonPlugin(def: DaemonPluginDefinition): DaemonPluginDefinition {
  return def;
}

/** An error whose message is shown to the person as it is. Any other error shows as "処理に失敗しました". */
export class PluginError extends Error {
  /** How gasho-daemon tells it apart (the class is the plugin's own copy, bundled into its daemon.js). */
  readonly gashoPluginError = true;

  constructor(message: string) {
    super(message);
    this.name = "PluginError";
  }
}
