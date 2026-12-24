// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Plays the components of plugins (plugin API 2) for the scenarios. The Go gasho-hub of the tests runs no component, so
// the test stands on the page's connection: it tells the page that a plugin linked for the test has a component that
// runs (the plugin's folder gives its name and its settings), and answers the page's plugin.view messages as
// gasho-plugin-host and gasho-daemon do with the component's answers; the rest goes to gasho-hub. What it says is typed
// by the protocol, so that a change of the protocol's shape shows in the typecheck.
import type { BrowserContext } from "@playwright/test";
import type {
  ClientToHub,
  HubToClient,
  PluginAppInfo,
  PluginContribution,
  PluginInfo,
  PluginPermission,
  PluginScreenAction,
  PluginTree2,
  PluginUiEvent,
  PluginViewContext,
} from "@gasho/protocol";
import { tree2 } from "../../apps/web/test/tree-build-2.ts";
import { CLIENT_SOCKET } from "./screen.ts";

export { tree2 };

/** What the component is asked for: a view (`view`), or what it adds to a list of Gasho's own. */
export interface Asked {
  /** The place, as WIT names it: "page", "session-panel", "session-categories", … */
  place: string;
  view?: PluginViewContext;
  machine?: string;
  sessionId?: string;
  worktree?: string;
  app: PluginAppInfo;
}

type Handled = PluginScreenAction[] | { error: string };

export interface Component {
  contributes: Record<string, PluginContribution[]>;
  permissions?: PluginPermission[];
  /** Its tree there, or why it has none. */
  tree: (asked: Asked) => PluginTree2 | { error: string };
  /** Handles what the person did: what it asks of the screen, or why it could not. It is then asked for its tree anew. */
  handle?: (event: PluginUiEvent) => Handled | Promise<Handled>;
}

/** In place of a component: a plugin of the old make, as a Gasho server from before gives one, with a web.js and no component. */
export const OLD_MAKE = "old-make";

/** The places the daemon part draws, which the page shows for a working server that runs it; the hub part has the others. */
const DAEMON = ["sessionHeader", "sessionPanel", "conversationEnd", "replyCardEnd", "composerFooter", "sessionFooter", "worktreeTabs", "worktreeView", "answerSelection", "fileViewer", "attachmentViewer"];

/**
 * Has the plugins of `components` (by id) run, with their daemon parts on the working servers `machines`, on every page
 * of the context opened from now on.
 */
export async function play(context: BrowserContext, components: Record<string, Component | typeof OLD_MAKE>, machines: readonly string[] = []): Promise<void> {
  const told = (info: PluginInfo): PluginInfo => {
    const c = components[info.id];
    if (!c) return info;
    if (c === OLD_MAKE) {
      const { wasm: _, ...manifest } = info.manifest;
      const files = `/plugins/${info.id}/${info.hash}`;
      return Object.assign({ ...info, manifest: { ...manifest, web: { js: "web.js", css: "web.css" } } }, { web: { js: `${files}/web.js`, css: `${files}/web.css` } });
    }
    const daemon = Object.keys(c.contributes).some((k) => DAEMON.includes(k));
    return {
      ...info,
      manifest: {
        ...info.manifest,
        ...(c.permissions ? { permissions: c.permissions } : {}),
        wasm: { api: "2.2", hub: "hub.wasm", ...(daemon ? { daemon: "daemon.wasm" } : {}), contributes: c.contributes },
      },
      hub: { state: "running" },
      ...(daemon ? { daemon: { ...info.daemon, ...Object.fromEntries(machines.map((m) => [m, { state: "running" as const, wasm: true }])) } } : {}),
    };
  };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    const tell = (m: HubToClient) => ws.send(JSON.stringify(m));
    server.onMessage((said) => {
      if (typeof said !== "string") return ws.send(said);
      const m = JSON.parse(said) as { type: string; plugins?: PluginInfo[] };
      if (m.type !== "snapshot" && m.type !== "plugins") return ws.send(said);
      ws.send(JSON.stringify({ ...m, ...(m.plugins ? { plugins: m.plugins.map(told) } : {}) }));
    });
    ws.onMessage(async (said) => {
      const m = typeof said === "string" ? (JSON.parse(said) as ClientToHub) : undefined;
      if (m?.type !== "plugin.view.render" && m?.type !== "plugin.view.contributions" && m?.type !== "plugin.view.event" && m?.type !== "plugin.view.close") return server.send(said);
      const c = components[m.plugin];
      if (!c || c === OLD_MAKE || m.type === "plugin.view.close") return;
      const on = m.machine === undefined ? {} : { machine: m.machine };
      if (m.type === "plugin.view.event") {
        const done = (await c.handle?.(m.event)) ?? [];
        tell({ type: "plugin.view.result", requestId: m.requestId, ...("error" in done ? done : { screen: done }) });
        if (m.instance === undefined) tell({ type: "plugin.view.refresh", plugin: m.plugin, ...on });
        else tell({ type: "plugin.view.invalidate", plugin: m.plugin, instance: m.instance, ...on });
        return;
      }
      const { sessionId, worktree } = m.type === "plugin.view.render" ? m.view : m;
      const answer = c.tree({
        ...(m.type === "plugin.view.render" ? { place: m.view.slot, view: m.view, app: m.view.app } : { place: m.place, app: m.app }),
        ...on,
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(worktree === undefined ? {} : { worktree }),
      });
      tell({ type: "plugin.view.tree", requestId: m.requestId, ...("error" in answer ? answer : { revision: 2, tree: answer }) });
    });
  });
}

