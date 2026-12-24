// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What plugins' hub parts add to the sidebar's lists (WIT ui.contributions, 4rtofl/Gasho.Web#386): the sessions in
// their categories (place "session-categories", in place of P17's web part) and a grouping of the worktrees
// ("worktree-groupings", P18's). The screen asks for them only where gasho-plugin.json `wasm.contributes` names them
// (sessionCategories, worktreeGroupings), from the hub part while the Gasho server runs it (PluginInfo.hub), again when
// it says they changed (plugin.view.refresh without `machine`) and when the connection comes back. The sidebar draws
// their groups as Gasho's own rows (plugins/session-list.tsx, plugins/worktree-groupings.tsx); a worktree dropped in a
// group is told to the hub part (plugin.view.event with the place, the group's on-drop and a drop).
import { useEffect, useMemo, useState } from "react";
import type { PluginAnyTree, PluginInfo, PluginUiEvent } from "@gasho/protocol";
import { isDesktop } from "@/lib/media";
import { onConnected, onHubMessage, useAppSelector } from "@/lib/store";
import { hubRuns } from "./hub-views";
import { browserSettings } from "./sdk";
import { TOLD_REVISION } from "./tree";
import { ask, doOnScreen, newId } from "./views";

/** The lists of Gasho's own the hub part adds to, by their key in `wasm.contributes`, and their place (WIT's). */
export const HUB_LISTS = {
  sessionCategories: "session-categories",
  worktreeGroupings: "worktree-groupings",
} as const;

export type HubList = keyof typeof HUB_LISTS;

/** How long gasho-hub may take to answer for a tree (gasho-plugin-host cuts it at 5 s), and for an event (60 s). */
const TREE_MS = 15_000;
const EVENT_MS = 75_000;

/** The version of a plugin's hub part the lists go by: another one (its files changed) is asked for anew. */
export const hubVersion = (info: PluginInfo) => `hub:${info.hash ?? ""}`;

/** The plugins whose hub part adds to `list` (by `wasm.contributes`), in the plugins' order (by name). */
export function hubListPlugins(plugins: readonly PluginInfo[], list: HubList): PluginInfo[] {
  return plugins
    .filter((info) => hubRuns(info) && (info.manifest.wasm?.contributes?.[list]?.length ?? 0) > 0)
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"));
}

export function useHubListPlugins(list: HubList): PluginInfo[] {
  const plugins = useAppSelector((s) => s.plugins);
  return useMemo(() => hubListPlugins(plugins, list), [plugins, list]);
}

/** The label of what the plugin adds to `list` (its item of `contributes`), or its name. */
export const hubListLabel = (info: PluginInfo, list: HubList) => info.manifest.wasm?.contributes?.[list]?.[0]?.label ?? info.manifest.name;

/** A tree of the hub part, and the revision of its parts. */
export interface HubContribution {
  tree?: PluginAnyTree;
  revision?: number;
  error?: string;
}

/** The hub part's tree for `list`, asked for anew when it changed; `error` when none came. */
export function useHubContribution(info: PluginInfo, list: HubList): HubContribution {
  const plugin = info.id;
  const place = HUB_LISTS[list];
  const settings = JSON.stringify(browserSettings(info));
  const [got, setGot] = useState<HubContribution>({});
  useEffect(() => {
    let asked = 0;
    let live = true;
    const read = async () => {
      const n = ++asked;
      const r = await ask(
        {
          type: "plugin.view.contributions",
          requestId: newId("c"),
          plugin,
          place,
          app: { kind: "web", revision: TOLD_REVISION, narrow: !isDesktop(), settings: JSON.parse(settings) as Record<string, unknown> },
        },
        "plugin.view.tree",
        TREE_MS,
      );
      if (!live || n !== asked) return;
      if (r?.tree) setGot({ tree: r.tree, revision: r.revision ?? 1 });
      else setGot({ error: r?.error ?? "プラグインの一覧が届きませんでした。" });
    };
    void read();
    const stop = onHubMessage((m) => {
      if (m.type === "plugin.view.refresh" && m.plugin === plugin && m.machine === undefined) void read();
    });
    const stopConnected = onConnected(() => void read());
    return () => {
      live = false;
      stop();
      stopConnected();
    };
  }, [plugin, place, settings]);
  return got;
}

/** Tells the hub part that the person did something to what it added to `list`; rejects with why it failed. */
export async function sendHubListEvent(plugin: string, list: HubList, event: PluginUiEvent): Promise<void> {
  const r = await ask({ type: "plugin.view.event", requestId: newId("e"), plugin, place: HUB_LISTS[list], event }, "plugin.view.result", EVENT_MS);
  if (!r) throw new Error("応答がありませんでした。");
  if (r.error !== undefined) throw new Error(r.error);
  if (r.screen?.length) doOnScreen(plugin, undefined, undefined, r.screen);
}
