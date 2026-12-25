// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins' hub parts (plugin API 2.x, 4rtofl/Gasho.Web#386): the sidebar's items of gasho-plugin.json
// `wasm.contributes`, the pages, page panels and home tiles drawn from the hub part's trees, the sidebar's lists it adds
// to (session-categories, worktree-groupings), the pages of a plugin with no hub part drawn by its daemon parts, and what
// shows with a Gasho server that runs no hub part.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import type { ClientToHub, MachineInfo, PluginInfo, PluginTree } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { worktreeKey } from "@/lib/sessions";
import { worktreeListContext } from "@/lib/worktree-groupings";
import { PluginPageView, PluginSettingsSections } from "@/plugins/parts";
import { PluginWorktreeGroupingProbe, useWorktreeGroupings, type WorktreeGroupings } from "@/plugins/worktree-groupings";
import { connectHub, machine, session, type Hub } from "./hub";
import { TreeBuilder, treeOf } from "./tree-build";
import { tree2 } from "./tree-build-2";

beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Sessions in worktrees of their own (/w/<id>, of the repository /w/repo), the first used last. */
const inWorktree = (id: string, at: number) =>
  session(id, { name: `作業 ${id}`, cwd: `/w/${id}`, worktree: { path: `/w/${id}`, repo: "/w/repo", branch: `feat/${id}` }, lastActivityAt: at, startedAt: at });
const m1 = (): MachineInfo => machine("m1", [inWorktree("s1", 300), inWorktree("s2", 200)], { name: "Mac", canLaunch: true });

/**
 * A plugin with a web part (1.x: a sidebar item 「チャット」 and the sidebar's sessions in one category 「すべて」) and a
 * hub part of 2.x: a page with a label (an item of the sidebar), a page panel, a home tile, the sidebar's sessions in
 * its categories and a grouping of the worktrees.
 */
const rewind = (extra: Partial<PluginInfo> = {}, web = "/test/sidebar-plugin.ts"): PluginInfo => ({
  id: "rewind",
  manifest: {
    id: "rewind",
    name: "Rewind",
    version: "1.1.0",
    api: "1.23",
    web: { js: "web.js" },
    wasm: {
      api: "2.0",
      hub: "hub.wasm",
      contributes: {
        page: [{ id: "list", label: "一覧", icon: "list" }],
        pagePanel: [{ id: "detail" }],
        homeTile: [{ id: "count", label: "数" }],
        sessionCategories: [{ id: "session-categories" }],
        worktreeGroupings: [{ id: "worktree-groupings", label: "リポジトリごと" }],
      },
    },
  },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: web },
  values: {},
  shared: {},
  hub: { state: "running" },
  ...extra,
});

type Sent<T extends ClientToHub["type"]> = Extract<ClientToHub, { type: T }>;
const sentOf = <T extends ClientToHub["type"]>(hub: Hub, type: T) => hub.sent.filter((m): m is Sent<T> => m.type === type);
const rendered = (hub: Hub, slot: string) => sentOf(hub, "plugin.view.render").filter((m) => m.view.slot === slot);

const textTree = (text: string): PluginTree => treeOf((t) => t.column([t.text(text)]));
const nav = () => screen.getByRole("navigation", { name: "メニュー" });

// ---- 1. the sidebar's items of contributes, and the hub part's page they open ----

test("a page of the hub part with a label is an item of the sidebar, without running its code, and pressing it draws the page's tree", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  const item = await within(nav()).findByRole("button", { name: "一覧" });
  // The web part's item of the same plugin is not there: its pages are the hub part's.
  expect(within(nav()).queryByRole("button", { name: "チャット" })).toBeNull();
  expect(rendered(hub, "page")).toEqual([]);

  await user.click(item);
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(1));
  const open = rendered(hub, "page")[0]!;
  // No machine: gasho-hub sends it to the hub part.
  expect(open.machine).toBeUndefined();
  expect(open).toMatchObject({ plugin: "rewind", view: { slot: "page", id: "list", params: {}, app: { kind: "web", revision: 2 } } });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("一覧のページの木") });
  expect(await screen.findByText("一覧のページの木")).toBeTruthy();
  expect(location.hash).toBe("#/p/rewind/list");
});

