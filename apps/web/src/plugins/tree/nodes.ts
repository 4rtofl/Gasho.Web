// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A tree as the screen draws it: its flat list of nodes made into nodes that hold each other. Each has an id that is the
// same in the next tree of the view: by its key, among the nodes of the nearest one with a key around it, and without a
// key by its place (its kind, and how many of that kind without a key come before it beside it). A node that is the same
// as in the tree before is the very same object, so that React draws again only the nodes that changed, and those that
// hold them (4rtofl/Gasho.Web#442).
import type {
  PluginBadge2,
  PluginBoard2,
  PluginBoardColumn2,
  PluginButton2,
  PluginCallout2,
  PluginCard,
  PluginCheckbox2,
  PluginCodeBlock2,
  PluginDialog,
  PluginDisclosure2,
  PluginEmpty2,
  PluginField2,
  PluginForm2,
  PluginGroup2,
  PluginIcon,
  PluginImage2,
  PluginLink2,
  PluginMarkdown,
  PluginMenu2,
  PluginMessageInput2,
  PluginPart2,
  PluginPicker,
  PluginPopover,
  PluginProgress2,
  PluginRow2,
  PluginScrollArea2,
  PluginSection2,
  PluginSelect2,
  PluginSessionRef,
  PluginSplit,
  PluginStack,
  PluginTab2,
  PluginTable,
  PluginTabs2,
  PluginTerminal,
  PluginText2,
  PluginTime2,
  PluginTree2,
  PluginWorktreeRef,
  PluginWorktreeTab,
} from "@gasho/protocol";
import { knownPart2, withHeld } from "./schema";

/** V with the nodes it holds (its fields K) in place of their indexes. */
type Holding<V, K extends keyof V> = Omit<V, K> & { [P in keyof Pick<V, K>]: V[P] extends number[] ? TreeNode[] : TreeNode };

/** What each part is drawn from. */
export interface NodeVals {
  stack: Holding<PluginStack, "children">;
  split: Holding<PluginSplit, "main" | "side">;
  scroll: Holding<PluginScrollArea2, "child">;
  section: Holding<PluginSection2, "trailing" | "children">;
  card: Holding<PluginCard, "menu" | "children">;
  divider: undefined;
  text: PluginText2;
  markdown: PluginMarkdown;
  code: PluginCodeBlock2;
  diff: string;
  image: PluginImage2;
  badge: PluginBadge2;
  icon: PluginIcon;
  time: PluginTime2;
  progress: PluginProgress2;
  empty: Holding<PluginEmpty2, "actions">;
  callout: Holding<PluginCallout2, "children" | "actions">;
  button: PluginButton2;
  link: PluginLink2;
  menu: PluginMenu2;
  picker: PluginPicker;
  popover: Holding<PluginPopover, "children">;
  tabs: Omit<PluginTabs2, "tabs"> & { tabs: Holding<PluginTab2, "child">[] };
  disclosure: Holding<PluginDisclosure2, "trailing" | "children">;
  dialog: Holding<PluginDialog, "children" | "actions">;
  form: Holding<PluginForm2, "children" | "trailing">;
  field: PluginField2;
  select: PluginSelect2;
  checkbox: PluginCheckbox2;
  rows: TreeNode[];
  row: Holding<PluginRow2, "meta" | "trailing" | "children" | "menu">;
  table: Omit<PluginTable, "rows"> & { rows: TreeNode[][] };
  board: Omit<PluginBoard2, "columns"> & { columns: Holding<PluginBoardColumn2, "trailing" | "cards">[] };
  terminal: PluginTerminal;
  transcript: PluginSessionRef;
  "message-input": PluginMessageInput2;
  group: Holding<PluginGroup2, "children">;
  "session-item": PluginSessionRef;
  "worktree-item": PluginWorktreeRef;
  "worktree-tab": PluginWorktreeTab;
}

export type PartTag = keyof NodeVals;

/** A part of a tree, and the nodes it holds. */
export class TreeNode<T extends PartTag = PartTag> {
  constructor(
    /** The same in the next tree of the view. */
    readonly id: string,
    /** The last piece of `id`: unlike those of the nodes beside it. */
    readonly slot: string,
    readonly key: string | undefined,
    /** undefined for a part of a newer revision. */
    readonly tag: T | undefined,
    readonly val: NodeVals[T],
    /** The nodes it holds, in the order it shows them. */
    readonly held: readonly TreeNode[],
    /** Takes the height that is left in a view as high as its place (PluginTree2 `fill`). */
    readonly fills: boolean,
  ) {}

