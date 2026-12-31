// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho shows only the sessions it started (from its own launcher). Others running on a working server are only listed
// above the tabs of their worktree, to be ended there and opened again from Gasho (see outside-sessions).
import type { FolderRepo, GashoNotification, GitHubRepo, MachineInfo, NotificationKind, RegisteredRepo, SessionInfo, SessionStatus } from "@gasho/protocol";
import { basename } from "./format.ts";

/** A session's worktree that says its folder and its repository, or none. */
function hasRepo(w: unknown): boolean {
  if (w === undefined || w === null) return true;
  if (typeof w !== "object") return false;
  const { path, repo, branch } = w as Record<string, unknown>;
  return typeof path === "string" && typeof repo === "string" && (branch === undefined || branch === null || typeof branch === "string");
}

/**
 * A working server as the Gasho server told it, without the worktree of a session that does not say its folder and its
 * repository (from a gasho-daemon of another version, kept by a gasho-hub that does not leave it out): the sidebar is
 * made from every session at once (worktreesByLastUse), so that one would stop the whole screen drawing
 * (4rtofl/Gasho.Epic#46). The session is listed by its folder, as one outside a repository is.
 */
export function readableWorktrees(m: MachineInfo): MachineInfo {
  if (!Array.isArray(m.sessions) || m.sessions.every((s) => hasRepo(s.worktree))) return m;
  const sessions = m.sessions.map((s) => {
    if (hasRepo(s.worktree)) return s;
    const { worktree: _broken, ...rest } = s;
    return rest;
  });
  return { ...m, sessions };
}

/**
 * A chat (SessionProfile "chat", 4rtofl/Gasho.Epic#176): a conversation that belongs to no folder. The plugin that
 * started it shows it; the lists of worktrees and sessions (the sidebar, a worktree's tabs, the home screen) leave it out.
 * So is a Reaction's conversation (SessionInfo.automationId, 4rtofl/Gasho.Epic#823), which the Reactions screen shows.
 */
export const isChatSession = (s: Pick<SessionInfo, "profile" | "automationId">): boolean => s.profile === "chat" || s.automationId !== undefined;

/**
 * The sessions of a working server that are its Reactions' conversations: those that say so (SessionInfo.automationId),
 * and those a Reaction says is its conversation (Automation.chatSessionId), which gasho-daemon lists a moment before
 * they say so, as it makes a Reaction.
 */
function reactionChats(m: Pick<MachineInfo, "sessions" | "automations">): SessionInfo[] {
  const chats = new Set((m.automations ?? []).flatMap((a) => (a.chatSessionId ? [a.chatSessionId] : [])));
  return m.sessions.filter((s) => s.automationId !== undefined || chats.has(s.sessionId));
}

/** Whether a session of the working server is left out of the lists: a chat, or a Reaction's conversation. */
function leftOut(m: Pick<MachineInfo, "sessions" | "automations">): (s: SessionInfo) => boolean {
  const chats = new Set(reactionChats(m).map((s) => s.sessionId));
  return (s) => isChatSession(s) || chats.has(s.sessionId);
}

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/**
 * Whether a folder is one where gasho-daemon keeps a Reaction's conversation (reactions/<id> in its state folder): a
 * conversation's folder, another beside them in reactions/ (a Reaction removed since), or one named for a Reaction. A
 * browser may have remembered one (lib/remembered-worktrees) while its session was listed without being known as one.
 */
export function isReactionFolder(m: Pick<MachineInfo, "sessions" | "automations">, path: string): boolean {
  const folders = reactionChats(m).map((s) => s.cwd);
  if (folders.includes(path)) return true;
  const parent = parentOf(path);
  if (basename(parent) === "reactions" && folders.some((f) => parentOf(f) === parent)) return true;
  return basename(parent) === "reactions" && (m.automations ?? []).some((a) => basename(path) === a.id);
}

/** The sessions Gasho lists: those it started, but chats and the Reactions' conversations. */
export function shownSessions(m: MachineInfo): SessionInfo[] {
  const out = leftOut(m);
  return m.sessions.filter((s) => s.managed && !out(s));
}

