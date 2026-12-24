// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where a press goes (WIT parts-2.target): its address, whether it is open now, and how it opens. A tree holds words of
// others (an issue's), so a URL is opened only when it is http or https; the others are the plugin's own screens, a
// session, a worktree and Gasho's screens of the names here.
import type { PluginTarget } from "@gasho/protocol";
import { hrefOf, go, type Route } from "@/lib/route";
import type { TreeHost } from "./drafts";

export interface Destination {
  href: string;
  /** The screen of Gasho's it is; none for one outside. */
  route?: Route;
  /** Opened outside Gasho, in another tab. */
  external: boolean;
  /** What it opens is on the screen, with all of its params. */
  current: boolean;
  open: () => void;
}

/** `url` as an address to open outside Gasho; undefined when it is not one of the web. */
export function webUrl(url: string): string | undefined {
  if (!/^https?:\/\//i.test(url.trim())) return undefined;
  try {
    const u = new URL(url.trim());
    return u.username || u.password ? undefined : url.trim();
  } catch {
    return undefined;
  }
}

type Pairs = [string, string][];
const paramsOf = (pairs: Pairs) => Object.fromEntries(pairs);
/** Whether the params open now hold all of `wanted`. */
const holds = (open: Record<string, string> | undefined, wanted: Pairs) => wanted.every(([k, v]) => open?.[k] === v);

/** Whether the view is one of a page of its plugin, or of the panel beside it. */
const onPage = (host: TreeHost) => host.slot === "page" || host.slot === "page-panel";

/** Where `target` goes from the view of `host`, with `route` on the screen; undefined when it goes nowhere. */
export function destinationOf(target: PluginTarget, host: TreeHost, route: Route): Destination | undefined {
  const plugin = host.plugin;
  const to = (r: Route, current: boolean, replace = false): Destination => ({
    href: hrefOf(r),
    route: r,
    external: false,
    current,
    open: () => go(r, { replace }),
  });
  /**
   * A panel of a session: a step on from the one open there, so that back is that one; what is open already takes no
   * step more. A button in the session's header switches the panel without a step, as those of the panels there do
   * (parts.tsx PanelButton).
   */
  const sessionPanel = (machine: string, sessionId: string, id: string, params: Pairs): Destination => {
    const here = route.name === "session" && route.machine === machine && route.sessionId === sessionId ? route.panel : undefined;
    const current = here?.kind === "plugin" && here.plugin === plugin && here.id === id && holds(here.params, params);
    return to({ name: "session", machine, sessionId, panel: { kind: "plugin", plugin, id, params: paramsOf(params) } }, current, current || (here !== undefined && host.slot === "session-header"));
  };
  switch (target.tag) {
    case "page": {
      const { id, params } = target.val;
      return to({ name: "plugin", plugin, page: id, params: paramsOf(params) }, route.name === "plugin" && route.plugin === plugin && route.page === id && holds(route.params, params));
    }
    case "panel": {
      const { id, params } = target.val;
      if (host.sessionId !== undefined && host.machine !== undefined) return sessionPanel(host.machine, host.sessionId, id, params);
      if (!onPage(host) || route.name !== "plugin" || route.plugin !== plugin) return undefined;
      const { panel, ...page } = route;
      const wanted: Route = { ...page, panel: { id, params: paramsOf(params) } };
      const current = panel?.id === id && holds(panel.params, params);
      // Pressed again, it closes; the link stays that of the panel.
      return current ? { ...to(wanted, true), open: () => go(page) } : to(wanted, false, panel !== undefined);
    }
    case "session-panel":
      return sessionPanel(target.val.session.machine, target.val.session.sessionId, target.val.panel, target.val.params);
    case "worktree-view": {
      const { worktree, view, params } = target.val;
      const shown = route.name === "worktree" && route.machine === worktree.machine && route.path === worktree.path ? route.view : undefined;
      return to(
        { name: "worktree", machine: worktree.machine, path: worktree.path, view: { plugin, id: view, params: paramsOf(params) } },
        shown !== undefined && shown.plugin === plugin && shown.id === view && holds(shown.params, params),
      );
    }
    case "session": {
      const { machine, sessionId } = target.val;
      return to({ name: "session", machine, sessionId }, route.name === "session" && route.machine === machine && route.sessionId === sessionId);
    }
    case "url": {
      const href = webUrl(target.val);
      return href === undefined ? undefined : { href, external: true, current: false, open: () => void window.open(href, "_blank", "noopener,noreferrer") };
    }
    case "gasho": {
      const r = gashoRoute(target.val, plugin);
      return to(r, route.name === r.name && (r.name !== "settings" || (route.name === "settings" && route.plugin === plugin)));
    }
    default:
      // A target of a newer version.
      return undefined;
  }
}

/** A screen of Gasho's own by its name: "settings", the plugin's, for one it does not know. */
export function gashoRoute(name: string, plugin: string): Route {
  if (name === "home") return { name: "home" };
  if (name === "plugins") return { name: "plugins" };
  return { name: "settings", plugin };
}
