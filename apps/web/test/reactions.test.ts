// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the Reactions screen and the sidebar's AvatarStack say of the automations (4rtofl/Gasho.Epic#823).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Automation, AutomationRun, MachineInfo } from "@gasho/protocol";
import {
  byLastRun,
  cannotRunText,
  decidedTexts,
  glyphOf,
  groupReactions,
  initials,
  interleave,
  isUnread,
  listReactions,
  monthDayTime,
  nameProblem,
  olderMachines,
  postsOf,
  REACTION_EMOJIS,
  runWorking,
  showsReactions,
  stackTip,
  withRun,
  withSeen,
} from "../src/lib/reactions.ts";

const reaction = (id: string, extra: Partial<Automation> = {}): Automation => ({
  id,
  name: id,
  trigger: { type: "checks", repo: "4rtofl/Gasho.Web", conclusion: "failure" },
  folder: { type: "path", path: "/w/web" },
  prompt: "/fix",
  enabled: true,
  createdAt: 1,
  activeSince: 1,
  ...extra,
});
const draft = (id: string): Automation => ({ id, name: id, draft: true, enabled: false, createdAt: 1, activeSince: 1 });

const machine = (id: string, extra: Partial<MachineInfo> = {}): MachineInfo => ({ id, name: id, connected: true, lastSeen: 0, sessions: [], ...extra });

const run = (id: string, at: number, extra: Partial<AutomationRun> = {}): AutomationRun => ({ id, automationId: "a", name: "a", at, event: { kind: "manual", at }, ...extra });

test("the initials are the first letters of the first two words, capitalized, by code point", () => {
  assert.equal(initials("ci-fix"), "C");
  assert.equal(initials("epic review bot"), "ER");
  assert.equal(initials("  朝の まとめ "), "朝ま");
  assert.equal(initials("𠮷野 家"), "𠮷家");
  assert.equal(initials(" "), "?");
  assert.deepEqual(glyphOf({ name: "ci fix", emoji: "🩹" }), { text: "🩹", emoji: true });
  assert.deepEqual(glyphOf({ name: "ci fix" }), { text: "CF", emoji: false });
});

test("the dialog offers 23 emoji after 「絵文字なし」: 24 cells", () => {
  assert.equal(REACTION_EMOJIS.length + 1, 24);
  assert.equal(new Set(REACTION_EMOJIS).size, REACTION_EMOJIS.length);
});

test("Reactions show for the working servers whose gasho-daemon keeps them, and only while the Beta feature is on", () => {
  const mac = machine("mac", { canReactions: true, canAutomations: true, automations: [reaction("a"), reaction("b")] });
  const old = machine("old", { canAutomations: true, automations: [reaction("c")] });
  const none = machine("none", { canReactions: true, canAutomations: true, automations: [] });
  assert.equal(showsReactions(true, [mac, old]), true);
  assert.equal(showsReactions(false, [mac]), false);
  assert.equal(showsReactions(true, [old]), false);
  assert.deepEqual(
    listReactions([old, mac, none]).map((r) => r.key),
    ["mac/a", "mac/b"],
  );
  // An older gasho-daemon's automations are left out, and said so; one without any is not.
  assert.deepEqual(
    olderMachines([mac, old, machine("empty", { canAutomations: true, automations: [] })]).map((m) => m.id),
    ["old"],
  );
});

test("the stack puts the Reactions in the order they ran, the latest first, and those never run after them as listed", () => {
  const list = [reaction("a", { lastRunAt: 10 }), reaction("never1"), reaction("b", { lastRunAt: 30 }), reaction("never2"), reaction("c", { lastRunAt: 20 })].map((automation) => ({ automation }));
  assert.deepEqual(
    byLastRun(list).map((r) => r.automation.id),
    ["b", "c", "a", "never1", "never2"],
  );
});

test("the list splits the Reactions into 作りかけ, 有効 and 停止中, leaving out a group with none", () => {
  const list = [reaction("on"), draft("d"), reaction("off", { enabled: false }), reaction("on2")].map((automation) => ({ automation }));
  assert.deepEqual(
    groupReactions(list).map((g) => [g.title, g.items.map((r) => r.automation.id)]),
    [
      ["作りかけ", ["d"]],
      ["有効", ["on", "on2"]],
      ["停止中", ["off"]],
    ],
  );
  assert.deepEqual(
    groupReactions([{ automation: reaction("on") }]).map((g) => g.group),
    ["enabled"],
  );
});

