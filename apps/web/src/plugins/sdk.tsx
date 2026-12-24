// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What Gasho's screen provides to plugins as "@gasho/plugin-sdk" (GashoSdk of packages/plugin-sdk), and the modules it
// shares with them (installShared). A plugin's build turns its imports of these into reads of globalThis.__gasho, so
// that the plugin draws with Gasho's own React, state and parts. The hooks find which plugin calls them through the
// scope Gasho draws each plugin part in (PluginScope in parts.tsx).
import * as React from "react";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import { Popover as RadixPopover } from "radix-ui";
import type {
  CallResult,
  DaemonReadiness,
  GashoSdk,
  LaunchResult,
  Navigation,
  Params,
  PluginDefinition,
  PopoverProps,
  RequestOptions,
  RemoveWorktreeResult,
  RequestTarget,
  ResumeSessionResult,
  SessionActivity,
  SessionContext,
} from "@gasho/plugin-sdk";
import { PLUGIN_API, SDK_EXPORTS } from "@gasho/plugin-sdk/exports";
import type { MachineInfo, PluginInfo, PluginSettingSpec, SessionInfo, SessionProfile } from "@gasho/protocol";
import { GitHubMarkdown } from "@/components/markdown";
import { removeSession } from "@/components/session-menu";
import { removeWorktree } from "@/components/worktree-menu";
import { removeWorktreeProblem } from "@/lib/worktree-remove";
import { PANEL_BUTTON, panelRepo, RepoTabs, SidePanel } from "@/components/side-panel";
import { TILE, TILE_SHADOW } from "@/components/ui/stat-card";
import { sessionActivity } from "@/lib/activity";
import { relativeTime } from "@/lib/format";
import { showNotice } from "@/lib/notice";
import { backTo, go, hrefOf, noteOpenedFrom, useRoute, type Route } from "@/lib/route";
import { resumeSession, useSessionLauncher } from "@/lib/session-launch";
import { getAppState, sendCommand, sendPluginCommand, transcriptKey, useAppSelector } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useEventFor } from "./events";
import { callPlugin, useRequestFor } from "./requests";
import { MessageInput, sendFromPlugin, Transcript } from "./conversation";
import { Terminal, useTerminalEnd } from "./terminal";

/** The plugin a part belongs to (set by PluginScope). */
export const PluginScopeContext = createContext<string | undefined>(undefined);
/** The session of a header item or a panel. */
export const SessionScopeContext = createContext<SessionContext | undefined>(undefined);
/** The panel being drawn: beside the session or in its place, and how it closes. */
export const PanelScopeContext = createContext<{ docked: boolean; onClose: () => void; backLabel?: string } | undefined>(undefined);

/** The plugin of the part being drawn, as the Gasho server last described it. */
export function usePluginInfo(): PluginInfo {
  const id = useContext(PluginScopeContext);
  const info = useAppSelector((s) => (id ? s.plugins.find((p) => p.id === id) : undefined));
  if (!id || !info) throw new Error("@gasho/plugin-sdk のフックは、プラグインの部品の中で使ってください。");
  return info;
}

/** Whether a plugin's daemon part runs (or is starting) on a working server, and why not. */
export function readiness(info: PluginInfo, machine: string): DaemonReadiness {
  if (!info.manifest.daemon) return { ready: false, reason: "このプラグインには、working server で動く部分がありません。" };
  const d = info.daemon?.[machine];
  switch (d?.state) {
    case "running":
    case "stopped":
      return { ready: true };
    case "offline":
      return { ready: false, reason: "working server がオフラインです。" };
    case "old":
      return { ready: false, reason: "この working server の gasho-daemon は古いため、プラグインを使えません。" };
    case "off":
      return { ready: false, reason: "この working server では動かしていません。" };
    case "failed":
      return { ready: false, reason: d.error ?? "動かせませんでした。" };
    default:
      return { ready: false, reason: "この working server のことが分かりません。" };
  }
}

/**
 * Why a session of this kind (a chat) cannot be started on a working server, for people; undefined when it can. Checked
 * before sending, so that a Gasho server that does not know `profile` (and would start an ordinary session, with files
 * and a shell) is never asked to: a working server says the kinds it starts (MachineInfo.profiles).
 */
export function profileProblem(machine: MachineInfo | undefined, profile: SessionProfile): string | undefined {
  if (!machine) return "この working server のことが分かりません。";
  if (machine.profiles?.includes(profile)) return undefined;
  if (!machine.connected) return "working server がオフラインです。";
  return "この working server の gasho-daemon は古いため、チャットを起動できません。gasho-daemon を更新してください。";
}

