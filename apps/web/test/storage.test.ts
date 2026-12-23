// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What this browser keeps in localStorage beside the hooks that read it: the worktrees kept in the sidebar
// (lib/remembered-worktrees), the grouping of the worktrees picked, the plugin list shown last and the sidebar's Reactions
// folded (lib/session-list-prefs), the sections of the settings screen kept open (lib/settings-sections), the
// conversations open outside Gasho whose banner was closed (lib/outside-dismissed). Each module keeps what it read, so each case
// loads it afresh over a storage of its own. npm run test:coverage
// counts only one of these loads of a file, so it shows the two modules less covered than they are.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { RememberedWorktree } from "../src/lib/sessions.ts";

/** A localStorage that keeps what is written (`blocked`: every call throws, as in a private window). */
function storage(initial: Record<string, string> = {}, blocked = false) {
  const items = new Map(Object.entries(initial));
  const writes: [string, string | null][] = [];
  const fake = {
    getItem: (k: string) => {
      if (blocked) throw new Error("SecurityError");
      return items.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      writes.push([k, v]);
      if (blocked) throw new Error("QuotaExceededError");
      items.set(k, v);
    },
    removeItem: (k: string) => {
      writes.push([k, null]);
      if (blocked) throw new Error("SecurityError");
      items.delete(k);
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true, writable: true });
  return { items, writes };
}

// A load has the modules it imports to itself too, as a tab has: they take the number of the load that imports them.
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    const load = specifier.startsWith(".") && context.parentURL ? new URL(context.parentURL).search : "";
    return load ? { ...resolved, url: resolved.url + load } : resolved;
  },
});

let loads = 0;
async function fresh<T>(relative: string): Promise<T> {
  return (await import(`${new URL(relative, import.meta.url).href}?${++loads}`)) as T;
}

type Worktrees = typeof import("../src/lib/remembered-worktrees.ts");
type Prefs = typeof import("../src/lib/session-list-prefs.ts");
type Sections = typeof import("../src/lib/settings-sections.ts");
type Dismissed = typeof import("../src/lib/outside-dismissed.ts");

const wt = (n: string, more: Partial<RememberedWorktree> = {}): RememberedWorktree => ({ machine: "mac", path: `/src/${n}`, label: n, subfolders: false, ...more });
const saved = (s: { items: Map<string, string> }) => JSON.parse(s.items.get("gasho.worktrees") ?? "null") as RememberedWorktree[] | null;

test("worktrees are kept new ones first; one kept already is updated where it is; none twice; the oldest go past 100", async () => {
  const s = storage();
  const { rememberWorktrees, forgetWorktree } = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  rememberWorktrees([wt("a"), wt("b")]);
  assert.deepEqual(saved(s)?.map((r) => r.label), ["a", "b"]);
  rememberWorktrees([wt("c"), wt("b", { branch: "feat/x" }), wt("c")]);
  assert.deepEqual(saved(s), [wt("c"), wt("a"), wt("b", { branch: "feat/x" })]);
  // Nothing new: nothing written.
  const writes = s.writes.length;
  rememberWorktrees([wt("a"), wt("b", { branch: "feat/x" })]);
  assert.equal(s.writes.length, writes);
  // The same path on another machine is another worktree.
  rememberWorktrees([wt("a", { machine: "ubuntu" })]);
  forgetWorktree("mac", "/src/a");
  assert.deepEqual(saved(s)?.map((r) => `${r.machine}:${r.label}`), ["ubuntu:a", "mac:c", "mac:b"]);

  rememberWorktrees(Array.from({ length: 105 }, (_, i) => wt(`n${i}`)));
  const kept = saved(s) ?? [];
  assert.equal(kept.length, 100);
  assert.equal(kept[0]?.label, "n0");
  assert.equal(kept.at(-1)?.label, "n99");
});

