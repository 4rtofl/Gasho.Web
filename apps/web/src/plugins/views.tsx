// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins' daemon parts of plugin API 2 (4rtofl/Gasho.Web#385): a WebAssembly component on a working
// server draws each as a tree (plugins/tree), which gasho-daemon checks and gasho-hub carries; the screen runs no code
// of the plugin. A view shows where gasho-plugin.json `wasm.contributes` puts it, in a place of the daemon part (the
// session panel, the end of the conversation and of the latest reply's card, the line under the chat box, the footer,
// a worktree's view, the popup by selected text, the file and attachment viewers), when the first part of its `parts`
// the screen draws (it draws no "app") is "daemon". The screen asks for its tree (plugin.view.render), again when the
// part says it changed (plugin.view.invalidate), when the plugin's views changed (plugin.view.refresh) and when the
// connection comes back, and when what the view is told changed (its params, the session, the app: plugins/app-info.ts);
// what the person does goes to its handle (plugins/origin.ts), whose answer may ask the screen to open something. While
// the working server is away, or the hub part of a view starts again, the last tree stays, and takes no press. On a
// working server whose gasho-daemon runs the plugin's daemon.js, the plugin's web part (web.js) draws those places, as
// before.
import { TriangleAlert, WifiOff } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { MachineInfo, PluginAnyTree, PluginContribution, PluginDaemonState, PluginInfo, PluginPartKind, PluginUiEvent, PluginViewContext, SessionInfo } from "@gasho/protocol";
import { onConnected, onDisconnected, onHubMessage, sendToHub, useAppSelector } from "@/lib/store";
import { cn } from "@/lib/utils";
import { appInfoOf, useAppInfoKey, useRelays22 } from "./app-info";
import { contributed } from "./contributed";
import { wasmApiSupported } from "./definition";
import { ask, newId, onMachine, Origin, sessionNow } from "./origin";
import { PluginScopeContext } from "./sdk";
import { TreeView, type TreeHost, type ViewFrame } from "./tree";
import { draftKeys } from "./tree/drafts";
import { OVER_MARGINS, UNDER_MARGINS } from "./tree/looks";

/** The places of the daemon part, by their key in gasho-plugin.json `wasm.contributes`, and their slot (view-context). */
export const DAEMON_PLACES = {
  sessionPanel: "session-panel",
  conversationEnd: "conversation-end",
  replyCardEnd: "reply-card-end",
  composerFooter: "composer-footer",
  sessionFooter: "session-footer",
  worktreeView: "worktree-view",
  answerSelection: "answer-selection",
  fileViewer: "file-viewer",
  attachmentViewer: "attachment-viewer",
} as const;

export type DaemonPlace = keyof typeof DAEMON_PLACES;

/**
 * The places of Gasho's own that a daemon part adds to (WIT ui-2.contributions, plugin API 2.2), by their key in
 * `wasm.contributes`; each has one item there, whose id is the place's.
 */
export const DAEMON_LISTS = {
  sessionHeader: "session-header",
  worktreeTabs: "worktree-tabs",
} as const;

export type DaemonList = keyof typeof DAEMON_LISTS;

/** How long gasho-hub may take to answer for a tree (gasho-daemon cuts a render at 5 s). */
export const TREE_MS = 15_000;

/** The part that draws a view on this screen: the first of its parts it can (it draws no app part). */
const drawnBy = (c: PluginContribution, place: DaemonPlace | DaemonList): PluginPartKind | undefined => (c.parts ?? (place in DAEMON_PLACES || place in DAEMON_LISTS ? ["daemon"] : [])).find((p) => p !== "app");

/** The working servers seen to run a plugin's component, by the plugin's and their ids. */
const ran = new Set<string>();

/**
 * Whether what runs of the plugin on `machine` is its component, not daemon.js (which the web part goes with). While
 * the working server is away, and until gasho-daemon has started its plugins again, gasho-hub does not say: it is then
 * as it was before, so that its views stay on the screen.
 */
export function runsComponent(info: PluginInfo, machine: string): boolean {
  const d = info.daemon?.[machine];
  const at = JSON.stringify([info.id, machine]);
  if (d?.wasm === true) {
    ran.add(at);
    return true;
  }
  // Of a plugin without a web part, nothing else than its component could run there.
  if (d?.state === "offline" && !info.web) ran.add(at);
  if (d?.state === "offline" || d?.state === "old" || d?.state === "stopped") return ran.has(at);
  ran.delete(at);
  return false;
}

