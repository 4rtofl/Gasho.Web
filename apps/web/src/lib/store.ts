// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Client state, kept in sync with gasho-hub over /ws/client.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type {
  AgentKind,
  ClientToHub,
  CommandResult,
  DeviceInfo,
  DirListing,
  EffortLevel,
  FileContent,
  GashoNotification,
  GitGraph,
  HubToClient,
  LatestVersions,
  MachineHookEvent,
  MachineInfo,
  MachineMemory,
  MachineUsage,
  NotificationKind,
  TokenDay,
  PluginCatalog,
  PluginCommand,
  PluginInfo,
  PushInfo,
  SenjuInfo,
  SenjuPolicy,
  ServerInfo,
  SessionCommand,
  SessionInfo,
  SessionModel,
  TranscriptTurn,
  UsageAgent,
} from "@gasho/protocol";
import { fetchMe } from "./api";
import { hasDrafts, keepAnswers, moveDraft } from "./drafts";
import { hasUnsavedFiles, moveFileDrafts } from "./file-drafts";
import { hubUrl, hubWebSocketUrl, loadHubConfig, pageStaging, pageWebVersion } from "./hub-url.ts";
import { usePageVisible } from "./media";
import { movePending } from "./pending";
import { healthProtocol, type ProtocolMismatch, protocolMismatch } from "./protocol-range.ts";
import { type AutoReload, onOutOfDate, outOfDate } from "./server-update";
import { forgetStarting, movedSession, readableWorktrees, rememberStarting, unreadOfSession } from "./sessions";
import { mergeTokenDays } from "./token-days.ts";
import { movePluginDrafts } from "@/plugins/tree/drafts";
import { type LoadedEntry, readableEntries, sameEntry, takePage } from "./transcript-page";
import { withTurn } from "./turns";

/** Close code the Gasho server uses when this browser is not (or no longer) registered. */
const CLOSE_UNAUTHORIZED = 4401;

export interface TranscriptState {
  entries: LoadedEntry[];
  /** Index of entries[0] in the whole transcript. */
  start: number;
  total: number;
  loading: boolean;
  error?: string;
  /**
   * All the turns of the conversation, oldest first (the pages, 4rtofl/Gasho.Epic#312): from the latest page read with
   * them, and each one told since (transcript.turn).
   */
  turns?: TranscriptTurn[];
  /** The latest page was asked for with the turns: a conversation that comes without them has none (a Codex session's). */
  askedTurns?: boolean;
}

/** The branch graph of a session's repository. */
export interface GraphState {
  loading: boolean;
  graph?: GitGraph;
  error?: string;
  /** When the graph was read. */
  at?: number;
}

/** A folder inside a session's folder. */
export interface DirState {
  loading: boolean;
  dir?: DirListing;
  error?: string;
  at?: number;
}

/** A file inside a session's folder. */
export interface FileState {
  loading: boolean;
  file?: FileContent;
  error?: string;
  at?: number;
}

export type AuthState = "checking" | "registered" | "unregistered" | "unreachable";

export interface State {
  auth: AuthState;
  me?: DeviceInfo;
  connected: boolean;
  /**
   * On the staging of a pull request (lib/hub-url.ts pageStaging): the connection dropped, or the Gasho server could not
   * be reached, and the page does not try again by itself (the staging is at rest). Reloading the page wakes it.
   */
  paused: boolean;
  machines: MachineInfo[];
  /** The latest memory of the working servers that tell it, by machine id. */
  memory: Record<string, MachineMemory>;
  /** What the Gasho server knows of the working servers' plan usage limits (get_usage), by machine id. */
  usage: Record<string, MachineUsage>;
  /**
   * …and of the accounts it named (machine.usage's agent and account), by usageKey: told once this page has asked for one
   * (4rtofl/Gasho.Epic#500).
   */
  accountUsage: Record<string, MachineUsage>;
  /** The last year's tokens per day, by machine id: absent until the home screen has asked for them. */
  tokenDays?: Record<string, TokenDay[]>;
  /** Whether a working server has told its tokens per day (an older gasho-daemon does not). */
  tokenDaysReported: boolean;
  notifications: GashoNotification[];
  events: MachineHookEvent[];
  /**
   * The Gasho server's records of what it was asked to do (the events named Gasho:…), oldest first: of the last 48
   * hours at least, or the latest 20 from a Gasho server that tells the times of the instructions (`sent`). Kept apart
   * from `events`, where the hooks of tools outnumber them.
   */
  operations: MachineHookEvent[];
  /**
   * The times of the instructions sent from Gasho (Gasho:session.input), oldest first: of the last 48 hours at least,
   * as the Gasho server told them (sentAt) and since. Absent from an older Gasho server, which tells none: its
   * `operations` hold them.
   */
  sent?: number[];
  transcripts: Record<string, TranscriptState>;
  /** Keyed by graphKey(machine, sessionId, repo). */
  graphs: Record<string, GraphState>;
  /** Keyed by fileKey(machine, sessionId, path). */
  dirs: Record<string, DirState>;
  files: Record<string, FileState>;
  /** The plugins installed on the Gasho server (docs/plugins.md). */
  plugins: PluginInfo[];
  /** The catalog of GashoPlugins, as the Gasho server last read it (P10). */
  catalog?: PluginCatalog;
  /** The latest published versions, as the Gasho server looked them up (absent when it does not). */
  latest?: LatestVersions;
  /** Whether the Gasho server's first snapshot came: before it, the lists above are empty for not being known yet. */
  synced: boolean;
  /** The Gasho server itself: its version, the build of the screen it serves, its update (absent from an older one). */
  server?: ServerInfo;
  /**
   * The build the Gasho server serves, when this page is of another one and did not reload itself (something is being
   * written in it): a band offers to reload.
   */
  outdated?: string;
  /**
   * Which of gasho-hub and this screen is too old for the other, as gasho-hub's protocol (/api/health) says: a band
   * says which to update (lib/protocol-range.ts).
   */
  protocolMismatch?: ProtocolMismatch;
  /** Web Push for this browser, as the Gasho server keeps it (absent from one older than Web Push). */
  push?: PushInfo;
  /** The Senjus, as the Gasho server last told them (snapshot's `senju`, then senju): absent from an older one. */
  senju?: SenjuInfo[];
}

