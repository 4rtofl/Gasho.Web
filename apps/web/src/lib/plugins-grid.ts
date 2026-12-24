// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins screen as a grid of cards (4rtofl/Gasho.Epic#331): one card for each
// plugin, installed or in the catalog, and which of them a tab, a genre and the search box leave.
import type { CatalogPlugin, PluginCatalog, PluginInfo, PluginPermission } from "@gasho/protocol";
import { updatesOf } from "@/lib/plugin-catalog";
import { genreName, genreOf } from "@/lib/plugin-genres";
import { apiSupported } from "@/plugins/definition";

/** The tabs: what is installed, the catalog (installed or not), and what can be updated now. */
export type PluginTab = "installed" | "find" | "updates";

/** In the same words as Gasho.GPUI's (`permission_name`). One of a newer plugin, not here, is shown as it is. */
export const PERMISSION_NAMES: Record<PluginPermission, string> = {
  "session.input": "セッションに発言を送る",
  "session.launch": "セッションを起動する",
  "session.remove": "セッションを削除する",
  "worktree.remove": "worktree を削除する",
  "session.notification": "セッションの通知を受け取る",
  terminal: "ターミナルを開く",
  process: "コマンドを動かす",
  "github.read": "GitHub を読む",
  "github.write": "GitHub に書き込む",
  "files.read": "リポジトリのファイルを読む",
  "session.read": "セッションの会話を読む",
  "session.ask": "セッションの写しに質問する",
};

/** A plugin as its card shows it: installed (`info`), in the catalog (`catalog`), or both. */
export interface PluginEntry {
  id: string;
  name: string;
  description?: string;
  /** The installed version, or else the catalog's. */
  version?: string;
  /** The id of its genre. */
  genre?: string;
  /** What it asks Gasho to do: the installed version's, or else the catalog's. */
  permissions: PluginPermission[];
  /** The commands its parts of plugin API 2 may run (the permission "process"), while the screen uses those parts. */
  commands: string[];
  /** Whether it has a part that runs on the working servers (daemon.js or daemon.wasm), as far as the catalog tells. */
  daemon: boolean;
  /** Whether it has a part that runs on the Gasho server (hub.wasm). Undefined: the catalog does not tell. */
  hub?: boolean;
  info?: PluginInfo;
  catalog?: CatalogPlugin;
  /** The catalog's newer version of the installed one. */
  update?: CatalogPlugin;
}

/** What a version of a plugin asks Gasho to do, its parts of plugin API 2 too, and the commands those may run (the permission "process"). */
export function asksOf(of: Pick<CatalogPlugin, "permissions" | "wasm"> | undefined): Pick<PluginEntry, "permissions" | "commands"> {
  const base = of?.permissions ?? [];
  const wasm = of?.wasm;
  return {
    permissions: [...base, ...(wasm?.permissions ?? []).filter((p) => !base.includes(p))],
    commands: wasm?.permissions?.includes("process") ? (wasm.commands ?? []) : [],
  };
}

/**
 * Every plugin to show, by name: the installed ones and the catalog's. Those in `removed` are shown as not installed (to
 * be removed once 「元に戻す」 is no longer offered, or being removed).
 */
export function pluginEntries(infos: PluginInfo[], catalog: PluginCatalog | undefined, removed: ReadonlySet<string> = new Set()): PluginEntry[] {
  const updates = updatesOf(infos, catalog);
  const installed = new Map(infos.filter((i) => !removed.has(i.id)).map((i) => [i.id, i]));
  const listed = new Map((catalog?.plugins ?? []).map((p) => [p.id, p]));
  const ids = new Set([...installed.keys(), ...listed.keys()]);
  return [...ids]
    .map((id): PluginEntry => {
      const info = installed.get(id);
      const c = listed.get(id);
      const m = info?.manifest;
      return {
        id,
        name: m?.name ?? c?.name ?? id,
        description: m?.description ?? c?.description,
        version: m?.version ?? c?.version,
        genre: info ? genreOf(info, catalog) : c?.genre,
        ...asksOf(info ? m : c),
        daemon: info ? Boolean(m?.daemon || m?.wasm?.daemon) : Boolean(c?.daemon),
        // The catalog tells only that a plugin has parts of plugin API 2, not which.
        hub: info ? Boolean(m?.wasm?.hub) : c?.wasm ? undefined : false,
        info,
        catalog: c,
        update: info ? updates.get(id) : undefined,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));
}

/** Where a plugin runs, as its detail says it (in the same words as Gasho.GPUI's). */
export function placeOf({ daemon, hub }: Pick<PluginEntry, "daemon" | "hub">): string {
  if (daemon) return hub ? "画面と、Gasho サーバーと、すべての working server" : "画面と、すべての working server";
  if (hub === undefined) return "画面のほかでも動くことがあります";
  return hub ? "画面と、Gasho サーバー" : "画面の中だけ";
}

/** Whether an entry has a newer version that this Gasho can run (as the sidebar's badge counts them). */
export const canUpdate = (e: PluginEntry): boolean => Boolean(e.update && apiSupported(e.update.api));

const IN_TAB: Record<PluginTab, (e: PluginEntry) => boolean> = {
  installed: (e) => Boolean(e.info),
  find: (e) => Boolean(e.catalog),
  updates: canUpdate,
};

export function tabCounts(entries: PluginEntry[]): Record<PluginTab, number> {
  const count = (tab: PluginTab) => entries.filter(IN_TAB[tab]).length;
  return { installed: count("installed"), find: count("find"), updates: count("updates") };
}

/**
 * The entries a tab, a genre (undefined: every genre) and the words of the search box leave. The words are looked for
 * in the name, the description, the id and the genre's name, any case.
 */
export function filterEntries(entries: PluginEntry[], tab: PluginTab, genre: string | undefined, query: string, catalog: PluginCatalog | undefined): PluginEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (!IN_TAB[tab](e)) return false;
    if (genre !== undefined && e.genre !== genre) return false;
    if (!q) return true;
    return [e.name, e.description, e.id, genreName(catalog, e.genre)].some((s) => s?.toLowerCase().includes(q));
  });
}

/**
 * The letters on a card's tile, in place of an icon (the catalog has none): the initials of the first two words
 * ("GitHub Review" → "GR"), a short word whole ("Git"), the capitals of one word ("GitHub" → "GH"), or else the first
 * letter ("カンバン" → "カ").
 */
export function monogram(name: string): string {
  const words = name.trim().split(/[\s_-]+/).filter(Boolean);
  const first = words[0] ?? "";
  if (!/^[A-Za-z0-9]/.test(first)) return [...first].slice(0, 1).join("");
  const second = words[1];
  if (second) return (first.slice(0, 1) + second.slice(0, 1)).toUpperCase();
  if (first.length <= 3) return first;
  const capitals = first.match(/[A-Z]/g) ?? [];
  return capitals.length >= 2 ? capitals.slice(0, 2).join("") : first.slice(0, 1).toUpperCase();
}
