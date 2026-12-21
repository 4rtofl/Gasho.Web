// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Builds the trees of plugins' views (packages/protocol/src/parts.ts) for the tests, as the SDK of Gasho.Plugins does:
// each node gets the next index, and the last one added is the root.
import type { PluginNode, PluginPart, PluginText, PluginTree } from "@gasho/protocol";

type NodeId = number;

export class TreeBuilder {
  readonly nodes: PluginNode[] = [];

  add(part: PluginPart, key?: string): NodeId {
    this.nodes.push({ part, ...(key !== undefined ? { key } : {}) });
    return this.nodes.length - 1;
  }

  text(text: string, extra: Partial<PluginText> = {}, key?: string): NodeId {
    return this.add({ tag: "text", val: { text, style: "normal", tone: "neutral", selectable: false, ...extra } }, key);
  }

  column(children: NodeId[]): NodeId {
    return this.add({ tag: "stack", val: { direction: "column", gap: "small", align: "stretch", spread: false, children } });
  }

  button(label: string, action: string, key?: string): NodeId {
    return this.add({ tag: "button", val: { label, action, style: "secondary", disabled: false } }, key);
  }

  tree(): PluginTree {
    return { nodes: this.nodes };
  }
}

/** A tree of one part, built by `build`, the root being what it returns. */
export function treeOf(build: (t: TreeBuilder) => NodeId | void): PluginTree {
  const t = new TreeBuilder();
  const root = build(t);
  // The root is the last node: a root built before the others is moved there in a column.
  if (typeof root === "number" && root !== t.nodes.length - 1) t.column([root]);
  return t.tree();
}
