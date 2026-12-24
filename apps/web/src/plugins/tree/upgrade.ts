// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The trees of revision 1 (plugin API 2.0 and 2.1) in the shape of revision 2, so that one code draws both. They look as
// they did before (test/plugin-tree-1.test.tsx); where revision 2 says more than revision 1 did, what it adds is off.
import type { PluginAnyTree, PluginIcon, PluginMenuItem2, PluginNode, PluginNode2, PluginPart, PluginPart2, PluginPress, PluginTone2, PluginTree, PluginTree2 } from "@gasho/protocol";
import { knownPart } from "./schema.ts";

const action = (val: string): PluginPress => ({ tag: "action", val });
const icon = (name: string | undefined, tone: PluginTone2 = "neutral"): { icon?: PluginIcon } => (name !== undefined ? { icon: { name, tone } } : {});
/** Its keys that have a value: an option that is none is left out. */
const only = <T extends object>(v: T): { [K in keyof T]: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };

function upgradePart(part: PluginPart): PluginPart2 {
  switch (part.tag) {
    case "scroll":
      return { tag: "scroll", val: { ...part.val, followEnd: false } };
    case "markdown":
      return { tag: "markdown", val: { text: part.val, images: [], links: [] } };
    case "code":
      return { tag: "code", val: { ...part.val, fromEnd: false, tones: [] } };
    case "image":
      return { tag: "image", val: { ...part.val, round: false } };
    case "icon":
      return { tag: "icon", val: { name: part.val, tone: "neutral" } };
    case "progress":
      return { tag: "progress", val: { ...part.val, tone: "neutral" } };
    case "empty": {
      const { action: start, ...rest } = part.val;
      return { tag: "empty", val: { ...rest, actions: start !== undefined ? [start] : [] } };
    }
    case "callout":
      // No icon, not even that of its tone: a name no icon has.
      return { tag: "callout", val: { ...part.val, icon: { name: "", tone: "neutral" }, children: [] } };
    case "button": {
      const { action: act, confirm, ...rest } = part.val;
      return {
        tag: "button",
        val: only({ ...rest, press: action(act), busy: false, tooltip: rest.label === "" ? rest.icon : undefined, confirm: confirm !== undefined ? { text: confirm } : undefined }),
      };
    }
    case "link":
      // http is not opened, as before.
      return { tag: "link", val: { label: part.val.label, press: { tag: "open", val: { tag: "url", val: /^https:\/\//i.test(part.val.url) ? part.val.url : "" } } } };
    case "menu":
      return {
        tag: "menu",
        val: only({
          label: part.val.label,
          icon: part.val.icon,
          style: part.val.label === "" ? ("ghost" as const) : ("secondary" as const),
          disabled: false,
          entries: part.val.items.map(({ action: act, ...item }) => ({ tag: "item" as const, val: { ...item, press: action(act) } satisfies PluginMenuItem2 })),
        }),
      };
    case "disclosure":
      return { tag: "disclosure", val: { ...part.val, trailing: [] } };
    case "form":
      return {
        tag: "form",
        val: {
          children: part.val.children,
          submits: [{ label: part.val.submitLabel, action: part.val.action, style: "primary", disabled: false }],
          trailing: [],
          submitOn: "enter",
          disabled: false,
          busy: false,
          reset: false,
        },
      };
    case "field":
      return { tag: "field", val: { ...part.val, disabled: false, autofocus: false, keepDraft: false } };
    case "select":
      return { tag: "select", val: { ...part.val, options: part.val.options.map((o) => ({ ...o, disabled: false })), disabled: false } };
    case "checkbox":
      return { tag: "checkbox", val: { ...part.val, disabled: false } };
    case "row": {
      const { icon: name, action: act, ...rest } = part.val;
      return { tag: "row", val: { ...rest, ...icon(name), wrap: false, meta: [], children: [], ...(act !== undefined ? { press: action(act) } : {}) } };
    }
    case "board":
      return { tag: "board", val: { ...part.val, columns: part.val.columns.map((c) => ({ ...c, trailing: [] })) } };
    case "terminal":
      return { tag: "terminal", val: { session: part.val } };
    case "message-input":
      return { tag: "message-input", val: { ...part.val, pickers: false, autofocus: false } };
    case "group": {
      const { icon: name, ...rest } = part.val;
      return { tag: "group", val: { ...rest, ...icon(name) } };
    }
    case "section":
      return { tag: "section", val: part.val };
    default:
      // The others are of the same shape in both.
      return part;
  }
}

const upgraded = (node: PluginNode): PluginNode2 => (knownPart(node.part) ? { ...node, part: upgradePart(node.part) } : { ...node, part: { tag: ` ${(node.part as { tag: string }).tag}` } as unknown as PluginPart2 });

/** The tree in the shape of revision 2, and what revision its parts are of. A part unknown to its revision stays unknown. */
export function upgradeTree(tree: PluginAnyTree, revision: number): PluginTree2 {
  if (revision >= 2) return tree as PluginTree2;
  const old = tree as PluginTree;
  if (!Array.isArray(old.nodes)) return tree as PluginTree2;
  return { nodes: old.nodes.map((n) => (n && typeof n.part === "object" && n.part !== null && typeof n.part.tag === "string" ? upgraded(n) : (n as unknown as PluginNode2))), fill: false };
}