test("kept worktrees of a wrong shape are left out, and storage that cannot be read starts with none", async () => {
  const good = wt("good", { repo: "r", branch: "main", github: { owner: "o", name: "n", url: "https://github.com/o/n" } });
  const bad = [
    { ...wt("m"), machine: 1 },
    { ...wt("p"), path: null },
    { ...wt("l"), label: undefined },
    { ...wt("x"), subfolders: "no" },
    { ...wt("r"), repo: 1 },
    { ...wt("z"), branch: 1 },
    { ...wt("f"), repoFolder: false },
    { ...wt("y"), github: { owner: "o" } },
    null,
    "mac:/src/w",
  ];
  const s = storage({ "gasho.worktrees": JSON.stringify([...bad, good]) });
  const read = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  read.forgetWorktree("mac", "/src/none");
  assert.deepEqual(saved(s), [good]);

  for (const text of ["{", JSON.stringify({ worktrees: [good] })]) {
    const broken = storage({ "gasho.worktrees": text });
    (await fresh<Worktrees>("../src/lib/remembered-worktrees.ts")).forgetWorktree("mac", "/src/none");
    assert.deepEqual(saved(broken), []);
  }
});

test("where storage is blocked, the worktrees are kept for this page view", async () => {
  const s = storage({}, true);
  const { rememberWorktrees } = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  rememberWorktrees([wt("a")]);
  rememberWorktrees([wt("b")]);
  const last = s.writes.at(-1)?.[1];
  assert.deepEqual((JSON.parse(last ?? "[]") as RememberedWorktree[]).map((r) => r.label), ["b", "a"]);
});

// Two tabs of one browser: the module loaded twice over the same storage (4rtofl/Gasho.Epic#1528).
test("a worktree taken off in one tab does not come back when another tab keeps a new one, and each tab's parents stay", async () => {
  const s = storage();
  const one = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  const two = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  one.rememberWorktrees([wt("a"), wt("b")]);
  one.rememberParents(new Map([["a", "/src"]]));
  two.rememberWorktrees([wt("a"), wt("b")]);
  two.rememberParents(new Map([["a", "/src"]]));
  one.forgetWorktree("mac", "/src/a");
  one.rememberParents(new Map([["b", "/src/b"]]));
  two.rememberWorktrees([wt("b"), wt("c")]);
  two.rememberParents(new Map([["c", "/src/c"]]));
  assert.deepEqual(saved(s)?.map((r) => r.label), ["c", "b"]);
  assert.deepEqual(one.rememberedWorktrees().map((r) => r.label), ["c", "b"]);
  assert.deepEqual(JSON.parse(s.items.get("gasho.worktreeParents") ?? "null"), [["a", "/src"], ["b", "/src/b"], ["c", "/src/c"]]);
});

test("where storage is full, what was changed is kept for this page view", async () => {
  const s = storage({ "gasho.worktrees": JSON.stringify([wt("a"), wt("b")]) });
  const { rememberWorktrees, forgetWorktree, rememberedWorktrees } = await fresh<Worktrees>("../src/lib/remembered-worktrees.ts");
  const { foldReactions, reactionsFolded } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  const { dismissOutside, dismissedOutside } = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  localStorage.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  forgetWorktree("mac", "/src/a");
  rememberWorktrees([wt("c")]);
  foldReactions(true);
  dismissOutside("mac\u001f/src/app", ["o1"]);
  dismissOutside("mac\u001f/src/lib", ["o2"]);
  assert.deepEqual(rememberedWorktrees().map((r) => r.label), ["c", "b"]);
  assert.equal(reactionsFolded(), true);
  assert.deepEqual([dismissedOutside("mac\u001f/src/app"), dismissedOutside("mac\u001f/src/lib")], [["o1"], ["o2"]]);
  assert.deepEqual(saved(s)?.map((r) => r.label), ["a", "b"]);
});

test("the grouping picked is saved when it changes, not when the one saved (in an earlier page) is picked again", async () => {
  const s = storage({ "gasho.worktreeGrouping": JSON.stringify({ plugin: "p", grouping: "status" }) });
  const { chooseGrouping } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  chooseGrouping({ plugin: "p", grouping: "status" });
  assert.equal(s.writes.length, 0);
  chooseGrouping("none");
  assert.equal(s.items.get("gasho.worktreeGrouping"), '"none"');
  chooseGrouping("none");
  assert.equal(s.writes.length, 1);
  chooseGrouping({ plugin: "p", grouping: "repo" });
  assert.equal(s.items.get("gasho.worktreeGrouping"), JSON.stringify({ plugin: "p", grouping: "repo" }));
});

