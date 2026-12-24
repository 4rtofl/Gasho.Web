// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugin APIs this screen runs, and what a plugin's web part must be for it to load it: written for one of them, and
// exporting a definition of the right shape (registry.ts loads it).
import type { PluginDefinition } from "@gasho/plugin-sdk";
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";
import { checkWorktreeGroupings } from "../lib/worktree-groupings.ts";

/** The newest plugin API of components whose parts and places this screen has all of: raised with them (tree/schema.ts). */
export const WASM_API = "2.2";

/** Whether `api` is of the same major as `most`, and its minor is up to that of `most`. */
function upTo(most: string, api: string): boolean {
  const [major, minor] = most.split(".").map(Number);
  const m = /^(\d+)\.(\d+)$/.exec(api);
  return Boolean(m && Number(m[1]) === major && Number(m[2]) <= (minor ?? 0));
}

/** Whether this screen runs web parts written for `api`. */
export const webApiSupported = (api: string): boolean => upTo(PLUGIN_API, api);

/** Whether a plugin written for `api` may be added, or updated to: that of a web part, or, without one, of components. */
export const apiSupported = (api: string): boolean => webApiSupported(api) || upTo(WASM_API, api);

/**
 * Whether this screen draws the views of components of `api`: any 2.x, whose views are trees of the parts of revision 1
 * and later. In those of a later one than WASM_API, a part this screen does not know shows as such.
 */
export const wasmApiSupported = (api: string | undefined): boolean => /^2\.\d+$/.test(api ?? "");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A React component: a function, or what memo and forwardRef make (lucide-react's icons are). */
const isComponent = (v: unknown): boolean => typeof v === "function" || (isRecord(v) && "$$typeof" in v);

/** An extension of a file viewer (P20) or an attachment viewer (P23) as files are matched against it: without the dot, in lower case. */
const bare = (extension: string) => extension.replace(/^\./, "").toLowerCase();

/** What a web.js exports, checked enough that drawing it cannot fail on its shape. */
export function checkDefinition(d: unknown): PluginDefinition {
  if (!isRecord(d)) throw new Error("web.js が、プラグイン（export default definePlugin({ … })）を書き出していません。");
  for (const k of ["sidebar", "sessionHeader", "homeTiles", "conversationEnd", "replyCardEnd", "composerFooter", "sessionFooter", "worktreeTabs", "fileViewers", "answerSelection", "attachmentViewers"] as const) {
    if (d[k] !== undefined && !Array.isArray(d[k])) throw new Error(`${k} は配列にしてください。`);
    for (const item of (d[k] as unknown[] | undefined) ?? []) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id) throw new Error(`${k} の項目に id がありません。`);
    }
  }
  for (const k of ["pages", "sessionPanels", "pagePanels", "worktreeViews"] as const) {
    if (d[k] !== undefined && !isRecord(d[k])) throw new Error(`${k} はオブジェクトにしてください。`);
  }
  // The sidebar draws its items, and finds the one of the open page, outside the plugin's error boundary.
  for (const item of (d.sidebar as Record<string, unknown>[] | undefined) ?? []) {
    if (!isComponent(item.icon)) throw new Error(`sidebar の ${String(item.id)} の icon は部品（lucide-react のアイコンなど）にしてください。`);
    const page = item.page;
    if (!isRecord(page) || typeof page.id !== "string" || !page.id) throw new Error(`sidebar の ${String(item.id)} の page には、開くページの id を書いてください。`);
  }
  for (const f of (d.sessionFooter as Record<string, unknown>[] | undefined) ?? []) {
    if (f.side !== undefined && f.side !== "left" && f.side !== "right") throw new Error(`sessionFooter の ${String(f.id)} の side は "left" か "right" にしてください。`);
  }
  // The file panel and the conversation match every file against the extensions, outside the plugin's error boundary.
  for (const k of ["fileViewers", "attachmentViewers"] as const) {
    for (const v of (d[k] as Record<string, unknown>[] | undefined) ?? []) {
      const ext = v.extensions;
      if (!Array.isArray(ext) || ext.length === 0 || !ext.every((e) => typeof e === "string" && bare(e) !== "")) {
        throw new Error(`${k} の ${String(v.id)} の extensions は、拡張子（"png" など）の配列にしてください。`);
      }
    }
  }
  if (d.settings !== undefined && typeof d.settings !== "function") throw new Error("settings は部品にしてください。");
  if (d.sessionList !== undefined) {
    const l = d.sessionList;
    if (!isRecord(l) || typeof l.useCategories !== "function") throw new Error("sessionList には、関数 useCategories を書いてください。");
    if (l.hideSessionTabs !== undefined && typeof l.hideSessionTabs !== "boolean") throw new Error("sessionList の hideSessionTabs は true か false にしてください。");
  }
  const groupings = checkWorktreeGroupings(d.worktreeGroupings);
  if (groupings) throw new Error(groupings);
  return d as PluginDefinition;
}

/** Whether a file viewer (P20) or an attachment viewer (P23) shows the file at `path`. */
export function viewerShows(viewer: { extensions: string[] }, path: string): boolean {
  const p = path.toLowerCase();
  return viewer.extensions.some((e) => p.endsWith(`.${bare(e)}`));
}