/** What a dot shows: a session's state, or "none" for a worktree without sessions. */
export type DotStatus = SessionStatus | "none";

/** A session's state for its dot: one coming back counts as working. */
export function sessionDotStatus(s: SessionInfo): DotStatus {
  return s.hibernation === "resuming" ? "busy" : shownStatus(s);
}

/**
 * What the chat box says about a session coming back from hibernation, or one that could not. Undefined while it runs,
 * and while it is hibernated: an input brings it back, so it is shown as idle.
 */
export function hibernationNote(s: SessionInfo): string | undefined {
  const waiting = s.pendingInputs ? `送信待ち ${s.pendingInputs} 件は、再開してから送ります。` : "";
  if (s.hibernation === "resuming") return `Claude Code を再開しています。${waiting}`;
  if (s.hibernation !== "hibernated" || !s.resumeError) return undefined;
  return `再開できませんでした：${s.resumeError}${s.pendingInputs ? ` 送信待ち ${s.pendingInputs} 件は預かっています。` : ""}`;
}

/** A dot, or a bell in its place while its session (one of its worktree's) has a notification not read yet. */
export interface Dot {
  status: DotStatus;
  unread: boolean;
}

const unreadKey = (machine: string, sessionId: string) => [machine, sessionId].join("\u001f");

/** Whether a notification is of a kind the home shows (`kinds`: ServerInfo.homeNotificationKinds; absent: all). */
const homeKind = (n: GashoNotification, kinds: readonly NotificationKind[] | undefined) => !kinds || kinds.includes(n.kind);

/** The sessions that have a notification not read yet of a kind the home shows, for sessionDot and worktreeDot. */
export function unreadSessions(notifications: GashoNotification[], kinds: readonly NotificationKind[] | undefined): ReadonlySet<string> {
  return new Set(notifications.flatMap((n) => (n.read || !homeKind(n, kinds) ? [] : [unreadKey(n.machine, n.sessionId)])));
}

/** The ids a session's notifications came under: its own, and those it had before /clear. */
function idsOf(s: SessionInfo): string[] {
  return [s.sessionId, ...(s.previousSessionIds ?? [])];
}

const hasUnread = (machine: string, s: SessionInfo, unread: ReadonlySet<string>) => idsOf(s).some((id) => unread.has(unreadKey(machine, id)));

/**
 * The state to show for a session. Its turn has ended (idle) while work it started runs on in the background: it is
 * shown as working, since Claude usually goes on once that work ends. `status` stays idle, which is what decides that
 * input goes in at once. A hibernated session runs nothing, though its info can still list such work: it is shown as
 * idle.
 */
export function shownStatus(s: Pick<SessionInfo, "status" | "background" | "hibernation">): SessionStatus {
  return s.status === "idle" && s.hibernation !== "hibernated" && (s.background?.length ?? 0) > 0 ? "busy" : s.status;
}

/**
 * What removing a session stops: its work (`working`: Claude works, also only in the background, or waits for an
 * answer), and the inputs waiting to be sent (`pending`). The "×" of its tab asks before removing only when there is
 * either; the conversation itself can be opened again.
 */
export function workRemovalStops(s: Pick<SessionInfo, "status" | "background" | "hibernation" | "pendingInputs">): { working: boolean; pending: number } {
  return { working: shownStatus(s) === "busy" || s.status === "waiting", pending: s.pendingInputs ?? 0 };
}

/** A session's dot. The bell shows also while its working server is offline: what was not read stays so. */
export function sessionDot(m: MachineInfo, s: SessionInfo, unread: ReadonlySet<string>): Dot {
  return { status: m.connected ? sessionDotStatus(s) : "unknown", unread: hasUnread(m.id, s, unread) };
}

/** A worktree's dot in the sidebar: that of its most pressing session, and a bell if any of them has one. */
export function worktreeDot(w: WorktreeSessions, unread: ReadonlySet<string>): Dot {
  const unreadOne = w.sessions.some((s) => hasUnread(w.machine.id, s, unread));
  if (!w.machine.connected) return { status: "unknown", unread: unreadOne };
  if (w.sessions.length === 0) return { status: "none", unread: false };
  return { status: worktreeStatus(w), unread: unreadOne };
}

