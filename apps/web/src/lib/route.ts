// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Hash routes, so the hub can serve the app from any path without server-side routing.
import { useSyncExternalStore } from "react";
import { showInGasho, showsHere } from "./popout.ts";

/**
 * A panel of a session: the branch graph, the files of its folder ("files": a folder in it, "file": a file), or a
 * panel of a plugin. On a computer it opens beside the session, on a phone in its place.
 */
export interface SessionPanel {
  kind: "graph" | "files" | "file" | "plugin";
  /** graph: one of the repositories inside the session's folder, when the folder itself is not a repository. */
  repo?: string;
  /** files, file: where, from the session's folder, "/"-separated (no `path` for the folder itself). */
  path?: string;
  /** plugin: a panel of a plugin (docs/plugins.md): the plugin, its panel, and the panel's params (the URL's query). */
  plugin?: string;
  id?: string;
  params?: Record<string, string>;
}

/** A screen a plugin's tab opens in a worktree (docs/plugins.md): the plugin, its view, and the view's params (the URL's query). */
export interface WorktreeView {
  plugin: string;
  id: string;
  params: Record<string, string>;
}

/**
 * A panel of a plugin's page (docs/plugins.md, P19): the panel and its params. On a computer it opens beside the page,
 * on a phone in its place.
 */
export interface PagePanel {
  id: string;
  params: Record<string, string>;
}

/** The params of a plugin's page or panel, from the query of the URL. */
function paramsOf(query: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query) return out;
  try {
    for (const [k, v] of new URLSearchParams(query)) out[k] = v;
  } catch {
    // none
  }
  return out;
}

/** The query of a plugin's page or panel, its params sorted so that one place has one URL. */
function queryOf(params: Record<string, string> | undefined): string {
  const entries = Object.entries(params ?? {}).filter(([, v]) => typeof v === "string").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return entries.length > 0 ? `?${new URLSearchParams(entries).toString()}` : "";
}

const PLUGIN_ID = /^[a-z][a-z0-9-]{1,31}$/;

/** A path inside a session's folder from the URL, each name encoded: undefined when it is not one. */
function decodePath(encoded: string): string | undefined {
  try {
    const parts = encoded.split("/").map(decodeURIComponent);
    const path = parts.join("/");
    // A name may hold an encoded "/" only as a way of writing the path; what counts are the names it makes.
    return path.split("/").every((p) => p !== "" && p !== "." && p !== "..") ? path : undefined;
  } catch {
    return undefined;
  }
}

/** A path inside a session's folder for the URL: its names encoded, its slashes kept. */
const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** `machine` is a machine id. */
export type Route =
  | { name: "home" }
  /** `section`: the section to scroll to once it is shown (#/devices/updates). */
  | { name: "devices"; section?: "updates" }
  /**
   * `plugin`: the plugin whose section to open and scroll to once it is shown (#/settings/p/<plugin>). `category`: the
   * category shown, (#/settings/<category>).
   */
  | { name: "settings"; plugin?: string; category?: string }
  /** The plugins screen (docs/plugins.md). */
  | { name: "plugins" }
  /**
   * The automations of the working servers (4rtofl/Gasho.Epic#251), shown in the sidebar while they are enabled. As the
   * Reactions screen (4rtofl/Gasho.Epic#823): the conversation of the automation `id` of the working server `machine`
   * (#/automations/<machine>/<id>), with its post of the run `run` shown (?run=<id>); the records of the runs (`runs`,
   * #/automations/runs); without them, the conversation opened last.
   */
  | { name: "automations"; machine?: string; id?: string; run?: string; runs?: true }
  /** The agents' accounts on each working server (a phone's; a computer has the sidebar's popover). */
  | { name: "accounts" }
  /**
   * A page of a plugin: #/p/<plugin>/<page>?<params>. With `panel`, a panel of it beside the page (P19):
   * …/<page>/p/<panel>/<the panel's params, as a query>?<the page's params>.
   */
  | { name: "plugin"; plugin: string; page: string; params: Record<string, string>; panel?: PagePanel }
  | { name: "session"; machine: string; sessionId: string; panel?: SessionPanel }
  /**
   * A worktree with no session open: #/w/<machine>/<its top folder>. With `view`, a screen of a plugin's tab of it:
   * …/p/<plugin>/<view>?<params>.
   */
  | { name: "worktree"; machine: string; path: string; view?: WorktreeView };