/** A group of the sidebar's list: its title, and the sessions or the worktrees in it. */
export interface Group {
  title: string;
  sessions?: { machine: string; sessionId: string }[];
  worktrees?: { machine: string; path: string }[];
}

/** The tree of session-categories, or of worktree-groupings. */
export function groupTree(groups: readonly Group[]): PluginTree2 {
  return tree2((t) =>
    t.column(
      groups.map((g) => {
        const children = [...(g.sessions ?? []).map((s) => t.add("session-item", s)), ...(g.worktrees ?? []).map((w) => t.add("worktree-item", w))];
        return t.add("group", { id: g.title, title: g.title, children }, g.title);
      }),
    ),
  );
}

const LIST = { sessionCategories: [{ id: "session-categories", hideSessionTabs: true }] };

/** A plugin that lists the sessions in the sidebar, in the groups `groups` gives then, and hides the tabs above a session. */
export const listsSessions = (groups: () => readonly Group[] | { error: string }): Component => ({
  contributes: LIST,
  tree: () => {
    const g = groups();
    return "error" in g ? g : groupTree(g);
  },
});

/** A plugin that offers a grouping of the sidebar's worktrees called `label`, of the groups `groups` gives then. */
export const groupsWorktrees = (label: string, groups: () => readonly Group[] | { error: string }): Component => ({
  contributes: { worktreeGroupings: [{ id: "worktree-groupings", label }] },
  tree: () => {
    const g = groups();
    return "error" in g ? g : groupTree(g);
  },
});

/** A plugin with two tabs of a worktree, the first with a badge, and the screen of the first. */
export const WORKTREE_TABS: Component = {
  contributes: { worktreeTabs: [{ id: "worktree-tabs" }], worktreeView: [{ id: "view" }] },
  tree: ({ place, view, worktree }) =>
    tree2((t) =>
      place === "worktree-tabs"
        ? t.row([
            t.add("worktree-tab", { label: "E2E タブ", tooltip: "E2E の画面を開く", view: "view", params: [["n", "1"]], badge: "2" }),
            t.add("worktree-tab", { label: "E2E 無い画面", view: "nothing", params: [] }),
          ])
        : t.text(`worktree の画面 ${worktree} ${view?.params?.n}`),
    ),
};

/** The grouping of `plugin`, as the browser keeps the one picked (fixtures' `grouping`). */
export const groupingOf = (plugin: string) => ({ plugin, grouping: "worktree-groupings" });
