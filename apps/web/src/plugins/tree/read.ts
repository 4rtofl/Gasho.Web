// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Reads a tree as a plugin gave it: of the first parts or of revision 2, checked, with its nodes in their places.
import type { PluginAnyTree, PluginViewHeader } from "@gasho/protocol";
import { linkTree, type LinkedTree } from "./nodes";
import { treeProblem } from "./schema";
import { upgradeTree } from "./upgrade";

/** A tree a plugin gave, as the parts draw it. */
export interface ReadTree {
  tree?: LinkedTree;
  header?: PluginViewHeader;
  fill?: boolean;
  /** Why it cannot be drawn. */
  problem?: string;
}

/** Reads a tree of `revision`. `before`: the one it takes the place of, whose nodes it keeps where they are the same. */
export function readTree(given: PluginAnyTree, revision: number, before?: LinkedTree): ReadTree {
  try {
    const tree = upgradeTree(given, revision);
    const problem = treeProblem(tree);
    if (problem !== undefined) return { problem };
    return { tree: linkTree(tree, before), fill: tree.fill, ...(tree.header ? { header: tree.header } : {}) };
  } catch (e) {
    // Parts in parts, deeper than can be drawn.
    return { problem: e instanceof Error ? e.message : String(e) };
  }
}
