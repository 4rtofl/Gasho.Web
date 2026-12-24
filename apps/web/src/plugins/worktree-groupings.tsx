// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's worktrees in categories (P18): those of one of Gasho's own groupings (lib/worktree-groupings,
// BUILTIN_GROUPINGS), offered first in the menu of the list, or of a plugin's, which its hub part gives as a tree
// (plugins/hub-lists.ts). The one picked is kept in this browser (lib/session-list-prefs). Its categories are worked out
// once, out of sight (PluginWorktreeGroupingProbe), checked (lib/worktree-groupings) and published here, and the sidebar
// draws that; while a plugin's do not come, Gasho's own list of worktrees shows. A row dropped in another category goes
// to `mover`: 「手で決めた状態」 keeps it on the Gasho server (worktree.place), and a plugin's hub part is told of it, with
// the group's on-drop.
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { PluginInfo } from "@gasho/protocol";
import { treeGroups, worktreeCategoriesOf, worktreeOfKey, type TreeGroup } from "@/lib/hub-lists";
import { placementOf } from "@/lib/grouping-manual";
import { chooseGrouping, useGroupingChoice } from "@/lib/session-list-prefs";
import type { WorktreeListContext, WorktreeMove } from "@/lib/sidebar-lists";
import { placeWorktree, useAppSelector } from "@/lib/store";
import {
  BUILTIN,
  BUILTIN_VERSION,
  builtinGrouping,
  isOffered,
  effectiveChoice,
  groupingOptions,
  normalizeWorktreeCategories,
  worktreeListMode,
  type GroupingChoice,
  type GroupingOption,
  type BuiltinData,
  type BuiltinGrouping,
  type PublishedGrouping,
  type WorktreeListMode,
} from "@/lib/worktree-groupings";
import { HUB_LISTS, hubListLabel, hubVersion, sendHubListEvent, useHubContribution, useHubListPlugins } from "./hub-lists";

let published: PublishedGrouping | undefined;
const listeners = new Set<() => void>();

function publish(next: PublishedGrouping | undefined): void {
  if (published === next) return;
  published = next;
  for (const l of listeners) l();
}

/** Takes back what a grouping of a version of a plugin published, unless another has published since. */
function unpublish(plugin: string, version: string, grouping: string): void {
  if (published?.plugin === plugin && published.version === version && published.grouping === grouping) publish(undefined);
}

/** The id of the grouping a plugin's hub part gives (its item of `contributes` has the place's). */
const HUB_GROUPING = HUB_LISTS.worktreeGroupings;

/** Where a row dropped in another category goes, of the grouping in use. */
let mover: { plugin: string; version: string; grouping: string; onMove: (move: WorktreeMove) => Promise<void> } | undefined;

function usePublished(): PublishedGrouping | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => published,
  );
}

/** What Gasho's own groupings get from the Gasho server. */
function useBuiltinData(): BuiltinData {
  const headings = useAppSelector((s) => s.server?.headings);
  return useMemo(() => (headings ? { headings } : {}), [headings]);
}

/** The groupings offered (Gasho's own and the plugins'), what was picked here, and the grouping to use. */
function useChoice(hubs: PluginInfo[]): { options: GroupingOption[]; stored: GroupingChoice | undefined; choice: GroupingChoice | undefined; data: BuiltinData } {
  const stored = useGroupingChoice();
  const data = useBuiltinData();
  const options = groupingOptions(
    hubs.map((h) => ({ id: h.id, name: h.manifest.name, groupings: [{ id: HUB_GROUPING, label: hubListLabel(h, "worktreeGroupings") }] })),
    data,
  );
  return { options, stored, choice: effectiveChoice(stored, options), data };
}

export interface WorktreeGroupings {
  /** The groupings offered in the menu of the list. */
  options: GroupingOption[];
  /** The key of the grouping in use, which the menu checks; undefined: "分けない". */
  picked?: string;
  /** Picks the grouping with that key, or none (undefined). */
  pick: (key: string | undefined) => void;
  /** Which list of worktrees the sidebar shows. */
  mode: WorktreeListMode;
  /**
   * While rows can be dropped in another category of the grouping in use: tells it that one was. Rejects with what to tell
   * the person when it failed.
   */
  move?: (move: WorktreeMove) => Promise<void>;
}

export function useWorktreeGroupings(): WorktreeGroupings {
  const synced = useAppSelector((s) => s.synced);
  const list = usePublished();
  const hubs = useHubListPlugins("worktreeGroupings");
  const { options, choice, data } = useChoice(hubs);
  const mode = worktreeListMode(
    choice,
    { known: synced, parts: hubs.map((h) => ({ id: h.id, version: hubVersion(h), name: h.manifest.name, groupings: [HUB_GROUPING] })) },
    list,
    data,
  );
  const picked = typeof choice === "object" ? options.find((o) => o.plugin === choice.plugin && o.grouping === choice.grouping)?.key : undefined;
  const pick = (key: string | undefined) => {
    const o = options.find((x) => x.key === key);
    chooseGrouping(o ? { plugin: o.plugin, grouping: o.grouping } : "none");
  };
  const shown = mode.kind === "grouped" ? mode : undefined;
  // A plugin's takes any: a group without on-drop says that it does not.
  const movable = shown && (shown.plugin !== BUILTIN || builtinGrouping(shown.grouping)?.movable);
  return { options, picked, pick, mode, ...(shown && movable ? { move: (m: WorktreeMove) => moveWorktree(shown.plugin, shown.grouping, m) } : {}) };
}

/** Tells a grouping, if it is the one in use, that a worktree was dropped in another category. */
async function moveWorktree(plugin: string, grouping: string, move: WorktreeMove): Promise<void> {
  const m = mover;
  if (m?.plugin !== plugin || m.grouping !== grouping) throw new Error("この分け方では、worktree を移せません。");
  await m.onMove(move);
}

