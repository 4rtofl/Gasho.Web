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
// connection comes back; what the person does goes to its
// handle (plugin.view.event), whose answer may ask the screen to open something. On a working server whose
// gasho-daemon runs the plugin's daemon.js, the plugin's web part (web.js) draws those places, as before.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClientToHub, PluginAnyTree, PluginContribution, PluginInfo, PluginPartKind, PluginScreenAction, PluginUiEvent, PluginViewContext } from "@gasho/protocol";
import { isDesktop } from "@/lib/media";
import { showNotice } from "@/lib/notice";
import { go, parseHash } from "@/lib/route";
import { onConnected, onHubMessage, sendToHub, useAppSelector } from "@/lib/store";
import { copyToClipboard } from "@/lib/utils";
import { browserSettings, PluginScopeContext } from "./sdk";
import { TOLD_REVISION, TreeView, type TreeHost } from "./tree";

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

/** How long gasho-hub may take to answer for a tree (gasho-daemon cuts a render at 5 s), and for an event (60 s). */
const TREE_MS = 15_000;
const EVENT_MS = 75_000;

/** The plugin APIs of components this screen knows: 2.x, whose views are trees of the parts of revision 1 and later. */
export const wasmApiSupported = (api: string | undefined): boolean => /^2\.\d+$/.test(api ?? "");

/** The part that draws a view on this screen: the first of its parts it can (it draws no app part). */
const drawnBy = (c: PluginContribution, place: DaemonPlace): PluginPartKind | undefined => (c.parts ?? (place in DAEMON_PLACES ? ["daemon"] : [])).find((p) => p !== "app");

/** The views a plugin draws as trees in `place` on the working server `machine`; none while its web part draws there. */
export function treeViewsOf(info: PluginInfo, place: DaemonPlace, machine: string): PluginContribution[] {
  const wasm = info.manifest.wasm;
  if (!info.enabled || !wasm || !wasmApiSupported(wasm.api) || !wasm.daemon) return [];
  // gasho-daemon says what runs there: the component, or daemon.js (which the web part goes with).
  if (info.daemon?.[machine]?.wasm !== true) return [];
  return (wasm.contributes?.[place] ?? []).filter((c) => drawnBy(c, place) === "daemon");
}

export interface DaemonView {
  info: PluginInfo;
  view: PluginContribution;
}