test("a page of the hub part is drawn again when the hub part says it changed", async () => {
  location.hash = "#/p/rewind/list";
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(1));
  const first = rendered(hub, "page")[0]!;
  await hub.say({ type: "plugin.view.tree", requestId: first.requestId, revision: 1, tree: textTree("前の木") });
  await screen.findByText("前の木");
  await hub.say({ type: "plugin.view.invalidate", plugin: "rewind", instance: first.instance });
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(2));
  const again = rendered(hub, "page")[1]!;
  await hub.say({ type: "plugin.view.tree", requestId: again.requestId, revision: 1, tree: textTree("新しい木") });
  expect(await screen.findByText("新しい木")).toBeTruthy();
  // A daemon part's view of the same instance on a working server is another view.
  await hub.say({ type: "plugin.view.invalidate", plugin: "rewind", machine: "m1", instance: first.instance });
  expect(rendered(hub, "page")).toHaveLength(2);
});

// ---- 2. the home tiles and the page panels of the hub part ----

test("a home tile of the hub part is its tree, on the home screen", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  await waitFor(() => expect(rendered(hub, "home-tile")).toHaveLength(1));
  const open = rendered(hub, "home-tile")[0]!;
  expect(open.machine).toBeUndefined();
  expect(open).toMatchObject({ plugin: "rewind", view: { slot: "home-tile", id: "count" } });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("セッションは 2 つ") });
  const shown = await screen.findByText("セッションは 2 つ");
  // Under the tile's title, its label.
  expect(shown.closest("[data-gasho-plugin]")?.getAttribute("data-gasho-plugin")).toBe("rewind");
  expect(screen.getByText("数")).toBeTruthy();
});

// 4rtofl/Gasho.Epic#1633
const TILES = "gasho.homeTiles";
/** The home's tiles, in the order they show in, by the names their handles are read out with. */
const tiles = () =>
  within(screen.getByRole("main"))
    .getAllByRole("button", { name: /^「.+」を移動$/ })
    .map((b) => b.getAttribute("aria-label")?.slice(1, -"」を移動".length));
const moveTile = async (user: ReturnType<typeof userEvent.setup>, name: string, key: string) => {
  screen.getByRole("button", { name: `「${name}」を移動` }).focus();
  await user.keyboard(`{${key}}`);
};

test("a plugin's tile put first is first again once it is back, though others were moved while it did not show", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  await waitFor(() => expect(tiles()).toContain("数"));
  await moveTile(user, "数", "Home");
  expect(tiles().slice(0, 4)).toEqual(["数", "作業中", "確認待ち", "待機中"]);

  await hub.say({ type: "plugins", plugins: [rewind({ enabled: false })] });
  await waitFor(() => expect(tiles()).not.toContain("数"));
  await moveTile(user, "待機中", "Home");
  // Back in the default order, the plugin's place is still kept.
  await moveTile(user, "待機中", "ArrowRight");
  await moveTile(user, "待機中", "ArrowRight");
  expect(tiles().slice(0, 3)).toEqual(["作業中", "確認待ち", "待機中"]);
  await moveTile(user, "確認待ち", "Home");

  await hub.say({ type: "plugins", plugins: [rewind()] });
  await waitFor(() => expect(tiles().slice(0, 4)).toEqual(["数", "確認待ち", "作業中", "待機中"]));
});

test("the tile of a plugin removed, still in the order saved, moves none of the others", async () => {
  const user = userEvent.setup();
  localStorage.setItem(TILES, JSON.stringify(["waiting", "gone.tile", "busy", "idle", "sent"]));
  render(<App />);
  await connectHub({ machines: [m1()] });
  const saved = await waitFor(() => {
    const now = tiles();
    expect(now.slice(0, 4)).toEqual(["確認待ち", "作業中", "待機中", "送った指示"]);
    return now;
  });
  await moveTile(user, "送った指示", "Home");
  const moved = ["送った指示", ...saved.filter((t) => t !== "送った指示")];
  expect(tiles()).toEqual(moved);
  // As the page loaded again shows them.
  cleanup();
  render(<App />);
  await waitFor(() => expect(tiles()).toEqual(moved));
});