const byStart = (a: SessionInfo, b: SessionInfo) => (a.startedAt ?? 0) - (b.startedAt ?? 0) || a.sessionId.localeCompare(b.sessionId);

/** When a session was last used: its latest activity, or for one with no conversation yet, when it started. */
export const lastUsed = (s: SessionInfo): number => s.lastActivityAt ?? s.startedAt ?? 0;

/**
 * A worktree on a working server and the sessions Gasho shows in it: a row of the sidebar, and the tabs above a session.
 */
export interface WorktreeSessions {
  /** Unique among all working servers (see worktreeId). */
  id: string;
  machine: MachineInfo;
  /** The branch, or the folder's name when no branch is checked out or the folder is not in a repository. */
  label: string;
  /** The name given to it (MachineInfo.worktreeNames), which shows in place of `label` (worktreeTitle). */
  name?: string;
  /** The repository's name: its GitHub repository's, or its folder's. Absent outside a repository. */
  repo?: string;
  /** Its top folder: where "＋" starts a session and whose past conversations are listed. */
  path: string;
  /** Whether it is a git worktree, whose sessions may run in the folders inside `path` too. */
  subfolders: boolean;
  /** A worktree of a repository registered with its working server: it stays in the sidebar while git lists it. */
  registered: boolean;
  /**
   * What plugins get of it (docs/plugins.md): the branch checked out, the repository's folder (SessionWorktree.repo,
   * which the sidebar is also narrowed by), its GitHub repository.
   */
  branch?: string;
  repoFolder?: string;
  github?: GitHubRepo;
  /** In the order they started, which is the order of the tabs. Empty for one of a registered repository or remembered. */
  sessions: SessionInfo[];
  /**
   * The sessions in it that Claude Codes started outside Gasho (in Orca, a terminal) have open, which session.end can
   * end: those with a process. In the order they started. They make no worktree of their own.
   */
  outside: SessionInfo[];
}

/** A worktree this browser keeps in the sidebar once its sessions are gone, until it is taken off (see remembered-worktrees). */
export interface RememberedWorktree {
  machine: string;
  path: string;
  label: string;
  repo?: string;
  subfolders: boolean;
  branch?: string;
  /** Absent for one remembered before the repository's folder was. */
  repoFolder?: string;
  github?: GitHubRepo;
}

/** The fields of a worktree that are absent when unknown. */
const known = (w: Pick<WorktreeSessions, "repo" | "branch" | "repoFolder" | "github">) => ({
  ...(w.repo ? { repo: w.repo } : {}),
  ...(w.branch ? { branch: w.branch } : {}),
  ...(w.repoFolder ? { repoFolder: w.repoFolder } : {}),
  ...(w.github ? { github: w.github } : {}),
});

/**
 * The worktree a session is in. A session in a folder that is not in a repository, or one whose gasho-daemon is too old
 * to tell the worktree, is in a worktree of its own folder.
 */
export function worktreeId(machine: string, s: SessionInfo): string {
  return worktreeKey(machine, s.worktree?.path ?? s.cwd);
}

export function worktreeKey(machine: string, path: string): string {
  return [machine, path].join("\u001f");
}

/**
 * Whether a session's screen shows the same of working server `b` as of `a` (4rtofl/Gasho.Web#310): the same fields
 * but its sessions, the session itself, and the sessions of its worktree (its tabs, and those run outside Gasho), in
 * the same order. A change of a session of another worktree (its tokens, say) is not one: the screen keeps `a`. The
 * sessions are the same objects while they do not change (the store keeps them, lib/store.ts withSessions).
 */
export function sameForSession(a: MachineInfo | undefined, b: MachineInfo | undefined, sessionId: string): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (k === "sessions" || k === "sessionsSeq") continue;
    if (a[k as keyof MachineInfo] !== b[k as keyof MachineInfo]) return false;
  }
  const s = b.sessions.find((x) => x.sessionId === sessionId);
  if (s !== a.sessions.find((x) => x.sessionId === sessionId)) return false;
  // Not listed: the screen tells why from the whole list (a session moved to a new id, say).
  if (!s) return a.sessions === b.sessions;
  const worktree = worktreeId(b.id, s);
  const of = (m: MachineInfo) => m.sessions.filter((x) => worktreeId(m.id, x) === worktree);
  const was = of(a);
  const now = of(b);
  return was.length === now.length && was.every((x, i) => x === now[i]);
}