const PAGE_SIZE = 80;
/** The most entries the Gasho server reads at a time. */
const MAX_PAGE_SIZE = 500;
const MAX_EVENTS = 300;
/** As many as the Gasho server sends at most (RecentOperations, SentTimes of its store). */
export const MAX_OPERATIONS = 2000;
const MAX_NOTIFICATIONS = 200;

const isOperation = (e: MachineHookEvent): boolean => e.event.startsWith("Gasho:");

export const transcriptKey = (machine: string, sessionId: string): string => `${machine}\u0000${sessionId}`;
/** A branch graph per session and, in a folder of several repositories, per repository. */
export const graphKey = (machine: string, sessionId: string, repo?: string): string => `${machine}\u0000${sessionId}\u0000${repo ?? ""}`;
/** Where accountUsage keeps the usage of an account of an agent of a working server ("": as told naming none). */
export const usageKey = (machine: string, agent: UsageAgent, account = ""): string => `${machine}\u0000${agent}\u0000${account}`;

/** A folder or a file inside a session's folder, by its path from there ("" for the folder itself). */
export const fileKey = (machine: string, sessionId: string, path: string): string => `${machine}\u0000${sessionId}\u0000${path}`;

const EMPTY: Omit<State, "auth"> = {
  connected: false,
  paused: false,
  machines: [],
  memory: {},
  usage: {},
  accountUsage: {},
  tokenDays: undefined,
  tokenDaysReported: false,
  notifications: [],
  events: [],
  operations: [],
  transcripts: {},
  graphs: {},
  dirs: {},
  files: {},
  plugins: [],
  synced: false,
};
let state: State = { auth: "checking", ...EMPTY };
/** Those outside React (subscribeAppState): told of every change at once, on screen or not. */
const listeners = new Set<() => void>();
/** React's hooks (useAppState, useAppSelector): told at most once a second while the page is not on screen. */
const viewListeners = new Set<() => void>();

/**
 * How often React's hooks are told of the changes while the page is not on screen (a tab behind others, a web app in the
 * background): its parts are not seen, so drawing them at each message of the Gasho server is wasted (4rtofl/Gasho.Epic#931).
 * The state itself is kept up to date, and the parts are drawn with the latest as soon as the page is seen again.
 */
export const HIDDEN_VIEW_INTERVAL_MS = 1000;
/** The telling of React's hooks put off while the page is not on screen. */
let viewTimer: ReturnType<typeof setTimeout> | undefined;
/** When React's hooks were told last. */
let viewToldAt = 0;
let watchingShown = false;

function notify(): void {
  for (const l of listeners) l();
  notifyViews();
}

function notifyViews(): void {
  if (typeof document === "undefined" || document.visibilityState === "visible") {
    tellViews();
    return;
  }
  if (viewTimer) return;
  watchShown();
  viewTimer = setTimeout(tellViews, Math.max(0, viewToldAt + HIDDEN_VIEW_INTERVAL_MS - Date.now()));
}

function tellViews(): void {
  if (viewTimer) clearTimeout(viewTimer);
  viewTimer = undefined;
  viewToldAt = Date.now();
  for (const l of viewListeners) l();
}

/** Tells React's hooks at once, when the page is seen again, of what was put off while it was not. */
function watchShown(): void {
  if (watchingShown) return;
  watchingShown = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && viewTimer) tellViews();
  });
}

function update(next: Partial<State>): void {
  state = { ...state, ...next };
  notify();
}

function setTranscript(key: string, t: TranscriptState): void {
  update({ transcripts: { ...state.transcripts, [key]: t } });
}

function setGraph(key: string, g: GraphState): void {
  update({ graphs: { ...state.graphs, [key]: g } });
}

function setDir(key: string, d: DirState): void {
  update({ dirs: { ...state.dirs, [key]: d } });
}

function setFile(key: string, f: FileState): void {
  update({ files: { ...state.files, [key]: f } });
}

let socket: WebSocket | undefined;
let backoff = 1000;
/** The next try after a failure: start() while the Gasho server is unreachable, connect() after the connection dropped. */
let retry: { timer: ReturnType<typeof setTimeout>; run: () => void } | undefined;

function retryLater(run: () => void, ms: number): void {
  cancelRetry();
  retry = {
    run,
    timer: setTimeout(() => {
      retry = undefined;
      run();
    }, ms),
  };
}

function cancelRetry(): void {
  if (retry) clearTimeout(retry.timer);
  retry = undefined;
}

/**
 * Tries again at once, instead of after the back-off, when the app comes back on screen or the network comes back.
 * A phone suspends a web app in the background, so its connection is often gone by the time it is opened again.
 */
function retryNow(): void {
  if (document.visibilityState !== "visible" || state.paused) return;
  // A connection that seems open may be dead: the phone dropped it while the app was in the background.
  if (!retry) {
    if (socket && listWait && Date.now() - listWait.since >= LIST_RETRY_MS) dropped(socket);
    else checkAlive();
    return;
  }
  const { run } = retry;
  cancelRetry();
  backoff = 1000;
  run();
}

/** Tells the Gasho server whether this page is on screen (no Web Push to this browser meanwhile). */
function sendPresence(): void {
  send({ type: "presence", visible: document.visibilityState === "visible" });
}

let watchingResume = false;

function watchResume(): void {
  if (watchingResume) return;
  watchingResume = true;
  document.addEventListener("visibilitychange", () => {
    sendPresence();
    retryNow();
  });
  window.addEventListener("pageshow", retryNow);
  window.addEventListener("online", retryNow);
  // While on screen, the connection is checked now and then (a background page waits until it is seen again).
  setInterval(() => {
    if (document.visibilityState === "visible") checkAlive();
  }, PING_INTERVAL_MS);
}

/** How often a page on screen checks its connection, and how long it waits for the answer. */
const PING_INTERVAL_MS = 25_000;
const PONG_TIMEOUT_MS = 8_000;
/** Whether the Gasho server of this connection answers ping (its snapshot says so). */
let heartbeat = false;
let pongTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Pings the Gasho server; without an answer (any message) in time, the connection is given up and made again. A
 * dropped connection may never say so: a closed lid, a phone that suspended the app, a network that changed.
 */
