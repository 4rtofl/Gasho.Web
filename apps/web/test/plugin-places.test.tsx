// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the views of plugin API 2.2 show (4rtofl/Gasho.Web#443): the header over a conversation, a worktree's tabs, the
// buttons of the session panels, a full page, the home tiles, the heads of pages and panels, and the places of views
// that show nothing now. The numbers are those of the issue's conditions. Heights are in e2e/tests/plugin-places.spec.ts.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, PluginInfo, PluginPress } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { PluginConversationEnd, PluginReplyCardEnd } from "@/plugins/parts";
import { whyStill } from "@/plugins/views";
import { connectHub, machine, session, type Hub } from "./hub";
import { daemonKit, give, hubKit, nth, open, readsOf, rendersOf, sentOf, serverOf } from "./plugin-kit";
import { treeOf } from "./tree-build";
import { type Tree2, tree2 } from "./tree-build-2";

beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
});

const GITHUB = { owner: "4rtofl", repo: "demo", url: "https://github.com/4rtofl/demo" };
const WORKTREE = { path: "/w/s1", repo: "/w/repo", branch: "feat/s1" };
const s1 = (extra = {}) => session("s1", { name: "作業", cwd: "/w/s1", worktree: WORKTREE, ...extra });
const m1 = (extra = {}): MachineInfo => machine("m1", [s1(extra)], { name: "Mac", canLaunch: true });

async function start(hash: string, plugins: PluginInfo[], machines = [m1()]): Promise<Hub> {
  location.hash = hash;
  render(<App />);
  return connectHub({ plugins, machines, server: serverOf() });
}
const SESSION = "#/s/m1/s1";
const main = () => within(screen.getByRole("main"));

// ---- 1. sessionHeader ----

const headerKit = daemonKit({ sessionHeader: [{ id: "session-header" }] });

test("1. the buttons a plugin adds to the header over a conversation reach its handle, and are read again on refresh", async () => {
  const hub = await start(SESSION, [headerKit]);
  const asked = await nth(() => readsOf(hub, "session-header"));
  expect(asked).toMatchObject({ plugin: "kit", machine: "m1", sessionId: "s1", app: { revision: 2 } });
  await give(hub, asked, tree2((t) => t.row([t.button("取り込む", "pull", {}, "p")])));
  await userEvent.click(await main().findByRole("button", { name: "取り込む" }));
  const event = await nth(() => sentOf(hub, "plugin.view.event"));
  expect(event).toMatchObject({ plugin: "kit", machine: "m1", place: "session-header", sessionId: "s1", event: { action: "pull", key: "p" } });
  expect(event.instance).toBeUndefined();
  await hub.say({ type: "plugin.view.result", requestId: event.requestId });

  await hub.say({ type: "plugin.view.refresh", plugin: "kit", machine: "m1" });
  await give(hub, await nth(() => readsOf(hub, "session-header"), 2), tree2((t) => t.row([t.button("取り込んだ", "pull", {}, "p")])));
  expect(await main().findByRole("button", { name: "取り込んだ" })).toBeTruthy();
  expect(main().queryByRole("button", { name: "取り込む" })).toBeNull();
});

test("1. the header is read again when the session's state changes, and not for its last activity alone", async () => {
  const hub = await start(SESSION, [headerKit]);
  await give(hub, await nth(() => readsOf(hub, "session-header")), tree2((t) => t.row([t.button("前", "a")])));
  await hub.say({ type: "machine", machine: m1({ lastActivityAt: 5 }) });
  expect(readsOf(hub, "session-header")).toHaveLength(1);
  await hub.say({ type: "machine", machine: m1({ status: "busy", lastActivityAt: 6 }) });
  await nth(() => readsOf(hub, "session-header"), 2);
});

// ---- 2. worktreeTabs ----

const tabsKit = daemonKit({ worktreeTabs: [{ id: "worktree-tabs" }], worktreeView: [{ id: "board" }] });
const tab = (label: string, tabId: string) => ({ view: "board", params: [["tab", tabId]] as [string, string][], label, badge: "3" });