test("Better WorktreeList's grouping picked, and the order and folding kept of it, are Gasho's own grouping's", async () => {
  const kept = JSON.stringify({ categories: ["waiting", "busy"], folded: ["busy"] });
  const s = storage({
    "gasho.worktreeGrouping": JSON.stringify({ plugin: "better-worktree-list", grouping: "status" }),
    "gasho.worktreeGrouping.better-worktree-list/status": kept,
    "gasho.worktreeGrouping.better-worktree-list/repo": JSON.stringify({ folded: ["x"] }),
    "gasho.worktreeGrouping.@gasho/repo": JSON.stringify({ folded: ["y"] }),
  });
  const { chooseGrouping, groupingChoice, takeOverGroupingPrefs } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  assert.deepEqual(groupingChoice(), { plugin: "@gasho", grouping: "status" });
  // Picking it again writes nothing: it is the one picked.
  chooseGrouping({ plugin: "@gasho", grouping: "status" });
  assert.equal(s.writes.length, 0);
  // The plugin's order and folding move to Gasho's grouping, once.
  takeOverGroupingPrefs("@gasho/status");
  assert.equal(s.items.get("gasho.worktreeGrouping.@gasho/status"), kept);
  assert.equal(s.items.has("gasho.worktreeGrouping.better-worktree-list/status"), false);
  // What Gasho's grouping has kept already stays.
  takeOverGroupingPrefs("@gasho/repo");
  assert.equal(s.items.get("gasho.worktreeGrouping.@gasho/repo"), JSON.stringify({ folded: ["y"] }));
  // Another plugin's grouping has nothing to take over.
  const writes = s.writes.length;
  takeOverGroupingPrefs("other/status");
  assert.equal(s.writes.length, writes);
});

test("Worktree Status's 「手で決めた状態」 picked, and the order and folding kept of it by its headings' ids, are Gasho's own one's", async () => {
  const kept = JSON.stringify({ categories: ["h-1", "in-review", "in-progress"], folded: ["in-review"], sessions: { "in-progress": ["mac\u001f/b", "mac\u001f/a"] } });
  const s = storage({
    "gasho.worktreeGrouping": JSON.stringify({ plugin: "worktree-status", grouping: "manual" }),
    "gasho.worktreeGrouping.worktree-status/manual": kept,
  });
  const { groupingChoice, takeOverGroupingPrefs } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  assert.deepEqual(groupingChoice(), { plugin: "@gasho", grouping: "manual" });
  takeOverGroupingPrefs("@gasho/manual");
  assert.equal(s.items.get("gasho.worktreeGrouping.@gasho/manual"), kept);
  assert.equal(s.items.has("gasho.worktreeGrouping.worktree-status/manual"), false);
});

test("「分けない」 picked stays, and so does another plugin's grouping", async () => {
  storage({ "gasho.worktreeGrouping": '"none"' });
  assert.equal((await fresh<Prefs>("../src/lib/session-list-prefs.ts")).groupingChoice(), "none");
  storage({ "gasho.worktreeGrouping": JSON.stringify({ plugin: "worktree-status", grouping: "status" }) });
  assert.deepEqual((await fresh<Prefs>("../src/lib/session-list-prefs.ts")).groupingChoice(), { plugin: "worktree-status", grouping: "status" });
  storage();
  assert.equal((await fresh<Prefs>("../src/lib/session-list-prefs.ts")).groupingChoice(), undefined);
});

test("the plugin list shown last is saved when it changes, and forgotten when none is shown", async () => {
  const s = storage({ "gasho.sessionList": JSON.stringify({ plugin: "p", hideTabs: true }) });
  const { rememberList } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  rememberList({ plugin: "p", hideTabs: true });
  assert.equal(s.writes.length, 0);
  rememberList({ plugin: "p", hideTabs: false });
  assert.equal(s.items.get("gasho.sessionList"), JSON.stringify({ plugin: "p", hideTabs: false }));
  rememberList({ plugin: "q", hideTabs: false });
  assert.equal(s.items.get("gasho.sessionList"), JSON.stringify({ plugin: "q", hideTabs: false }));
  rememberList(undefined);
  assert.equal(s.items.has("gasho.sessionList"), false);
  rememberList(undefined);
  assert.equal(s.writes.length, 3);
});