// ---- settings and state Gasho keeps for plugins ----

const LOCAL_PREFIX = "gasho.plugin.";
const local = new Map<string, unknown>();
const localListeners = new Set<() => void>();

function readLocal(key: string): unknown {
  if (local.has(key)) return local.get(key);
  let v: unknown;
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + key);
    v = raw === null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    v = undefined;
  }
  local.set(key, v);
  return v;
}

function writeLocal(key: string, value: unknown): void {
  local.set(key, value);
  try {
    localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
  } catch {
    // kept for this page view only
  }
  for (const l of localListeners) l();
}

/** Calls `l` when a setting of a plugin with scope "browser" changed. */
export function onBrowserSettings(l: () => void): () => void {
  localListeners.add(l);
  return () => void localListeners.delete(l);
}

/** Whether a value fits a setting (as the Gasho server checks the ones it keeps). */
export function fits(spec: PluginSettingSpec, v: unknown): boolean {
  switch (spec.type) {
    case "boolean":
      return typeof v === "boolean";
    case "number":
      return typeof v === "number" && Number.isFinite(v) && (spec.min === undefined || v >= spec.min) && (spec.max === undefined || v <= spec.max);
    case "string":
      return typeof v === "string" && v.length <= (spec.maxLength ?? 10_000);
    case "select":
      return spec.options.some((o) => o.value === v);
  }
}

/**
 * The values of a plugin's settings with scope "browser", this browser's own (defaults included): the settings of scope
 * "app" that a view of plugin API 2 gets (WIT app-info.settings).
 */
export function browserSettings(info: PluginInfo): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(info.manifest.settings ?? {})) {
    if (spec.scope !== "browser") continue;
    const saved = readLocal(`${info.id}.${key}`);
    out[key] = fits(spec, saved) ? saved : spec.default;
  }
  return out;
}

/** A setting of the plugin being drawn (gasho-plugin.json `settings`), and a function that changes it. */
export function useSetting<T>(key: string): [T, (value: T) => Promise<void>] {
  const info = usePluginInfo();
  return useSettingOf<T>(key, info.manifest.settings?.[key]);
}

/**
 * The setting `key` as `spec` says (one of gasho-plugin.json `settings`, or of `wasm.settings`, whose scope "hub" the
 * Gasho server keeps as "server").
 */
export function useSettingOf<T>(key: string, spec: PluginSettingSpec | undefined): [T, (value: T) => Promise<void>] {
  const info = usePluginInfo();
  const storageKey = `${info.id}.${key}`;
  const saved = useSyncExternalStore(
    (l) => {
      localListeners.add(l);
      return () => localListeners.delete(l);
    },
    () => readLocal(storageKey),
  );
  if (!spec) throw new Error(`${info.manifest.name} の gasho-plugin.json の settings に ${key} がありません。`);
  const value = spec.scope === "browser" ? (fits(spec, saved) ? saved : spec.default) : (info.values[key] ?? spec.default);
  const change = async (v: T) => {
    if (spec.scope === "browser") {
      if (!fits(spec, v)) throw new Error("この値は使えません。");
      writeLocal(storageKey, v);
      return;
    }
    const r = await sendPluginCommand({ type: "plugin.setting", plugin: info.id, key, value: v });
    if (!r.ok) throw new Error(r.error ?? "設定を変えられませんでした。");
  };
  return [value as T, change];
}

const states = new Map<string, unknown>();
const stateListeners = new Set<() => void>();

function usePluginState<T>(key: string, initial: T): [T, (value: T | ((prev: T) => T)) => void] {
  const id = useContext(PluginScopeContext) ?? "";
  const k = `${id}\0${key}`;
  const value = useSyncExternalStore(
    (l) => {
      stateListeners.add(l);
      return () => stateListeners.delete(l);
    },
    () => (states.has(k) ? states.get(k) : initial),
  ) as T;
  const set = (v: T | ((prev: T) => T)) => {
    const prev = (states.has(k) ? states.get(k) : initial) as T;
    states.set(k, typeof v === "function" ? (v as (p: T) => T)(prev) : v);
    for (const l of stateListeners) l();
  };
  return [value, set];
}

/**
 * Values written here that the Gasho server has not answered yet, by "<plugin>\0<key>": they show at once, and the
 * next write that builds on the one before (a function of it) builds on them.
 */
const unanswered = new Map<string, { value: unknown }>();
const unansweredListeners = new Set<() => void>();

function setUnanswered(k: string, entry: { value: unknown } | undefined): void {
  if (entry) unanswered.set(k, entry);
  else unanswered.delete(k);
  for (const l of unansweredListeners) l();
}

