// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Draws a node of a tree with the component of its part. The components are in a file for each kind of part, and draw
// the nodes they hold with this one: which is why PARTS is made when the first node is drawn, and not before.
import { memo, type ComponentType } from "react";
import { choosingParts } from "./choosing";
import { gashoParts } from "./gasho";
import { layoutParts } from "./layout";
import { listParts } from "./lists";
import type { PartTag, TreeNode } from "./nodes";
import { pressedParts } from "./pressed";
import { shownParts } from "./shown";
import { typingParts } from "./typing";

export type Parts = { [T in PartTag]?: ComponentType<{ node: TreeNode<T> }> };

let made: Parts | undefined;
const parts = (): Parts => (made ??= { ...layoutParts, ...shownParts, ...pressedParts, ...choosingParts, ...typingParts, ...listParts, ...gashoParts });

/** What a node of a part of a newer revision shows. */
export const UNKNOWN_PART = "この部品は、この版の Gasho では出せません";

/** Drawn again only when the node changed: the same node is the same object in the next tree (nodes.ts). */
export const NodeView = memo(function NodeView({ node }: { node: TreeNode }) {
  const Part = node.tag !== undefined ? (parts()[node.tag] as ComponentType<{ node: TreeNode }> | undefined) : undefined;
  if (Part) return <Part node={node} />;
  return (
    <div data-part="unknown" className="rounded-lg border border-dashed border-border px-2.5 py-1.5 text-xs text-muted-foreground">
      {UNKNOWN_PART}
    </div>
  );
});

export function Nodes({ nodes }: { nodes: readonly TreeNode[] }) {
  return nodes.map((n) => <NodeView key={n.slot} node={n} />);
}