test("the sidebar's Reactions folded are kept, nothing once unfolded; what cannot be read is unfolded", async () => {
  const s = storage();
  const { foldReactions, reactionsFolded } = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  assert.equal(reactionsFolded(), false);
  foldReactions(false);
  assert.equal(s.writes.length, 0);
  foldReactions(true);
  assert.equal(s.items.get("gasho.sidebar.reactionsFolded"), "true");
  assert.equal(reactionsFolded(), true);
  foldReactions(false);
  assert.equal(s.items.has("gasho.sidebar.reactionsFolded"), false);
  storage({ "gasho.sidebar.reactionsFolded": "true" });
  assert.equal((await fresh<Prefs>("../src/lib/session-list-prefs.ts")).reactionsFolded(), true);
  storage({ "gasho.sidebar.reactionsFolded": '"yes"' });
  assert.equal((await fresh<Prefs>("../src/lib/session-list-prefs.ts")).reactionsFolded(), false);
  storage({}, true);
  const blocked = await fresh<Prefs>("../src/lib/session-list-prefs.ts");
  blocked.foldReactions(true);
  assert.equal(blocked.reactionsFolded(), true);
});

test("the sections kept open are read again when another tab changed them, not opened from what this page read before", async () => {
  const s = storage({ "gasho.settingsOpen": JSON.stringify(["push"]) });
  const { setSettingsSectionOpen } = await fresh<Sections>("../src/lib/settings-sections.ts");
  setSettingsSectionOpen("versions", true);
  assert.equal(s.items.get("gasho.settingsOpen"), JSON.stringify(["push", "versions"]));
  // Another tab folded both and opened one of a plugin.
  s.items.set("gasho.settingsOpen", JSON.stringify(["plugin:notes"]));
  setSettingsSectionOpen("push", true);
  assert.equal(s.items.get("gasho.settingsOpen"), JSON.stringify(["plugin:notes", "push"]));
  setSettingsSectionOpen("plugin:notes", false);
  setSettingsSectionOpen("push", false);
  assert.equal(s.items.has("gasho.settingsOpen"), false);
});

test("where storage is blocked, or cannot be written, the sections are kept open for this page view", async () => {
  const blocked = storage({}, true);
  const { setSettingsSectionOpen } = await fresh<Sections>("../src/lib/settings-sections.ts");
  setSettingsSectionOpen("push", true);
  setSettingsSectionOpen("versions", true);
  assert.equal(blocked.writes.at(-1)?.[1], JSON.stringify(["push", "versions"]));

  const s = storage({ "gasho.settingsOpen": JSON.stringify(["push"]) });
  const full = await fresh<Sections>("../src/lib/settings-sections.ts");
  localStorage.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  full.setSettingsSectionOpen("versions", true);
  localStorage.setItem = (k: string, v: string) => void s.items.set(k, v);
  full.setSettingsSectionOpen("chat-text", true);
  assert.equal(s.items.get("gasho.settingsOpen"), JSON.stringify(["push", "versions", "chat-text"]));
});

test("a closed banner stays closed over the conversations open then, worktree by worktree, after the page is loaded again", async () => {
  storage();
  const page = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  page.dismissOutside("mac\u001f/src/app", ["o1", "o2"]);
  page.dismissOutside("mac\u001f/src/lib", ["x"]);
  page.dismissOutside("mac\u001f/src/app", ["o2", "o3"]);
  const next = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  assert.deepEqual(next.dismissedOutside("mac\u001f/src/app"), ["o2", "o3"]);
  assert.deepEqual(next.dismissedOutside("mac\u001f/src/lib"), ["x"]);
  assert.deepEqual(next.dismissedOutside("ubuntu\u001f/src/app"), []);

  // 100 worktrees at most: the one closed longest ago goes first.
  for (let i = 0; i < 99; i++) next.dismissOutside(`mac\u001f/src/n${i}`, ["s"]);
  const last = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  assert.deepEqual(last.dismissedOutside("mac\u001f/src/app"), ["o2", "o3"]);
  assert.deepEqual(last.dismissedOutside("mac\u001f/src/lib"), []);
});

test("a banner closed in one tab stays closed when another tab closes another worktree's", async () => {
  storage();
  const one = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  const two = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  assert.deepEqual(two.dismissedOutside("mac\u001f/src/app"), []);
  one.dismissOutside("mac\u001f/src/app", ["o1"]);
  two.dismissOutside("mac\u001f/src/lib", ["o2"]);
  const next = await fresh<Dismissed>("../src/lib/outside-dismissed.ts");
  assert.deepEqual([next.dismissedOutside("mac\u001f/src/app"), next.dismissedOutside("mac\u001f/src/lib")], [["o1"], ["o2"]]);
});