  is<K extends PartTag>(tag: K): this is TreeNode<K> {
    return (this.tag as PartTag | undefined) === tag;
  }
}

/** What a node sends its events with: its key, when it has one. */
export const keyOf = (node: TreeNode): { key?: string } => (node.key !== undefined ? { key: node.key } : {});

export interface LinkedTree {
  root: TreeNode | undefined;
  /** The header's (PluginTree2 `header`), in place of their indexes. */
  actions: TreeNode[];
  /** Every node that shows, by its id. */
  nodes: Map<string, TreeNode>;
  /** The last dialog in it. */
  dialog: TreeNode<"dialog"> | undefined;
}

const EMPTY: LinkedTree = { root: undefined, actions: [], nodes: new Map(), dialog: undefined };

/** Whether two values of parts say the same; the nodes they hold are the same when they are the same objects. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (a instanceof TreeNode || b instanceof TreeNode) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  const [keys, others] = [Object.keys(a), Object.keys(b)];
  return keys.length === others.length && keys.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Whether what the part holds can take the height that is left in it. */
const passesHeight = (part: PluginPart2) => part.tag === "split" || part.tag === "tabs" || (part.tag === "stack" && part.val.direction === "column");

/** Whether the part takes the height that is left where it is, or holds one that does. */
function fills(part: PluginPart2, held: readonly TreeNode[]): boolean {
  switch (part.tag) {
    case "scroll":
      return part.val.maxHeight === undefined;
    case "terminal":
    case "transcript":
    case "board":
    case "split":
      return true;
    default:
      return passesHeight(part) && held.some((n) => n.fills);
  }
}

/** The tree with its nodes holding each other, those that are as in `before` the same objects. `tree` has no treeProblem. */
export function linkTree(tree: PluginTree2, before: LinkedTree = EMPTY): LinkedTree {
  if (tree.nodes.length === 0) return EMPTY;
  const nodes = new Map<string, TreeNode>();
  let dialog: { at: number; node: TreeNode<"dialog"> } | undefined;

  /**
   * The node `at`; `around`: the id of what holds it, `keyed`: that of the nearest node with a key around it. `tall`: it
   * is where it can take the height that is left.
   */
  const link = (at: number, slot: string, around: string, keyed: string, tall: boolean): TreeNode => {
    const { part, key } = tree.nodes[at]!;
    let id = key !== undefined ? `${keyed}/${slot}` : `${around}/${slot}`;
    // The same key again among the nodes of the same keyed one (which siblings alone must not have).
    if (nodes.has(id)) {
      let n = 1;
      while (nodes.has(`${id}~${n}`)) n++;
      id = `${id}~${n}`;
    }
    // Holds its id's place while what it holds is linked.
    nodes.set(id, undefined as never);
    const held: TreeNode[] = [];
    const slots = new Map<string, number>();
    const known = knownPart2(part);
    const val = known
      ? withHeld(part, (child, place) => {
          const c = tree.nodes[child]!;
          const kind = c.key !== undefined ? `=${c.key}` : `${place !== undefined ? `${place}:` : ""}${c.part.tag}`;
          const nth = slots.get(kind) ?? 0;
          slots.set(kind, nth + 1);
          const node = link(child, c.key !== undefined ? (nth > 0 ? `${kind}~${nth}` : kind) : `${kind}.${nth}`, id, key !== undefined ? id : keyed, tall && passesHeight(part));
          held.push(node);
          return node;
        })
      : undefined;
    const filling = known && tall && fills(part, held);
    const old = before.nodes.get(id);
    const node =
      old && old.tag === (known ? part.tag : undefined) && old.key === key && old.slot === slot && old.fills === filling && same(old.val, val)
        ? old
        : new TreeNode(id, slot, key, known ? part.tag : undefined, val as NodeVals[PartTag], held, filling);
    nodes.set(id, node);
    if (node.is("dialog") && (!dialog || at > dialog.at)) dialog = { at, node };
    return node;
  };

  const top = (at: number, place: string, tall = false) => {
    const { key, part } = tree.nodes[at]!;
    return link(at, key !== undefined ? `=${key}` : `${place}:${part.tag}`, "", "", tall);
  };
  const last = tree.nodes.length - 1;
  const inHeader = tree.header?.actions ?? [];
  // A tree of a header alone: its last node is one of the header's.
  const root = inHeader.includes(last) ? undefined : top(last, "root", tree.fill);
  const actions = inHeader.map((at, i) => top(at, `header ${i}`));
  return { root, actions, nodes, dialog: dialog?.node };
}
