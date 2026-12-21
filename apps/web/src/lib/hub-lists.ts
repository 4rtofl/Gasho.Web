// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the sidebar's lists take of the trees a plugin's hub part gives for them (WIT ui.contributions,
// 4rtofl/Gasho.Web#386): its groups, in the order of the tree, each with the sessions (session-categories) or the
// worktrees (worktree-groupings) in it, in the shape a web part's hook answers with (P17's categories, P18's), so that
// the sidebar checks and draws them as Gasho's own rows (lib/session-list, lib/worktree-groupings). Pure, so that it can
// be tested; plugins/hub-lists.tsx asks for the trees.
import type { PluginNode, PluginTree } from "@gasho/protocol";
import { worktreeKey } from "./sessions.ts";

/** A group of the tree: its id, title, on-drop and node key, and what it holds, in order. */
export interface TreeGroup {
  id: string;
  title: string;
  collapsed: boolean;
  onDrop?: string;
  key?: string;
  sessions: { machine: string; sessionId: string }[];
  worktrees: { machine: string; path: string }[];
}

/** The nodes `node` holds, by their index (only those before it, as the tree has them). */
function heldBy(node: PluginNode): number[] {
  const p = node.part;
  switch (p.tag) {
    case "stack":
    case "section":
    case "disclosure":
    case "form":
    case "group":
      return [...("trailing" in p.val ? p.val.trailing : []), ...p.val.children];
    case "scroll":
      return [p.val.child];
    case "rows":
      return p.val;
    case "tabs":
      return p.val.tabs.map((t) => t.child);
    case "row":
      return p.val.trailing;
    case "callout":
      return p.val.actions;
    case "empty":
      return p.val.action === undefined ? [] : [p.val.action];
    case "table":
      return p.val.rows.flat();
    case "board":
      return p.val.columns.flatMap((c) => c.cards);
    default:
      return [];
  }
}

/**
 * The groups of the tree from its root (the last node), in order; a group in another one is one of its own, after it.
 * What is in no group is left out (the sidebar puts it in 「その他」). A node is visited once, whatever the tree says.
 */
export function treeGroups(tree: PluginTree | undefined): TreeGroup[] {
  const nodes = tree?.nodes ?? [];
  if (nodes.length === 0) return [];
  const seen = new Set<number>();
  const out: TreeGroup[] = [];
  // Walks `i`, putting the items it finds in `into`.
  const walk = (i: number, into: TreeGroup | undefined) => {
    const node = nodes[i];
    if (!node || seen.has(i)) return;
    seen.add(i);
    const p = node.part;
    if (p.tag === "group") {
      const g: TreeGroup = {
        id: p.val.id,
        title: p.val.title,
        collapsed: p.val.collapsed,
        ...(p.val.onDrop !== undefined ? { onDrop: p.val.onDrop } : {}),
        ...(node.key !== undefined ? { key: node.key } : {}),
        sessions: [],
        worktrees: [],
      };
      out.push(g);
      for (const c of heldBy(node)) if (c < i) walk(c, g);
      return;
    }
    if (p.tag === "session-item") into?.sessions.push({ machine: p.val.machine, sessionId: p.val.sessionId });
    else if (p.tag === "worktree-item") into?.worktrees.push({ machine: p.val.machine, path: p.val.path });
    for (const c of heldBy(node)) if (c < i) walk(c, into);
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

/**
 * The groups as P17's categories (the answer of a web part's useCategories). Under a session, as in the list of plugin
 * API 1.x, the name of its worktree (its branch, or its folder's name) when the group's sessions are not all in one.
 */
export function sessionCategoriesOf(groups: readonly TreeGroup[], worktreeOf: (machine: string, sessionId: string) => ListWorktree | undefined) {
  return groups.map((g) => {
    const placed = g.sessions.map((s) => ({ ...s, worktree: worktreeOf(s.machine, s.sessionId) }));
    const spread = new Set(placed.map((s) => s.worktree?.key)).size > 1;
    return {
      id: g.id,
      title: g.title,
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
  return groups.map((g) => ({ id: g.id, title: g.title, worktrees: g.worktrees.map((w) => ({ key: worktreeKey(w.machine, w.path) })) }));
}

/** The working server and folder of a worktree's key (worktreeKey). */
export function worktreeOfKey(key: string): { machine: string; path: string } | undefined {
  const at = key.indexOf("\u001f");
  return at < 0 ? undefined : { machine: key.slice(0, at), path: key.slice(at + 1) };
}
