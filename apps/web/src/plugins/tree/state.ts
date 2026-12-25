// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the screen keeps of a view while it shows (WIT parts-2, "What holds for every part"): what the person typed,
// picked and checked, and how they look at it (what is open, the tab, where it scrolled), by the ids of the nodes
// (nodes.ts). Only a value that differs from the one the render before gave takes the place of the person's.
import { draftSent, leftOf, onDraftSent, readDraft, writeDraft, type TreeHost } from "./drafts";
import type { LinkedTree, TreeNode } from "./nodes";

/** What the person made of a value: the one the plugin gave then (`base`), and theirs. */
interface Kept {
  base: unknown;
  value: unknown;
  /** Values sent with on-change (on-toggle) since: one may come back as the value while the person goes on. */
  sent?: unknown[];
}

/** Whether `given` is only what was sent coming back: what the person made of the value since stays, over it. */
function comesBack(kept: Kept, given: unknown): boolean {
  const at = kept.sent?.lastIndexOf(given) ?? -1;
  if (at < 0) return false;
  kept.base = given;
  kept.sent = kept.sent!.slice(at + 1);
  return true;
}
const withSent = (kept: Kept, value: unknown) => [...(kept.sent ?? []).slice(-20), value];

export interface Scrolled {
  top: number;
  /** It was at its end. */
  end: boolean;
}

/** The value the plugin gives a node whose value is the person's to change; undefined for any other node. */
export function givenOf(node: TreeNode): string | boolean | undefined {
  if (node.is("field") || node.is("select")) return node.val.value;
  if (node.is("checkbox")) return node.val.checked;
  if (node.is("picker")) return JSON.stringify(node.val.options.filter((o) => o.checked).map((o) => o.value));
  if (node.is("markdown")) return node.val.text;
  return undefined;
}

/** How the plugin says a node looks that the person may look at in another way. */
function lookOf(node: TreeNode): string | boolean | undefined {
  if (node.is("disclosure")) return node.val.open;
  if (node.is("tabs")) return node.val.selected;
  if (node.is("group")) return node.val.collapsed;
  return undefined;
}

export class ViewState {
  tree: LinkedTree | undefined;
  /** What was typed, picked and checked: goes with its node. */
  private readonly inputs = new Map<string, Kept>();
  /** What is open, the tab, whether a code is unfolded: stays for as long as the view shows. */
  private readonly looks = new Map<string, Kept>();
  readonly scrolled = new Map<string, Scrolled>();
  /** Why a field cannot be sent, which the screen found itself. */
  private readonly problems = new Map<string, string>();
  /** The fields the person writes in, as told with on-edit. */
  readonly editing = new Set<string>();
  /** The fields a word is being converted in (Japanese): nothing is put in one meanwhile. */
  readonly composing = new Set<string>();
  /** What a form sent of those fields: it goes from them once the word is converted. */
  private readonly toLeave = new Map<string, string>();
  /** The fields whose form is being sent from this view, which sees to them itself (formSent). */
  readonly sending = new Set<string>();
  /** Sends at once what a field waits to send with on-change. */
  readonly flushes = new Map<string, () => void>();
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(public host: TreeHost) {}

  subscribe(id: string, listener: () => void): () => void {
    const of = this.listeners.get(id) ?? new Set();
    this.listeners.set(id, of);
    of.add(listener);
    return () => {
      of.delete(listener);
      if (of.size === 0) this.listeners.delete(id);
    };
  }

  private tell(id: string): void {
    for (const l of [...(this.listeners.get(id) ?? [])]) l();
  }

  /** Takes the tree of a new render: what the person made of values it does not change stays. */
  adopt(tree: LinkedTree): void {
    if (this.tree === tree) return;
    const before = this.tree;
    this.tree = tree;
    for (const id of [...this.inputs.keys()]) {
      const node = tree.nodes.get(id);
      if (!node) {
        this.inputs.delete(id);
        this.problems.delete(id);
        this.editing.delete(id);
      } else this.settle(node);
    }
    for (const [id, kept] of [...this.looks]) {
      const node = tree.nodes.get(id);
      const given = node && lookOf(node);
      if (given !== undefined && !Object.is(kept.base, given) && !comesBack(kept, given)) this.looks.delete(id);
    }
    for (const node of tree.nodes.values()) {
      if (!node.is("field") || !node.val.keepDraft || node.key === undefined || before?.nodes.has(node.id)) continue;
      const draft = readDraft(this.host, node.key);
      if (draft !== undefined && draft !== node.val.value) this.inputs.set(node.id, { base: node.val.value, value: draft });
    }
  }