function checkAlive(): void {
  const ws = socket;
  if (!ws || ws.readyState !== WebSocket.OPEN || !heartbeat || pongTimer) return;
  pongTimer = setTimeout(() => {
    pongTimer = undefined;
    if (socket === ws) dropped(ws);
  }, PONG_TIMEOUT_MS);
  ws.send(JSON.stringify({ type: "ping" } satisfies ClientToHub));
}

function heard(): void {
  if (pongTimer) clearTimeout(pongTimer);
  pongTimer = undefined;
}

/**
 * How long an open connection may go without its first list (the snapshot, before which it is not pinged): one that has
 * waited LIST_RETRY_MS is made again when the page comes back on screen or the network does, and any after
 * LIST_TIMEOUT_MS. gasho-hub cuts a page that does not answer after a minute too, so a long list on a slow network has
 * as long to come as before.
 */
const LIST_RETRY_MS = 10_000;
const LIST_TIMEOUT_MS = 60_000;
/** Since when the open connection waits for its first list, and what gives the connection up. */
let listWait: { since: number; timer: ReturnType<typeof setTimeout> } | undefined;

function waitForList(ws: WebSocket): void {
  listWait = { since: Date.now(), timer: setTimeout(() => dropped(ws), LIST_TIMEOUT_MS) };
}

function listCame(): void {
  if (listWait) clearTimeout(listWait.timer);
  listWait = undefined;
}

/** Ends what watches over a connection, once it is given up or closed, or before a new one is made. */
function endWatch(): void {
  heartbeat = false;
  heard();
  listCame();
}

/** Gives up a connection that does not answer: it may take long to close, so a new one is made at once. */
function dropped(ws: WebSocket): void {
  ws.onclose = null;
  ws.onmessage = null;
  ws.close();
  if (socket !== ws) return;
  socket = undefined;
  endWatch();
  endWaits();
  update({ connected: false });
  if (pause()) return;
  backoff = 1000;
  connect();
}

/**
 * On the staging of a pull request, the page stops where it is instead of trying again (and says it pauses): whether it
 * does. The staging is put to rest when no one touches it, and a page that connected again by itself would wake it.
 */
function pause(): boolean {
  if (!pageStaging()) return false;
  cancelRetry();
  update({ paused: true });
  return true;
}

/** Resumes a paused staging: the page is loaded again, which wakes it (its entrance does). */
export function resumeStaging(): void {
  location.reload();
}

/** Checks the registration of this browser and connects when it is registered. */
export async function start(): Promise<void> {
  watchResume();
  update({ auth: "checking" });
  // Where gasho-hub is (gasho-web names it), before anything is asked of it.
  await loadHubConfig();
  try {
    const me = await fetchMe();
    if (!me) {
      update({ auth: "unregistered", me: undefined });
      return;
    }
    update({ auth: "registered", me });
    if (!socket) connect();
  } catch {
    update({ auth: "unreachable" });
    if (pause()) return;
    retryLater(() => void start(), 5000);
  }
}

/** Forgets everything after this browser's registration ended. */
export function becomeUnregistered(): void {
  cancelRetry();
  const ws = socket;
  socket = undefined;
  ws?.close();
  endWatch();
  endWaits();
  for (const timer of hidden.values()) clearTimeout(timer);
  hidden.clear();
  state = { auth: "unregistered", ...EMPTY };
  for (const l of listeners) l();
  // At once, also off screen: nothing of the registration that ended is to be drawn.
  tellViews();
}

/**
 * How long a connection may take to open. Something that takes it and never answers (a Gasho server that hangs, or
 * another program on its port while it restarts) would otherwise keep the page waiting for ever.
 */
const OPEN_TIMEOUT_MS = 10_000;

/** Compares gasho-hub's protocol (its /api/health) with this screen's; one that does not answer is left as it was. */
async function checkProtocol(): Promise<void> {
  try {
    const res = await fetch(hubUrl("/api/health"), { cache: "no-store", credentials: "include" });
    if (!res.ok) return;
    const mismatch = protocolMismatch(healthProtocol(JSON.parse(await res.text())));
    if (state.protocolMismatch !== mismatch) update({ protocolMismatch: mismatch });
  } catch {
    // not answered: told on the next connection
  }
}

function connect(): void {
  if (socket) return; // already connecting or connected
  // Only the latest operations: the instructions are counted from their times (sentAt). An older Gasho server sends
  // those of 48 hours still.
  const ws = new WebSocket(hubWebSocketUrl("/ws/client?operations=latest"));
  socket = ws;
  // Closing it ends as a dropped connection does: onclose tries again after the back-off.
  const opening = setTimeout(() => {
    if (ws.readyState === WebSocket.CONNECTING) ws.close();
  }, OPEN_TIMEOUT_MS);
  endWatch();
  ws.onopen = () => {
    clearTimeout(opening);
    waitForList(ws);
    backoff = 1000;
    update({ connected: true });
    // Each time: gasho-hub may have been updated (or gone back) while the page was away from it.
    void checkProtocol();
    // And the version of gasho-web that served it. The Beta features are not told any more (4rtofl/Gasho.Epic#1016): the
    // page has them all, whatever the Gasho server says of them.
    const web = pageWebVersion();
    send({ type: "features", features: ["machine.sessions"], ...(web ? { web } : {}) });
    sendPresence();
    // Before transcript.get: the Gasho server takes them in order, so what is added after the page read reaches it.
    sendWatch();
    for (const l of connectedListeners) l();
    // Reload the transcripts that are on screen; appends may have been missed while offline.
    for (const key of shown.keys()) {
      const [machine, sessionId] = key.split("\u0000");
      if (machine && sessionId && state.transcripts[key]) requestPage(machine, sessionId, undefined);
    }
    // The page of one no longer on screen was lost with the connection: it is asked for when it is shown again.
    for (const [key, t] of Object.entries(state.transcripts)) {
      if (t.loading && !shown.has(key)) setTranscript(key, { ...t, loading: false });
    }
    // Requests sent just before the connection dropped are lost; ask again.
    for (const [key, g] of Object.entries(state.graphs)) {
      const [machine, sessionId, repo] = key.split("\u0000");
      if (g.loading && machine && sessionId) send({ type: "git.graph.get", machine, sessionId, repo: repo || undefined });
    }
    for (const [key, d] of Object.entries(state.dirs)) {
      const [machine, sessionId, path] = key.split("\u0000");
      if (d.loading && machine && sessionId && path !== undefined) send({ type: "dir.get", machine, sessionId, path });
    }
    for (const [key, f] of Object.entries(state.files)) {
      const [machine, sessionId, path] = key.split("\u0000");
      if (f.loading && machine && sessionId && path) send({ type: "file.get", machine, sessionId, path });
    }
  };
  ws.onmessage = (ev) => {
    if (socket === ws) heard();
    try {
      handle(JSON.parse(String(ev.data)) as HubToClient);
    } catch (e) {
      console.error("gasho: bad message", e);
    }
  };
  ws.onclose = (ev) => {
    clearTimeout(opening);
    if (socket !== ws) return; // replaced or closed on purpose
    socket = undefined;
    endWatch();
    endWaits();
    if (ev.code === CLOSE_UNAUTHORIZED) {
      becomeUnregistered();
      return;
    }
    update({ connected: false });
    if (pause()) return;
    retryLater(connect, backoff);
    backoff = Math.min(backoff * 2, 15_000);
  };
}