test("2. the tabs a plugin adds to a worktree open its screen, are marked while it is open, and go when it leaves them out", async () => {
  const hub = await start(SESSION, [tabsKit]);
  const asked = await nth(() => readsOf(hub, "worktree-tabs"));
  expect(asked).toMatchObject({ plugin: "kit", machine: "m1", worktree: "/w/s1" });
  await give(hub, asked, tree2((t) => t.row([t.add("worktree-tab", tab("カンバン", "a")), t.add("worktree-tab", tab("一覧", "b"))])));
  const board = await screen.findByRole("button", { name: /カンバン/ });
  expect(board.textContent).toContain("3");
  expect(board.getAttribute("aria-current")).toBeNull();

  await userEvent.click(board);
  await waitFor(() => expect(location.hash).toBe("#/w/m1/%2Fw%2Fs1/p/kit/board?tab=a"));
  const view = await nth(() => rendersOf(hub, "worktree-view"));
  expect(view.view).toMatchObject({ id: "board", worktree: "/w/s1", params: { tab: "a" } });
  // The row of tabs of the worktree's screen is another one: it asks for itself.
  const again = readsOf(hub, "worktree-tabs").at(-1)!;
  await give(hub, again, tree2((t) => t.row([t.add("worktree-tab", tab("カンバン", "a")), t.add("worktree-tab", tab("一覧", "b"))])));
  expect((await screen.findByRole("button", { name: /カンバン/ })).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("button", { name: /一覧/ }).getAttribute("aria-current")).toBeNull();

  const before = readsOf(hub, "worktree-tabs").length;
  await hub.say({ type: "plugin.view.refresh", plugin: "kit", machine: "m1" });
  await give(hub, await nth(() => readsOf(hub, "worktree-tabs"), before + 1), tree2((t) => t.row([t.add("worktree-tab", tab("一覧", "b"))])));
  await waitFor(() => expect(screen.queryByRole("button", { name: /カンバン/ })).toBeNull());
  expect(screen.getByRole("button", { name: /一覧/ })).toBeTruthy();
});

// ---- 3. the buttons of the session panels ----

const panelsKit = (more: unknown[] = []) =>
  daemonKit({
    sessionPanel: [
      { id: "late", label: "あと", order: 900 },
      { id: "list", label: "PR", order: 100, title: "Pull request の一覧", when: "github", opens: "item" },
      { id: "item" },
      { id: "plain", label: "なか" },
      ...more,
    ],
  });
const headerButtons = () =>
  main()
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .filter((t) => ["あと", "PR", "なか", "ファイル", "変"].includes(t));

test("3. the buttons of the session panels go by their order among Gasho's own", async () => {
  await start(SESSION, [panelsKit()], [machine("m1", [s1({ github: GITHUB })], { name: "Mac" })]);
  await main().findByRole("button", { name: "PR" });
  expect(headerButtons().filter((t) => t !== "ファイル")).toEqual(["PR", "なか", "あと"]);
  expect(main().getByRole("button", { name: "PR" }).title).toBe("Pull request の一覧");
});

test("3. a button for sessions on GitHub is left out of the others", async () => {
  await start(SESSION, [panelsKit()]);
  await main().findByRole("button", { name: "なか" });
  expect(main().queryByRole("button", { name: "PR" })).toBeNull();
});

test("3. a session whose folder holds a repository on GitHub counts as one", async () => {
  await start(SESSION, [panelsKit()], [m1({ repos: [{ path: "app", github: GITHUB }] })]);
  expect(await main().findByRole("button", { name: "PR" })).toBeTruthy();
});

test("3. the button of the panel that opens another is marked while that one is open", async () => {
  await start(`${SESSION}/p/kit/item`, [panelsKit()], [m1({ github: GITHUB })]);
  expect((await screen.findByRole("button", { name: "PR" })).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "なか" }).getAttribute("aria-pressed")).toBe("false");
});

