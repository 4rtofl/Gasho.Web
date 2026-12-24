// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's worktrees in the categories of a plugin's grouping (docs/plugins.md, P18). The groupings of the loaded
// plugins are offered in the menu of the list, and the one picked is kept in this browser (lib/session-list-prefs).
// Its hook runs once, out of sight (PluginWorktreeGroupingProbe, beside P17's), in its plugin's scope and error
// boundary; what it answers is checked (lib/worktree-groupings) and published here, and the sidebar draws that, outside
// the boundary: an error of the plugin's brings Gasho's own list of worktrees back, and one of Gasho's is not taken for
// the plugin's. Its useOnMove, if it has one, is called with it, and the function it gives is kept here for the
// sidebar to call when a row is dropped in another category (moveWorktree). Gasho's own groupings (lib/worktree-groupings,
// BUILTIN_GROUPINGS) are offered first, and published as a plugin's are (BuiltinProbe), so that the sidebar draws, holds
// and keeps the order of theirs as it does a plugin's. Of those, 「手で決めた状態」 keeps where a row is dropped on the Gasho
// server (worktree.place), as a plugin's useOnMove would. A plugin's hub part (plugin API 2) gives one grouping as a tree
// (HubProbe, plugins/hub-lists.tsx) in place of its web part's, published here as theirs are; a worktree dropped in one
// of its groups is told to the hub part, with the group's on-drop.
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { WorktreeGrouping, WorktreeListContext, WorktreeMove } from "@gasho/plugin-sdk";
import type { PluginInfo } from "@gasho/protocol";
import { treeGroups, worktreeCategoriesOf, worktreeOfKey, type TreeGroup } from "@/lib/hub-lists";
import { placementOf } from "@/lib/grouping-manual";
import { countChange, MAX_CHANGES } from "@/lib/session-list";
import { chooseGrouping, useGroupingChoice } from "@/lib/session-list-prefs";
import { placeWorktree, useAppSelector } from "@/lib/store";
import {
  BUILTIN,
  BUILTIN_VERSION,
  builtinGrouping,
  isOffered,
  effectiveChoice,
  groupingKey,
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
import { Part } from "./parts";
import { usePluginRegistry, type PluginPart } from "./registry";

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

/** What the useOnMove of the grouping in use gave when the probe was drawn last. */
let mover: { plugin: string; version: string; grouping: string; onMove: unknown } | undefined;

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

/** The groupings offered (Gasho's own and those of the loaded web parts), what was picked here, and the grouping to use. */
function useChoice(parts: PluginPart[], hubs: PluginInfo[]): { options: GroupingOption[]; stored: GroupingChoice | undefined; choice: GroupingChoice | undefined; data: BuiltinData } {
  const stored = useGroupingChoice();
  const data = useBuiltinData();
  const byHub = new Set(hubs.map((h) => h.id));
  const options = groupingOptions(
    [
      ...hubs.map((h) => ({ id: h.id, name: h.manifest.name, groupings: [{ id: HUB_GROUPING, label: hubListLabel(h, "worktreeGroupings") }] })),
      ...parts.flatMap((p) =>
        p.def.worktreeGroupings?.length && !byHub.has(p.info.id) ? [{ id: p.info.id, name: p.info.manifest.name, groupings: p.def.worktreeGroupings }] : [],
      ),
    ],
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
   * While the grouping in use has useOnMove: tells its plugin that a worktree was dropped in another category. Rejects
   * with what to tell the person when it failed.
   */
  move?: (move: WorktreeMove) => Promise<void>;
}

export function useWorktreeGroupings(): WorktreeGroupings {
  const { infos, parts, errors } = usePluginRegistry();
  const synced = useAppSelector((s) => s.synced);
  const list = usePublished();
  const hubs = useHubListPlugins("worktreeGroupings");
  const byHub = new Set(hubs.map((h) => h.id));
  const { options, choice, data } = useChoice(parts, hubs);
  const mode = worktreeListMode(
    choice,
    {
      known: synced,
      infos: infos.map((i) => ({ id: i.id, enabled: i.enabled, hash: i.hash, web: i.web, name: i.manifest.name })),
      parts: [
        ...hubs.map((h) => ({ id: h.id, version: hubVersion(h), name: h.manifest.name, groupings: [HUB_GROUPING] })),
        ...parts
          .filter((p) => !byHub.has(p.info.id))
          .map((p) => ({ id: p.info.id, version: p.version, name: p.info.manifest.name, groupings: (p.def.worktreeGroupings ?? []).map((g) => g.id) })),
      ],
      errors,
    },
    list,
    data,
  );
  const picked = typeof choice === "object" ? options.find((o) => o.plugin === choice.plugin && o.grouping === choice.grouping)?.key : undefined;
  const pick = (key: string | undefined) => {
    const o = options.find((x) => x.key === key);
    chooseGrouping(o ? { plugin: o.plugin, grouping: o.grouping } : "none");
  };
  const shown = mode.kind === "grouped" ? mode : undefined;
  const movable =
    shown &&
    (shown.plugin === BUILTIN
      ? builtinGrouping(shown.grouping)?.movable
      : byHub.has(shown.plugin)
        ? true
        : parts.find((p) => p.info.id === shown.plugin)?.def.worktreeGroupings?.find((g) => g.id === shown.grouping)?.useOnMove);
  return { options, picked, pick, mode, ...(shown && movable ? { move: (m: WorktreeMove) => moveWorktree(shown.plugin, shown.grouping, m) } : {}) };
}

/** Calls the function that the useOnMove of a grouping gave, if that grouping is the one in use. */
async function moveWorktree(plugin: string, grouping: string, move: WorktreeMove): Promise<void> {
  const m = mover;
  if (m?.plugin !== plugin || m.grouping !== grouping) throw new Error("この分け方では、worktree を移せません。");
  if (typeof m.onMove !== "function") throw new Error("useOnMove が関数を返していません。");
  await (m.onMove as (move: WorktreeMove) => unknown)(move);
}

/**
 * Runs the hook of the grouping in use with `ctx` (App makes it from the worktrees it lists), unless `off`: the sidebar
 * shows P17's list of sessions instead. While nothing was ever picked here, the first grouping offered is kept as
 * picked, so that the next page waits for it rather than showing the worktrees ungrouped first.
 */
export function PluginWorktreeGroupingProbe({ ctx, off }: { ctx: WorktreeListContext; off: boolean }) {
  const { parts } = usePluginRegistry();
  const hubs = useHubListPlugins("worktreeGroupings");
  const { stored, choice, data } = useChoice(parts, hubs);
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
  if (hub) return choice.grouping === HUB_GROUPING ? <HubProbe key={hubVersion(hub)} info={hub} ctx={ctx} /> : null;
  const part = parts.find((p) => p.info.id === choice.plugin);
  const grouping = part?.def.worktreeGroupings?.find((g) => g.id === choice.grouping);
  if (!part || !grouping) return null;
  return (
    // Another grouping starts afresh: its own hooks, and its own boundary (one that threw does not keep the next out).
    <Part key={groupingKey(part.info.id, grouping.id)} part={part} bare fallback={<Failed part={part} grouping={grouping.id} />}>
      {/* A hook that suspends waits here, not in a boundary of Gasho's (there is none: the page would go blank). */}
      <Suspense fallback={null}>
        <Probe part={part} grouping={grouping} ctx={ctx} />
      </Suspense>
    </Part>
  );
}

function Probe({ part, grouping, ctx }: { part: PluginPart; grouping: WorktreeGrouping; ctx: WorktreeListContext }) {
  const categories = normalizeWorktreeCategories(grouping.useCategories(ctx), ctx);
  // A hook: a grouping of one version has it or not on every draw (Part draws the probe anew for another version).
  const onMove: unknown = grouping.useOnMove?.(ctx);
  const json = JSON.stringify(categories);
  const plugin = part.info.id;
  const version = part.version;
  const id = grouping.id;
  const label = grouping.label;
  // When the answer changed last: a hook that answers anew each time it is called would publish without end.
  const changes = useRef<number[]>([]);
  useLayoutEffect(() => {
    const now = published;
    if (now && !("failed" in now) && now.plugin === plugin && now.version === version && now.grouping === id && now.json === json) return;
    const counted = countChange(changes.current, performance.now());
    changes.current = counted.times;
    if (counted.tooMany) {
      throw new Error(`サイドバーの worktree の分け方「${label}」が、1秒に${MAX_CHANGES}回より多く変わりました。useCategories が、同じ worktree に違う答えを返しています。`);
    }
    publish({ plugin, version, grouping: id, categories, json });
  });
  useLayoutEffect(() => {
    mover = grouping.useOnMove ? { plugin, version, grouping: id, onMove } : undefined;
  });
  // Another grouping picked, the plugin disabled, removed, or replaced by another version: its categories go with it.
  useLayoutEffect(
    () => () => {
      unpublish(plugin, version, id);
      if (mover?.plugin === plugin && mover.version === version && mover.grouping === id) mover = undefined;
    },
    [plugin, version, id],
  );
  return null;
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
      if (error !== undefined) publish({ plugin, version, grouping: HUB_GROUPING, failed: true });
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

/** The grouping's hook threw (the boundary tells the plugins screen why): the sidebar goes back to Gasho's own list. */
function Failed({ part, grouping }: { part: PluginPart; grouping: string }) {
  const plugin = part.info.id;
  const version = part.version;
  useLayoutEffect(() => {
    publish({ plugin, version, grouping, failed: true });
    return () => unpublish(plugin, version, grouping);
  }, [plugin, version, grouping]);
  return null;
}