/** The views a plugin draws as trees in `place` on the working server `machine`; none while its web part draws there. */
export function treeViewsOf(info: PluginInfo, place: DaemonPlace | DaemonList, machine: string): PluginContribution[] {
  const wasm = info.manifest.wasm;
  if (!info.enabled || !wasm || !wasmApiSupported(wasm.api) || !wasm.daemon || !runsComponent(info, machine)) return [];
  const views = contributed(info, place).filter((c) => drawnBy(c, place) === "daemon");
  return place in DAEMON_LISTS ? views.slice(0, 1) : views;
}

const STARTING = "起動しています…";
const OLD = "この working server の gasho-daemon は古いので、このプラグインを動かせません。gasho-daemon を更新してください。";
const OFFLINE = "working server がオフラインです。";

/** Why none of the parts that could draw a view does: one starts, or failed. undefined: there is no more to say. */
export function whyStill(parts: readonly ({ state: PluginDaemonState; error?: string } | undefined)[]): string | undefined {
  if (parts.some((p) => p?.state === "stopped")) return STARTING;
  const failed = parts.filter((p) => p?.state === "failed");
  if (failed.length > 0) return failed.find((p) => p?.error)?.error ?? "プラグインを動かせませんでした。";
  if (parts.some((p) => p?.state === "old")) return OLD;
  if (parts.some((p) => p?.state === "offline")) return OFFLINE;
  return undefined;
}

/**
 * Why the plugin's component on `m` cannot be told anything now: the working server is not connected; it is, and starts
 * the plugin; or its gasho-daemon is too old for it. gasho-hub says "old" too until gasho-daemon has said which plugins
 * it runs (MachineInfo.pluginApi).
 */
function whyAway(m: MachineInfo | undefined, state: PluginDaemonState | undefined): string {
  if (m?.connected !== true || state === "offline") return OFFLINE;
  return state === "old" && m.pluginApi !== undefined ? OLD : STARTING;
}

/**
 * Why the part of the plugin on `machine` (the hub part, without one) cannot be told anything, while it cannot
 * (useComponentThere). The hub part goes with the Gasho server: it is only ever started again.
 */
export function useWhyAway(info: PluginInfo, machine: string | undefined): string {
  return useAppSelector((s) => (machine === undefined ? STARTING : whyAway(s.machines.find((m) => m.id === machine), info.daemon?.[machine]?.state)));
}

/**
 * How many times what the plugin was told may have been lost (`lose`: the connection to the Gasho server was, or the
 * view is made anew) and a new tree came after that; `came` is called with each tree that comes.
 */
export function useReturns(): { returns: number; lose: () => void; came: () => void } {
  const lost = useRef(false);
  const [returns, setReturns] = useState(0);
  const lose = useCallback(() => void (lost.current = true), []);
  useEffect(() => onDisconnected(lose), [lose]);
  const came = useCallback(() => {
    if (lost.current) setReturns((n) => n + 1);
    lost.current = false;
  }, []);
  return { returns, lose, came };
}

export interface DaemonView {
  info: PluginInfo;
  view: PluginContribution;
}

/** The plugins' views drawn as trees in `place` on `machine`, in the plugins' order (by name, as their web parts). */
export function useDaemonViews(place: DaemonPlace | DaemonList, machine: string): DaemonView[] {
  const plugins = useAppSelector((s) => s.plugins);
  return useMemo(
    () =>
      [...plugins]
        .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"))
        .flatMap((info) => treeViewsOf(info, place, machine).map((view) => ({ info, view }))),
    [plugins, place, machine],
  );
}

/** Whether a plugin draws `place` as trees on any working server (where the screen has to make room for it). */
export function useAnyDaemonViews(place: DaemonPlace): boolean {
  return useAppSelector((s) => s.plugins.some((info) => Object.keys(info.daemon ?? {}).some((m) => treeViewsOf(info, place, m).length > 0)));
}

/** The plugins whose web parts leave `place` on `machine` to their trees. */
export function useTreePlugins(place: DaemonPlace | DaemonList, machine: string): ReadonlySet<string> {
  const views = useDaemonViews(place, machine);
  return useMemo(() => new Set(views.map((v) => v.info.id)), [views]);
}

/** Where a view shows, without what the screen adds (the app). */
export type ViewWhere = Omit<PluginViewContext, "app">;

/**
 * Whether `machine` is there with the plugin's component running, or, without one, the hub part runs: it is told what is
 * done in its views. gasho-hub says `wasm` of a component that starts too ("stopped"): it answers nothing yet.
 */
export function useComponentThere(info: PluginInfo, machine: string | undefined): boolean {
  const connected = useAppSelector((s) => s.machines.find((m) => m.id === machine)?.connected !== false);
  if (machine === undefined) return info.hub?.state === "running";
  const part = info.daemon?.[machine];
  return connected && part?.wasm === true && part.state !== "stopped";
}