/** The value of `key` as this browser knows it now: written and not answered yet, else the Gasho server's. */
function sharedNow(plugin: string, key: string, initial: unknown): unknown {
  const own = unanswered.get(`${plugin}\0${key}`);
  if (own) return own.value;
  const shared = getAppState().plugins.find((p) => p.id === plugin)?.shared ?? {};
  return Object.hasOwn(shared, key) ? shared[key] : initial;
}

/** A JSON value the Gasho server keeps for the plugin being drawn, the same in every browser (plugin API 1.9). */
function useSharedState<T>(key: string, initial: T): [T, (value: T | ((prev: T) => T)) => Promise<void>] {
  const info = usePluginInfo();
  const k = `${info.id}\0${key}`;
  const own = useSyncExternalStore(
    (l) => {
      unansweredListeners.add(l);
      return () => unansweredListeners.delete(l);
    },
    () => unanswered.get(k),
  );
  const value = (own ? own.value : Object.hasOwn(info.shared, key) ? info.shared[key] : initial) as T;
  const set = async (v: T | ((prev: T) => T)) => {
    const next = typeof v === "function" ? (v as (p: T) => T)(sharedNow(info.id, key, initial) as T) : v;
    const entry = { value: next };
    setUnanswered(k, entry);
    try {
      const r = await sendPluginCommand({ type: "plugin.shared", plugin: info.id, key, value: next });
      if (!r.ok) throw new Error(r.error ?? "値を保存できませんでした。");
    } finally {
      // The Gasho server sent the value to every browser before it answered (or it refused it): its own is in place.
      if (unanswered.get(k) === entry) setUnanswered(k, undefined);
    }
  };
  return [value, set];
}

// ---- moving between pages and panels ----

function useNavigation(): Navigation {
  const plugin = useContext(PluginScopeContext) ?? "";
  const route = useRoute();
  const session = useContext(SessionScopeContext);
  const here =
    route.name === "session"
      ? { machine: route.machine, sessionId: route.sessionId }
      : session
        ? { machine: session.machine.id, sessionId: session.session.sessionId }
        : undefined;
  // On a page of this plugin (P19), a panel without `at` is one of the page.
  const page = route.name === "plugin" && route.plugin === plugin && !session ? route : undefined;
  const panelRoute = (id: string, params?: Params, at?: { machine: string; sessionId: string }): Route => {
    if (page && !at) return { name: "plugin", plugin, page: page.page, params: page.params, panel: { id, params: params ?? {} } };
    const w = at ?? here;
    if (!w) throw new Error("どのセッションのパネルかが分かりません（openPanel に at を渡してください）。");
    return { name: "session", machine: w.machine, sessionId: w.sessionId, panel: { kind: "plugin", plugin, id, params: params ?? {} } };
  };
  const pageRoute = (id: string, params?: Params): Route => ({ name: "plugin", plugin, page: id, params: params ?? {} });
  // The worktree on screen, or the worktree of the session on screen (see worktreeId).
  const worktreeRoute = (id: string, params?: Params, at?: { machine: string; path: string }): Route => {
    const s = here && getAppState().machines.find((m) => m.id === here.machine)?.sessions.find((x) => x.sessionId === here.sessionId);
    const w = at ?? (route.name === "worktree" ? route : s && here ? { machine: here.machine, path: s.worktree?.path ?? s.cwd } : undefined);
    if (!w) throw new Error("どの worktree の画面かが分かりません（openWorktreeView に at を渡してください）。");
    return { name: "worktree", machine: w.machine, path: w.path, view: { plugin, id, params: params ?? {} } };
  };
  return {
    pageHref: (id, params) => hrefOf(pageRoute(id, params)),
    openPage: (id, params) => go(pageRoute(id, params)),
    panelHref: (id, params, at) => hrefOf(panelRoute(id, params, at)),
    openPanel: (id, params, at) => {
      noteOpenedFrom(route);
      go(panelRoute(id, params, at));
    },
    replacePanel: (id, params) => go(panelRoute(id, params), { replace: true }),
    closePanel: () => {
      if (route.name === "session") go({ name: "session", machine: route.machine, sessionId: route.sessionId }, { replace: true });
      else if (page?.panel) go({ name: "plugin", plugin, page: page.page, params: page.params }, { replace: true });
    },
    back: (panel) => backTo(panelRoute(panel.id, panel.params)),
    sessionHref: (machine, sessionId) => hrefOf({ name: "session", machine, sessionId }),
    openSession: (machine, sessionId) => go({ name: "session", machine, sessionId }),
    worktreeHref: (id, params, at) => hrefOf(worktreeRoute(id, params, at)),
    openWorktreeView: (id, params, at) => go(worktreeRoute(id, params, at)),
  };
}