/** Listeners of every message from the Gasho server (the plugins' calls listen to theirs), and of each connection and its end. */
const messageListeners = new Set<(m: HubToClient) => void>();
const connectedListeners = new Set<() => void>();
const disconnectedListeners = new Set<() => void>();

export function onHubMessage(l: (m: HubToClient) => void): () => void {
  messageListeners.add(l);
  return () => messageListeners.delete(l);
}

/** Called whenever the connection to the Gasho server is (again) open: requests sent before may have been lost. */
export function onConnected(l: () => void): () => void {
  connectedListeners.add(l);
  return () => connectedListeners.delete(l);
}

/** Called once the connection to the Gasho server is closed: what was asked on it is not answered any more. */
export function onDisconnected(l: () => void): () => void {
  disconnectedListeners.add(l);
  return () => disconnectedListeners.delete(l);
}

/** Sends a message to the Gasho server; false when it is not connected. */
export function sendToHub(m: ClientToHub): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(m));
  return true;
}

const pluginResults = new Map<string, (r: CommandResult) => void>();

/** Asks the Gasho server for the last year's tokens per day. */
export function requestTokenDays(): void {
  sendToHub({ type: "token.days.get" });
}

/** Asks the Gasho server to read the catalog of plugins again: if it is older than 10 minutes, or now (`refresh`). */
export function requestCatalog(refresh = false): void {
  sendToHub({ type: "plugin.catalog.get", ...(refresh ? { refresh: true } : {}) });
}

/**
 * Adds, updates or removes a plugin, enables or disables one, chooses where its daemon part runs, changes one of its
 * settings, or keeps a value its web part shares between browsers.
 */
export function sendPluginCommand(cmd: PluginCommand, timeoutMs = 20_000): Promise<CommandResult> {
  return new Promise((resolve) => {
    const id = requestId();
    const timer = setTimeout(() => {
      pluginResults.delete(id);
      resolve({ ok: false, error: "応答がありませんでした。" });
    }, timeoutMs);
    pluginResults.set(id, (r) => {
      clearTimeout(timer);
      resolve(r);
    });
    if (!sendToHub({ ...cmd, requestId: id })) {
      clearTimeout(timer);
      pluginResults.delete(id);
      resolve({ ok: false, error: "Gasho サーバーにつながっていません。" });
    }
  });
}

const serverResults = new Map<string, (r: CommandResult) => void>();

/** Asks the Gasho server itself (`make` gets the request's id), and waits for its server.result. */
function askServer(make: (requestId: string) => ClientToHub, timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolve) => {
    const id = requestId();
    const timer = setTimeout(() => {
      serverResults.delete(id);
      resolve({ ok: false, error: "応答がありませんでした。" });
    }, timeoutMs);
    serverResults.set(id, (r) => {
      clearTimeout(timer);
      resolve(r);
    });
    if (!sendToHub(make(id))) {
      clearTimeout(timer);
      serverResults.delete(id);
      resolve({ ok: false, error: "Gasho サーバーにつながっていません。" });
    }
  });
}

/** Updates the Gasho server to `version`, or takes it back to it (hub.update); the result says whether it has begun. */
export function updateServer(version: string, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "hub.update", requestId: id, version }), timeoutMs);
}

/** Changes what a Senju lets sessions do without asking (senju.policy.set), for every browser and gasho-daemon. */
export function setSenjuPolicy(device: string, policy: SenjuPolicy, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((requestId) => ({ type: "senju.policy.set", requestId, device, policy }), timeoutMs);
}

/** Changes the agent a new session starts with, for every browser. */
export function setDefaultAgent(agent: AgentKind, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "defaultAgent.set", requestId: id, agent }), timeoutMs);
}

/** Changes the model a new session of Claude Code starts with, for every browser ("default": Claude Code's own default). */
export function setDefaultModel(model: SessionModel, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "defaultModel.set", requestId: id, ...(model !== "default" ? { model } : {}) }), timeoutMs);
}

/** Changes the kinds of notification the home shows, for every browser. */
export function setHomeNotificationKinds(kinds: NotificationKind[], timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "homeNotificationKinds.set", requestId: id, kinds }), timeoutMs);
}

/** Changes the effort level a new session of Claude Code starts with, for every browser (undefined: Claude Code's own default). */
export function setDefaultEffort(effort: EffortLevel | undefined, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "defaultEffort.set", requestId: id, ...(effort ? { effort } : {}) }), timeoutMs);
}

/**
 * Changes the model or the effort level a new session of an agent that lists its models (Codex) starts with, for every
 * browser (undefined: the agent's own default).
 */
export function setAgentDefault(agent: AgentKind, field: "model" | "effort", value: string | undefined, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "agentDefault.set", requestId: id, agent, field, ...(value !== undefined ? { value } : {}) }), timeoutMs);
}

/** Names a worktree for every browser, or takes its name away (`name` empty): it shows its branch again. */
export function setWorktreeName(machine: string, path: string, name: string, timeoutMs = 20_000): Promise<CommandResult> {
  const given = name.trim();
  return askServer((id) => ({ type: "worktree.name", requestId: id, machine, path, ...(given ? { name: given } : {}) }), timeoutMs);
}

/**
 * Changes the order of the sidebar's items and the plugins' items in 「その他のツール」, for every browser (both empty:
 * the default). lib/sidebar-items.ts makes them.
 */