/** What a view may tell a plugin of a session: the open views of the session are drawn again when it changes. */
const sessionKey = (s: SessionInfo | undefined): string =>
  s
    ? JSON.stringify([s.status, s.waitingFor, s.awaiting, s.name, s.title, s.gitBranch, s.github, s.repos, s.worktree, s.prLinks, s.model, s.effort, s.pendingInputs, s.background?.map((b) => b.id), s.hibernation, s.previousSessionIds])
    : "";

export function useSessionKey(machine: string | undefined, sessionId: string | undefined): string {
  return useAppSelector((st) => (sessionId === undefined ? "" : sessionKey(st.machines.find((m) => m.id === machine)?.sessions.find((x) => x.sessionId === sessionId))));
}

/**
 * A number that stays while what shows is of the same session, also once /clear gave it a new id, and changes when it is
 * of another one: what is keyed by it goes on with the session.
 */
export function useSessionLine(machine: string | undefined, sessionId: string | undefined): number {
  const [at, setAt] = useState({ machine, sessionId, line: 0 });
  if (at.sessionId === sessionId && (sessionId === undefined || at.machine === machine)) return at.line;
  const goesOn = machine !== undefined && at.machine === machine && at.sessionId !== undefined && sessionNow(machine, at.sessionId) === sessionId;
  const line = goesOn ? at.line : at.line + 1;
  setAt({ machine, sessionId, line });
  return line;
}

interface DaemonViewProps {
  info: PluginInfo;
  /** The working server whose daemon part draws it; none for the hub part. */
  machine?: string;
  where: ViewWhere;
  /** While it has no tree, and when it cannot be drawn, nothing shows: for places too small for a notice (the line under the chat box, the footer). */
  quiet?: boolean;
  /** Told what the view asks of its place (TreeView). */
  onFrame?: ((frame: ViewFrame | undefined) => void) | undefined;
  ownHead?: boolean;
}

/**
 * A view of a plugin's daemon part on `machine`, or of its hub part when `machine` is left out, drawn from its tree. It
 * stays the same view as what it shows for changes (its params, the id of its session after /clear), but for one of the
 * first parts, which is told of them only when it is made. One of another session is another view.
 */
export function DaemonViewPart(props: DaemonViewProps) {
  const shows = JSON.stringify(props.where);
  const revision = useRef<number>(undefined);
  const [made, setMade] = useState({ shows, n: 0 });
  if (made.shows !== shows) {
    const anew = revision.current === 1;
    if (anew) revision.current = undefined;
    setMade({ shows, n: made.n + (anew ? 1 : 0) });
  }
  const line = useSessionLine(props.machine, props.where.sessionId);
  return <MadeView key={`${made.n}/${line}`} {...props} shows={shows} drawnIn={revision} />;
}

