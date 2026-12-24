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
import { useMemo } from "react";
import type { PluginInfo, PluginUiEvent } from "@gasho/protocol";
import { useAppSelector } from "@/lib/store";
import { contributed } from "./contributed";
import { useContribution, type Contribution } from "./contributions";
import { hubRuns } from "./hub-views";
import { Origin } from "./origin";

/** The lists of Gasho's own the hub part adds to, by their key in `wasm.contributes`, and their place (WIT's). */
export const HUB_LISTS = {
  sessionCategories: "session-categories",
  worktreeGroupings: "worktree-groupings",
} as const;

export type HubList = keyof typeof HUB_LISTS;

/** The version of a plugin's hub part the lists go by: another one (its files changed) is asked for anew. */
export const hubVersion = (info: PluginInfo) => `hub:${info.hash ?? ""}`;

/** The plugins whose hub part adds to `list` (by `wasm.contributes`), in the plugins' order (by name). */
export function hubListPlugins(plugins: readonly PluginInfo[], list: HubList): PluginInfo[] {
  return plugins
    .filter((info) => hubRuns(info) && contributed(info, list).length > 0)
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"));
}

export function useHubListPlugins(list: HubList): PluginInfo[] {
  const plugins = useAppSelector((s) => s.plugins);
  return useMemo(() => hubListPlugins(plugins, list), [plugins, list]);
}

/** The label of what the plugin adds to `list` (its item of `contributes`), or its name. */
export const hubListLabel = (info: PluginInfo, list: HubList) => contributed(info, list)[0]?.label ?? info.manifest.name;

/** The hub part's tree for `list`, asked for anew when it changed; `error` when none came. */
export const useHubContribution = (info: PluginInfo, list: HubList): Contribution => useContribution(info, { place: HUB_LISTS[list] });

/** Tells the hub part that the person did something to what it added to `list`; rejects with why it failed. */
export const sendHubListEvent = (plugin: string, list: HubList, event: PluginUiEvent): Promise<void> => new Origin({ plugin, place: HUB_LISTS[list] }).send(event);
