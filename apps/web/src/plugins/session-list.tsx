// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's sessions in a plugin's categories (P17). A plugin's hub part gives them as a tree (HubProbe,
// plugins/hub-lists.ts), out of sight; what it gives is checked (lib/session-list) and published here, and the sidebar
// draws that. While none comes, Gasho's list of worktrees shows.
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { PluginInfo } from "@gasho/protocol";
import { followMoved, sessionCategoriesOf, treeGroups } from "@/lib/hub-lists";
import { normalizeCategories, sessionKey, sessionListMode, type PublishedList, type SessionListMode } from "@/lib/session-list";
import { rememberList, useRememberedList } from "@/lib/session-list-prefs";
import type { SessionListContext } from "@/lib/sidebar-lists";
import { useAppSelector } from "@/lib/store";
import { contributed } from "./contributed";
import { hubVersion, useHubContribution, useHubListPlugins } from "./hub-lists";

let published: PublishedList | undefined;
const listeners = new Set<() => void>();

function publish(next: PublishedList | undefined): void {
  if (published === next) return;
  published = next;
  for (const l of listeners) l();
}

/** Takes back what a version of a plugin published, unless another has published since. */
function unpublish(plugin: string, version: string): void {
  if (published?.plugin === plugin && published.version === version) publish(undefined);
}

function usePublished(): PublishedList | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => published,
  );
}

/** Which list the sidebar shows, and whether the tabs above a session leave out its worktree's sessions. */
export function useSessionListMode(): SessionListMode {
  const synced = useAppSelector((s) => s.synced);
  const list = usePublished();
  const remembered = useRememberedList();
  // The plugin's whose list is used: the first with one.
  const [hub] = useHubListPlugins("sessionCategories");
  return sessionListMode(
    { known: synced, ...(hub ? { list: { id: hub.id, name: hub.manifest.name, version: hubVersion(hub), hideTabs: hidesTabs(hub) } } : {}) },
    list,
    remembered,
  );
}

/**
 * Asks the first plugin with a session list for its categories, of `ctx` (App makes it from the sessions). Also keeps
 * which plugin's list was shown, so that the next page waits for it (session-list-prefs).
 */
export function PluginSessionListProbe({ ctx }: { ctx: SessionListContext }) {
  const [hub] = useHubListPlugins("sessionCategories");
  const mode = useSessionListMode();
  const shown = mode.kind === "plugin" ? mode.plugin : undefined;
  const hideTabs = mode.kind === "plugin" && mode.hideTabs;
  const forget = mode.kind === "gasho" && mode.forget;
  useEffect(() => {
    if (shown) rememberList({ plugin: shown, hideTabs });
    else if (forget) rememberList(undefined);
  }, [shown, hideTabs, forget]);
  return hub ? <HubProbe key={hubVersion(hub)} info={hub} ctx={ctx} /> : null;
}

/** Whether the tabs above a session leave out its worktree's sessions while the hub part's list shows (contributes). */
const hidesTabs = (info: PluginInfo) => contributed(info, "sessionCategories")[0]?.hideSessionTabs === true;

/** Publishes the categories a plugin's hub part gives for session-categories. */
function HubProbe({ info, ctx }: { info: PluginInfo; ctx: SessionListContext }) {
  const { tree, revision, error } = useHubContribution(info, "sessionCategories");
  const plugin = info.id;
  const version = hubVersion(info);
  const categories = useMemo(() => {
    if (!tree) return undefined;
    const worktrees = new Map(ctx.worktrees.map((w) => [w.key, w]));
    const placed = new Map(ctx.sessions.map((s) => [sessionKey(s.machine.id, s.session.sessionId), worktrees.get(s.worktree)]));
    return normalizeCategories(
      sessionCategoriesOf(followMoved(treeGroups(tree, revision), ctx.machines), (machine, sessionId) => placed.get(sessionKey(machine, sessionId))),
      ctx,
    );
  }, [tree, revision, ctx]);
  useLayoutEffect(() => {
    if (!categories) {
      // None came: the sidebar goes back to the worktrees, and tells why.
      if (error !== undefined) publish({ plugin, version, failed: error });
      return;
    }
    const json = JSON.stringify(categories);
    const now = published;
    if (now && !("failed" in now) && now.plugin === plugin && now.version === version && now.json === json) return;
    publish({ plugin, version, hideTabs: hidesTabs(info), categories, json });
  }, [categories, error, plugin, version, info]);
  useLayoutEffect(() => () => unpublish(plugin, version), [plugin, version]);
  return null;
}