test("a page panel of the hub part is its tree, beside the page, with the params it was opened with", async () => {
  location.hash = "#/p/rewind/list/p/detail/id=7";
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  await waitFor(() => expect(rendered(hub, "page-panel")).toHaveLength(1));
  const open = rendered(hub, "page-panel")[0]!;
  expect(open.machine).toBeUndefined();
  expect(open).toMatchObject({ plugin: "rewind", view: { slot: "page-panel", id: "detail", params: { id: "7" } } });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("7 の詳しいこと") });
  expect(await screen.findByText("7 の詳しいこと")).toBeTruthy();
});

// ---- 3. the sidebar's lists of the hub part ----

/** The hub part's session-categories: a group 「リポ」 with s2 then s1, and its on-drop. */
const categoriesTree = (): PluginTree => {
  const t = new TreeBuilder();
  const s2 = t.add({ tag: "session-item", val: { machine: "m1", sessionId: "s2" } });
  const s1 = t.add({ tag: "session-item", val: { machine: "m1", sessionId: "s1" } });
  const group = t.add({ tag: "group", val: { id: "repo", title: "リポ", collapsed: false, children: [s2, s1], onDrop: "drop" } }, "g-repo");
  t.add({ tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: [group] } });
  return t.tree();
};

test("the hub part's session-categories are the sidebar's sessions, drawn as Gasho's rows, and a row opens its session", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({}, "/test/session-list-plugin.ts")], machines: [m1()] });
  await waitFor(() => expect(sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories")).toHaveLength(1));
  const asked = sentOf(hub, "plugin.view.contributions").find((m) => m.place === "session-categories")!;
  expect(asked.machine).toBeUndefined();
  expect(asked).toMatchObject({ plugin: "rewind", app: { kind: "web", revision: 2 } });
  await hub.say({ type: "plugin.view.tree", requestId: asked.requestId, revision: 1, tree: categoriesTree() });
  await within(nav()).findByText("リポ");
  // The web part's list (「すべて」) is not used: the hub part's is.
  expect(within(nav()).queryByText("すべて")).toBeNull();
  // In the hub part's order: s2, then s1.
  const names = within(nav())
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .flatMap((t) => ["作業 s1", "作業 s2"].filter((n) => t.startsWith(n)));
  expect(names).toEqual(["作業 s2", "作業 s1"]);

  await user.click(within(nav()).getByRole("button", { name: /作業 s2/ }));
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s2"));
});

test("the hub part's session-categories are read again when it says they changed", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({}, "/test/session-list-plugin.ts")], machines: [m1()] });
  const asked = () => sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories");
  await waitFor(() => expect(asked()).toHaveLength(1));
  await hub.say({ type: "plugin.view.tree", requestId: asked()[0]!.requestId, revision: 1, tree: categoriesTree() });
  await within(nav()).findByText("リポ");
  await hub.say({ type: "plugin.view.refresh", plugin: "rewind" });
  await waitFor(() => expect(asked()).toHaveLength(2));
});

/** Two groups with all a group of revision 2 tells of its heading, each of one item; the worktree of the second's 「＋」 is not known. */
const headed = (item: "session-item" | "worktree-item") => {
  const of = (id: string) => (item === "session-item" ? { machine: "m1", sessionId: id } : { machine: "m1", path: `/w/${id}` });
  return tree2((t) => {
    const a = t.add("group", { id: "a", title: "リポA", subtitle: "Mac の上", tooltip: "/w/repo の作業", launch: { machine: "m1", path: "/w/s2" }, children: [t.add(item, of("s1"))] });
    const b = t.add("group", { id: "b", title: "リポB", launch: { machine: "m1", path: "/w/gone" }, children: [t.add(item, of("s2"))] });
    t.column([a, b]);
  });
};

