// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The order of the items at the top of the sidebar and the plugins' items put away in 「その他のツール」 (4rtofl/Gasho.Epic#768,
// Beta feature sidebar-items), as the Gasho server keeps them for every browser and screen (ServerInfo.sidebarItems).
// The ids are "home", "devices", "plugins", "automations", "beta", and a plugin's "plugin:<plugin id>:<item id>". The
// saved order may hold ids this screen does not show now (a plugin removed, an item GPUI alone has): they are kept where
// they are when the order is saved again. 「設定」 (and a phone's 「アカウント」) is never in it and stays last.
// Plain functions, tested with node --test (test/sidebar-items.test.ts).
import type { SidebarItemsPrefs } from "@gasho/protocol";

/** What a plugin's item's id starts with: only those can be put away. */
export const PLUGIN_ITEM = "plugin:";

/** The default: the default order, every item shown. */
export const DEFAULT_PREFS: SidebarItemsPrefs = { order: [], hidden: [] };

/**
 * The items shown now (`items`, in their default order), in the saved order. An item not in it goes right after the
 * item before it in the default order (the first, first); a saved id not among `items` is left out.
 */
export function arrangeItems(items: readonly string[], order: readonly string[]): string[] {
  const shown = new Set(items);
  const arranged = [...new Set(order)].filter((id) => shown.has(id));
  const placed = new Set(arranged);
  items.forEach((id, i) => {
    if (placed.has(id)) return;
    // Every item before it in the default order is placed by now.
    const before = i > 0 ? arranged.indexOf(items[i - 1]!) : -1;
    arranged.splice(before + 1, 0, id);
    placed.add(id);
  });
  return arranged;
}

/**
 * The whole order to save: the saved one, with the items shown now that are not in it put among them as `arranged`
 * shows them. Its items shown now are in the order of `arranged`; the ids not shown now stay where they were.
 */
export function wholeOrder(saved: readonly string[], arranged: readonly string[]): string[] {
  const shown = new Set(arranged);
  const whole = [...new Set(saved)];
  const placed = new Set(whole.filter((id) => shown.has(id)));
  arranged.forEach((id, i) => {
    if (placed.has(id)) return;
    const before = i > 0 ? whole.indexOf(arranged[i - 1]!) : -1;
    whole.splice(before + 1, 0, id);
    placed.add(id);
  });
  return whole;
}

/**
 * The saved order with the items `all` has put in it where the sidebar would show them (an item the screen does not show
 * now, but would: 自動処理 while the automations are Reactions, 4rtofl/Gasho.Epic#823). Saved from there, a move keeps
 * them where they are, for when they show again.
 */
export function keptOrder(saved: readonly string[], all: readonly string[]): string[] {
  return wholeOrder(saved, arrangeItems(all, saved));
}

/**
 * The item `id` of `arranged` moved to `to`: the order shown then, and the whole order to save. Moved up, the item goes
 * right before the one now under it; moved down, right after the one now over it (an id not shown between them stays
 * on its side), as GPUI saves it.
 */
export function moveItem(saved: readonly string[], arranged: readonly string[], id: string, to: number): { arranged: string[]; order: string[] } {
  const from = arranged.indexOf(id);
  const at = Math.max(0, Math.min(arranged.length - 1, to));
  if (from < 0 || from === at) return { arranged: [...arranged], order: wholeOrder(saved, arranged) };
  const next = [...arranged];
  next.splice(at, 0, ...next.splice(from, 1));
  const order = wholeOrder(saved, arranged).filter((x) => x !== id);
  if (at < from) order.splice(order.indexOf(next[at + 1]!), 0, id);
  else order.splice(order.indexOf(next[at - 1]!) + 1, 0, id);
  return { arranged: next, order };
}

/** The item a drag moved, and where to, from the order before it and the one after it (one item moved); none when the same. */
export function movedItem(before: readonly string[], after: readonly string[]): { id: string; to: number } | undefined {
  let first = 0;
  while (first < before.length && before[first] === after[first]) first++;
  if (first >= before.length) return undefined;
  let last = before.length - 1;
  while (last > first && before[last] === after[last]) last--;
  // Moved up: the item at `last` is now at `first`; else the item at `first` went down to `last`.
  return after[first] === before[last] ? { id: before[last]!, to: first } : { id: before[first]!, to: last };
}

/** The items of `arranged` put away in 「その他のツール」, in its order: plugins' items only. */
export function hiddenItems(hidden: readonly string[], arranged: readonly string[]): string[] {
  const set = new Set(hidden.filter((id) => id.startsWith(PLUGIN_ITEM)));
  return arranged.filter((id) => set.has(id));
}

/** The saved hidden ids with `id` put away or shown again; the ids not shown now are kept. Gasho's own are never put away. */
export function withHidden(hidden: readonly string[], id: string, hide: boolean): string[] {
  const rest = hidden.filter((x) => x !== id);
  return hide && id.startsWith(PLUGIN_ITEM) ? [...rest, id] : rest;
}

/** Whether the items shown now are not as at first: in another order, or some put away (「はじめの並びに戻す」 shows). */
export function changedFromDefault(items: readonly string[], arranged: readonly string[], hidden: readonly string[]): boolean {
  return hidden.length > 0 || arranged.some((id, i) => id !== items[i]);
}

/**
 * The badge of 「その他のツール」: the sum of the hidden items' badges that are numbers, or, with none, the first other
 * badge (a word such as 「更新」); none when they have none.
 */
export function totalBadge(badges: readonly (string | number | undefined)[]): string | number | undefined {
  let sum = 0;
  let word: string | undefined;
  for (const b of badges) {
    if (b === undefined || b === "") continue;
    const n = typeof b === "number" ? b : /^\d+$/.test(b) ? Number(b) : NaN;
    if (Number.isFinite(n)) sum += n;
    else word ??= String(b);
  }
  return sum > 0 ? sum : word;
}