/** A repository's name: its GitHub repository's, or its folder's (without ".git", for a bare one). */
const repoName = (folder: string, github: GitHubRepo | undefined) => github?.name ?? basename(folder).replace(/\.git$/, "");

/**
 * The worktrees of the sessions Gasho shows, of all working servers (the sidebar's list): the one used last first.
 * Then the other worktrees of the repositories registered with each working server, as git lists them, and then the
 * `remembered` ones that have no session now, in the order given. One remembered in a registered repository is left
 * out: the repository's list tells whether it is still there.
 */
export function worktreesByLastUse(machines: MachineInfo[], remembered: RememberedWorktree[] = []): WorktreeSessions[] {
  const byId = new Map<string, WorktreeSessions>();
  for (const machine of machines) {
    for (const s of shownSessions(machine)) {
      const id = worktreeId(machine.id, s);
      const found = byId.get(id);
      if (found) {
        found.sessions.push(s);
        continue;
      }
      const w = s.worktree;
      const path = w?.path ?? s.cwd;
      const repo = w ? repoName(w.repo, s.github) : s.github?.name;
      const facts = known({ repo, branch: w?.branch, repoFolder: w?.repo, github: s.github });
      byId.set(id, { id, machine, label: w?.branch ?? basename(path), path, subfolders: Boolean(w), registered: false, ...facts, sessions: [s], outside: [] });
    }
  }
  const worktrees = [...byId.values()];
  for (const w of worktrees) w.sessions.sort(byStart);
  const latest = (w: WorktreeSessions) => worktreeLastUsed(w) ?? 0;
  worktrees.sort((a, b) => latest(b) - latest(a) || a.id.localeCompare(b.id));
  for (const machine of machines) {
    for (const r of machine.repos ?? []) {
      for (const t of r.worktrees) {
        const id = worktreeKey(machine.id, t.path);
        const label = t.branch ?? basename(t.path);
        const found = byId.get(id);
        if (found) {
          // git's list is read more often than a session's worktree.
          Object.assign(found, { label, registered: true });
          if (t.branch) found.branch = t.branch;
          else delete found.branch;
          continue;
        }
        const facts = known({ repo: repoName(r.path, r.github), branch: t.branch, repoFolder: r.path, github: r.github });
        const w: WorktreeSessions = { id, machine, label, path: t.path, subfolders: true, registered: true, ...facts, sessions: [], outside: [] };
        byId.set(id, w);
        worktrees.push(w);
      }
    }
  }
  for (const r of remembered) {
    const machine = machines.find((m) => m.id === r.machine);
    const id = worktreeKey(r.machine, r.path);
    if (!machine || byId.has(id) || machine.repos?.some((x) => x.path === r.repoFolder) || isReactionFolder(machine, r.path)) continue;
    byId.set(id, { id, machine, label: r.label, path: r.path, subfolders: r.subfolders, registered: false, ...known(r), sessions: [], outside: [] });
    worktrees.push(byId.get(id)!);
  }
  for (const machine of machines) {
    const out = leftOut(machine);
    for (const s of machine.sessions) {
      if (!s.managed && s.pid && !out(s)) byId.get(worktreeId(machine.id, s))?.outside.push(s);
    }
  }
  for (const w of worktrees) {
    w.outside.sort(byStart);
    const name = w.machine.worktreeNames?.[w.path];
    if (name) w.name = name;
  }
  return worktrees;
}

/** What a worktree shows as: the name given to it, or its branch (or its folder's name). */
export const worktreeTitle = (w: Pick<WorktreeSessions, "label" | "name">): string => w.name ?? w.label;

/** What the name given to a worktree stands in for: its branch, or its folder. */
export function worktreeOrigin(w: Pick<WorktreeSessions, "label" | "branch">): string {
  return w.branch ? `ブランチ ${w.branch}` : `フォルダー ${w.label}`;
}