/** The working server once /clear gave s2 the id s2b; `kept`: s2 is still a session there too. */
const cleared = (kept = false): MachineInfo =>
  machine("m1", [inWorktree("s1", 300), { ...inWorktree("s2", 400), sessionId: "s2b", name: "続き s2", previousSessionIds: ["s2"] }, ...(kept ? [inWorktree("s2", 200)] : [])], {
    name: "Mac",
    canLaunch: true,
  });
/** The sidebar's headings 「リポ」・「別」・「その他」 and its rows' sessions, as they stand. */
const listed = () =>
  within(nav())
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .flatMap((t) => ["リポ", "別", "その他", "作業 s1", "作業 s2", "続き s2"].filter((n) => t.startsWith(n)));
/** Shows the sidebar's sessions by `tree`, the hub part's answer while s2 had its id. */
const listedBy = async (tree: PluginTree): Promise<Hub> => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({}, "/test/session-list-plugin.ts")], machines: [m1()] });
  const asked = () => sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories");
  await waitFor(() => expect(asked()).toHaveLength(1));
  await hub.say({ type: "plugin.view.tree", requestId: asked()[0]!.requestId, revision: 1, tree });
  await within(nav()).findByText("リポ");
  return hub;
};

test("31. a session /clear gave a new id stays where its id of before is in the hub part's answer, until a new one comes", async () => {
  const hub = await listedBy(categoriesTree());
  expect(listed()).toEqual(["リポ", "作業 s2", "作業 s1"]);
  expect(within(nav()).getByText("feat/s2")).toBeTruthy();
  await hub.say({ type: "machine", machine: cleared() });
  // No answer has come since: the same place, under the same worktree's name, and nothing in 「その他」.
  expect(sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories")).toHaveLength(1);
  expect(listed()).toEqual(["リポ", "続き s2", "作業 s1"]);
  expect(within(nav()).getByText("feat/s2")).toBeTruthy();
});

test("31. an id of before that is still a session's keeps its place, and the session that had it goes in 「その他」", async () => {
  const hub = await listedBy(categoriesTree());
  await hub.say({ type: "machine", machine: cleared(true) });
  expect(listed()).toEqual(["リポ", "作業 s2", "作業 s1", "その他", "続き s2"]);
});

test("31. a session whose id of before and new id are in two groups shows in the first only", async () => {
  const t = new TreeBuilder();
  const groups = [
    { id: "repo", title: "リポ", sessions: ["s2"] },
    { id: "other", title: "別", sessions: ["s2b", "s1"] },
  ].map(({ id, title, sessions }) =>
    t.add({
      tag: "group",
      val: { id, title, collapsed: false, children: sessions.map((sessionId) => t.add({ tag: "session-item", val: { machine: "m1", sessionId } })) },
    }),
  );
  t.add({ tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: groups } });
  const hub = await listedBy(t.tree());
  await hub.say({ type: "machine", machine: cleared() });
  expect(listed()).toEqual(["リポ", "続き s2", "別", "作業 s1"]);
});

/** What the Gasho server says of the plugin while gasho-plugin-host starts again. */
const starting = (info: PluginInfo): PluginInfo => ({ ...info, hub: { state: "stopped" } });

test.each(["", "while it is asked for them "])("35. the sidebar's sessions stay in the hub part's groups %swhile the part starts again, until it gives new ones", async (asking) => {
  const hub = await listedBy(categoriesTree());
  const info = rewind({}, "/test/session-list-plugin.ts");
  const asked = () => sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories");
  const stay = () => {
    expect(listed()).toEqual(["リポ", "作業 s2", "作業 s1"]);
    expect(screen.queryByText(/一覧を出せないので/)).toBeNull();
  };
  if (asking) {
    await hub.say({ type: "plugin.view.refresh", plugin: "rewind" });
    await waitFor(() => expect(asked()).toHaveLength(2));
    // What waits for an answer is told so before the page is told that the part does not run.
    await hub.say({ type: "plugin.view.tree", requestId: asked()[1]!.requestId, error: "gasho-plugin-host が止まりました。" });
  }
  await hub.say({ type: "plugins", plugins: [starting(info)] });
  stay();
  const before = asked().length;
  // As a new version, too.
  await hub.say({ type: "plugins", plugins: [{ ...info, hash: "h2" }] });
  await waitFor(() => expect(asked().length).toBeGreaterThan(before));
  stay();
  const t = new TreeBuilder();
  const s1 = t.add({ tag: "session-item", val: { machine: "m1", sessionId: "s1" } });
  const group = t.add({ tag: "group", val: { id: "other", title: "別", collapsed: false, children: [s1] } });
  t.add({ tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: [group] } });
  await hub.say({ type: "plugin.view.tree", requestId: asked().at(-1)!.requestId, revision: 1, tree: t.tree() });
  await waitFor(() => expect(listed()).toEqual(["別", "作業 s1", "その他", "作業 s2"]));
});

