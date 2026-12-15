// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { popoutName, popoutOf, showsHere } from "../src/lib/popout.ts";
import { hrefOf, isOldGitHubLink, pageOf, parseHash, type Route } from "../src/lib/route.ts";

test("routes survive a round trip through the URL, including a session's panel and a repository path with slashes", () => {
  const routes: Route[] = [
    { name: "home" },
    { name: "devices" },
    { name: "devices", section: "updates" },
    { name: "settings" },
    { name: "settings", plugin: "github-review" },
    { name: "settings", category: "claude" },
    { name: "accounts" },
    { name: "beta" },
    { name: "beta", feature: "session-paging" },
    { name: "automations" },
    { name: "automations", runs: true },
    { name: "automations", machine: "m 1", id: "a/1" },
    { name: "automations", machine: "m1", id: "a1", run: "r?1" },
    { name: "session", machine: "m1", sessionId: "s/1" },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "graph" } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "graph", repo: "org/web app" } },
    { name: "worktree", machine: "m1", path: "/Users/me/Gasho issue/a" },
  ];
  for (const r of routes) assert.deepEqual(parseHash(hrefOf(r)), r);
  assert.equal(hrefOf({ name: "session", machine: "m", sessionId: "s", panel: { kind: "graph", repo: "org/web" } }), "#/s/m/s/graph/org%2Fweb");
  assert.deepEqual(parseHash("#/s/m/s/graph/a/b"), { name: "home" });
  assert.deepEqual(parseHash("#/s/m/s/wiki"), { name: "home" });
  assert.deepEqual(parseHash("#/settings/p/Bad_ID"), { name: "home" });
  assert.deepEqual(parseHash("#/settings/Bad"), { name: "home" });
  assert.deepEqual(parseHash("#/beta/Bad"), { name: "home" });
});

test("plugins' pages, panels and worktree screens keep their params in the query, sorted, and a bad plugin id goes home", () => {
  const routes: Route[] = [
    { name: "plugins" },
    { name: "plugin", plugin: "kanban", page: "board", params: {} },
    { name: "plugin", plugin: "kanban", page: "board", params: { view: "すべて", q: "a&b=c" } },
    { name: "plugin", plugin: "github-review", page: "review", params: {}, panel: { id: "pr", params: {} } },
    { name: "plugin", plugin: "github-review", page: "review", params: { q: "is:open a/b?" }, panel: { id: "pr", params: { repo: "org/web app", number: "14", x: "a&b=c/d?" } } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "plugin", plugin: "git", id: "list", params: { kind: "pulls" } } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "plugin", plugin: "git", id: "item", params: { kind: "issues", number: "42", repo: "org/web app" } } },
    { name: "worktree", machine: "m1", path: "/Users/me/Gasho issue/a?b", view: { plugin: "github-allmighty", id: "issue", params: { number: "17" } } },
    { name: "worktree", machine: "m1", path: "/src/app", view: { plugin: "kanban", id: "board", params: {} } },
  ];
  for (const r of routes) assert.deepEqual(parseHash(hrefOf(r)), r);
  assert.equal(hrefOf({ name: "plugin", plugin: "kanban", page: "board", params: { b: "2", a: "1" } }), "#/p/kanban/board?a=1&b=2");
  assert.equal(
    hrefOf({ name: "plugin", plugin: "github-review", page: "review", params: { q: "is:open" }, panel: { id: "pr", params: { repo: "o/r", number: "5" } } }),
    "#/p/github-review/review/p/pr/number=5&repo=o%2Fr?q=is%3Aopen",
  );
  assert.equal(
    hrefOf({ name: "session", machine: "m", sessionId: "s", panel: { kind: "plugin", plugin: "git", id: "list", params: { kind: "issues" } } }),
    "#/s/m/s/p/git/list?kind=issues",
  );
  assert.equal(
    hrefOf({ name: "worktree", machine: "m", path: "/src/app", view: { plugin: "gh", id: "issue", params: { number: "17" } } }),
    "#/w/m/%2Fsrc%2Fapp/p/gh/issue?number=17",
  );
  for (const bad of ["#/p/GitHub/list/p/x",  "#/p/x/list", "#/p/a_b/list", "#/s/m/s/p/Kanban/board", "#/s/m/s/p/x/board", "#/w/m/%2Fa/p/Gh/issue", "#/w/m/%2Fa/p/gh"]) {
    assert.deepEqual(parseHash(bad), { name: "home" }, bad);
  }
});

test("links to Gasho's own issues and pull requests, from before the GitHub plugin, open the git plugin's panels", () => {
  const panel = (id: string, params: Record<string, string>): Route => ({
    name: "session",
    machine: "m",
    sessionId: "s",
    panel: { kind: "plugin", plugin: "git", id, params },
  });
  assert.deepEqual(parseHash("#/s/m/s/issues"), panel("list", { kind: "issues" }));
  assert.deepEqual(parseHash("#/s/m/s/pulls/api"), panel("list", { kind: "pulls", repo: "api" }));
  assert.deepEqual(parseHash("#/s/m/s/issue/42"), panel("item", { kind: "issues", number: "42" }));
  assert.deepEqual(parseHash("#/s/m/s/pull/7/org%2Fweb%20app"), panel("item", { kind: "pulls", number: "7", repo: "org/web app" }));
  // Numbers are positive whole numbers.
  assert.deepEqual(parseHash("#/s/m/s/issue/0"), { name: "home" });
  assert.deepEqual(parseHash("#/s/m/s/pull/1e3"), { name: "home" });
  // Such a link is told apart, so the address bar can get the plugin panel's URL instead.
  for (const old of ["#/s/m/s/issues", "#/s/m/s/pulls/api", "#/s/m/s/issue/42", "#/s/m/s/pull/7/api"]) assert.equal(isOldGitHubLink(old), true, old);
  for (const now of ["#/s/m/s", "#/s/m/s/graph", "#/s/m/s/p/git/list?kind=pulls", "#/s/m/s/files/issues", "#/"]) assert.equal(isOldGitHubLink(now), false, now);
});