export function setSidebarItems(order: string[], hidden: string[], timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "sidebarItems.set", requestId: id, order, hidden }), timeoutMs);
}

/** Adds a heading of 「手で決めた状態」 at the end, for every browser; the result's headingId is the new heading's. */
export function addHeading(title: string, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "heading.add", requestId: id, title }), timeoutMs);
}

/** Renames a heading of 「手で決めた状態」; its id stays. */
export function renameHeading(heading: string, title: string, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "heading.rename", requestId: id, id: heading, title }), timeoutMs);
}

/** Moves a heading of 「手で決めた状態」 one up (-1) or down (1). */
export function moveHeading(heading: string, delta: -1 | 1, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "heading.move", requestId: id, id: heading, delta }), timeoutMs);
}

/** Removes a heading of 「手で決めた状態」: the worktrees put under it show in 「その他」. */
export function removeHeading(heading: string, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "heading.remove", requestId: id, id: heading }), timeoutMs);
}

/** Puts a worktree under a heading of 「手で決めた状態」, or under none (no `heading`), for every browser. */
export function placeWorktree(machine: string, path: string, heading: string | undefined, timeoutMs = 20_000): Promise<CommandResult> {
  return askServer((id) => ({ type: "worktree.place", requestId: id, machine, path, ...(heading !== undefined ? { heading } : {}) }), timeoutMs);
}

/** This page's build (vite.config.ts). */
export const OWN_BUILD = typeof __GASHO_WEB_BUILD__ === "string" ? __GASHO_WEB_BUILD__ : "dev";

/** How the band names a version of gasho-web, among the builds (outdated). */
const WEB_BUILD = "gasho-web ";
/** The last reload this tab made by itself for a build (lib/server-update.ts). */
const RELOAD_KEY = "gasho.autoReload";

/** Something not sent or not saved is being written: a reload would lose it. */
function busyWriting(): boolean {
  if (hasDrafts() || hasUnsavedFiles()) return true;
  // A dialog open (a name being typed, an update being confirmed), or a field being typed in.
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const a = document.activeElement;
  return (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) && a.value.trim() !== "";
}

/** Takes in what the Gasho server says about itself; a page of another build reloads, or offers to (outdated). */
function takeServer(server: ServerInfo | undefined): void {
  if (!server || !outOfDate(server, OWN_BUILD) || !server.web) {
    // A band for a new gasho-web (takeWebVersion) stays: the Gasho server does not serve the screen then.
    update({ server, outdated: state.outdated?.startsWith(WEB_BUILD) ? state.outdated : undefined });
    return;
  }
  update({ server });
  reloadForBuild(server.web);
}

/**
 * Reloads this out-of-date page for `build` (another build of the screen is served now), or, when that would lose
 * something being written or it reloaded for it a moment ago, shows the band (outdated) instead.
 */
function reloadForBuild(build: string): void {
  let last: AutoReload | undefined;
  try {
    last = JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? "null") ?? undefined;
  } catch {
    last = undefined;
  }
  if (onOutOfDate({ build, busy: busyWriting(), last, now: Date.now() }) === "band") {
    update({ outdated: build });
    return;
  }
  try {
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify({ build, at: Date.now() } satisfies AutoReload));
  } catch {
    // reloads anyway: the band shows if it is still out of date
  }
  location.reload();
}

/**
 * Takes in the version gasho-web runs now (GET /web/update): a page served by another version (it was updated, or went
 * back) reloads, or offers to, as for a new build from the Gasho server.
 */
export function takeWebVersion(version: string): void {
  const own = pageWebVersion();
  if (!own || own === version || state.outdated === `${WEB_BUILD}${version}`) return;
  reloadForBuild(`${WEB_BUILD}${version}`);
}

/** Reloads this page to the build the Gasho server serves (the band's button). */
export function reloadToNewBuild(): void {
  location.reload();
}

function send(m: ClientToHub): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m));
}

/** A command's result. `unknown`: the connection closed before it came, so the command may have run. */
export type SentResult = CommandResult & { unknown?: true };

const pendingCommands = new Map<string, (r: SentResult) => void>();

/** Why nothing is known of what was sent on a connection that closed before its answer came. */
export const LOST = "Gasho サーバーとの接続が切れたので、結果が分かりません。";

/**
 * Ends the waits for results once the connection is closed: the Gasho server answers on the connection a command came
 * on, and forgets it with that connection.
 */
function endWaits(): void {
  const lost: SentResult = { ok: false, error: LOST, unknown: true };
  for (const waits of [pendingCommands, pluginResults, serverResults]) {
    const done = [...waits.values()];
    waits.clear();
    for (const d of done) d(lost);
  }
  for (const l of [...disconnectedListeners]) l();
}

/** crypto.randomUUID() is unavailable over plain HTTP on the LAN (it needs a secure context). */
function requestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The commands whose answer opens the page of the session they start. */
const STARTS = new Set<SessionCommand["type"]>(["session.launch", "session.fork", "session.resume"]);

/** Sends a command to a working server through the Gasho server and waits for its result. */
export function sendCommand(machine: string, cmd: SessionCommand, timeoutMs = 60_000): Promise<SentResult> {
  return new Promise((resolve) => {
    if (socket?.readyState !== WebSocket.OPEN) {
      resolve({ ok: false, error: "Gasho サーバーにつながっていません。" });
      return;
    }
    const id = requestId();
    const timer = setTimeout(() => {
      pendingCommands.delete(id);
      resolve({ ok: false, error: "応答がありませんでした。" });
    }, timeoutMs);
    pendingCommands.set(id, (r) => {
      clearTimeout(timer);
      const sessionId = r.ok && STARTS.has(cmd.type) ? r.sessionId : undefined;
      if (sessionId && !state.machines.find((x) => x.id === machine)?.sessions.some((s) => s.sessionId === sessionId)) {
        rememberStarting(machine, sessionId);
      }
      resolve(r);
    });
    send({ ...cmd, requestId: id, machine });
  });
}

/**
 * After /clear a session goes on under a new id (see movedSession): what its chat box holds, the messages sent from it
 * that are not typed yet, the files being written in its panel, and what is typed in its plugins' views go with it, also
 * for a session not on screen, before a page goes to the new id.
 */