/**
 * A worktree's state in the sidebar: that of its most pressing session, waiting for an answer, then working, then idle.
 * "unknown" while its working server is offline, and without sessions (whose dot worktreeDot tells apart, "none").
 * Its row's dot (worktreeDot) and a grouping's context (docs/plugins.md, P18) take it from here.
 */
export function worktreeStatus(w: Pick<WorktreeSessions, "machine" | "sessions">): SessionStatus {
  if (!w.machine.connected) return "unknown";
  return (["waiting", "busy", "idle"] as const).find((st) => w.sessions.some((s) => shownStatus(s) === st)) ?? "unknown";
}

/** When a worktree was last used: when its session used last was. Undefined without sessions. */
export function worktreeLastUsed(w: Pick<WorktreeSessions, "sessions">): number | undefined {
  return w.sessions.length > 0 ? Math.max(...w.sessions.map(lastUsed)) : undefined;
}

/** What the sidebar keeps of a worktree once its sessions are gone. */
export function rememberedOf(w: WorktreeSessions): RememberedWorktree {
  return { machine: w.machine.id, path: w.path, label: w.label, subfolders: w.subfolders, ...known(w) };
}

/** A repository the sidebar can be narrowed to: one that a worktree in it names, on one working server. */
export interface RepoChoice {
  /** worktreeKey of the working server and the repository's folder; repoKeyOf gives a worktree's. */
  key: string;
  name: string;
  machine: MachineInfo;
}

export function repoKeyOf(w: WorktreeSessions): string | undefined {
  return w.repoFolder === undefined ? undefined : worktreeKey(w.machine.id, w.repoFolder);
}

/** The repositories of these worktrees, by name. */
export function repoChoices(worktrees: WorktreeSessions[]): RepoChoice[] {
  const byKey = new Map<string, RepoChoice>();
  for (const w of worktrees) {
    const key = repoKeyOf(w);
    if (key && !byKey.has(key)) byKey.set(key, { key, name: w.repo ?? basename(w.repoFolder ?? ""), machine: w.machine });
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.machine.name.localeCompare(b.machine.name));
}

/** The worktrees in the repositories `picked` (of repoChoices), in the order given; all of them when none is picked. */
export function narrowWorktrees<W extends WorktreeSessions>(worktrees: readonly W[], picked: readonly RepoChoice[]): W[] {
  if (picked.length === 0) return [...worktrees];
  const keys = new Set(picked.map((r) => r.key));
  return worktrees.filter((w) => {
    const key = repoKeyOf(w);
    return key !== undefined && keys.has(key);
  });
}

/** A registered repository's name, as the sidebar shows it. */
export function registeredRepoName(r: RegisteredRepo): string {
  return repoName(r.path, r.github);
}

/** The name of a repository offered to register: its folder's. */
export function folderRepoName(r: FolderRepo): string {
  return repoName(r.path, undefined);
}

/**
 * Whether a Reaction started the session as it ran (SessionInfo.reactionId): not the Reaction's own conversation
 * (automationId), nor a session this one started.
 */
export const isReactionRun = (s: Pick<SessionInfo, "reactionId">): boolean => s.reactionId !== undefined;

/** The worktree's sessions a Reaction started, the one started last first: those of its one tab 「Reaction」 (components/session-tabs). */
export const reactionRuns = (w: WorktreeSessions): SessionInfo[] => w.sessions.filter(isReactionRun).reverse();

/**
 * The session to open once the open one is gone: the one after it, else the one before, among the tabs, or among the
 * sessions a Reaction started for one of these; else one of the others.
 */
export function tabAfterRemoval(w: WorktreeSessions, sessionId: string): SessionInfo | undefined {
  const gone = w.sessions.find((s) => s.sessionId === sessionId);
  if (!gone) return undefined;
  const alike = w.sessions.filter((s) => isReactionRun(s) === isReactionRun(gone));
  const i = alike.indexOf(gone);
  return alike[i + 1] ?? alike[i - 1] ?? w.sessions.find((s) => s !== gone);
}