test("the files panel keeps a folder's or a file's path in the URL, slashes and all, and refuses paths that leave the folder", () => {
  const routes: Route[] = [
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "files" } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "files", path: "apps/web" } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "file", path: "apps/web/src/App.tsx" } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "file", path: "メモ/今日 の#予定?.md" } },
    { name: "session", machine: "m1", sessionId: "s1", panel: { kind: "file", path: ".claude/settings.json" } },
  ];
  for (const r of routes) assert.deepEqual(parseHash(hrefOf(r)), r);
  assert.equal(hrefOf({ name: "session", machine: "m", sessionId: "s", panel: { kind: "files" } }), "#/s/m/s/files");
  assert.equal(hrefOf({ name: "session", machine: "m", sessionId: "s", panel: { kind: "files", path: "" } }), "#/s/m/s/files");
  assert.equal(hrefOf({ name: "session", machine: "m", sessionId: "s", panel: { kind: "file", path: "src/a b.ts" } }), "#/s/m/s/file/src/a%20b.ts");
  // A broken escape in the working server or the session goes home too, as in their other links.
  for (const bad of ["#/s/m/s/file", "#/s/m/s/file/", "#/s/m/s/files/../x", "#/s/m/s/file/a//b", "#/s/m/s/file/a/./b", "#/s/m/s/file/%E0%A4%A", "#/s/m/s/file/a%2F..%2Fb", "#/s/m/%/files/a", "#/s/%E0%A4/s/files", "#/s/m/%/file/a.txt"]) {
    assert.deepEqual(parseHash(bad), { name: "home" }, bad);
  }
  // An encoded slash is just another way of writing the path.
  assert.deepEqual(parseHash("#/s/m/s/file/src%2Fapp.ts"), { name: "session", machine: "m", sessionId: "s", panel: { kind: "file", path: "src/app.ts" } });
});

test("a panel opened or closed, a section scrolled to, or a Beta feature's detail stays on the page; another session or plugin page is another page", () => {
  const session: Route = { name: "session", machine: "m", sessionId: "s" };
  assert.equal(pageOf({ ...session, panel: { kind: "files", path: "src" } }), pageOf(session));
  // The Reactions screen keeps its list while another conversation, or the records, opens in it.
  assert.equal(pageOf({ name: "automations", machine: "m1", id: "a1", run: "r1" }), pageOf({ name: "automations", runs: true }));
  assert.notEqual(pageOf({ ...session, sessionId: "t" }), pageOf(session));
  const page: Route = { name: "plugin", plugin: "kanban", page: "board", params: { repo: "a" } };
  assert.equal(pageOf({ ...page, panel: { id: "card", params: { n: "1" } } }), pageOf(page));
  assert.notEqual(pageOf({ ...page, params: { repo: "b" } }), pageOf(page));
  assert.equal(pageOf({ name: "devices", section: "updates" }), pageOf({ name: "devices" }));
  assert.equal(pageOf({ name: "beta", feature: "session-paging" }), pageOf({ name: "beta" }));
  assert.notEqual(pageOf({ name: "settings" }), pageOf({ name: "plugins" }));
  assert.notEqual(pageOf({ name: "settings", category: "notify" }), pageOf({ name: "settings", category: "display" }));
});

test("a page's own window is named after the page, and shows that page only, with its panels and other params", () => {
  for (const p of [{ plugin: "kanban", page: "board" }, { plugin: "e2e-parts", page: "a/b c?#" }]) assert.deepEqual(popoutOf(popoutName(p)), p);
  for (const name of ["", "gasho-popout:", "gasho-popout:kanban", "gasho-popout:kanban/", "gasho-popout:a/b/c", "other:kanban/board"]) {
    assert.equal(popoutOf(name), undefined, name);
  }
  const own = { plugin: "kanban", page: "board" };
  assert.equal(showsHere({ name: "plugin", plugin: "kanban", page: "board", params: { q: "x" }, panel: { id: "card", params: { n: "1" } } }, own), true);
  const elsewhere: Route[] = [
    { name: "home" },
    { name: "session", machine: "m", sessionId: "s" },
    { name: "worktree", machine: "m", path: "/a", view: { plugin: "kanban", id: "board", params: {} } },
    { name: "plugin", plugin: "kanban", page: "list", params: {} },
    { name: "plugin", plugin: "git", page: "board", params: {} },
  ];
  for (const r of elsewhere) assert.equal(showsHere(r, own), false, hrefOf(r));
  // Gasho's own window shows anything.
  for (const r of elsewhere) assert.equal(showsHere(r), true, hrefOf(r));
});