// ---- what a session is working on ----

/** Kept while its inputs stay the same, so that a part using it is drawn again only when something changed. */
export function useSessionActivity(machine: string, sessionId: string): SessionActivity {
  const { status, events, entries } = useAppSelector((st) => ({
    status: st.machines.find((m) => m.id === machine)?.sessions.find((s) => s.sessionId === sessionId)?.status,
    events: st.events,
    entries: st.transcripts[transcriptKey(machine, sessionId)]?.entries,
  }));
  return useMemo(() => sessionActivity({ machine, sessionId, status }, events, entries), [machine, sessionId, status, events, entries]);
}

// ---- parts ----

function Page({ title, description, actions, children }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

function Panel({ title, subtitle, actions, children }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  const scope = useContext(PanelScopeContext);
  return (
    <SidePanel
      title={title}
      subtitle={subtitle}
      actions={actions}
      docked={scope?.docked ?? true}
      onClose={scope?.onClose ?? (() => undefined)}
      {...(scope?.backLabel ? { backLabel: scope.backLabel } : {})}
    >
      {children}
    </SidePanel>
  );
}

export function Tile({ title, icon, className, children }: { title?: string; icon?: React.ReactNode; className?: string; children?: React.ReactNode }) {
  return (
    <section className={cn(TILE, TILE_SHADOW, "flex h-full flex-col p-4", className)}>
      {title && (
        <h2 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
          <span className="text-neutral-500">{icon}</span>
          {title}
        </h2>
      )}
      <div className="@container min-h-0 flex-1">{children}</div>
    </section>
  );
}

function RelativeTime({ at, now }: { at: string | number; now: number }) {
  const ms = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  return (
    <time dateTime={new Date(ms).toISOString()} title={new Date(ms).toLocaleString("ja-JP")}>
      {relativeTime(ms, now)}
    </time>
  );
}

/**
 * A popup that a button of a plugin opens (plugin API 1.4), in the look of Gasho's own (the repositories in a session's
 * header). Not modal, as the menus of the chat box: a modal one would stop the conversation behind it from scrolling.
 * Its content goes in a portal at the end of the page, outside the part, so it sits in an element that carries the
 * plugin's id, the only place the plugin's CSS applies to (registry.ts). That element has no box, as a part's, so that
 * a plugin's `body { padding: … }` (part-selector.ts) does not show on it. React's context, and so the SDK's hooks,
 * reach it there as well.
 */
function Popover({ trigger, children, side = "bottom", align = "center", label, className, open, onOpenChange }: PopoverProps) {
  const plugin = useContext(PluginScopeContext);
  return (
    <RadixPopover.Root modal={false} open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content side={side} align={align} sideOffset={6} collisionPadding={12} aria-label={label} className="z-50 outline-none">
          <div data-gasho-plugin={plugin} className="contents">
            <div className={cn("w-72 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-surface p-3 text-sm text-foreground shadow-xl", className)}>
              {children}
            </div>
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

function githubRepos(s: SessionInfo) {
  if (s.repos?.length) return s.repos.flatMap((r) => (r.github ? [{ path: r.path, github: r.github, ...(r.branch ? { branch: r.branch } : {}) }] : []));
  return s.github ? [{ github: s.github, ...(s.gitBranch ? { branch: s.gitBranch } : {}) }] : [];
}

/** The permission to start sessions, which also opens conversations again and wakes hibernated sessions. */
const canLaunch = (info: PluginInfo) => info.manifest.permissions?.includes("session.launch") === true;
const noLaunch = (info: PluginInfo) => `${info.manifest.name} には、セッションを起動する権限がありません（gasho-plugin.json の permissions）。`;

/** The SDK, as plugins get it. */
export const sdk: GashoSdk = {
  definePlugin: (def: PluginDefinition) => def,
  useMachines: () => useAppSelector((s) => s.machines),
  useSessionContext: () => useContext(SessionScopeContext),
  useDaemonReady: (machine: string) => readiness(usePluginInfo(), machine),
  useRequest: <T,>(target: RequestTarget | undefined, options?: RequestOptions) => useRequestFor<T>(useContext(PluginScopeContext) ?? "", target, options),
  useCall: () => {
    const plugin = useContext(PluginScopeContext) ?? "";
    return async <T,>(target: RequestTarget & { summary?: string }): Promise<CallResult<T>> => {
      const r = await callPlugin(plugin, target);
      if (r.error === undefined) return { ok: true, data: r.result as T };
      return { ok: false, error: r.error, ...(r.unknown ? { unknown: true } : {}) };
    };
  },
  useSetting,
  usePluginState,
  useSharedState,
  useNavigation,
  useSendInput: () => {
    const info = usePluginInfo();
    return (input) => sendFromPlugin(info, input);
  },
  useLaunchSession: () => {
    const info = usePluginInfo();
    const launchSession = useSessionLauncher();
    return async ({ machine, cwd, name, trust, agent, model, effort, profile }): Promise<LaunchResult> => {
      if (!canLaunch(info)) return { ok: false, error: noLaunch(info) };
      const problem = profile && profileProblem(getAppState().machines.find((m) => m.id === machine), profile);
      if (problem) return { ok: false, error: problem };
      const r = await launchSession(machine, {
        cwd,
        name: name?.trim() || undefined,
        trust,
        agent,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        ...(profile ? { profile } : {}),
      });
      if (r.ok && r.sessionId) {
        // The plugin is told of the session only: why a default of its agent went unused is said to the person.
        if (r.warning) showNotice(r.warning);
        return { ok: true, sessionId: r.sessionId };
      }
      if (r.needsTrust) {
        return { ok: false, error: "Claude Code がこのフォルダーを信頼するかを聞いています。", needsTrust: true, ...(r.trustWarnings ? { trustWarnings: r.trustWarnings } : {}) };
      }
      return { ok: false, error: r.error ?? "起動できませんでした。" };
    };
  },
  useResumeSession: () => {
    const info = usePluginInfo();
    return async ({ machine, sessionId }): Promise<ResumeSessionResult> => {
      if (!canLaunch(info)) return { ok: false, error: noLaunch(info) };
      const r = await resumeSession(machine, sessionId);
      if (r.ok && r.sessionId) return { ok: true, sessionId: r.sessionId, ...(r.warning ? { warning: r.warning } : {}) };
      return { ok: false, error: r.error ?? "会話を開き直せませんでした。" };
    };
  },
  useWakeSession: () => {
    const info = usePluginInfo();
    return async ({ machine, sessionId }) => {
      if (!canLaunch(info)) return { ok: false, error: noLaunch(info) };
      const r = await sendCommand(machine, { type: "session.wake", sessionId });
      return r.ok ? { ok: true } : { ok: false, error: r.error ?? "再開できませんでした。" };
    };
  },
  useRemoveSession: () => {
    const info = usePluginInfo();
    return async ({ machine, sessionId }) => {
      if (!info.manifest.permissions?.includes("session.remove")) {
        return { ok: false, error: `${info.manifest.name} には、セッションを削除する権限がありません（gasho-plugin.json の permissions）。` };
      }
      return removeSession(machine, sessionId, info.id);
    };
  },
  useRemoveWorktree: () => {
    const info = usePluginInfo();
    return async (input): Promise<RemoveWorktreeResult> => {
      if (!info.manifest.permissions?.includes("worktree.remove")) {
        return { ok: false, error: `${info.manifest.name} には、worktree を削除する権限がありません（gasho-plugin.json の permissions）。` };
      }
      return removeWorktree(input, { via: info.id });
    };
  },
  removeWorktreeProblem,
  useSessionActivity,
  useEvent: <T,>(topic: string, options: { machine: string }) => useEventFor<T>(useContext(PluginScopeContext) ?? "", options?.machine ?? "", topic),
  useNow,
  githubRepos,
  panelRepo,
  relativeTime: (ms, now) => relativeTime(ms, now),
  cn: (...classes) => cn(...(classes as Parameters<typeof cn>)),
  Page,
  Panel,
  PANEL_BUTTON,
  RepoTabs,
  Tile,
  Markdown: GitHubMarkdown,
  RelativeTime,
  Popover,
  Terminal,
  useTerminalEnd,
  Transcript,
  MessageInput,
};

let installed = false;

/** Puts the modules plugins share with Gasho's screen on globalThis.__gasho (once, before the first plugin loads). */
export function installShared(): void {
  if (installed) return;
  installed = true;
  const missing = SDK_EXPORTS.filter((name) => !Object.hasOwn(sdk, name));
  if (missing.length > 0) console.error(`gasho: the plugin SDK lacks ${missing.join(", ")}`);
  (globalThis as { __gasho?: unknown }).__gasho = {
    api: PLUGIN_API,
    modules: {
      react: React,
      "react/jsx-runtime": jsxRuntime,
      "react-dom": ReactDOM,
      "react-dom/client": ReactDOMClient,
      "@gasho/plugin-sdk": sdk,
    },
  };
}
