// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "@gasho/protocol";
import type { WorktreeListContext, WorktreeListWorktree } from "../src/lib/sidebar-lists.ts";
import type { WorktreeHeading } from "@gasho/protocol";
import { headingCategories, placementOf } from "../src/lib/grouping-manual.ts";
import { normalizeWorktreeCategories } from "../src/lib/worktree-groupings.ts";

const machine = (id: string, worktreeHeadings?: Record<string, string>): MachineInfo => ({
  id,
  name: id,
  connected: true,
  lastSeen: 0,
  sessions: [],
  ...(worktreeHeadings ? { worktreeHeadings } : {}),
});
const worktree = (path: string, m: MachineInfo): WorktreeListWorktree => ({
  key: `${m.id}\u001f${path}`,
  machine: m,
  path,
  repo: path,
  repoName: path.split("/").pop(),
  sessions: [],
  registered: false,
  status: "unknown",
});
const shown = (cs: { title: string; worktrees: { key: string }[] }[]) => cs.map((c) => `${c.title}: ${c.worktrees.map((w) => w.key).join(",")}`);

const HEADINGS: WorktreeHeading[] = [
  { id: "doing", title: "進行中" },
  { id: "review", title: "レビュー待ち" },
  { id: "done", title: "完了" },
];

const mac = machine("mac", { "/a": "review", "/b": "doing", "/c": "review", "/d": "removed" });
const pc = machine("pc", { "/a": "done" });
const ctx = (...worktrees: WorktreeListWorktree[]): WorktreeListContext => ({ machines: [mac, pc], worktrees });

test("a category per heading in their order, empty ones too; worktrees under no heading, or a removed one, go in 「その他」", () => {
  const c = ctx(worktree("/c", mac), worktree("/a", mac), worktree("/a", pc), worktree("/b", mac), worktree("/d", mac), worktree("/e", mac));
  const got = headingCategories(HEADINGS, c);
  // Under a heading, Gasho's order (the one used last first). Each working server keeps its own worktrees' headings.
  assert.deepEqual(shown(got), ["進行中: mac\u001f/b", "レビュー待ち: mac\u001f/c,mac\u001f/a", "完了: pc\u001f/a"]);
  // The ids are the headings' (Gasho keeps the dragged order and the folding by them), and Gasho's second line stays.
  assert.deepEqual(
    got.map((x) => x.id),
    ["doing", "review", "done"],
  );
  assert.ok(got.every((x) => x.worktrees.every((w) => !("description" in w))));
  // The rest go in 「その他」, which Gasho adds at the end; the empty headings show.
  assert.deepEqual(shown(normalizeWorktreeCategories(got, c)).slice(-1), ["その他: mac\u001f/d,mac\u001f/e"]);
  assert.deepEqual(shown(normalizeWorktreeCategories(headingCategories(HEADINGS, ctx(worktree("/e", mac))), ctx(worktree("/e", mac)))), [
    "進行中: ",
    "レビュー待ち: ",
    "完了: ",
    "その他: mac\u001f/e",
  ]);
  // Without headings, every worktree is in 「その他」.
  assert.deepEqual(shown(headingCategories([], c)), []);
});

test("a row dropped in a heading puts its worktree there; in 「その他」, under none", () => {
  const c = ctx(worktree("/a", mac), worktree("/a", pc));
  assert.deepEqual(placementOf({ worktree: "pc\u001f/a", from: "done", to: "doing", index: 0 }, c), { machine: "pc", path: "/a", heading: "doing" });
  assert.deepEqual(placementOf({ worktree: "mac\u001f/a", from: "review", to: null, index: 0 }, c), { machine: "mac", path: "/a" });
  assert.equal(placementOf({ worktree: "mac\u001f/gone", from: null, to: "doing", index: 0 }, c), undefined);
});