function moveDrafts(machines: MachineInfo[]): void {
  for (const m of machines) {
    const moved = new Map<string, string>();
    for (const id of new Set(m.sessions.flatMap((s) => s.previousSessionIds ?? []))) {
      const to = movedSession(m, id);
      if (!to) continue;
      moved.set(id, to.sessionId);
      moveDraft(transcriptKey(m.id, id), transcriptKey(m.id, to.sessionId));
      movePending(transcriptKey(m.id, id), transcriptKey(m.id, to.sessionId));
      moveFileDrafts(fileKey(m.id, id, ""), fileKey(m.id, to.sessionId, ""));
    }
    movePluginDrafts(m.id, moved);
  }
}

/**
 * Forgets the answers being written to requests that their session does not wait on any more, or that only the terminal
 * can answer now, also for a session not on screen: called once the lists are in. A session leaves the list of its
 * working server for a moment while gasho-daemon, started again, reads its conversation: its answers are kept until it is
 * back, unless the working server itself was removed.
 */
function dropGoneAnswers(): void {
  keepAnswers((key) => {
    const m = state.machines.find((m) => key.startsWith(transcriptKey(m.id, "")));
    if (!m) return [];
    const s = m.sessions.find((s) => transcriptKey(m.id, s.sessionId) === key);
    return s && (s.permissionRequests ?? []).filter((r) => !r.unanswerable);
  });
}

/** The working servers asked for again (machine.get) after a machine.sessions was missed, until they come. */
const askedAgain = new Set<string>();

function askAgain(machine: string): void {
  if (askedAgain.has(machine)) return;
  askedAgain.add(machine);
  send({ type: "machine.get", machine });
}

/** The machine with what machine.sessions says changed; the sessions that did not change stay the same objects. */
function withSessions(machine: MachineInfo, m: Extract<HubToClient, { type: "machine.sessions" }>): MachineInfo | undefined {
  const known = new Map(machine.sessions.map((s) => [s.sessionId, s]));
  for (const s of m.sessions) known.set(s.sessionId, s);
  const sessions: SessionInfo[] = [];
  for (const id of m.ids) {
    const s = known.get(id);
    if (!s) return undefined;
    sessions.push(s);
  }
  return readableWorktrees({ ...machine, sessions, sessionsSeq: m.seq });
}