test("28. a group's subtitle, tooltip and launch are its heading's in the sidebar's sessions, and 「＋」 starts a session in that worktree", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ plugins: [rewind()], machines: [m1()] });
  const asked = await waitFor(() => {
    const m = sentOf(hub, "plugin.view.contributions").find((x) => x.place === "session-categories");
    expect(m).toBeDefined();
    return m!;
  });
  await hub.say({ type: "plugin.view.tree", requestId: asked.requestId, revision: 2, tree: headed("session-item") });
  await within(nav()).findByText("リポA");
  expect(within(nav()).getByText("Mac の上")).toBeTruthy();
  expect(within(nav()).getByTitle("/w/repo の作業").textContent).toContain("リポA");
  // Not where the screen does not know the worktree.
  expect(within(nav()).queryByRole("button", { name: /^リポB で新しいセッションを起動/ })).toBeNull();
  await user.click(within(nav()).getByRole("button", { name: /^リポA で新しいセッションを起動/ }));
  await waitFor(() => expect(sentOf(hub, "session.launch")).toMatchObject([{ machine: "m1", cwd: "/w/s2" }]));
});

/** Uses the worktree groupings as the sidebar does, and hands them to the test. */
function Groupings({ ctx, got }: { ctx: Parameters<typeof PluginWorktreeGroupingProbe>[0]["ctx"]; got: (g: WorktreeGroupings) => void }) {
  const g = useWorktreeGroupings();
  useEffect(() => {
    got(g);
  });
  return <PluginWorktreeGroupingProbe ctx={ctx} off={false} />;
}

test("the hub part's worktree-groupings are a grouping offered, and a worktree dropped in its group is a drop sent to the hub part", async () => {
  const machines = [m1()];
  const hub = await connectHub({ plugins: [rewind({}, "/test/session-list-plugin.ts")], machines });
  const { worktreesByLastUse } = await import("@/lib/sessions");
  const ctx = worktreeListContext(worktreesByLastUse(machines), machines);
  let groupings: WorktreeGroupings | undefined;
  render(<Groupings ctx={ctx} got={(g) => (groupings = g)} />);
  await waitFor(() => expect(groupings?.options.some((o) => o.plugin === "rewind" && o.label === "リポジトリごと")).toBe(true));
  const option = groupings!.options.find((o) => o.plugin === "rewind")!;
  act(() => groupings!.pick(option.key));
  await waitFor(() => expect(sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "worktree-groupings")).toHaveLength(1));
  const asked = sentOf(hub, "plugin.view.contributions").find((m) => m.place === "worktree-groupings")!;
  expect(asked.machine).toBeUndefined();
  const t = new TreeBuilder();
  const w1 = t.add({ tag: "worktree-item", val: { machine: "m1", path: "/w/s1" } });
  const a = t.add({ tag: "group", val: { id: "a", title: "A", collapsed: false, children: [w1], onDrop: "moved" } }, "ga");
  const w2 = t.add({ tag: "worktree-item", val: { machine: "m1", path: "/w/s2" } });
  const b = t.add({ tag: "group", val: { id: "b", title: "B", collapsed: false, children: [w2], onDrop: "moved" } }, "gb");
  t.add({ tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: [a, b] } });
  await hub.say({ type: "plugin.view.tree", requestId: asked.requestId, revision: 1, tree: t.tree() });
  await waitFor(() => expect(groupings?.mode.kind).toBe("grouped"));
  if (groupings?.mode.kind !== "grouped") throw new Error("not grouped");
  expect(groupings.mode.categories.map((c) => [c.title, c.worktrees.map((w) => w.key)])).toEqual([
    ["A", [worktreeKey("m1", "/w/s1")]],
    ["B", [worktreeKey("m1", "/w/s2")]],
  ]);
  expect(groupings.move).toBeDefined();

  // /w/s1 dropped in B: the hub part gets B's on-drop, with the worktree.
  let done: Promise<void> | undefined;
  act(() => {
    done = groupings!.move!({ worktree: worktreeKey("m1", "/w/s1"), from: "a", to: "b", index: 1 });
  });
  await waitFor(() => expect(sentOf(hub, "plugin.view.event")).toHaveLength(1));
  const event = sentOf(hub, "plugin.view.event")[0]!;
  expect(event.machine).toBeUndefined();
  expect(event.instance).toBeUndefined();
  expect(event).toMatchObject({
    plugin: "rewind",
    place: "worktree-groupings",
    event: { action: "moved", key: "gb", value: { tag: "drop", val: { tag: "worktree", val: { machine: "m1", path: "/w/s1" } } } },
  });
  await hub.say({ type: "plugin.view.result", requestId: event.requestId });
  await done;

  // 35. The part starts again: the groups stay, also of a new version, until it gives new ones.
  const info = rewind({}, "/test/session-list-plugin.ts");
  for (const plugin of [starting(info), { ...info, hash: "h2" }]) {
    await hub.say({ type: "plugins", plugins: [plugin] });
    expect(groupings.mode).toMatchObject({ kind: "grouped", categories: [{ title: "A" }, { title: "B" }] });
  }
});