  /** Puts the plugin's value in place of the person's when it is another than before; not while a word is converted. */
  private settle(node: TreeNode): void {
    const kept = this.inputs.get(node.id);
    const given = givenOf(node);
    if (!kept || Object.is(kept.base, given) || this.composing.has(node.id)) return;
    if (comesBack(kept, given)) return;
    this.inputs.delete(node.id);
    if (given === "") this.editing.delete(node.id);
    if (node.is("field") && node.val.keepDraft && node.key !== undefined) writeDraft(this.host, node.key, undefined);
  }

  /** What is left of the field's `text` without what its form sent while a word was converted in it. */
  unsent(id: string, text: string): string | undefined {
    const sent = this.toLeave.get(id);
    this.toLeave.delete(id);
    return sent === undefined ? text : leftOf(text, sent);
  }

  /** No word is converted in the field any more: a value that came meanwhile takes its place now. */
  composed(id: string): void {
    if (!this.composing.delete(id)) return;
    const node = this.tree?.nodes.get(id);
    if (!node) return void this.toLeave.delete(id);
    // The field went in the middle of the word.
    if (this.toLeave.has(id)) this.setInput(node, this.unsent(id, this.input<string>(node)));
    this.settle(node);
    this.tell(id);
  }

  /** The value of a node as it shows. */
  input<T extends string | boolean>(node: TreeNode): T {
    return (this.inputs.get(node.id)?.value ?? givenOf(node)) as T;
  }

  /** What the person made of the node's value; undefined puts the plugin's back. */
  setInput(node: TreeNode, value: string | boolean | undefined): void {
    const kept = this.inputs.get(node.id);
    if (value === undefined) this.inputs.delete(node.id);
    else if (kept) kept.value = value;
    else this.inputs.set(node.id, { base: givenOf(node), value });
    this.problems.delete(node.id);
    if (node.is("field") && node.val.keepDraft && node.key !== undefined) writeDraft(this.host, node.key, value === undefined || value === node.val.value ? undefined : String(value));
    this.tell(node.id);
  }

  /**
   * The values of a form were sent, and the plugin took them. `reset`: they go from the controls; what was typed after
   * they were sent stays, and all of a field a word is being converted in until it is (`unsent`): the browser would take
   * the word apart. The drafts of what was sent go in any case, also when the view is gone by now.
   */
  formSent(sent: readonly { node: TreeNode; value: string | boolean }[], reset: boolean): void {
    for (const { node: then, value } of sent) {
      const node = this.tree?.nodes.get(then.id) ?? then;
      this.editing.delete(node.id);
      if (reset && this.composing.has(node.id) && typeof value === "string") this.toLeave.set(node.id, value);
      else if (reset && this.inputs.has(node.id)) {
        const now = this.input<string | boolean>(node);
        const left = typeof now === "string" && typeof value === "string" && node.is("field") ? leftOf(now, value) : now === value ? undefined : now;
        if (left === undefined) this.inputs.delete(node.id);
        else this.inputs.set(node.id, { base: givenOf(node), value: left });
        this.tell(node.id);
      }
      if (node.is("field") && node.val.keepDraft && node.key !== undefined && typeof value === "string") draftSent(this.host, node.key, value);
    }
  }

  /** While the view shows: a draft it opened with may be sent by the view that was closed before the answer came. */
  followDrafts(): () => void {
    return onDraftSent(this.host, (key, sent) => {
      for (const node of this.tree?.nodes.values() ?? []) {
        if (!node.is("field") || !node.val.keepDraft || node.key !== key || this.inputs.get(node.id)?.value !== sent || this.sending.has(node.id)) continue;
        this.inputs.delete(node.id);
        this.tell(node.id);
      }
    });
  }

  /** The field's on-change sends `text`. */
  sentText(node: TreeNode, text: string): void {
    const kept = this.inputs.get(node.id);
    if (kept) kept.sent = withSent(kept, text);
  }

  look<T>(id: string, base: T): T {
    const kept = this.looks.get(id);
    return kept && Object.is(kept.base, base) ? (kept.value as T) : base;
  }

  setLook<T>(id: string, base: T, value: T): void {
    const kept = this.looks.get(id);
    if (kept && Object.is(kept.base, base)) kept.value = value;
    else this.looks.set(id, { base, value });
    this.tell(id);
  }

  /** The node's on-change (on-toggle) sends how it looks now. */
  sentLook(id: string, value: unknown): void {
    const kept = this.looks.get(id);
    if (kept) kept.sent = withSent(kept, value);
  }

  problem(id: string): string | undefined {
    return this.problems.get(id);
  }

  setProblem(id: string, why: string): void {
    this.problems.set(id, why);
    this.tell(id);
  }
}
