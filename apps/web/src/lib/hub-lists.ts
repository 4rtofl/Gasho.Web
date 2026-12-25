// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the sidebar's lists take of the trees a plugin's hub part gives for them (WIT ui.contributions,
// 4rtofl/Gasho.Web#386): its groups, in the order of the tree, each with the sessions (session-categories) or the
// worktrees (worktree-groupings) in it, in the shape a web part's hook answers with (P17's categories, P18's), so that
// the sidebar checks and draws them as Gasho's own rows (lib/session-list, lib/worktree-groupings). Pure, so that it can
// be tested; plugins/hub-lists.tsx asks for the trees.
import type { MachineInfo, PluginAnyTree } from "@gasho/protocol";
import { heldBy, knownPart2 } from "../plugins/tree/schema.ts";
import { upgradeTree } from "../plugins/tree/upgrade.ts";
import { movedSession, worktreeKey } from "./sessions.ts";

/** A group of the tree: its id, what its heading tells, its on-drop and node key, and what it holds, in order. */
export interface TreeGroup {
  id: string;
  title: string;
  subtitle?: string;
  tooltip?: string;
  /** The worktree the 「＋」 of its heading starts a session in. */
  launch?: { machine: string; path: string };
  collapsed: boolean;
  onDrop?: string;
  key?: string;
  sessions: { machine: string; sessionId: string }[];
  worktrees: { machine: string; path: string }[];
}

/**
 * The groups of the tree from its root (the last node), in order; a group in another one is one of its own, after it.
 * What is in no group is left out (the sidebar puts it in 「その他」). A node is visited once, whatever the tree says.
 * `revision`: that of the tree's parts.
 */
export function treeGroups(tree: PluginAnyTree | undefined, revision = 1): TreeGroup[] {
  const nodes = tree ? upgradeTree(tree, revision).nodes : [];
  if (nodes.length === 0) return [];
  const seen = new Set<number>();
  const out: TreeGroup[] = [];
  // Walks `i`, putting the items it finds in `into`.
  const walk = (i: number, into: TreeGroup | undefined) => {
    const node = nodes[i];
    if (!node || seen.has(i)) return;
    seen.add(i);
    const p = node.part;
    // A part of a newer revision holds nothing this screen knows.
    const held = knownPart2(p) ? heldBy(p) : [];
    if (p.tag === "group") {
      const g: TreeGroup = {
        id: p.val.id,
        title: p.val.title,
        ...(p.val.subtitle !== undefined ? { subtitle: p.val.subtitle } : {}),
        ...(p.val.tooltip !== undefined ? { tooltip: p.val.tooltip } : {}),
        ...(p.val.launch ? { launch: p.val.launch } : {}),
        collapsed: p.val.collapsed,
        ...(p.val.onDrop !== undefined ? { onDrop: p.val.onDrop } : {}),
        ...(node.key !== undefined ? { key: node.key } : {}),
        sessions: [],
        worktrees: [],
      };
      out.push(g);
      for (const c of held) if (c < i) walk(c, g);
      return;
    }
    if (p.tag === "session-item") into?.sessions.push({ machine: p.val.machine, sessionId: p.val.sessionId });
    else if (p.tag === "worktree-item") into?.worktrees.push({ machine: p.val.machine, path: p.val.path });
    for (const c of held) if (c < i) walk(c, into);
  };
  walk(nodes.length - 1, undefined);
  return out;
}

/** A worktree of the sidebar's list, as session-categories reads it. */
interface ListWorktree {
  key: string;
  path: string;
  branch?: string;
}

const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** What a group's heading tells, as P17's and P18's categories say it (which drop a `launch` the list does not know). */
const headingOf = ({ id, title, subtitle, tooltip, launch }: TreeGroup) => ({
  id,
  title,
  ...(subtitle !== undefined ? { description: subtitle } : {}),
  ...(tooltip !== undefined ? { hint: tooltip } : {}),
  ...(launch ? { launch: worktreeKey(launch.machine, launch.path) } : {}),
});

/**
 * The groups with each session that /clear gave a new id since (see movedSession) under the id it runs under now: the
 * hub part answers a moment after the list of sessions changed, and until then its tree has the id of before.
 */
export function followMoved(groups: readonly TreeGroup[], machines: readonly MachineInfo[]): TreeGroup[] {
  const byId = new Map(machines.map((m) => [m.id, m]));
  return groups.map((g) => ({
    ...g,
    sessions: g.sessions.map((s) => ({ ...s, sessionId: movedSession(byId.get(s.machine), s.sessionId)?.sessionId ?? s.sessionId })),
  }));
}

/**
 * The groups as P17's categories (the answer of a web part's useCategories). Under a session, as in the list of plugin
 * API 1.x, the name of its worktree (its branch, or its folder's name) when the group's sessions are not all in one.
 */
export function sessionCategoriesOf(groups: readonly TreeGroup[], worktreeOf: (machine: string, sessionId: string) => ListWorktree | undefined) {
  return groups.map((g) => {
    const placed = g.sessions.map((s) => ({ ...s, worktree: worktreeOf(s.machine, s.sessionId) }));
    const spread = new Set(placed.map((s) => s.worktree?.key)).size > 1;
    return {
      ...headingOf(g),
      sessions: placed.map((s) => ({
        machine: s.machine,
        sessionId: s.sessionId,
        ...(spread && s.worktree ? { description: s.worktree.branch ?? basename(s.worktree.path) } : {}),
      })),
    };
  });
}

/** The groups as P18's categories (the answer of a grouping's useCategories). */
export function worktreeCategoriesOf(groups: readonly TreeGroup[]) {
  return groups.map((g) => ({ ...headingOf(g), worktrees: g.worktrees.map((w) => ({ key: worktreeKey(w.machine, w.path) })) }));
}

/** The working server and folder of a worktree's key (worktreeKey). */
export function worktreeOfKey(key: string): { machine: string; path: string } | undefined {
  const at = key.indexOf("\u001f");
  return at < 0 ? undefined : { machine: key.slice(0, at), path: key.slice(at + 1) };
}