/** The plugins' views drawn as trees in `place` on `machine`, in the plugins' order (by name, as their web parts). */
export function useDaemonViews(place: DaemonPlace, machine: string): DaemonView[] {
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
export function useTreePlugins(place: DaemonPlace, machine: string): ReadonlySet<string> {
  const views = useDaemonViews(place, machine);
  return useMemo(() => new Set(views.map((v) => v.info.id)), [views]);
}

let seq = 0;
export const newId = (what: string) => `${what}${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Sends `msg` and waits for the answer of its requestId, of the type `answer`; undefined when none came in `ms`. */
export function ask<T extends "plugin.view.tree" | "plugin.view.result">(msg: ClientToHub & { requestId: string }, answer: T, ms: number) {
  type Answer = Extract<Parameters<Parameters<typeof onHubMessage>[0]>[0], { type: T }>;
  return new Promise<Answer | undefined>((resolve) => {
    const stop = onHubMessage((m) => {
      if (m.type !== answer || (m as { requestId?: string }).requestId !== msg.requestId) return;
      stop();
      clearTimeout(timer);
      resolve(m as Answer);
    });
    const timer = setTimeout(() => {
      stop();
      resolve(undefined);
    }, ms);
    if (!sendToHub(msg)) {
      stop();
      clearTimeout(timer);
      resolve(undefined);
    }
  });
}

/** Does on the screen what a view's handler asked, in order. `machine`: the daemon part's; none for the hub part's. */
export function doOnScreen(plugin: string, machine: string | undefined, sessionId: string | undefined, actions: PluginScreenAction[]): void {
  for (const a of actions) {
    switch (a.type) {
      case "open-page":
        go({ name: "plugin", plugin, page: a.page, params: a.params });
        break;
      case "open-panel":
      case "replace-panel":
        if (sessionId && machine) go({ name: "session", machine, sessionId, panel: { kind: "plugin", plugin, id: a.panel, params: a.params } }, { replace: a.type === "replace-panel" });
        else if (!sessionId) openPagePanel(plugin, a.panel, a.params, a.type === "replace-panel");
        break;
      case "close-panel":
        if (sessionId && machine) go({ name: "session", machine, sessionId });
        else if (!sessionId) closePagePanel();
        break;
      case "open-session":
        go({ name: "session", machine: a.machine, sessionId: a.sessionId });
        break;
      case "open-worktree-view":
        go({ name: "worktree", machine: a.machine, path: a.path, view: { plugin, id: a.view, params: a.params } });
        break;
      case "open-url":
        if (/^https:\/\//i.test(a.url)) window.open(a.url, "_blank", "noopener,noreferrer");
        break;
      case "toast":
        showNotice(a.message);
        break;
      case "copy-text":
        void copyToClipboard(a.text);
        break;
    }
  }
}

/** The `machine` of a plugin.view.* message: the daemon part's working server; none for the hub part. */
export const onMachine = (machine: string | undefined): { machine?: string } => (machine === undefined ? {} : { machine });

/** Where a view shows, without what the screen adds (the app). */
export type ViewWhere = Omit<PluginViewContext, "app">;

/** Opens a panel of the plugin's page shown now (P19's route): beside it, or in its place on a phone. */
function openPagePanel(plugin: string, panel: string, params: Record<string, string>, replace: boolean): void {
  const r = parseHash(location.hash);
  if (r.name !== "plugin" || r.plugin !== plugin) return;
  go({ name: "plugin", plugin, page: r.page, params: r.params, panel: { id: panel, params } }, { replace: replace || r.panel !== undefined });
}

function closePagePanel(): void {
  const r = parseHash(location.hash);
  if (r.name === "plugin" && r.panel) go({ name: "plugin", plugin: r.plugin, page: r.page, params: r.params });
}

/**
 * A view of a plugin's daemon part on `machine`, or of its hub part when `machine` is left out, drawn from its tree.
 * `quiet`: while it has no tree, and when it cannot be drawn, nothing shows (places too small for a notice: the line
 * under the chat box, the footer).
 */
export function DaemonViewPart({ info, machine, where, quiet = false }: { info: PluginInfo; machine?: string; where: ViewWhere; quiet?: boolean }) {
  const plugin = info.id;
  const instance = useMemo(() => newId("v"), []);
  const [drawn, setDrawn] = useState<{ tree: PluginAnyTree; revision: number }>();
  const [error, setError] = useState<string>();
  // The latest context, for the renders after the first (a view is made once; what it shows for changes its instance).
  const view = useRef<PluginViewContext>(undefined);
  view.current = { ...where, app: { kind: "web", revision: TOLD_REVISION, narrow: !isDesktop(), settings: browserSettings(info) } };
  const asked = useRef(0);
  const { slot, id, sessionId: ofSession, worktree } = where;
  const host = useMemo<TreeHost>(
    () => ({ plugin, view: id, slot, ...onMachine(machine), ...(ofSession !== undefined ? { sessionId: ofSession } : {}), ...(worktree !== undefined ? { worktree } : {}) }),
    [plugin, id, slot, machine, ofSession, worktree],
  );

  const render = useCallback(async () => {
    const n = ++asked.current;
    const r = await ask({ type: "plugin.view.render", requestId: newId("r"), plugin, ...onMachine(machine), instance, view: view.current! }, "plugin.view.tree", TREE_MS);
    // An answer to an older render than the last one asked is left.
    if (n !== asked.current) return;
    if (!r) {
      setError("プラグインの画面が届きませんでした。");
      return;
    }
    if (r.tree) {
      setDrawn({ tree: r.tree, revision: r.revision ?? 1 });
      setError(undefined);
    } else setError(r.error ?? "プラグインの画面を描けませんでした。");
  }, [plugin, machine, instance]);

  useEffect(() => {
    void render();
    const stopNotice = onHubMessage((m) => {
      if (m.type === "plugin.view.invalidate" && m.plugin === plugin && m.machine === machine && m.instance === instance) void render();
      // What the plugin puts on the screen changed (as after an update of it): its open views of that part are drawn
      // anew too (without `machine`: the hub part's).
      if (m.type === "plugin.view.refresh" && m.plugin === plugin && m.machine === machine) void render();
    });
    // gasho-hub forgets the views of a connection that closed: the render makes it again.
    const stopConnected = onConnected(() => void render());
    return () => {
      stopNotice();
      stopConnected();
      sendToHub({ type: "plugin.view.close", plugin, ...onMachine(machine), instance });
    };
  }, [render, plugin, machine, instance]);

  const onEvent = useCallback(
    async (event: PluginUiEvent) => {
      const sessionId = view.current?.sessionId;
      const r = await ask(
        { type: "plugin.view.event", requestId: newId("e"), plugin, ...onMachine(machine), instance, ...(sessionId ? { sessionId } : {}), event },
        "plugin.view.result",
        EVENT_MS,
      );
      if (!r) throw new Error("応答がありませんでした。");
      if (r.error !== undefined) throw new Error(r.error);
      if (r.screen?.length) doOnScreen(plugin, machine, sessionId, r.screen);
    },
    [plugin, machine, instance],
  );

  if (!drawn || drawn.tree.nodes.length === 0) {
    if (quiet || error === undefined) return null;
    return <p className="px-2 py-1 text-xs text-muted-foreground">{error}</p>;
  }
  return (
    <PluginScopeContext.Provider value={plugin}>
      <div data-gasho-plugin={plugin} data-gasho-view={where.id} className="contents">
        <TreeView tree={drawn.tree} revision={drawn.revision} host={host} onEvent={onEvent} />
        {error !== undefined && !quiet && <p className="px-2 pt-1 text-xs text-muted-foreground">{error}</p>}
      </div>
    </PluginScopeContext.Provider>
  );
}