test("3. values of another shape in contributes count as not written: nothing of the plugin goes for them", async () => {
  const wrong = { order: "100", title: 5, when: "elsewhere", opens: ["item"], parts: "daemon" };
  const hub = await start(SESSION, [
    panelsKit([{ id: "odd", label: "変", ...wrong }, null, "text", { label: "名無し" }]),
    hubKit(
      {
        homeTile: [{ id: "n", label: "数", size: "huge", tall: "yes", after: 3 }],
        page: [{ id: "p", label: "ページ", layout: 1, icon: 7 }],
        sessionHeader: "none" as unknown as unknown[],
        pagePanel: {} as unknown as unknown[],
      },
      { id: "kit2" },
    ),
  ]);
  expect(await main().findByRole("button", { name: "変" })).toBeTruthy();
  expect(headerButtons()).toEqual(["なか", "変", "あと"]);
  expect(await screen.findByRole("button", { name: "ページ" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "ページ" }));
  await open(hub, "page", tree2((t) => t.text("ページの中身")));
  expect(await screen.findByText("ページの中身")).toBeTruthy();
  location.hash = "#/";
  await open(hub, "home-tile", tree2((t) => t.text("7 件")));
  expect(await screen.findByText("7 件")).toBeTruthy();
});

// ---- 14. the button of a panel, by the session's agent ----

const agentsKit = (api = "2.2") =>
  daemonKit(
    {
      sessionPanel: [
        { id: "a", label: "Claude だけ", agents: ["claude"] },
        { id: "b", label: "Codex だけ", agents: ["codex"] },
        { id: "c", label: "GitHub の Claude", agents: ["claude", "antigravity"], when: "github" },
        { id: "d", label: "形違い 1", agents: "codex" },
        { id: "e", label: "形違い 2", agents: ["codex", 5] },
        { id: "f", label: "どれでも" },
      ],
    },
    { api },
  );
const agentButtons = () =>
  main()
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .filter((t) => /だけ|GitHub の|形違い|どれでも/.test(t));
const ALWAYS = ["形違い 1", "形違い 2", "どれでも"];

test.each([
  ["of no name, which is Claude Code's,", {}, ["Claude だけ", ...ALWAYS]],
  ["of Claude Code on GitHub", { agent: "claude", github: GITHUB }, ["Claude だけ", "GitHub の Claude", ...ALWAYS]],
  ["of Codex on GitHub", { agent: "codex", github: GITHUB }, ["Codex だけ", ...ALWAYS]],
  ["of Antigravity on GitHub", { agent: "antigravity", github: GITHUB }, ["GitHub の Claude", ...ALWAYS]],
] as const)("14. a session %s has the buttons of the panels for its agent", async (_, extra, shown) => {
  await start(SESSION, [agentsKit()], [m1(extra)]);
  await main().findByRole("button", { name: "どれでも" });
  expect(agentButtons()).toEqual(shown);
});