/**
 * Works out the categories of the grouping in use, of `ctx` (App makes it from the worktrees it lists), unless `off`: the sidebar
 * shows P17's list of sessions instead. While nothing was ever picked here, the first grouping offered is kept as
 * picked, so that the next page waits for it rather than showing the worktrees ungrouped first.
 */
export function PluginWorktreeGroupingProbe({ ctx, off }: { ctx: WorktreeListContext; off: boolean }) {
  const hubs = useHubListPlugins("worktreeGroupings");
  const { stored, choice, data } = useChoice(hubs);
  // effectiveChoice makes the choice anew each time: the effect goes by its parts.
  const first = stored === undefined && typeof choice === "object" ? choice : undefined;
  const firstPlugin = first?.plugin;
  const firstGrouping = first?.grouping;
  useEffect(() => {
    if (firstPlugin !== undefined && firstGrouping !== undefined) chooseGrouping({ plugin: firstPlugin, grouping: firstGrouping });
  }, [firstPlugin, firstGrouping]);
  if (off || typeof choice !== "object") return null;
  if (choice.plugin === BUILTIN) {
    const own = builtinGrouping(choice.grouping);
    return own && isOffered(own, data) ? <BuiltinProbe key={own.id} grouping={own} ctx={ctx} data={data} /> : null;
  }
  const hub = hubs.find((h) => h.id === choice.plugin);
  return hub && choice.grouping === HUB_GROUPING ? <HubProbe key={hubVersion(hub)} info={hub} ctx={ctx} /> : null;
}

/** Publishes the groups a plugin's hub part gives for worktree-groupings; a worktree dropped in one goes to its on-drop. */
function HubProbe({ info, ctx }: { info: PluginInfo; ctx: WorktreeListContext }) {
  const { tree, revision, error } = useHubContribution(info, "worktreeGroupings");
  const plugin = info.id;
  const version = hubVersion(info);
  const groups = useMemo(() => (tree ? treeGroups(tree, revision) : undefined), [tree, revision]);
  const categories = useMemo(() => groups && normalizeWorktreeCategories(worktreeCategoriesOf(groups), ctx), [groups, ctx]);
  useLayoutEffect(() => {
    if (!categories) {
      if (error !== undefined) publish({ plugin, version, grouping: HUB_GROUPING, failed: error });
      return;
    }
    const json = JSON.stringify(categories);
    const now = published;
    if (now && !("failed" in now) && now.plugin === plugin && now.version === version && now.grouping === HUB_GROUPING && now.json === json) return;
    publish({ plugin, version, grouping: HUB_GROUPING, categories, json });
  }, [categories, error, plugin, version]);
  useLayoutEffect(() => {
    mover = { plugin, version, grouping: HUB_GROUPING, onMove: (m: WorktreeMove) => dropInGroup(plugin, groups ?? [], m) };
  });
  useLayoutEffect(
    () => () => {
      unpublish(plugin, version, HUB_GROUPING);
      if (mover?.plugin === plugin && mover.version === version && mover.grouping === HUB_GROUPING) mover = undefined;
    },
    [plugin, version],
  );
  return null;
}

/** Tells the hub part that a worktree was dropped in one of its groups (a drop, to the group's on-drop). */
async function dropInGroup(plugin: string, groups: readonly TreeGroup[], move: WorktreeMove): Promise<void> {
  const group = move.to === null ? undefined : groups.find((g) => g.id === move.to);
  const worktree = worktreeOfKey(move.worktree);
  if (!group?.onDrop || !worktree) throw new Error("この分け方では、ここに worktree を移せません。");
  await sendHubListEvent(plugin, "worktreeGroupings", {
    action: group.onDrop,
    ...(group.key !== undefined ? { key: group.key } : {}),
    value: { tag: "drop", val: { tag: "worktree", val: worktree } },
  });
}

/**
 * Keeps on the Gasho server where the row of a worktree of `ctx` was dropped (「手で決めた状態」): under the heading, or
 * under none for 「その他」. Every browser gets the machine again before the answer comes.
 */
async function placeDropped(move: WorktreeMove, ctx: WorktreeListContext): Promise<void> {
  const at = placementOf(move, ctx);
  if (!at) throw new Error("その worktree は一覧にありません。");
  const r = await placeWorktree(at.machine, at.path, at.heading);
  if (!r.ok) throw new Error(r.error ?? "保存できませんでした。");
}

/** Works out the categories of one of Gasho's own groupings, and publishes them as a plugin's. */
function BuiltinProbe({ grouping, ctx, data }: { grouping: BuiltinGrouping; ctx: WorktreeListContext; data: BuiltinData }) {
  const id = grouping.id;
  const categories = useMemo(() => normalizeWorktreeCategories(grouping.categories(ctx, data), ctx), [grouping, ctx, data]);
  useLayoutEffect(() => {
    const json = JSON.stringify(categories);
    const now = published;
    if (now && !("failed" in now) && now.plugin === BUILTIN && now.grouping === id && now.json === json) return;
    publish({ plugin: BUILTIN, version: BUILTIN_VERSION, grouping: id, categories, json });
  });
  useLayoutEffect(() => {
    mover = grouping.movable ? { plugin: BUILTIN, version: BUILTIN_VERSION, grouping: id, onMove: (m: WorktreeMove) => placeDropped(m, ctx) } : undefined;
  });
  useLayoutEffect(
    () => () => {
      unpublish(BUILTIN, BUILTIN_VERSION, id);
      if (mover?.plugin === BUILTIN && mover.grouping === id) mover = undefined;
    },
    [id],
  );
  return null;
}
