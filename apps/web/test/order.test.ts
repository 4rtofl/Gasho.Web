// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeSessions, arrangeTabs, arrangeTiles, putBack, rememberSessions, rememberTiles, reorderShown, sameOrder } from "../src/lib/order.ts";

const TILES = ["busy", "waiting", "idle", "sent", "sessions", "notifications"];

test("the tiles keep the default order until they are dragged", () => {
  assert.deepEqual(arrangeTiles(TILES, undefined), TILES);
  assert.deepEqual(arrangeTiles(TILES, ["sessions", "busy", "waiting", "idle", "sent", "notifications"]), [
    "sessions",
    "busy",
    "waiting",
    "idle",
    "sent",
    "notifications",
  ]);
});

test("a tile missing from the saved order goes after the tile it follows by default; ids no longer tiles are left out", () => {
  // "idle" was added after the order was saved; "old" is a tile that went away; a repeated id counts once.
  assert.deepEqual(arrangeTiles(TILES, ["notifications", "waiting", "old", "busy", "sent", "sessions", "busy"]), [
    "notifications",
    "waiting",
    "idle",
    "busy",
    "sent",
    "sessions",
  ]);
  // The first tile, when missing, goes first.
  assert.deepEqual(arrangeTiles(["a", "b", "c"], ["c", "b"]), ["a", "c", "b"]);
});

// 4rtofl/Gasho.Epic#1633
test("saving the tiles' order keeps the places of the saved ids that are no tiles now; the default order is saved only while there are some", () => {
  assert.deepEqual(rememberTiles(["b", "a", "c"], ["a", "b", "c"], undefined), ["b", "a", "c"]);
  assert.equal(rememberTiles(["a", "b", "c"], ["a", "b", "c"], ["b", "a", "c"]), undefined);
  assert.deepEqual(rememberTiles(["a", "b", "c"], ["a", "b", "c"], ["p.x", "b", "p.y", "a", "c"]), ["p.x", "a", "p.y", "b", "c"]);
  // "b" was added after the order was saved.
  assert.deepEqual(rememberTiles(["c", "a", "b"], ["a", "b", "c"], ["p.x", "a", "c", "p.y"]), ["p.x", "c", "a", "b", "p.y"]);
});

test("the dragged order of the sessions stays; sessions started since come first, in the order of last use", () => {
  const byLastUse = ["new2", "s3", "new1", "s1", "s2"];
  assert.deepEqual(arrangeSessions(byLastUse, undefined), byLastUse);
  assert.deepEqual(arrangeSessions(byLastUse, ["s1", "gone", "s2", "s3"]), ["new2", "new1", "s1", "s2", "s3"]);
});

test("the dragged order of a worktree's tabs stays; tabs of sessions started since come last, in the order they started", () => {
  const byStart = ["s1", "s2", "s3", "new1", "new2"];
  assert.deepEqual(arrangeTabs(byStart, undefined), byStart);
  assert.deepEqual(arrangeTabs(byStart, ["s3", "gone", "s1", "s2", "s3"]), ["s3", "s1", "s2", "new1", "new2"]);
});

// 4rtofl/Gasho.Epic#801: a tab gasho-daemon refused to pin, while another was pinned.
test("a tab put back goes before the tab that followed it, the others staying as they moved since", () => {
  assert.deepEqual(putBack(["c", "b", "a", "d"], "c", ["a", "b", "c", "d"]), ["b", "a", "c", "d"]);
  // The tab that followed it is gone: before the next one; none left, last.
  assert.deepEqual(putBack(["b", "a", "d", "e"], "b", ["a", "b", "c", "d", "e"]), ["a", "b", "d", "e"]);
  assert.deepEqual(putBack(["b", "a"], "b", ["a", "b", "c"]), ["a", "b"]);
});

test("saving the sessions' order keeps the saved sessions not shown now, after the shown ones", () => {
  assert.deepEqual(rememberSessions(["b", "a"], undefined), ["b", "a"]);
  assert.deepEqual(rememberSessions(["b", "a"], ["a", "offline", "b"]), ["b", "a", "offline"]);
  const many = Array.from({ length: 300 }, (_, i) => `old${i}`);
  assert.equal(rememberSessions(["a"], many).length, 200);
  assert.equal(rememberSessions(["a"], many)[0], "a");
  // More shown than that: all of them are saved, in the order dragged into, and show in it again.
  const shown = Array.from({ length: 250 }, (_, i) => `s${i}`);
  const dragged = [shown[249]!, ...shown.slice(0, 249)];
  const saved = rememberSessions(dragged, many);
  assert.deepEqual(saved, dragged);
  assert.deepEqual(arrangeSessions(shown, saved), dragged);
});

test("dragging in the sidebar narrowed to one repository leaves the other repositories' worktrees where they were", () => {
  assert.deepEqual(reorderShown(["a1", "b1", "a2", "b2", "a3"], ["a3", "a1", "a2"]), ["a3", "b1", "a1", "b2", "a2"]);
  assert.deepEqual(reorderShown(["a", "b"], ["b", "a"]), ["b", "a"]);
});

test("sameOrder compares the ids one by one", () => {
  assert.ok(sameOrder(["a", "b"], ["a", "b"]));
  assert.ok(!sameOrder(["a", "b"], ["b", "a"]));
  assert.ok(!sameOrder(["a"], ["a", "b"]));
});