export function parseHash(hash: string): Route {
  if (hash === "#/devices") return { name: "devices" };
  if (hash === "#/devices/updates") return { name: "devices", section: "updates" };
  if (hash === "#/settings") return { name: "settings" };
  const settings = hash.match(/^#\/settings\/p\/([^/?]+)$/);
  if (settings?.[1]) return PLUGIN_ID.test(settings[1]) ? { name: "settings", plugin: settings[1] } : { name: "home" };
  const category = hash.match(/^#\/settings\/([a-z][a-z-]*)$/);
  if (category?.[1]) return { name: "settings", category: category[1] };
  if (hash === "#/plugins") return { name: "plugins" };
  if (hash === "#/automations") return { name: "automations" };
  if (hash === "#/automations/runs") return { name: "automations", runs: true };
  const reaction = hash.match(/^#\/automations\/([^/?]+)\/([^/?]+)(?:\?run=([^&]+))?$/);
  if (reaction?.[1] && reaction[2]) {
    try {
      const at = { name: "automations" as const, machine: decodeURIComponent(reaction[1]), id: decodeURIComponent(reaction[2]) };
      return reaction[3] ? { ...at, run: decodeURIComponent(reaction[3]) } : at;
    } catch {
      return { name: "automations" };
    }
  }
  if (hash === "#/accounts") return { name: "accounts" };
  // A plugin's page, a plugin's panel of a session and a plugin's screen of a worktree: …/p/<plugin>/<id>, with the
  // params as the query.
  const [where, query] = hash.split("?", 2) as [string, string | undefined];
  const worktree = where.match(/^#\/w\/([^/]+)\/([^/]+)(?:\/p\/([^/]+)\/([^/]+))?$/);
  if (worktree?.[1] && worktree[2]) {
    try {
      const at = { machine: decodeURIComponent(worktree[1]), path: decodeURIComponent(worktree[2]) };
      if (!worktree[3] || !worktree[4]) return { name: "worktree", ...at };
      const plugin = decodeURIComponent(worktree[3]);
      if (!PLUGIN_ID.test(plugin)) return { name: "home" };
      return { name: "worktree", ...at, view: { plugin, id: decodeURIComponent(worktree[4]), params: paramsOf(query) } };
    } catch {
      return { name: "home" };
    }
  }
  const page = where.match(/^#\/p\/([^/]+)\/([^/]+)(?:\/p\/([^/]+)(?:\/([^/]+))?)?$/);
  if (page?.[1] && page[2]) {
    try {
      const plugin = decodeURIComponent(page[1]);
      if (PLUGIN_ID.test(plugin)) {
        const at = { name: "plugin" as const, plugin, page: decodeURIComponent(page[2]), params: paramsOf(query) };
        return page[3] ? { ...at, panel: { id: decodeURIComponent(page[3]), params: paramsOf(page[4]) } } : at;
      }
    } catch {
      // not one
    }
    return { name: "home" };
  }
  const panel = where.match(/^#\/s\/([^/]+)\/([^/]+)\/p\/([^/]+)\/([^/]+)$/);
  if (panel?.[1] && panel[2] && panel[3] && panel[4]) {
    try {
      const plugin = decodeURIComponent(panel[3]);
      if (!PLUGIN_ID.test(plugin)) return { name: "home" };
      const ids = { machine: decodeURIComponent(panel[1]), sessionId: decodeURIComponent(panel[2]) };
      return { name: "session", ...ids, panel: { kind: "plugin", plugin, id: decodeURIComponent(panel[4]), params: paramsOf(query) } };
    } catch {
      return { name: "home" };
    }
  }
  // The files of the session's folder: …/files (the folder itself), …/files/<folder>, …/file/<file>; paths keep their slashes.
  const f = hash.match(/^#\/s\/([^/]+)\/([^/]+)\/(files|file)(?:\/(.+))?$/);
  if (f?.[1] && f[2] && f[3]) {
    try {
      const ids = { machine: decodeURIComponent(f[1]), sessionId: decodeURIComponent(f[2]) };
      const path = f[4] === undefined ? undefined : decodePath(f[4]);
      if (f[4] !== undefined && path === undefined) return { name: "home" };
      if (f[3] === "file") return path ? { name: "session", ...ids, panel: { kind: "file", path } } : { name: "home" };
      return { name: "session", ...ids, panel: path ? { kind: "files", path } : { kind: "files" } };
    } catch {
      return { name: "home" };
    }
  }
  // …/graph (with /<repo>). Before the git plugin (first named github), Gasho itself had …/issues and …/pulls (with /<repo>), and one
  // issue or pull request at …/issue/<number> and …/pull/<number> (with /<repo>): those links open the plugin's panels.
  const m = hash.match(/^#\/s\/([^/]+)\/([^/]+)(?:\/(graph|issues|pulls)(?:\/([^/]+))?|\/(issue|pull)\/([1-9]\d{0,8})(?:\/([^/]+))?)?$/);
  if (m?.[1] && m[2]) {
    try {
      const ids = { machine: decodeURIComponent(m[1]), sessionId: decodeURIComponent(m[2]) };
      const repo = m[4] ?? m[7];
      const where: Record<string, string> = repo ? { repo: decodeURIComponent(repo) } : {};
      if (m[3] === "graph") return { name: "session", ...ids, panel: { kind: "graph", ...where } };
      if (m[3]) return { name: "session", ...ids, panel: { kind: "plugin", plugin: "git", id: "list", params: { kind: m[3], ...where } } };
      if (m[5] && m[6]) {
        const params = { kind: m[5] === "issue" ? "issues" : "pulls", number: m[6], ...where };
        return { name: "session", ...ids, panel: { kind: "plugin", plugin: "git", id: "item", params } };
      }
      return { name: "session", ...ids };
    } catch {
      return { name: "home" };
    }
  }
  return { name: "home" };
}

/** A link to Gasho's own issues and pull requests, from before the GitHub plugin (parseHash opens the plugin's panels). */
export const isOldGitHubLink = (hash: string): boolean => /^#\/s\/[^/]+\/[^/]+\/(issues|pulls|issue|pull)(\/|$)/.test(hash);

export function hrefOf(r: Route): string {
  if (r.name === "home") return "#/";
  if (r.name === "devices") return r.section ? `#/devices/${r.section}` : "#/devices";
  if (r.name === "settings") return r.plugin ? `#/settings/p/${encodeURIComponent(r.plugin)}` : r.category ? `#/settings/${r.category}` : "#/settings";
  if (r.name === "plugins") return "#/plugins";
  if (r.name === "automations") {
    if (r.runs) return "#/automations/runs";
    if (!r.machine || !r.id) return "#/automations";
    const base = `#/automations/${encodeURIComponent(r.machine)}/${encodeURIComponent(r.id)}`;
    return r.run ? `${base}?run=${encodeURIComponent(r.run)}` : base;
  }
  if (r.name === "accounts") return "#/accounts";
  if (r.name === "plugin") {
    const page = `#/p/${encodeURIComponent(r.plugin)}/${encodeURIComponent(r.page)}`;
    // The panel's params are one segment: a query never holds a "/" (URLSearchParams encodes it).
    const query = r.panel ? queryOf(r.panel.params).slice(1) : "";
    const panel = r.panel ? `/p/${encodeURIComponent(r.panel.id)}${query ? `/${query}` : ""}` : "";
    return `${page}${panel}${queryOf(r.params)}`;
  }
  if (r.name === "worktree") {
    // The folder is one segment, its slashes encoded.
    const base = `#/w/${encodeURIComponent(r.machine)}/${encodeURIComponent(r.path)}`;
    if (!r.view) return base;
    return `${base}/p/${encodeURIComponent(r.view.plugin)}/${encodeURIComponent(r.view.id)}${queryOf(r.view.params)}`;
  }
  const base = `#/s/${encodeURIComponent(r.machine)}/${encodeURIComponent(r.sessionId)}`;
  if (!r.panel) return base;
  if (r.panel.kind === "plugin") {
    return `${base}/p/${encodeURIComponent(r.panel.plugin ?? "")}/${encodeURIComponent(r.panel.id ?? "")}${queryOf(r.panel.params)}`;
  }
  if (r.panel.kind === "files" || r.panel.kind === "file") {
    return `${base}/${r.panel.kind}${r.panel.path ? `/${encodePath(r.panel.path)}` : ""}`;
  }
  // A repository path such as "org/app" is one segment, its slashes encoded.
  return `${base}/graph${r.panel.repo ? `/${encodeURIComponent(r.panel.repo)}` : ""}`;
}

/**
 * The page `r` shows, apart from the panel beside it and the section scrolled to: another page starts at its top.
 */
export function pageOf(r: Route): string {
  if (r.name === "devices") return hrefOf({ name: "devices" });
  // The Reactions screen keeps its list while another conversation opens in it.
  if (r.name === "automations") return hrefOf({ name: "automations" });
  if (r.name === "plugin") return hrefOf({ name: "plugin", plugin: r.plugin, page: r.page, params: r.params });
  if (r.name === "session") return hrefOf({ name: "session", machine: r.machine, sessionId: r.sessionId });
  return hrefOf(r);
}

/** The panel or page a plugin's panel was opened from, so going back to it can use the browser's history. */
let openedFrom: string | undefined;

export function noteOpenedFrom(r: Route): void {
  openedFrom = hrefOf(r);
}

/** Back to `r`: through the history when the current page was opened from it, otherwise by replacing this page. */
export function backTo(r: Route): void {
  if (openedFrom === hrefOf(r) && history.length > 1) {
    openedFrom = undefined;
    history.back();
  } else go(r, { replace: true });
}

/**
 * What the history entry shown was come to from (an address), in the entry's own state, so that it goes with it as the
 * person goes back and forth; "" for one that nothing is known of (the first one). `of`: the entry's address, by which
 * a state left over from another one is told apart.
 */
interface CameFrom {
  gashoFrom: { from: string; of: string };
}
function cameFrom(): string | undefined {
  const at = (history.state as Partial<CameFrom> | null)?.gashoFrom;
  return at?.of === location.hash ? at.from : undefined;
}
const keepFrom = (from: string) => history.replaceState({ ...(history.state as object | null), gashoFrom: { from, of: location.hash } } satisfies CameFrom, "");

if (typeof window !== "undefined") {
  if (cameFrom() === undefined) keepFrom("");
  window.addEventListener("hashchange", (e) => {
    // An entry that has one already was gone back or forth to, or replaced (go).
    if (cameFrom() !== undefined || e.newURL !== location.href) return;
    keepFrom(new URL(e.oldURL).hash || "#/");
  });
}

/** To `r`: back through the history when the page shown was come to from it, otherwise as any other page. */
export function returnTo(r: Route): void {
  const from = cameFrom();
  if (from && hrefOf(parseHash(from)) === hrefOf(r) && showsHere(r)) history.back();
  else go(r);
}

/**
 * `replace` swaps the current history entry, for switching tabs without filling the back button's history. In a page's
 * own window (lib/popout.ts), anything but that page opens in Gasho's window.
 */
export function go(r: Route, { replace = false } = {}): void {
  if (!showsHere(r)) return showInGasho(hrefOf(r));
  if (replace) {
    const from = cameFrom();
    location.replace(hrefOf(r));
    keepFrom(from ?? "");
  } else location.hash = hrefOf(r);
}

function subscribe(l: () => void): () => void {
  window.addEventListener("hashchange", l);
  return () => window.removeEventListener("hashchange", l);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseHash(hash);
}