/** `shows`: `where` as text. `drawnIn`: the revision of the parts its last tree is of. */
function MadeView({ info, machine, where, quiet = false, onFrame, ownHead = false, shows, drawnIn }: DaemonViewProps & { shows: string; drawnIn: RefObject<number | undefined> }) {
  const plugin = info.id;
  const { slot, id, sessionId: ofSession, worktree } = where;
  const first = useRef(ofSession).current;
  const origin = useMemo(
    () => new Origin({ plugin, ...onMachine(machine), instance: newId("v"), ...(first !== undefined ? { sessionId: first } : {}) }),
    [plugin, machine, first],
  );
  useLayoutEffect(() => origin.follow(ofSession), [origin, ofSession]);
  const instance = origin.at.instance!;
  const [drawn, setDrawn] = useState<{ tree: PluginAnyTree; revision: number }>();
  const [error, setError] = useState<string>();
  const host = useMemo<TreeHost>(
    () => ({ plugin, view: id, slot, ...onMachine(machine), ...(ofSession !== undefined ? { sessionId: ofSession } : {}), ...(worktree !== undefined ? { worktree } : {}) }),
    [plugin, id, slot, machine, ofSession, worktree],
  );
  const full = useRelays22();
  const app = useAppInfoKey(info);
  const session = useSessionKey(machine, ofSession);
  const why = useWhyAway(info, machine);
  const there = useComponentThere(info, machine);
  // The view made when the working server came back answered: until then, there is none to tell anything.
  const [answers, setAnswers] = useState(there);
  if (!there && answers) setAnswers(false);
  const offline = !answers && drawn !== undefined;
  const { returns, lose, came } = useReturns();

  // The latest context, for every render: the plugin is told when it is another than before.
  const context = useRef<() => PluginViewContext>(undefined);
  context.current = () => {
    const drafts = full ? draftKeys(host) : [];
    return { ...where, ...(drafts.length > 0 ? { drafts } : {}), app: appInfoOf(app, full) };
  };
  const asked = useRef(0);
  const render = useCallback(async () => {
    const n = ++asked.current;
    const none = Symbol();
    const r = await ask({ type: "plugin.view.render", requestId: newId("r"), plugin, ...onMachine(machine), instance, view: context.current!() }, "plugin.view.tree", TREE_MS).catch(() => none);
    // Without the connection it is asked again once there is one; an answer to an older render than the last is left.
    if (typeof r === "symbol" || n !== asked.current) return;
    setAnswers(true);
    if (r?.tree) {
      drawnIn.current = r.revision ?? 1;
      setDrawn({ tree: r.tree, revision: r.revision ?? 1 });
      setError(undefined);
      came();
    } else setError(r ? (r.error ?? "プラグインの画面を描けませんでした。") : "プラグインの画面が届きませんでした。");
  }, [plugin, machine, instance, drawnIn, came]);
  // What was asked of a working server that went away is not waited for.
  useEffect(() => {
    if (!there) asked.current++;
  }, [there]);

  useEffect(() => {
    const hide = origin.show();
    return () => {
      hide();
      sendToHub({ type: "plugin.view.close", plugin, ...onMachine(machine), instance });
    };
  }, [origin, plugin, machine, instance]);
  useEffect(() => {
    if (!there) return;
    const stopNotice = onHubMessage((m) => {
      if (m.type === "plugin.view.invalidate" && m.plugin === plugin && m.machine === machine && m.instance === instance) {
        if (m.anew) lose();
        void render();
      }
      // What the plugin puts on the screen changed (as after an update of it): its open views of that part are drawn
      // anew too (without `machine`: the hub part's).
      if (m.type === "plugin.view.refresh" && m.plugin === plugin && m.machine === machine) void render();
    });
    // The Gasho server keeps the views of a connection that closed for a while: the same one goes on.
    const stopConnected = onConnected(() => void render());
    return () => {
      stopNotice();
      stopConnected();
    };
  }, [render, lose, there, plugin, machine, instance]);
  // At first, once its working server is back, and when what the view is told changed; a view of the first parts is
  // told only as it is made.
  const told = `${app}\n${session}\n${shows}`;
  const back = useRef(false);
  useEffect(() => {
    if (!there) {
      back.current = true;
      return;
    }
    if (drawnIn.current === 1 && !back.current) return;
    back.current = false;
    void render();
  }, [render, there, told, drawnIn]);

  const onEvent = useCallback((event: PluginUiEvent) => origin.send(event), [origin]);

  const nothing = drawn !== undefined && drawn.tree.nodes.length === 0 && !("header" in drawn.tree && drawn.tree.header);
  const empty = nothing && error === undefined;
  // The tree tells the frame itself, while there is one.
  useLayoutEffect(() => {
    if (!onFrame || !empty) return;
    onFrame({ fill: false, empty: true });
    return () => onFrame(undefined);
  }, [onFrame, empty]);

  const away = <Away why={why} />;
  if (!drawn || nothing) {
    // In a place of its own (a page, a panel); one among others stays away.
    if (!drawn && !there && onFrame) return away;
    if (quiet || error === undefined || offline) return null;
    return <p className="px-2 py-1 text-xs text-muted-foreground">{error}</p>;
  }
  return (
    <PluginScopeContext.Provider value={plugin}>
      <div data-gasho-plugin={plugin} data-gasho-view={where.id} className="contents">
        <TreeView
          tree={drawn.tree}
          revision={drawn.revision}
          host={host}
          onEvent={onEvent}
          offline={offline}
          away={why}
          returns={returns}
          onFrame={onFrame}
          ownHead={ownHead}
          {...(!offline ? {} : quiet ? { className: "opacity-60" } : { note: away })}
        />
        {error !== undefined && !quiet && !offline && <p className={cn("px-2 pt-1 text-xs text-muted-foreground", UNDER_MARGINS)}>{error}</p>}
      </div>
    </PluginScopeContext.Provider>
  );
}

/** Over a tree left on the screen while it cannot be told anything, or in place of one that did not come yet. */
function Away({ why }: { why: string }) {
  const Icon = why === OFFLINE ? WifiOff : why === OLD ? TriangleAlert : undefined;
  return (
    <p role="status" className={cn("mb-2 flex shrink-0 items-center gap-1.5 text-xs", Icon ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground", OVER_MARGINS)}>
      {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
      {why === OFFLINE ? `${OFFLINE}つながると、続きから使えます。` : why}
    </p>
  );
}