test("28. a group's subtitle, tooltip and launch are its heading's in a grouping of the worktrees too", async () => {
  const machines = [m1()];
  const hub = await connectHub({ plugins: [rewind()], machines });
  const { worktreesByLastUse } = await import("@/lib/sessions");
  const ctx = worktreeListContext(worktreesByLastUse(machines), machines);
  let groupings: WorktreeGroupings | undefined;
  render(<Groupings ctx={ctx} got={(g) => (groupings = g)} />);
  await waitFor(() => expect(groupings?.options.some((o) => o.plugin === "rewind")).toBe(true));
  act(() => groupings!.pick(groupings!.options.find((o) => o.plugin === "rewind")!.key));
  await waitFor(() => expect(sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "worktree-groupings")).toHaveLength(1));
  const asked = sentOf(hub, "plugin.view.contributions").find((m) => m.place === "worktree-groupings")!;
  await hub.say({ type: "plugin.view.tree", requestId: asked.requestId, revision: 2, tree: headed("worktree-item") });
  await waitFor(() => expect(groupings?.mode.kind).toBe("grouped"));
  if (groupings?.mode.kind !== "grouped") throw new Error("not grouped");
  const [a, b] = groupings.mode.categories;
  expect(a).toMatchObject({ title: "リポA", description: "Mac の上", hint: "/w/repo の作業", launch: worktreeKey("m1", "/w/s2") });
  expect(b).toMatchObject({ title: "リポB" });
  for (const field of ["description", "hint", "launch"]) expect(b).not.toHaveProperty(field);
});

// ---- 4. the pages of a plugin with no hub part, drawn by its daemon parts ----

/** A plugin with a daemon part alone (2.x), whose page is drawn on the working server picked, or on each. */
const daemonPaged = (machines: "pick" | "each"): PluginInfo => ({
  id: "stats",
  manifest: {
    id: "stats",
    name: "Stats",
    version: "2.0.0",
    api: "1.23",
    wasm: { api: "2.0", daemon: "daemon.wasm", contributes: { page: [{ id: "usage", label: "使い方", machines }] } },
  },
  dev: false,
  enabled: true,
  values: {},
  shared: {},
  daemon: { m1: { state: "running", wasm: true }, m2: { state: "running", wasm: true }, m3: { state: "running" } },
});
const servers = () => [machine("m1", [], { name: "Mac" }), machine("m2", [], { name: "Linux" }), machine("m3", [], { name: "Old" })];