function handle(m: HubToClient): void {
  for (const l of messageListeners) l(m);
  switch (m.type) {
    case "plugins":
      update({ plugins: m.plugins });
      break;
    case "server":
      takeServer(m.server);
      break;
    case "server.result":
      serverResults.get(m.requestId)?.(m.result);
      serverResults.delete(m.requestId);
      break;
    case "plugin.result":
      pluginResults.get(m.requestId)?.(m.result);
      pluginResults.delete(m.requestId);
      break;
    case "plugin.catalog":
      update({ catalog: m.catalog });
      break;
    case "pong":
      break;
    case "push":
      update({ push: m.push });
      break;
    case "snapshot": {
      listCame();
      heartbeat = m.heartbeat === true;
      askedAgain.clear();
      const machines = m.machines.map(readableWorktrees);
      moveDrafts(machines);
      for (const x of machines) forgetStarting(x);
      update({
        push: m.push,
        machines,
        memory: m.memory ?? {},
        usage: m.usage ?? {},
        accountUsage: {},
        notifications: m.notifications,
        events: m.events.slice(-MAX_EVENTS),
        operations: (m.operations ?? m.events.filter(isOperation)).slice(-MAX_OPERATIONS),
        sent: m.sentAt?.slice(-MAX_OPERATIONS),
        plugins: m.plugins ?? [],
        catalog: m.catalog,
        latest: m.latest,
        senju: m.senju,
        synced: true,
      });
      dropGoneAnswers();
      // After the lists: a page that reloads itself does so once it knows what it is in.
      takeServer(m.server);
      break;
    }
    case "senju":
      update({ senju: m.devices });
      break;
    case "latest":
      update({ latest: m.latest });
      break;
    case "machine": {
      askedAgain.delete(m.machine.id);
      const machine = readableWorktrees(m.machine);
      const machines = state.machines.filter((x) => x.id !== machine.id);
      machines.push(machine);
      machines.sort((a, b) => a.name.localeCompare(b.name));
      moveDrafts([machine]);
      forgetStarting(machine);
      update({ machines });
      dropGoneAnswers();
      break;
    }
    case "machine.sessions": {
      const i = state.machines.findIndex((x) => x.id === m.machine);
      const before = state.machines[i];
      // Already in it: a machine asked for again came first.
      if (before?.sessionsSeq !== undefined && m.seq <= before.sessionsSeq) break;
      const after = before?.sessionsSeq === m.seq - 1 ? withSessions(before, m) : undefined;
      if (!after) {
        askAgain(m.machine);
        break;
      }
      const machines = state.machines.slice();
      machines[i] = after;
      moveDrafts([after]);
      forgetStarting(after);
      update({ machines });
      dropGoneAnswers();
      break;
    }
    case "machine.memory": {
      const { [m.machine]: _old, ...memory } = state.memory;
      update({ memory: m.memory ? { ...memory, [m.machine]: m.memory } : memory });
      break;
    }
    case "machine.usage": {
      if (m.agent !== undefined || m.account !== undefined) {
        const key = usageKey(m.machine, m.agent ?? "claude", m.account);
        const { [key]: _old, ...accountUsage } = state.accountUsage;
        update({ accountUsage: m.usage ? { ...accountUsage, [key]: m.usage } : accountUsage });
        break;
      }
      const { [m.machine]: _old, ...usage } = state.usage;
      update({ usage: m.usage ? { ...usage, [m.machine]: m.usage } : usage });
      break;
    }
    case "token.days":
      update({ tokenDays: m.days, tokenDaysReported: m.reported });
      break;
    case "token.days.update":
      // Before the home screen has asked, there is nothing to add them to: it gets them with the rest.
      if (state.tokenDays) {
        update({ tokenDays: { ...state.tokenDays, [m.machine]: mergeTokenDays(state.tokenDays[m.machine] ?? [], m.days) }, tokenDaysReported: true });
      }
      break;
    case "machine.removed": {
      const { [m.id]: _gone, ...memory } = state.memory;
      const { [m.id]: _usage, ...usage } = state.usage;
      const accountUsage = Object.fromEntries(Object.entries(state.accountUsage).filter(([k]) => !k.startsWith(`${m.id}\u0000`)));
      const { [m.id]: _days, ...tokenDays } = state.tokenDays ?? {};
      const prefix = transcriptKey(m.id, "");
      const transcripts = Object.fromEntries(Object.entries(state.transcripts).filter(([k]) => !k.startsWith(prefix)));
      const graphs = Object.fromEntries(Object.entries(state.graphs).filter(([k]) => !k.startsWith(prefix)));
      const dirs = Object.fromEntries(Object.entries(state.dirs).filter(([k]) => !k.startsWith(prefix)));
      const files = Object.fromEntries(Object.entries(state.files).filter(([k]) => !k.startsWith(prefix)));
      update({
        machines: state.machines.filter((x) => x.id !== m.id),
        memory,
        usage,
        accountUsage,
        ...(state.tokenDays ? { tokenDays } : {}),
        transcripts,
        graphs,
        dirs,
        files,
      });
      dropGoneAnswers();
      break;
    }
    case "transcript.page": {
      const key = transcriptKey(m.machine, m.sessionId);
      const cur = state.transcripts[key];
      const kept = { ...((m.turns ?? cur?.turns) ? { turns: m.turns ?? cur?.turns } : {}), ...(cur?.askedTurns ? { askedTurns: true } : {}) };
      if (m.error) {
        setTranscript(key, { entries: cur?.entries ?? [], start: cur?.start ?? 0, total: cur?.total ?? 0, loading: false, error: m.error, ...kept });
        break;
      }
      setTranscript(key, { ...takePage(cur, { ...m, entries: readableEntries(m.entries) }), ...kept });
      break;
    }
    case "transcript.turn": {
      const key = transcriptKey(m.machine, m.sessionId);
      const cur = state.transcripts[key];
      // Turns come with the first page read with them: one told before belongs to it.
      if (!cur?.turns) break;
      setTranscript(key, { ...cur, turns: withTurn(cur.turns, m.turn) });
      break;
    }
    case "transcript.append": {
      const key = transcriptKey(m.machine, m.sessionId);
      const cur = state.transcripts[key];
      if (!cur) break;
      const add = readableEntries(m.entries).filter((e) => !cur.entries.some((c) => sameEntry(c, e)));
      if (add.length === 0) break;
      setTranscript(key, { ...cur, entries: [...cur.entries, ...add], total: cur.total + add.length });
      break;
    }
    case "notification":
      update({ notifications: [m.notification, ...state.notifications].slice(0, MAX_NOTIFICATIONS) });
      break;
    case "notification.read": {
      const ids = new Set(m.ids);
      update({ notifications: state.notifications.map((n) => (ids.has(n.id) ? { ...n, read: true } : n)) });
      break;
    }
    case "event":
      update({
        events: [...state.events, m.event].slice(-MAX_EVENTS),
        ...(isOperation(m.event) ? { operations: [...state.operations, m.event].slice(-MAX_OPERATIONS) } : {}),
        ...(m.event.event === "Gasho:session.input" && state.sent ? { sent: [...state.sent, m.event.at].slice(-MAX_OPERATIONS) } : {}),
      });
      break;
    case "command.result":
      pendingCommands.get(m.requestId)?.(m.result);
      pendingCommands.delete(m.requestId);
      break;
    case "git.graph": {
      const key = graphKey(m.machine, m.sessionId, m.repo);
      const cur = state.graphs[key];
      // On an error, keep showing the graph read before, with the error.
      setGraph(key, m.graph ? { loading: false, graph: m.graph, at: Date.now() } : { ...cur, loading: false, error: m.error ?? "読み込めませんでした。" });
      break;
    }
    case "dir": {
      const key = fileKey(m.machine, m.sessionId, m.path);
      const cur = state.dirs[key];
      // On an error, keep showing what was read before, with the error.
      setDir(key, m.dir ? { loading: false, dir: m.dir, at: Date.now() } : { ...cur, loading: false, error: m.error ?? "読み込めませんでした。" });
      break;
    }
    case "file": {
      const key = fileKey(m.machine, m.sessionId, m.path);
      const cur = state.files[key];
      setFile(key, m.file ? { loading: false, file: m.file, at: Date.now() } : { ...cur, loading: false, error: m.error ?? "読み込めませんでした。" });
      break;
    }
  }
}

/** Reads the branch graph of the session's repository (or of `repo` inside its folder) again. */
export function loadGraph(machine: string, sessionId: string, repo?: string): void {
  const key = graphKey(machine, sessionId, repo);
  const cur = state.graphs[key];
  if (cur?.loading) return;
  if (socket?.readyState !== WebSocket.OPEN) {
    setGraph(key, { ...cur, loading: false, error: "Gasho サーバーにつながっていません。" });
    return;
  }
  setGraph(key, { ...cur, loading: true, error: undefined });
  send({ type: "git.graph.get", machine, sessionId, repo });
}

/** Reads a folder inside the session's folder again ("" for the folder itself). */
export function loadDir(machine: string, sessionId: string, path: string): void {
  const key = fileKey(machine, sessionId, path);
  const cur = state.dirs[key];
  if (cur?.loading) return;
  if (socket?.readyState !== WebSocket.OPEN) {
    setDir(key, { ...cur, loading: false, error: "Gasho サーバーにつながっていません。" });
    return;
  }
  setDir(key, { ...cur, loading: true, error: undefined });
  send({ type: "dir.get", machine, sessionId, path });
}

/** Reads a file inside the session's folder again. */
export function loadFile(machine: string, sessionId: string, path: string): void {
  const key = fileKey(machine, sessionId, path);
  const cur = state.files[key];
  if (cur?.loading) return;
  if (socket?.readyState !== WebSocket.OPEN) {
    setFile(key, { ...cur, loading: false, error: "Gasho サーバーにつながっていません。" });
    return;
  }
  setFile(key, { ...cur, loading: true, error: undefined });
  send({ type: "file.get", machine, sessionId, path });
}

/**
 * Writes a text file inside the session's folder (see the file.write command), or makes it with `create`. Once
 * written, the file is known as it was written, so that it can be saved again over this version.
 */
