// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The order of the sidebar's items and the plugins' items put away in 「その他のツール」 (4rtofl/Gasho.Epic#768,
// lib/sidebar-items): how the saved order is laid out, what is saved when an item moves, and the badge they share.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeItems, changedFromDefault, hiddenItems, keptOrder, movedItem, moveItem, totalBadge, wholeOrder, withHidden } from "../src/lib/sidebar-items.ts";

const ITEMS = ["home", "plugin:chat:chat", "devices", "plugins", "automations", "beta"];

test("the saved order is followed; an item not in it goes right after the one before it in the default order", () => {
  assert.deepEqual(arrangeItems(ITEMS, []), ITEMS);
  assert.deepEqual(arrangeItems(ITEMS, ["beta", "automations", "plugins", "devices", "plugin:chat:chat", "home"]), [...ITEMS].reverse());
  // A plugin installed since: after ホーム, wherever ホーム went.
  assert.deepEqual(arrangeItems(ITEMS, ["devices", "home", "plugins", "automations", "beta"]), ["devices", "home", "plugin:chat:chat", "plugins", "automations", "beta"]);
  // The first item of the default order not in it goes first; several new ones keep their default order.
  assert.deepEqual(arrangeItems(ITEMS, ["devices", "beta"]), ["home", "plugin:chat:chat", "devices", "plugins", "automations", "beta"]);
  assert.deepEqual(arrangeItems(ITEMS, ["beta", "devices"]), ["home", "plugin:chat:chat", "beta", "devices", "plugins", "automations"]);
});

test("ids not shown now are left out of what shows, and kept where they are in what is saved", () => {
  const saved = ["plugin:gone:x", "beta", "home", "plugin:gpui:only", "devices"];
  const arranged = arrangeItems(ITEMS, saved);
  assert.deepEqual(arranged, ["beta", "home", "plugin:chat:chat", "devices", "plugins", "automations"]);
  assert.deepEqual(wholeOrder(saved, arranged), ["plugin:gone:x", "beta", "home", "plugin:chat:chat", "plugin:gpui:only", "devices", "plugins", "automations"]);
  // Moved up, before the one now under it; moved down, after the one now over it: an id not shown stays on its side.
  assert.deepEqual(moveItem(saved, arranged, "devices", 2), {
    arranged: ["beta", "home", "devices", "plugin:chat:chat", "plugins", "automations"],
    order: ["plugin:gone:x", "beta", "home", "devices", "plugin:chat:chat", "plugin:gpui:only", "plugins", "automations"],
  });
  assert.deepEqual(moveItem(saved, arranged, "plugin:chat:chat", 3).order, ["plugin:gone:x", "beta", "home", "plugin:gpui:only", "devices", "plugin:chat:chat", "plugins", "automations"]);
  assert.deepEqual(moveItem(saved, arranged, "beta", 0).order, wholeOrder(saved, arranged));
  // From the default, the whole order is saved.
  assert.deepEqual(moveItem([], ITEMS, "home", 1).order, ["plugin:chat:chat", "home", "devices", "plugins", "automations", "beta"]);
});

test("the item a drag moved is found from the orders before and after it", () => {
  assert.deepEqual(movedItem(["a", "b", "c", "d"], ["a", "d", "b", "c"]), { id: "d", to: 1 });
  assert.deepEqual(movedItem(["a", "b", "c", "d"], ["b", "c", "a", "d"]), { id: "a", to: 2 });
  assert.deepEqual(movedItem(["a", "b"], ["b", "a"]), { id: "b", to: 0 });
  assert.equal(movedItem(["a", "b"], ["a", "b"]), undefined);
});

test("only plugins' items are put away, those not shown now stay saved, and 「はじめの並びに戻す」 shows only for a change of what shows", () => {
  assert.deepEqual(hiddenItems(["devices", "plugin:gone:x", "plugin:chat:chat"], ITEMS), ["plugin:chat:chat"]);
  assert.deepEqual(withHidden(["plugin:gone:x"], "plugin:chat:chat", true), ["plugin:gone:x", "plugin:chat:chat"]);
  assert.deepEqual(withHidden(["plugin:gone:x", "plugin:chat:chat"], "plugin:chat:chat", false), ["plugin:gone:x"]);
  assert.deepEqual(withHidden([], "devices", true), []);
  assert.equal(changedFromDefault(ITEMS, ITEMS, []), false);
  assert.equal(changedFromDefault(ITEMS, ITEMS, ["plugin:chat:chat"]), true);
  assert.equal(changedFromDefault(ITEMS, arrangeItems(ITEMS, ["devices", "home"]), []), true);
  // Only ids not shown now in what is saved: nothing shown changed.
  assert.equal(changedFromDefault(ITEMS, arrangeItems(ITEMS, ["plugin:gone:x", "home"]), hiddenItems(["plugin:gone:x"], ITEMS)), false);
});

test("「その他のツール」's badge sums the numbers, or shows a word when there is none", () => {
  assert.equal(totalBadge([undefined, 2, "3"]), 5);
  assert.equal(totalBadge([undefined, "更新"]), "更新");
  assert.equal(totalBadge([1, "更新"]), 1);
  assert.equal(totalBadge([undefined, ""]), undefined);
});

test("an item not shown now keeps its place in the order saved, also when it was not in it (自動処理 while the automations are Reactions)", () => {
  const all = ["home", "devices", "plugins", "automations", "beta"];
  const shown = ["home", "devices", "plugins", "beta"];
  // Not saved: it goes where the sidebar would show it, and a move keeps it there.
  assert.deepEqual(keptOrder([], all), all);
  assert.deepEqual(moveItem(keptOrder([], all), shown, "beta", 0).order, ["beta", "home", "devices", "plugins", "automations"]);
  assert.deepEqual(moveItem(keptOrder([], all), shown, "plugins", 0).order, ["plugins", "home", "devices", "automations", "beta"]);
  // Saved: it stays where it was.
  assert.deepEqual(moveItem(keptOrder(["automations", "home", "devices", "plugins", "beta"], all), shown, "beta", 0).order, ["automations", "beta", "home", "devices", "plugins"]);
});