test("the page of a plugin with no hub part, for each working server, is the daemon part's tree of each, under its name", async () => {
  const hub = await connectHub({ plugins: [daemonPaged("each")], machines: servers() });
  render(<PluginPageView plugin="stats" page="usage" params={{}} />);
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(2));
  const [a, b] = rendered(hub, "page");
  // Only the working servers whose gasho-daemon runs the component: not m3, which runs daemon.js.
  expect([a!.machine, b!.machine]).toEqual(["m1", "m2"]);
  expect(a!.view).toMatchObject({ slot: "page", id: "usage" });
  await hub.say({ type: "plugin.view.tree", requestId: a!.requestId, revision: 1, tree: textTree("Mac の数") });
  await hub.say({ type: "plugin.view.tree", requestId: b!.requestId, revision: 1, tree: textTree("Linux の数") });
  expect(await screen.findByText("Mac の数")).toBeTruthy();
  expect(screen.getByText("Linux の数")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Mac" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Linux" })).toBeTruthy();
});

test("the page of a plugin with no hub part, on one working server, is drawn on the one picked", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ plugins: [daemonPaged("pick")], machines: servers() });
  render(<PluginPageView plugin="stats" page="usage" params={{}} />);
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(1));
  expect(rendered(hub, "page")[0]!.machine).toBe("m1");
  const picker = screen.getByRole("combobox", { name: "working server" });
  expect(within(picker).getAllByRole("option").map((o) => o.textContent)).toEqual(["Mac", "Linux"]);
  await user.selectOptions(picker, "m2");
  await waitFor(() => expect(rendered(hub, "page")).toHaveLength(2));
  const open = rendered(hub, "page")[1]!;
  expect(open.machine).toBe("m2");
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("Linux の数") });
  expect(await screen.findByText("Linux の数")).toBeTruthy();
});

test("a page of a plugin with no hub part is an item of the sidebar too", async () => {
  render(<App />);
  await connectHub({ plugins: [daemonPaged("pick")], machines: servers() });
  expect(await within(nav()).findByRole("button", { name: "使い方" })).toBeTruthy();
});

// ---- 5. the settings of scope hub ----

/** A plugin with a setting of its own (scope server) and one of its hub part (wasm.settings, scope hub). */
const withHubSettings = (extra: Partial<PluginInfo> = {}): PluginInfo => {
  const base = rewind();
  return {
    ...base,
    manifest: {
      ...base.manifest,
      settings: { title: { label: "見出し", scope: "server", type: "string", default: "" } },
      wasm: {
        ...base.manifest.wasm!,
        settings: { rows: { label: "行の数", description: "一つの見出しに並べるセッションの数", scope: "hub", type: "number", default: 20, min: 1 } },
        contributes: { ...base.manifest.wasm!.contributes, settings: [{ id: "more" }] },
      },
    },
    values: { title: "", rows: 20 },
    ...extra,
  };
};

test("a setting of scope hub (wasm.settings) shows on the settings screen with the plugin's own, and is kept on the Gasho server", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ plugins: [withHubSettings()], machines: [m1()] });
  render(<PluginSettingsSections />);
  const section = screen.getByRole("region", { name: "Rewind" });
  await user.click(within(section).getByRole("button", { name: "Rewind" }));
  expect(within(section).getByRole("textbox", { name: "見出し" })).toBeTruthy();
  const rows = within(section).getByRole("spinbutton", { name: "行の数" });
  expect(rows).toHaveProperty("value", "20");
  expect(within(section).getByText("一つの見出しに並べるセッションの数")).toBeTruthy();
  expect(within(section).getByText("Gasho サーバーで共通の設定")).toBeTruthy();
  await user.clear(rows);
  await user.type(rows, "30{Enter}");
  expect(hub.sent.filter((m) => m.type === "plugin.setting").at(-1)).toMatchObject({ type: "plugin.setting", plugin: "rewind", key: "rows", value: 30 });
  await hub.answer({ ok: true });
  // The Gasho server tells every screen the value kept.
  await hub.say({ type: "plugins", plugins: [withHubSettings({ values: { title: "", rows: 30 } })] });
  expect(within(section).getByRole("spinbutton", { name: "行の数" })).toHaveProperty("value", "30");
});