test("14. a panel opened by its link shows for any agent, and before 2.2 the agents are not looked at", async () => {
  const hub = await start(`${SESSION}/p/kit/b`, [agentsKit()]);
  await open(hub, "session-panel", tree2((t) => t.text("パネルの中身")));
  expect(await screen.findByText("パネルの中身")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Codex だけ" })).toBeNull();
  await hub.say({ type: "plugins", plugins: [agentsKit("2.1")] });
  expect(await screen.findByRole("button", { name: "Codex だけ" })).toBeTruthy();
});

// ---- 4. a full page ----

test("4. a page with the layout full has no width of its own and no title; another has both", async () => {
  const hub = await start("#/p/kit/wide", [hubKit({ page: [{ id: "wide", label: "広い", layout: "full" }, { id: "plain", label: "ふつう" }] })]);
  await open(hub, "page", tree2((t) => t.text("いっぱい"), { fill: true }));
  const shown = await screen.findByText("いっぱい");
  expect(shown.closest("[data-gasho-page]")?.getAttribute("data-gasho-page")).toBe("full");
  // Read out all the same.
  expect(main().getByRole("heading", { name: "広い" }).className).toContain("sr-only");
  location.hash = "#/p/kit/plain";
  await give(hub, await nth(() => rendersOf(hub, "page"), 2), tree2((t) => t.text("余白")));
  expect((await screen.findByText("余白")).closest("[data-gasho-page]")?.getAttribute("data-gasho-page")).toBe("");
  expect(main().getByRole("heading", { name: "ふつう" }).className).not.toContain("sr-only");
});

// ---- 5. the home tiles ----

test("5. a home tile comes after the tile it names, in its size", async () => {
  await start("#/", [
    hubKit({
      homeTile: [
        { id: "end", label: "おわり" },
        { id: "wide", label: "広い数", after: "waiting", size: "medium", tall: true },
        { id: "one", label: "小さい数", after: "waiting", size: "stat" },
      ],
    }),
  ]);
  const names = () =>
    main()
      .getAllByRole("button", { name: /^「.+」を移動$/ })
      .map((b) => b.getAttribute("aria-label")!.slice(1, -"」を移動".length));
  await waitFor(() => expect(names()).toContain("広い数"));
  expect(names().slice(0, 4)).toEqual(["作業中", "確認待ち", "広い数", "小さい数"]);
  expect(names().at(-1)).toBe("おわり");
  const tile = (name: string) => screen.getByRole("button", { name: `「${name}」を移動` }).parentElement!.className;
  expect(tile("広い数")).toContain("col-span-2");
  expect(tile("広い数")).toContain("row-span-2");
  expect(tile("小さい数")).not.toContain("col-span");
  expect(tile("おわり")).not.toContain("row-span-2");
});

// ---- 6. the head of the tree ----

const HEAD = { title: "Issue の一覧", subtitle: "4rtofl/demo", icon: { name: "github", tone: "neutral" as const, label: "GitHub" } };

test("6. the head of a page's tree is the head of the page, with its buttons", async () => {
  const hub = await start("#/p/kit/list", [hubKit({ page: [{ id: "list", label: "一覧" }] })]);
  expect(await main().findByRole("heading", { name: "一覧" })).toBeTruthy();
  const asked = await open(
    hub,
    "page",
    tree2((t) => t.column([t.text("本文"), t.button("読み直す", "reload", {}, "r")].slice(0, 1)), { header: { ...HEAD, actions: [1] } }),
  );
  const title = await main().findByRole("heading", { name: "Issue の一覧" });
  expect(title.tagName).toBe("H1");
  expect(main().getAllByRole("heading")).toHaveLength(1);
  expect(main().getByText("4rtofl/demo")).toBeTruthy();
  await userEvent.click(main().getByRole("button", { name: "読み直す" }));
  expect(await nth(() => sentOf(hub, "plugin.view.event"))).toMatchObject({ instance: asked.instance, event: { action: "reload", key: "r" } });
});

test("6. the head of a panel's tree is the head of the panel", async () => {
  const hub = await start(`${SESSION}/p/kit/list`, [daemonKit({ sessionPanel: [{ id: "list", label: "PR" }] })]);
  await open(hub, "session-panel", tree2((t) => t.column([t.text("本文"), t.button("読み直す", "reload")].slice(0, 1)), { header: { ...HEAD, actions: [1] } }));
  const panel = await screen.findByRole("region", { name: "Issue の一覧" });
  expect(within(panel).getAllByRole("heading")).toHaveLength(1);
  expect(within(panel).getByRole("button", { name: "読み直す" })).toBeTruthy();
  expect(within(panel).getByRole("button", { name: "閉じる" })).toBeTruthy();
});

test("6. back in the head goes back in the history when that is where the person came from, else opens it", async () => {
  const back = { tag: "page" as const, val: { id: "list", params: [] as [string, string][] } };
  const item = tree2((t) => t.text("詳細"), { header: { title: "#17", actions: [], back } });
  const hub = await start("#/p/kit/list", [hubKit({ page: [{ id: "list", label: "一覧" }, { id: "item" }] })]);
  await open(hub, "page", tree2((t) => t.button("開く", "x", { press: { tag: "open", val: { tag: "page", val: { id: "item", params: [["n", "17"]] } } } })));
  await userEvent.click(await main().findByRole("link", { name: "開く" }));
  await give(hub, await nth(() => rendersOf(hub, "page"), 2), item);
  const length = history.length;
  await userEvent.click(await main().findByRole("link", { name: "戻る" }));
  await waitFor(() => expect(location.hash).toBe("#/p/kit/list"));
  // One back: what was gone from is still ahead.
  expect(history.length).toBe(length);
  history.forward();
  await waitFor(() => expect(location.hash).toBe("#/p/kit/item?n=17"));

  // Come to from elsewhere: it is opened.
  location.hash = "#/settings";
  await waitFor(() => expect(main().queryByText("詳細")).toBeNull());
  const before = rendersOf(hub, "page").length;
  location.hash = "#/p/kit/item?n=17";
  await give(hub, await nth(() => rendersOf(hub, "page"), before + 1), item);
  await userEvent.click(await main().findByRole("link", { name: "戻る" }));
  await waitFor(() => expect(location.hash).toBe("#/p/kit/list"));
});

// ---- 8. a view that shows nothing now ----

const NOTHING = { nodes: [], fill: false };

test("8. a view at the end of a reply and of the conversation leaves nothing once its tree is empty: no box, no tree before, no error", async () => {
  const machines = [m1()];
  const hub = await connectHub({ machines, plugins: [daemonKit({ replyCardEnd: [{ id: "a" }], conversationEnd: [{ id: "b" }] })], server: serverOf() });
  const { container } = render(
    <>
      <div data-testid="card">
        <PluginReplyCardEnd machine={machines[0]!} session={machines[0]!.sessions[0]!} />
      </div>
      <div data-testid="end">
        <PluginConversationEnd machine={machines[0]!} session={machines[0]!.sessions[0]!} />
      </div>
    </>,
  );
  const card = await open(hub, "reply-card-end", tree2((t) => t.text("まとめ")));
  await open(hub, "conversation-end", NOTHING);
  expect(await screen.findByText("まとめ")).toBeTruthy();
  expect(screen.getByTestId("end").childNodes).toHaveLength(0);
  await hub.say({ type: "plugin.view.invalidate", plugin: "kit", machine: "m1", instance: card.instance });
  await give(hub, await nth(() => rendersOf(hub, "reply-card-end"), 2), NOTHING);
  await waitFor(() => expect(screen.getByTestId("card").childNodes).toHaveLength(0));
  expect(container.textContent).toBe("");
});

test("8. a home tile of an empty tree is not on the home, and comes back with its tree", async () => {
  const hub = await start("#/", [hubKit({ homeTile: [{ id: "n", label: "数", size: "stat" }] })]);
  const asked = await open(hub, "home-tile", NOTHING);
  await waitFor(() => expect(main().queryByRole("button", { name: "「数」を移動" })).toBeNull());
  expect(main().queryByRole("heading", { name: "数" })).toBeNull();
  await hub.say({ type: "plugin.view.invalidate", plugin: "kit", instance: asked.instance });
  await give(hub, await nth(() => rendersOf(hub, "home-tile"), 2), tree2((t) => t.text("3 件")));
  expect(await main().findByText("3 件")).toBeTruthy();
  expect(main().getByRole("button", { name: "「数」を移動" })).toBeTruthy();
});

test("8. a page and a panel of an empty tree have their head alone", async () => {
  const hub = await start("#/p/kit/list/p/side", [hubKit({ page: [{ id: "list", label: "一覧", layout: "full" }], pagePanel: [{ id: "side", label: "くわしく" }] })]);
  await open(hub, "page", NOTHING);
  await open(hub, "page-panel", NOTHING);
  await waitFor(() => expect(main().getByRole("heading", { name: "一覧" }).className).not.toContain("sr-only"));
  expect(screen.getByRole("heading", { name: "くわしく" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("8. of a plugin drawn on each working server, one with nothing to show has no name either", async () => {
  const both = [machine("m1", [], { name: "Mac" }), machine("m2", [], { name: "Linux" })];
  const hub = await start("#/p/kit/all", [daemonKit({ page: [{ id: "all", label: "ぜんぶ", machines: "each" }] }, { daemon: { m1: { state: "running", wasm: true }, m2: { state: "running", wasm: true } } })], both);
  await nth(() => rendersOf(hub, "page"), 2);
  const of = (id: string) => rendersOf(hub, "page").find((r) => r.machine === id)!;
  await give(hub, of("m1"), NOTHING);
  await give(hub, of("m2"), tree2((t) => t.text("あり")));
  expect(await main().findByRole("heading", { name: "Linux" })).toBeTruthy();
  expect(main().queryByRole("heading", { name: "Mac" })).toBeNull();
});

// ---- 9. the pictures of the plugin ----

test("9. the pictures the host keeps for the plugin show in an image, a markdown, a badge and a picker; one that cannot be read shows its words", async () => {
  const hub = await start("#/p/kit/list", [daemonKit({ page: [{ id: "list", label: "一覧" }] })]);
  const asset = (c: string) => `gasho-asset:m1/${c.repeat(64)}`;
  await open(
    hub,
    "page",
    tree2((t) =>
      t.column([
        t.add("image", { src: asset("a"), alt: "画面の写真" }),
        t.add("markdown", { text: "![図](https://example.com/x.png)", images: [["https://example.com/x.png", asset("b")]] }),
        t.add("badge", { label: "だれか", image: asset("c") }),
        t.add("picker", { label: "担当", onPick: "p", options: [{ value: "a", label: "あ", image: asset("d"), checked: false, disabled: false }] }),
      ]),
    ),
  );
  const at = (c: string) => `/plugin-assets/m1/kit/${c.repeat(64)}`;
  const image = await main().findByRole("img", { name: "画面の写真" });
  expect(image.getAttribute("src")).toBe(at("a"));
  await userEvent.click(main().getByRole("button", { name: "担当" }));
  const sources = () => [...document.querySelectorAll("img")].map((i) => i.getAttribute("src"));
  await waitFor(() => expect(sources()).toEqual(expect.arrayContaining([at("b"), at("c"), at("d")])));
  fireEvent.error(image);
  expect(main().getByText("画面の写真")).toBeTruthy();
});

// ---- 13. up to 2.1 ----

test("13. of a plugin up to 2.1, the buttons of the panels stay at the end of the header, and a tile stays small at the end", async () => {
  const contributes = { sessionPanel: [{ id: "a", label: "なか", order: 100, when: "github", title: "x" }], sessionHeader: [{ id: "session-header" }] };
  const hub = await start(SESSION, [daemonKit(contributes, { api: "2.1" }), daemonKit({ sessionPanel: [{ id: "b", label: "あと", order: 1200 }] }, { id: "kit3" })]);
  await main().findByRole("button", { name: "なか" });
  expect(headerButtons()).toEqual(["あと", "なか"]);
  expect(main().getByRole("button", { name: "なか" }).title).toBe("");
  expect(readsOf(hub, "session-header")).toEqual([]);
});

test("13. a view of the first parts is opened anew for other params, as before", async () => {
  const hub = await start("#/p/kit/list?n=1", [hubKit({ page: [{ id: "list", label: "一覧" }] }, { api: "2.1" })]);
  const first = await open(hub, "page", treeOf((t) => t.column([t.text("1 番")])), 1);
  await main().findByText("1 番");
  location.hash = "#/p/kit/list?n=2";
  const second = await nth(() => rendersOf(hub, "page"), 2);
  expect(second.instance).not.toBe(first.instance);
  expect(sentOf(hub, "plugin.view.close")).toMatchObject([{ instance: first.instance }]);
});

// ---- 16. the head of a page ----

test("16. the icon of the head is drawn as those of its tree", async () => {
  const hub = await start("#/p/kit/list", [hubKit({ page: [{ id: "list", label: "一覧" }] })]);
  await open(hub, "page", { ...tree2((t) => t.text("中身")), header: { title: "題", icon: { name: "dot", tone: "success", label: "動いている" }, actions: [] } });
  const icon = await main().findByRole("img", { name: "動いている" });
  expect(icon.querySelector("circle")!.getAttribute("r")).toBe("6");
});

// ---- 17. a plugin without web.js whose part does not run yet ----

type DaemonState = NonNullable<PluginInfo["daemon"]>[string];
const HUB_PLACES_17 = { page: [{ id: "list", label: "一覧" }], pagePanel: [{ id: "side", label: "くわしく" }] };
const onHub = (hub?: PluginInfo["hub"]) => ({ ...hubKit(HUB_PLACES_17), hub }) as PluginInfo;
/** Another plugin for each test: that one ran on a working server is remembered. */
const onDaemon = (id: string, contributes: Parameters<typeof daemonKit>[0]) => (d: DaemonState) => daemonKit(contributes, { id, daemon: { m1: d } });

/** How gasho-hub tells of a daemon part that starts: with `wasm`, once gasho-daemon has its component. */
const STARTS = { state: "stopped", wasm: true } as const;

test.each([
  ["a page of the hub part", "#/p/kit/list", "page", onHub, { state: "stopped" }, { state: "running" }],
  ["a panel of a page", "#/p/kit/list/p/side", "page-panel", onHub, { state: "stopped" }, { state: "running" }],
  ["a page of the daemon part", "#/p/kit-page/list", "page", onDaemon("kit-page", { page: [{ id: "list", label: "一覧" }] }), { state: "stopped" }, { state: "running", wasm: true }],
  ["a page of a daemon part whose component is there", "#/p/kit-page-2/list", "page", onDaemon("kit-page-2", { page: [{ id: "list", label: "一覧" }] }), STARTS, { state: "running", wasm: true }],
  ["a panel of a session", `${SESSION}/p/kit-panel/side`, "session-panel", onDaemon("kit-panel", { sessionPanel: [{ id: "side", label: "くわしく" }] }), { state: "stopped" }, { state: "running", wasm: true }],
  ["a panel of a session whose component is there", `${SESSION}/p/kit-panel-2/side`, "session-panel", onDaemon("kit-panel-2", { sessionPanel: [{ id: "side", label: "くわしく" }] }), STARTS, { state: "running", wasm: true }],
] as const)("17. %s says that its part starts, or why it failed, and shows once it runs without being opened again", async (_, hash, slot, of, starts, running) => {
  const hub = await start(hash, [of(starts)]);
  const place = () => (slot === "page" ? main() : within(screen.getByRole("region", { name: "くわしく" })));
  expect((await place().findAllByText("起動しています…")).length).toBe(1);
  expect(screen.queryByText("読み込めません。")).toBeNull();
  expect(rendersOf(hub, slot)).toHaveLength(0);
  await hub.say({ type: "plugins", plugins: [of({ state: "failed", error: "hub.wasm を読めませんでした。" })] });
  expect(place().getByText("hub.wasm を読めませんでした。")).toBeTruthy();
  expect(screen.queryByText("起動しています…")).toBeNull();
  await hub.say({ type: "plugins", plugins: [of({ state: "failed" })] });
  expect(place().getByText("プラグインを動かせませんでした。")).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [of(running)] });
  await open(hub, slot, tree2((t) => t.text("出た中身")));
  expect(await screen.findByText("出た中身")).toBeTruthy();
  expect(location.hash).toBe(hash);
});

test("17. a page the plugin does not have says so, also while its part starts", async () => {
  await start("#/p/kit/none", [onHub({ state: "stopped" })]);
  expect(await main().findByText("このページはありません。")).toBeTruthy();
});

test("17. what a part adds to Gasho's own lists is asked for once it runs", async () => {
  const lists = onDaemon("kit-lists", { sessionPanel: [{ id: "side", label: "くわしく" }], sessionHeader: [{ id: "session-header" }] });
  const hub = await start(SESSION, [lists(STARTS)]);
  expect(await screen.findByRole("button", { name: "くわしく" })).toBeTruthy();
  expect(readsOf(hub, "session-header")).toHaveLength(0);
  await hub.say({ type: "plugins", plugins: [lists({ state: "running", wasm: true })] });
  await give(hub, await nth(() => readsOf(hub, "session-header")), tree2((t) => t.button("件数", "x")));
  expect(await screen.findByRole("button", { name: "件数" })).toBeTruthy();
});

test.each([["without its component", { state: "stopped" }], ["with its component", STARTS]] as const)("17. a panel opened while its part starts again says so, not that the working server is away (%s)", async (told, starts) => {
  const again = onDaemon(`kit-again-${told.split(" ")[0]}`, { sessionPanel: [{ id: "side", label: "くわしく" }] });
  const hub = await start(SESSION, [again({ state: "running", wasm: true })]);
  await hub.say({ type: "plugins", plugins: [again(starts)] });
  await userEvent.click(await screen.findByRole("button", { name: "くわしく" }));
  expect(await screen.findByText("起動しています…")).toBeTruthy();
  expect(screen.queryByText(/オフライン/)).toBeNull();
  await hub.say({ type: "plugins", plugins: [again({ state: "running", wasm: true })] });
  await open(hub, "session-panel", tree2((t) => t.text("出た中身")));
  expect(await screen.findByText("出た中身")).toBeTruthy();
  // What shows already stays, and says why it takes no press.
  await hub.say({ type: "plugins", plugins: [again(starts)] });
  expect(screen.getByText("出た中身")).toBeTruthy();
  expect(screen.getByText("起動しています…")).toBeTruthy();
});

// ---- 19. from one panel of a session to another ----
// The length of the history is in e2e/tests/plugin-places.spec.ts: the test DOM adds to it also for location.replace.

const stepsKit = daemonKit({ sessionPanel: [{ id: "issues", label: "Issue" }, { id: "pulls", label: "PR" }], sessionHeader: [{ id: "session-header" }] });
const opens = (label: string, target: object) => (t: Tree2) => t.button(label, "x", { press: { tag: "open", val: target } as PluginPress });
const toPanel = (id: string, params: [string, string][] = []) => ({ tag: "panel", val: { id, params } });

test.each([
  ["other params of the same panel", toPanel("issues", [["number", "17"]]), `${SESSION}/p/kit/issues?number=17`],
  ["another panel", toPanel("pulls"), `${SESSION}/p/kit/pulls`],
  ["another panel, by its session", { tag: "session-panel", val: { session: { machine: "m1", sessionId: "s1" }, panel: "pulls", params: [] } }, `${SESSION}/p/kit/pulls`],
])("19. from a panel of a session, %s opens a step on, and back is the panel before", async (_, target, there) => {
  const list = `${SESSION}/p/kit/issues`;
  const hub = await start(list, [stepsKit]);
  const link = tree2((t) => opens("開く", target)(t));
  await open(hub, "session-panel", link);
  const replaced = vi.spyOn(location, "replace");
  await userEvent.click(await screen.findByRole("link", { name: "開く" }));
  await waitFor(() => expect(location.hash).toBe(there));
  expect(replaced).not.toHaveBeenCalled();
  replaced.mockRestore();
  await give(hub, await nth(() => rendersOf(hub, "session-panel"), 2), link);

  await waitFor(() => expect(screen.getByRole("link", { name: "開く" }).getAttribute("aria-current")).toBe("true"));
  history.back();
  await waitFor(() => expect(location.hash).toBe(list));
  expect(await screen.findByRole("region", { name: "Issue" })).toBeTruthy();
});

test("19. the buttons of the header switch the panel without a step, also those of a plugin's tree there", async () => {
  const hub = await start(`${SESSION}/p/kit/issues`, [stepsKit]);
  await give(hub, await nth(() => readsOf(hub, "session-header")), tree2((t) => opens("件数", toPanel("issues"))(t)));
  const replaced = vi.spyOn(location, "replace");
  await userEvent.click(await screen.findByRole("button", { name: "PR" }));
  await waitFor(() => expect(location.hash).toBe(`${SESSION}/p/kit/pulls`));
  await userEvent.click(await screen.findByRole("link", { name: "件数" }));
  await waitFor(() => expect(location.hash).toBe(`${SESSION}/p/kit/issues`));
  expect(replaced).toHaveBeenCalledTimes(2);
  replaced.mockRestore();
});

// ---- 29. where a gasho-daemon is too old for the plugin ----

test("29. the place of a view says that the gasho-daemon of its working server is old, and what to do", () => {
  expect(whyStill([{ state: "old" }])).toBe("この working server の gasho-daemon は古いので、このプラグインを動かせません。gasho-daemon を更新してください。");
});