test("the tooltip says the name and when it last ran, as 「名前 · 12/15 14:04」", () => {
  const at = new Date(2026, 11, 5, 9, 4).getTime();
  assert.equal(monthDayTime(at), "12/05 09:04");
  assert.equal(stackTip({ name: "ci-fix", lastRunAt: at }), "ci-fix · 12/05 09:04");
  assert.equal(stackTip({ name: "ci-fix" }), "ci-fix");
});

test("a draft and one in the pull request's worktree cannot run now; the rest can, paused ones too", () => {
  assert.equal(cannotRunText(draft("d")), "いつ何をするかが決まると動かせます");
  assert.match(cannotRunText(reaction("w", { folder: { type: "worktree" } })) ?? "", /今すぐは動かせません/);
  assert.equal(cannotRunText(reaction("p", { enabled: false })), undefined);
});

test("the band says what was decided, and that nothing is for a draft", () => {
  assert.deepEqual(decidedTexts(draft("d")), [{ text: "いつ何をするかは、まだ決まっていません。下の会話で決めます。" }]);
  const texts = decidedTexts(reaction("r", { chrome: true }));
  assert.deepEqual(
    texts.map((t) => t.label),
    [undefined, "条件", "フォルダー", "送る文"],
  );
  assert.equal(texts[2]?.text, "/w/web（Chrome つき）");
  assert.equal(texts[3]?.text, "/fix");
});

test("posts not read: one ran after its conversation was last opened; one never seen is taken as read when seen", () => {
  assert.equal(isUnread(100, { lastRunAt: 101 }), true);
  assert.equal(isUnread(100, { lastRunAt: 100 }), false);
  assert.equal(isUnread(100, {}), false);
  assert.equal(isUnread(undefined, { lastRunAt: 101 }), false);
  const opened = { "m/a": 5 };
  assert.equal(withSeen(opened, ["m/a"], 9), opened);
  assert.deepEqual(withSeen(opened, ["m/a", "m/b"], 9), { "m/a": 5, "m/b": 9 });
});

test("a name is 1 to 80 characters, one of a kind on the working server", () => {
  const list = [reaction("a", { name: "ci-fix" }), reaction("b", { name: "morning" })];
  assert.equal(nameProblem(" ", list), "名前を書いてください。");
  assert.equal(nameProblem("x".repeat(81), list), "名前は 80 文字までです。");
  assert.equal(nameProblem("😀".repeat(80), list), undefined);
  assert.equal(nameProblem(" ci-fix ", list), "この working server に、同じ名前の Reaction があります。");
  // Its own name, renaming it.
  assert.equal(nameProblem("ci-fix", list, "a"), undefined);
});

test("a run told replaces the one of its id, the latest first; a Reaction's posts are its runs, the oldest first", () => {
  const runs = [run("r2", 20), run("r1", 10)];
  assert.deepEqual(
    withRun(runs, run("r3", 30)).map((r) => r.id),
    ["r3", "r2", "r1"],
  );
  const filled = withRun(runs, run("r1", 10, { summary: "直しました", finishedAt: 15 }));
  assert.deepEqual(
    filled.map((r) => [r.id, r.summary]),
    [
      ["r2", undefined],
      ["r1", "直しました"],
    ],
  );
  assert.deepEqual(
    postsOf([run("x", 5, { automationId: "other" }), ...runs], "a").map((r) => r.id),
    ["r1", "r2"],
  );
});

test("a run works while its session has not finished its reply", () => {
  assert.equal(runWorking({ sessionId: "s" }), true);
  assert.equal(runWorking({ sessionId: "s", finishedAt: 1 }), false);
  assert.equal(runWorking({ skipped: "dailyLimit" }), false);
  assert.equal(runWorking({}), false);
});

test("posts go among the turns by time, before the first turn written after them; the rest at the end", () => {
  assert.deepEqual(interleave([10, 30], [20, 5, 40]), [
    { kind: "post", i: 1 },
    { kind: "turn", i: 0 },
    { kind: "post", i: 0 },
    { kind: "turn", i: 1 },
    { kind: "post", i: 2 },
  ]);
  // A turn whose time is not known keeps its place after the one before.
  assert.deepEqual(interleave([10, undefined, 30], [20]), [
    { kind: "turn", i: 0 },
    { kind: "turn", i: 1 },
    { kind: "post", i: 0 },
    { kind: "turn", i: 2 },
  ]);
  assert.deepEqual(interleave([], [1]), [{ kind: "post", i: 0 }]);
});