test("the settings view of the hub part is its tree, in the plugin's section of the settings screen", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ plugins: [withHubSettings()], machines: [m1()] });
  render(<PluginSettingsSections />);
  const section = screen.getByRole("region", { name: "Rewind" });
  await user.click(within(section).getByRole("button", { name: "Rewind" }));
  await waitFor(() => expect(rendered(hub, "settings")).toHaveLength(1));
  const open = rendered(hub, "settings")[0]!;
  expect(open.machine).toBeUndefined();
  expect(open.view).toMatchObject({ slot: "settings", id: "more" });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("hub の part の設定の木") });
  expect(await within(section).findByText("hub の part の設定の木")).toBeTruthy();
});

test("with a Gasho server that runs no hub part, the settings of wasm.settings do not show, and the plugin's own do", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ plugins: [withHubSettings({ hub: undefined })], machines: [m1()] });
  render(<PluginSettingsSections />);
  const section = screen.getByRole("region", { name: "Rewind" });
  await user.click(within(section).getByRole("button", { name: "Rewind" }));
  expect(within(section).getByRole("textbox", { name: "見出し" })).toBeTruthy();
  expect(within(section).queryByRole("spinbutton", { name: "行の数" })).toBeNull();
  expect(sentOf(hub, "plugin.view.render")).toEqual([]);
});

// ---- 6. with a Gasho server that runs no hub part (no PluginInfo.hub), the web part, as before ----

test("with a Gasho server that runs no hub part, a plugin with a hub part shows its web part's sidebar items, and no view is asked for", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({ hub: undefined })], machines: [m1()] });
  expect(await within(nav()).findByRole("button", { name: "チャット" })).toBeTruthy();
  expect(within(nav()).queryByRole("button", { name: "一覧" })).toBeNull();
  expect(sentOf(hub, "plugin.view.render")).toEqual([]);
  expect(sentOf(hub, "plugin.view.contributions")).toEqual([]);
});

test("with a Gasho server that runs no hub part, the web part's list of sessions is used, and no list is asked for", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({ hub: undefined }, "/test/session-list-plugin.ts")], machines: [m1()] });
  expect(await within(nav()).findByText("すべて")).toBeTruthy();
  expect(sentOf(hub, "plugin.view.contributions")).toEqual([]);
});

test.each(["stopped", "failed"] as const)(
  "while the Gasho server says the hub part is %s and it did not run before, the web part's sidebar items and list of sessions are used, and nothing is asked of the hub part",
  async (state) => {
    render(<App />);
    const hub = await connectHub({ plugins: [rewind({ id: `rewind-${state}`, hub: { state, ...(state === "failed" ? { error: "hub.wasm が読めません" } : {}) } }, "/test/session-list-plugin.ts")], machines: [m1()] });
    expect(await within(nav()).findByText("すべて")).toBeTruthy();
    expect(within(nav()).queryByRole("button", { name: "一覧" })).toBeNull();
    expect(screen.queryByText(/一覧を出せないので/)).toBeNull();
    expect(sentOf(hub, "plugin.view.contributions")).toEqual([]);
    expect(sentOf(hub, "plugin.view.render")).toEqual([]);
  },
);

test("the hub part's session-categories with no session are an empty list, not a list that failed", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [rewind({}, "/test/session-list-plugin.ts")], machines: [machine("m1", [], { name: "Mac", canLaunch: true })] });
  const asked = () => sentOf(hub, "plugin.view.contributions").filter((m) => m.place === "session-categories");
  await waitFor(() => expect(asked()).toHaveLength(1));
  const t = new TreeBuilder();
  t.add({ tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: [] } });
  await hub.say({ type: "plugin.view.tree", requestId: asked()[0]!.requestId, revision: 1, tree: t.tree() });
  await waitFor(() => expect(screen.queryByText(/一覧を出せないので/)).toBeNull());
  expect(within(nav()).queryByText("すべて")).toBeNull();
});
