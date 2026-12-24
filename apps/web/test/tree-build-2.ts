// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Builds the trees of revision 2 (packages/protocol/src/parts.ts, PluginTree2) for the tests: a part is given with the
// fields that matter to a test, and gets the others as a plugin's SDK writes them.
import type { PluginNode2, PluginPart2, PluginPartTag2, PluginTree2 } from "@gasho/protocol";

type Val<T extends PluginPartTag2> = Extract<PluginPart2, { tag: T }> extends { val: infer V } ? V : undefined;

const NEUTRAL = { tone: "neutral" as const };

/** What a part has when a test says nothing of it. */
const DEFAULTS: { [T in PluginPartTag2]?: Partial<Val<T>> } = {
  stack: { direction: "column", gap: "small", align: "stretch", spread: false, children: [] },
  split: { sideFirst: false, narrow: "side-below" },
  scroll: { followEnd: false },
  section: { trailing: [], children: [] },
  card: { ...NEUTRAL, selected: false, children: [] },
  text: { style: "normal", ...NEUTRAL, selectable: false },
  markdown: { images: [], links: [] },
  code: { fromEnd: false, tones: [] },
  image: { round: false },
  badge: NEUTRAL,
  icon: NEUTRAL,
  progress: NEUTRAL,
  empty: { actions: [] },
  callout: { ...NEUTRAL, children: [], actions: [] },
  button: { style: "secondary", busy: false, disabled: false },
  menu: { style: "secondary", disabled: false, entries: [] },
  picker: { style: "secondary", disabled: false, options: [], multiple: false, busy: false, more: false },
  popover: { style: "secondary", disabled: false, stayOpen: false, children: [] },
  disclosure: { trailing: [], open: false, children: [] },
  dialog: { wide: false, children: [], actions: [] },
  form: { children: [], submits: [], trailing: [], submitOn: "button", disabled: false, busy: false, reset: false },
  field: { kind: "text", value: "", disabled: false, autofocus: false, keepDraft: false },
  select: { options: [], value: "", disabled: false },
  checkbox: { checked: false, switch: false, disabled: false },
  row: { wrap: false, meta: [], trailing: [], children: [], selected: false },
  "message-input": { pickers: false, autofocus: false },
  group: { collapsed: false, children: [] },
};

export class Tree2 {
  readonly nodes: PluginNode2[] = [];

  /** Adds a part; without `key`, a node with none. */
  add<T extends PluginPartTag2>(tag: T, val?: Partial<Val<T>>, key?: string): number {
    const given = DEFAULTS[tag];
    const part = val === undefined ? { tag } : { tag, val: Array.isArray(val) || typeof val !== "object" ? val : { ...given, ...val } };
    this.nodes.push({ part: part as PluginPart2, ...(key !== undefined ? { key } : {}) });
    return this.nodes.length - 1;
  }

  text(text: string, key?: string): number {
    return this.add("text", { text }, key);
  }

  column(children: number[], key?: string): number {
    return this.add("stack", { children }, key);
  }

  row(children: number[], key?: string): number {
    return this.add("stack", { direction: "row", children }, key);
  }

  button(label: string, action: string, val: Partial<Val<"button">> = {}, key?: string): number {
    return this.add("button", { label, press: { tag: "action", val: action }, ...val }, key);
  }
}

/** The tree whose root is what `build` adds last. */
export function tree2(build: (t: Tree2) => unknown, more: Partial<PluginTree2> = {}): PluginTree2 {
  const t = new Tree2();
  build(t);
  return { nodes: t.nodes, fill: false, ...more };
}

export const submit = (label: string, action: string, more: object = {}) => ({ label, action, style: "primary" as const, disabled: false, ...more });
export const option = (value: string, more: object = {}) => ({ value, label: value, checked: false, disabled: false, ...more });