/**
 * The session that a page open on `sessionId` is to go to: after /clear, Claude Code goes on in the same process under
 * a new id (see SessionInfo.previousSessionIds). Undefined while the machine lists `sessionId`, or when no session had it.
 */
export function movedSession(m: MachineInfo | undefined, sessionId: string): SessionInfo | undefined {
  if (!m || m.sessions.some((s) => s.sessionId === sessionId)) return undefined;
  return m.sessions.find((s) => s.previousSessionIds?.includes(sessionId));
}

/** The session each worktree had open last, by worktreeId, while this page is open. */
const lastOpened = new Map<string, string>();

export function rememberOpened(worktree: string, sessionId: string): void {
  lastOpened.set(worktree, sessionId);
}

/** The session a Reaction started that each worktree had open last, by worktreeId, while this page is open. */
const lastRun = new Map<string, string>();

export function rememberRun(worktree: string, sessionId: string): void {
  lastRun.set(worktree, sessionId);
}

/** The session the tab 「Reaction」 opens: the one it had open last, or else the one started last. */
export function runToOpen(w: WorktreeSessions): SessionInfo | undefined {
  const runs = reactionRuns(w);
  return runs.find((s) => s.sessionId === lastRun.get(w.id)) ?? runs[0];
}

/** The session to open for a worktree picked in the sidebar: the one it had open last, or else the one used last. */
export function sessionToOpen(w: WorktreeSessions): SessionInfo | undefined {
  const id = lastOpened.get(w.id);
  return w.sessions.find((s) => s.sessionId === id) ?? [...w.sessions].sort((a, b) => lastUsed(b) - lastUsed(a))[0];
}

/**
 * How long a session just started may be missing from its working server's list before its page says it is not found
 * (ms). An older gasho-daemon answers before it sends the list that has the session: that list comes with the refresh
 * after the one running, and each reads `claude agents`, which takes 3 s and more on a busy Mac.
 */
const STARTING_MS = 30_000;
/** The sessions started from this page that their working server has not listed yet, and when they were started. */
const starting = new Map<string, number>();
const startingKey = (machine: string, sessionId: string) => `${machine}\u0000${sessionId}`;

/** A session that session.launch, session.fork or session.resume answered with, before its working server lists it. */
export function rememberStarting(machine: string, sessionId: string, now = Date.now()): void {
  for (const [key, at] of starting) if (now - at >= STARTING_MS) starting.delete(key);
  starting.set(startingKey(machine, sessionId), now);
}

/** The sessions a working server lists are started: one of them missing later has ended. */
export function forgetStarting(m: Pick<MachineInfo, "id" | "sessions">): void {
  for (const s of m.sessions) starting.delete(startingKey(m.id, s.sessionId));
}

/** Whether the page of a session its working server does not list is to say that the session is starting. */
export function startingSession(machine: string, sessionId: string, now: number): boolean {
  const at = starting.get(startingKey(machine, sessionId));
  return at !== undefined && now - at < STARTING_MS;
}

/** Whether a working server's gasho-daemon is at least `major.minor` (older ones lack what came later). */
export function daemonAtLeast(m: MachineInfo, major: number, minor: number): boolean {
  const [a = 0, b = 0] = (m.daemonVersion ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  return a > major || (a === major && b >= minor);
}

/** The unread notifications of the session open on `sessionId`, those that came under an id it had before /clear too. */
export function unreadOfSession(notifications: GashoNotification[], machines: MachineInfo[], machine: string, sessionId: string): GashoNotification[] {
  const s = machines.find((m) => m.id === machine)?.sessions.find((x) => x.sessionId === sessionId);
  const ids = s ? idsOf(s) : [sessionId];
  return notifications.filter((n) => !n.read && n.machine === machine && ids.includes(n.sessionId));
}

/** A notification is shown on the home if it is of a kind the home shows and not about a session known to have been started elsewhere. */
export function notificationShown(n: GashoNotification, machines: MachineInfo[], kinds: readonly NotificationKind[] | undefined): boolean {
  if (!homeKind(n, kinds)) return false;
  const s = machines.find((m) => m.id === n.machine)?.sessions.find((x) => x.sessionId === n.sessionId);
  return !s || Boolean(s.managed);
}