export async function saveFile(
  machine: string,
  sessionId: string,
  path: string,
  content: string,
  opts: { baseHash?: string; create?: boolean } = {},
): Promise<CommandResult> {
  // A little longer than the Gasho server waits for the working server.
  const r = await sendCommand(machine, { type: "file.write", sessionId, path, content, ...opts }, 20_000);
  if (r.ok && r.written) {
    const key = fileKey(machine, sessionId, path);
    const was = state.files[key]?.file;
    // Written just now, so it can be written.
    const file: FileContent = { ...was, path, ...r.written, text: content, writable: true };
    delete file.binary;
    delete file.tooLarge;
    delete file.image;
    setFile(key, { loading: false, file, at: Date.now() });
  }
  return r;
}

function requestPage(machine: string, sessionId: string, before: number | undefined, limit = PAGE_SIZE): void {
  const key = transcriptKey(machine, sessionId);
  const cur = state.transcripts[key];
  // The pages list all the turns: the latest page brings them (older pages have them already).
  const turns = before === undefined;
  setTranscript(key, {
    entries: cur?.entries ?? [],
    start: cur?.start ?? 0,
    total: cur?.total ?? 0,
    loading: true,
    ...(cur?.turns ? { turns: cur.turns } : {}),
    ...(turns || cur?.askedTurns ? { askedTurns: true } : {}),
  });
  send({ type: "transcript.get", machine, sessionId, before, limit, ...(turns ? { turns } : {}) });
}

/**
 * How long a conversation no longer shown is kept, in case it is opened again (the older pages read stay above the
 * latest one, read again). The Gasho server no longer sends what is added to it meanwhile.
 */
export const KEEP_HIDDEN_MS = 60_000;
/** The conversations shown now (transcriptKey): how many parts of the page show each. */
const shown = new Map<string, number>();
/** The conversations no longer shown, forgotten when their time comes. */
const hidden = new Map<string, ReturnType<typeof setTimeout>>();

/** Tells the Gasho server which conversations the page shows: it sends what is added to those only. */
function sendWatch(): void {
  const sessions = [...shown.keys()].map((key) => {
    const [machine = "", sessionId = ""] = key.split("\u0000");
    return { machine, sessionId };
  });
  send({ type: "transcript.watch", sessions });
}

/**
 * Shows a conversation on the page until the function returned is called: the Gasho server sends what is added to it
 * meanwhile. Call it before loading the conversation. One no longer shown is forgotten after KEEP_HIDDEN_MS.
 */
export function showTranscript(machine: string, sessionId: string): () => void {
  const key = transcriptKey(machine, sessionId);
  clearTimeout(hidden.get(key));
  hidden.delete(key);
  const parts = shown.get(key) ?? 0;
  shown.set(key, parts + 1);
  if (parts === 0) sendWatch();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const left = (shown.get(key) ?? 1) - 1;
    if (left > 0) {
      shown.set(key, left);
      return;
    }
    shown.delete(key);
    sendWatch();
    hidden.set(
      key,
      setTimeout(() => {
        hidden.delete(key);
        const { [key]: _gone, ...transcripts } = state.transcripts;
        if (_gone) update({ transcripts });
      }, KEEP_HIDDEN_MS),
    );
  };
}

/** Loads the latest page, or the page before what is loaded when `older` is true. */
/**
 * `older`: reads the page before what is loaded. `from`: with it, reads back to this entry at once (as far as the Gasho
 * server reads at a time): a page of the conversation far back.
 */
export function loadTranscript(machine: string, sessionId: string, older = false, from?: number): void {
  const cur = state.transcripts[transcriptKey(machine, sessionId)];
  if (cur?.loading) return;
  if (older) {
    if (!cur || cur.start === 0) return;
    requestPage(machine, sessionId, cur.start, from === undefined ? PAGE_SIZE : Math.min(MAX_PAGE_SIZE, Math.max(PAGE_SIZE, cur.start - from)));
  } else {
    requestPage(machine, sessionId, undefined);
  }
}

/** Has the Gasho server look up the latest published versions now. */
export function checkLatest(): void {
  send({ type: "latest.check" });
}

export function markRead(ids: string[]): void {
  if (ids.length > 0) send({ type: "notification.read", ids });
}

/**
 * While a session is open and the page can be seen, its notifications are read, those that come meanwhile too (on
 * every browser: the Gasho server keeps it). Those that came while the page was hidden are read once it is seen again,
 * and those that could not be sent while disconnected once the Gasho server's snapshot brings them back.
 */
export function useReadWhileOpen(machine: string | undefined, sessionId: string | undefined): void {
  const { notifications, machines } = useAppSelector((s) => ({ notifications: s.notifications, machines: s.machines }));
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible || !machine || !sessionId) return;
    markRead(unreadOfSession(notifications, machines, machine, sessionId).map((n) => n.id));
  }, [visible, machine, sessionId, notifications, machines]);
}

/** The state now, outside React (the plugins' loader follows it). */
export function getAppState(): State {
  return state;
}

/** Calls `l` on every change of the state, at once, also while the page is not on screen (unlike React's hooks). */
export function subscribeAppState(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** React's hooks: told at most once a second while the page is not on screen (HIDDEN_VIEW_INTERVAL_MS). */
function subscribe(l: () => void): () => void {
  viewListeners.add(l);
  return () => viewListeners.delete(l);
}

/**
 * The whole state: the component is drawn again on every message from the Gasho server (see useAppSelector), and at
 * most once a second while the page is not on screen.
 */
export function useAppState(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/** Whether two values are the same, or objects (arrays) whose fields (items) are each the same. */
function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/**
 * What `select` takes from the state: the component is drawn again only when that changes (`equal`: by default, when
 * one of its fields is another), not on the messages that change the rest (the memory of the working servers, the
 * hooks' events, the conversations of other sessions), and at most once a second while the page is not on screen.
 */
export function useAppSelector<T>(select: (s: State) => T, equal: (a: T, b: T) => boolean = shallowEqual): T {
  // What was taken last: an object made anew by `select` but equal to it is not another value (useSyncExternalStore
  // draws again whenever the value it gets is another).
  const taken = useRef<{ value: T }>(undefined);
  return useSyncExternalStore(subscribe, () => {
    const value = select(state);
    if (taken.current && equal(taken.current.value, value)) return taken.current.value;
    taken.current = { value };
    return value;
  });
}
