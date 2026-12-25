// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// How the screen goes on with a view of plugin API 2.2 while it shows (4rtofl/Gasho.Web#443, conditions 10 to 12): what
// it tells of itself, when it asks for the tree again, and what is left while the working server is not connected.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, PluginInfo } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { connectHub, machine, session, type Hub } from "./hub";
import { daemonKit, give, hubKit, nth, open, readsOf, rendersOf, sentOf, serverOf } from "./plugin-kit";
import { submit, tree2 } from "./tree-build-2";

let visibility: DocumentVisibilityState = "visible";
const show = (v: DocumentVisibilityState) => {
  visibility = v;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { get: () => visibility, configurable: true });
});
afterEach(() => {
  show("visible");
  vi.useRealTimers();
  vi.restoreAllMocks();
  // They outlive the screen of a test, as they do a view.
  act(() => document.querySelectorAll<HTMLElement>("[data-notice] [aria-label=閉じる]").forEach((b) => b.click()));
  delete (document as { visibilityState?: unknown }).visibilityState;
});

const s1 = (extra = {}) => session("s1", { name: "作業", cwd: "/w/s1", worktree: { path: "/w/s1", repo: "/w/repo", branch: "b" }, ...extra });
const m1 = (extra = {}, of = {}): MachineInfo => machine("m1", [s1(of)], { name: "Mac", ...extra });
const PAGES = hubKit({ page: [{ id: "list", label: "一覧" }] });
const PANEL = daemonKit({ sessionPanel: [{ id: "list", label: "PR" }] });

async function start(hash: string, plugins: PluginInfo[], server = serverOf()): Promise<Hub> {
  location.hash = hash;
  render(<App />);
  return connectHub({ plugins, machines: [m1()], server });
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

// ---- 10. what the screen tells of itself ----

const draftForm = tree2((t) => t.add("form", { children: [t.add("field", { name: "text", label: "コメント", keepDraft: true }, "comment")], submits: [submit("送る", "send")] }, "f"));

test("10. the clock, what is kept and the drafts are told to a Gasho server of 2.2", async () => {
  vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-540);
  const hub = await start("#/p/kit/list", [PAGES]);
  const first = await open(hub, "page", draftForm);
  expect(first.view.app).toMatchObject({ revision: 2, utcOffset: 540 });
  expect(first.view.app).not.toHaveProperty("visible");
  expect(first.view.app).not.toHaveProperty("kept");
  expect(first.view).not.toHaveProperty("drafts");
  await userEvent.type(await screen.findByRole("textbox", { name: "コメント" }), "書きかけ");
  await hub.say({ type: "plugin.view.invalidate", plugin: "kit", instance: first.instance });
  expect((await nth(() => rendersOf(hub, "page"), 2)).view.drafts).toEqual(["comment"]);
});

test.each(["2.1", undefined])("10. a Gasho server of %s is told none of them", async (wasmApi) => {
  localStorage.setItem("gasho.pluginKept:kit", JSON.stringify({ a: "1" }));
  const server = serverOf(wasmApi);
  if (wasmApi === undefined) delete server.wasmApi;
  const hub = await start("#/p/kit/list", [PAGES], server);
  const { view } = await nth(() => rendersOf(hub, "page"));
  for (const name of ["utcOffset", "visible", "kept"]) expect(view.app).not.toHaveProperty(name);
  expect(view).not.toHaveProperty("drafts");
});

test("10. the open views are drawn again once the page is out of sight for 10 seconds, and at once when it is back", async () => {
  const hub = await start("#/p/kit/list", [PAGES]);
  const first = await open(hub, "page", tree2((t) => t.text("本文")));
  await screen.findByText("本文");
  vi.useFakeTimers();
  show("hidden");
  await pass(9_900);
  // Back in time: nothing was told.
  show("visible");
  await pass(30_000);
  expect(rendersOf(hub, "page")).toHaveLength(1);
  show("hidden");
  await pass(10_100);
  expect(rendersOf(hub, "page")).toHaveLength(2);
  expect(rendersOf(hub, "page")[1]).toMatchObject({ instance: first.instance, view: { app: { visible: false } } });
  show("visible");
  await pass(0);
  expect(rendersOf(hub, "page")).toHaveLength(3);
  expect(rendersOf(hub, "page")[2]!.view.app).not.toHaveProperty("visible");
});

// ---- 11. what a view shows for changed ----

test("11. other params are told to the same view, which keeps what is open and where it is scrolled", async () => {
  const tree = (n: number) => tree2((t) => t.column([t.text(`${n} 番`), t.add("disclosure", { summary: "くわしく", children: [t.text("中身")] }, "more")], "root"));
  const hub = await start("#/p/kit/list?n=1", [PAGES]);
  const first = await open(hub, "page", tree(1));
  await userEvent.click(await screen.findByRole("button", { name: "くわしく" }));
  const main = screen.getByRole("main");
  main.scrollTop = 300;
  fireEvent.scroll(main);
  location.hash = "#/p/kit/list?n=2";
  const second = await nth(() => rendersOf(hub, "page"), 2);
  expect(second).toMatchObject({ instance: first.instance, view: { params: { n: "2" } } });
  // The tree before is there until the new one comes.
  expect(screen.getByText("1 番")).toBeTruthy();
  await give(hub, second, tree(2));
  expect(await screen.findByText("2 番")).toBeTruthy();
  expect(screen.getByText("中身")).toBeTruthy();
  expect(main.scrollTop).toBe(300);
  expect(sentOf(hub, "plugin.view.close")).toEqual([]);
  history.back();
  expect(await nth(() => rendersOf(hub, "page"), 3)).toMatchObject({ instance: first.instance, view: { params: { n: "1" } } });
});

test("11. another page of the plugin starts at its top", async () => {
  const hub = await start("#/p/kit/list", [hubKit({ page: [{ id: "list", label: "一覧" }, { id: "other", label: "ほか" }] })]);
  await open(hub, "page", tree2((t) => t.text("本文")));
  await screen.findByText("本文");
  const main = screen.getByRole("main");
  main.scrollTop = 300;
  location.hash = "#/p/kit/other";
  await nth(() => rendersOf(hub, "page"), 2);
  expect(main.scrollTop).toBe(0);
});

test("11. the params of a panel and of a worktree's screen are told to the same view", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list?n=1", [daemonKit({ sessionPanel: [{ id: "list", label: "PR" }], worktreeView: [{ id: "board", label: "カンバン" }] })]);
  const panel = await open(hub, "session-panel", tree2((t) => t.text("パネル")));
  location.hash = "#/s/m1/s1/p/kit/list?n=2";
  expect(await nth(() => rendersOf(hub, "session-panel"), 2)).toMatchObject({ instance: panel.instance, view: { params: { n: "2" } } });
  location.hash = "#/w/m1/%2Fw%2Fs1/p/kit/board?n=1";
  const board = await open(hub, "worktree-view", tree2((t) => t.text("板")));
  location.hash = "#/w/m1/%2Fw%2Fs1/p/kit/board?n=2";
  expect(await nth(() => rendersOf(hub, "worktree-view"), 2)).toMatchObject({ instance: board.instance, view: { params: { n: "2" } } });
});

test("11. the session's state, a narrow screen and a setting of the app are told to the open view", async () => {
  const kit = daemonKit({ sessionPanel: [{ id: "list", label: "PR" }] }, {}, { settings: { dense: { label: "つめる", scope: "browser", type: "boolean", default: false } } });
  const hub = await start("#/s/m1/s1/p/kit/list", [kit]);
  const first = await open(hub, "session-panel", tree2((t) => t.text("パネル")));
  const renders = () => rendersOf(hub, "session-panel");
  await hub.say({ type: "machine", machine: m1({}, { lastActivityAt: 9 }) });
  expect(renders()).toHaveLength(1);
  await hub.say({ type: "machine", machine: m1({}, { status: "busy" }) });
  expect((await nth(renders, 2)).instance).toBe(first.instance);

  location.hash = "#/settings/p/kit";
  const checkbox = await screen.findByRole("checkbox", { name: "つめる" });
  location.hash = "#/s/m1/s1/p/kit/list";
  await waitFor(() => expect(checkbox.isConnected).toBe(false));
  const before = renders().length;
  const { sdkSettings } = await import("./plugin-settings-probe");
  sdkSettings("kit", "dense", true);
  const told = await nth(renders, before + 1);
  expect(told.view.app.settings).toEqual({ dense: true });
  expect(told.instance).toBe(renders()[before - 1]!.instance);
});

test("11. a screen that became narrow is told to the open view", async () => {
  const listeners = new Set<() => void>();
  let narrow = false;
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((q) =>
    q.includes("min-width: 768px")
      ? ({ media: q, matches: !narrow, addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) } as unknown as MediaQueryList)
      : real(q),
  );
  const hub = await start("#/p/kit/list", [PAGES]);
  const first = await open(hub, "page", tree2((t) => t.text("本文")));
  expect(first.view.app.narrow).toBe(false);
  narrow = true;
  act(() => listeners.forEach((l) => l()));
  expect(await nth(() => rendersOf(hub, "page"), 2)).toMatchObject({ instance: first.instance, view: { app: { narrow: true } } });
});

test("11. once the page is connected again, the same view is asked for", async () => {
  const hub = await start("#/p/kit/list", [PAGES]);
  const first = await open(hub, "page", tree2((t) => t.text("本文")));
  await screen.findByText("本文");
  hub.drop();
  expect(screen.getByText("本文")).toBeTruthy();
  const sent = await hub.reopen();
  expect((await nth(() => rendersOf({ sent }, "page"))).instance).toBe(first.instance);
});

// ---- 12. while the working server is not connected ----

const offline = (info: PluginInfo, state: "offline" | "old" | "stopped" = "offline"): PluginInfo => ({ ...info, daemon: { m1: { state } } });

const work = (title: string) =>
  tree2((t) =>
    t.column([
      t.text(title),
      t.add("disclosure", { summary: "くわしく", children: [t.text("中身")] }, "more"),
      t.add("form", { children: [t.add("field", { name: "text", label: "コメント", onEdit: "edit" }, "comment")], submits: [submit("送る", "send")] }, "f"),
      t.button("消す", "drop", {}, "d"),
      t.add("select", { name: "s", label: "状態", value: "a", onChange: "pick", options: [{ value: "a", label: "a", disabled: false }, { value: "b", label: "b", disabled: false }] }, "s"),
    ]),
  );

test("12. while the working server is away, the last tree and what was typed stay, marked offline, and nothing is pressed; then it goes on", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  const first = await open(hub, "session-panel", work("前の木"));
  const panel = () => within(screen.getByRole("region", { name: "PR" }));
  await userEvent.click(await panel().findByRole("button", { name: "くわしく" }));
  await userEvent.type(panel().getByRole("textbox", { name: "コメント" }), "書きかけ");
  const events = () => sentOf(hub, "plugin.view.event").length;
  await nth(() => sentOf(hub, "plugin.view.event"));
  const before = events();

  await hub.say({ type: "machine", machine: m1({ connected: false }) });
  await hub.say({ type: "plugins", plugins: [offline(PANEL)] });
  expect(panel().getByText("前の木")).toBeTruthy();
  expect(panel().getByText("中身")).toBeTruthy();
  expect(panel().getByRole<HTMLInputElement>("textbox", { name: "コメント" }).value).toBe("書きかけ");
  expect(panel().getByText(/オフライン/)).toBeTruthy();
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "消す" }).disabled).toBe(true);
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "送る" }).disabled).toBe(true);
  expect(panel().getByRole<HTMLSelectElement>("combobox", { name: "状態" }).disabled).toBe(true);
  // What is typed on stays with the rest, and is told to nobody.
  await userEvent.type(panel().getByRole("textbox", { name: "コメント" }), "の続き{Enter}");
  expect(events()).toBe(before);
  expect(rendersOf(hub, "session-panel")).toHaveLength(1);

  // gasho-daemon is back, and starts the plugin.
  await hub.say({ type: "machine", machine: m1() });
  await hub.say({ type: "plugins", plugins: [offline(PANEL, "old")] });
  await hub.say({ type: "plugins", plugins: [offline(PANEL, "stopped")] });
  expect(panel().getByText("前の木")).toBeTruthy();
  expect(rendersOf(hub, "session-panel")).toHaveLength(1);
  await hub.say({ type: "plugins", plugins: [PANEL] });
  const again = await nth(() => rendersOf(hub, "session-panel"), 2);
  expect(again.instance).toBe(first.instance);
  // Until its tree is there, the view it would go to is not made.
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "消す" }).disabled).toBe(true);
  await give(hub, again, work("新しい木"));
  expect(await panel().findByText("新しい木")).toBeTruthy();
  expect(panel().queryByText(/オフライン/)).toBeNull();
  expect(panel().getByText("中身")).toBeTruthy();
  expect(panel().getByRole<HTMLInputElement>("textbox", { name: "コメント" }).value).toBe("書きかけの続き");
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "消す" }).disabled).toBe(false);
  // The new view is told that the person writes in the field.
  await waitFor(() => expect(sentOf(hub, "plugin.view.event").slice(before)).toMatchObject([{ event: { action: "edit", value: { tag: "flag", val: true } } }]));
});

test("12. a tab picked while the working server is away is told once it is back, and its part comes", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  const tabs = (selected: string) => tree2((t) => t.add("tabs", { tabs: ["a", "b"].map((id) => ({ id, label: `札 ${id}`, ...(id === selected ? { child: t.text(`中身 ${id}`) } : {}) })), selected, onChange: "tab" }, "t"));
  await open(hub, "session-panel", tabs("a"));
  await screen.findByText("中身 a");
  await hub.say({ type: "plugins", plugins: [offline(PANEL)] });
  await userEvent.click(screen.getByRole("tab", { name: "札 b" }));
  expect(sentOf(hub, "plugin.view.event")).toHaveLength(0);
  await hub.say({ type: "plugins", plugins: [PANEL] });
  await give(hub, await nth(() => rendersOf(hub, "session-panel"), 2), tabs("a"));
  const told = await nth(() => sentOf(hub, "plugin.view.event"));
  expect(told.event).toMatchObject({ action: "tab", key: "t", value: { tag: "text", val: "b" } });
  expect(screen.getByRole("tab", { name: "札 b" }).getAttribute("aria-selected")).toBe("true");
});

test("12. a dialog does not stand over the screen while the working server is away, and is there again after", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  const asks = tree2((t) => t.column([t.text("木"), t.add("dialog", { title: "消しますか", onClose: "close" }, "ask")]));
  await open(hub, "session-panel", asks);
  expect(await screen.findByRole("dialog", { name: "消しますか" })).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [offline(PANEL)] });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await hub.say({ type: "plugins", plugins: [PANEL] });
  await give(hub, await nth(() => rendersOf(hub, "session-panel"), 2), asks);
  expect(await screen.findByRole("dialog", { name: "消しますか" })).toBeTruthy();
});

test("12. of a page drawn on one working server of several, the one shown stays while it is away", async () => {
  const both = (m1Wasm: boolean): PluginInfo => ({ ...daemonKit({ page: [{ id: "p", label: "ページ" }] }), daemon: { m1: m1Wasm ? { state: "running", wasm: true } : { state: "offline" }, m2: { state: "running", wasm: true } } });
  location.hash = "#/p/kit/p";
  render(<App />);
  const hub = await connectHub({ plugins: [both(true)], machines: [machine("m1", [], { name: "Mac" }), machine("m2", [], { name: "Linux" })], server: serverOf() });
  const first = await open(hub, "page", tree2((t) => t.text("Mac の木")));
  expect(first.machine).toBe("m1");
  await screen.findByText("Mac の木");
  await hub.say({ type: "plugins", plugins: [both(false)] });
  expect(screen.getByText("Mac の木")).toBeTruthy();
  expect(screen.getByText(/オフライン/)).toBeTruthy();
  expect(rendersOf(hub, "page")).toHaveLength(1);
});

test("12. loaded while the working server is away, a plugin of components alone has its button and says so in its panel, which draws once it is back", async () => {
  // Another id than the other tests' plugins: the screen remembers those it saw run.
  const kit = daemonKit({ sessionPanel: [{ id: "list", label: "PR" }] }, { id: "early" });
  location.hash = "#/s/m1/s1";
  render(<App />);
  const hub = await connectHub({ plugins: [offline(kit)], machines: [m1({ connected: false })], server: serverOf() });
  await userEvent.click(await screen.findByRole("button", { name: "PR" }));
  const panel = () => within(screen.getByRole("region", { name: "PR" }));
  expect(await panel().findByText(/オフライン/)).toBeTruthy();
  expect(rendersOf(hub, "session-panel")).toHaveLength(0);

  await hub.say({ type: "machine", machine: m1() });
  await hub.say({ type: "plugins", plugins: [offline(kit, "old")] });
  expect(panel().getByText("起動しています…")).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [offline(kit, "stopped")] });
  expect(panel().getByText("起動しています…")).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [kit] });
  await open(hub, "session-panel", tree2((t) => t.text("木")));
  expect(await panel().findByText("木")).toBeTruthy();
  expect(panel().queryByText(/オフライン/)).toBeNull();
});

test("12. loaded while the working server is away, a plugin with a web part too is drawn by that", async () => {
  const kit = daemonKit({ sessionPanel: [{ id: "list", label: "木の PR" }] }, { id: "early-web", web: { js: "/test/sample-plugin.ts" } });
  location.hash = "#/s/m1/s1";
  render(<App />);
  await connectHub({ plugins: [offline(kit)], machines: [m1({ connected: false })], server: serverOf() });
  expect(await screen.findByRole("button", { name: "名前あり" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "木の PR" })).toBeNull();
});

test("12. a plugin whose daemon.js runs again after the connection was lost shows no tree of its component", async () => {
  const hub = await start("#/s/m1/s1", [daemonKit({ sessionFooter: [{ id: "end" }] })]);
  await open(hub, "session-footer", tree2((t) => t.text("木")));
  await screen.findByText("木");
  await hub.say({ type: "plugins", plugins: [offline(daemonKit({ sessionFooter: [{ id: "end" }] }))] });
  expect(screen.getByText("木")).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [{ ...daemonKit({ sessionFooter: [{ id: "end" }] }), daemon: { m1: { state: "running" } } }] });
  await waitFor(() => expect(screen.queryByText("木")).toBeNull());
});

test("9. a picture that could not be loaded is loaded again once its working server, or the Gasho server, is connected again", async () => {
  const asset = `gasho-asset:m1/${"a".repeat(64)}`;
  const hub = await start("#/p/kit/list", [PAGES]);
  await open(
    hub,
    "page",
    tree2((t) =>
      t.column([
        t.add("image", { src: asset, alt: "図" }),
        t.add("badge", { label: "名札", image: asset }),
        t.add("markdown", { text: "![本文の図](https://example.com/a.png)", images: [["https://example.com/a.png", asset]] }),
        t.add("image", { src: "https://example.com/b.png", alt: "外の図" }),
      ]),
    ),
  );
  await screen.findByRole("img", { name: "外の図" });
  const pictures = () => [...document.querySelectorAll<HTMLImageElement>("[data-gasho-tree] img")];
  const ofGasho = () => pictures().filter((i) => i.src.includes("/plugin-assets/m1/kit/"));
  const fail = () => pictures().forEach((i) => fireEvent.error(i));
  expect(pictures()).toHaveLength(4);
  expect(ofGasho()).toHaveLength(3);
  await hub.say({ type: "machine", machine: m1({ connected: false }) });
  fail();
  expect(pictures()).toHaveLength(0);
  expect(screen.getByText("図")).toBeTruthy();
  await hub.say({ type: "machine", machine: m1() });
  // One of another place has nothing to do with the working server.
  expect(pictures()).toHaveLength(3);
  expect(ofGasho()).toHaveLength(3);

  hub.drop();
  fail();
  expect(pictures()).toHaveLength(0);
  await hub.reopen();
  expect(ofGasho()).toHaveLength(3);
});

// ---- 29. a working server that is there, and does not run the plugin ----

const OLD = "この working server の gasho-daemon は古いので、このプラグインを動かせません。gasho-daemon を更新してください。";

test("29. a view left open while the plugin was updated to one its gasho-daemon is too old for says so, and keeps what was typed", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  await open(hub, "session-panel", work("前の木"));
  const panel = () => within(screen.getByRole("region", { name: "PR" }));
  await userEvent.type(await panel().findByRole("textbox", { name: "コメント" }), "書きかけ");
  await hub.say({ type: "machine", machine: m1({ pluginApi: "1.23" }) });
  await hub.say({ type: "plugins", plugins: [offline(PANEL, "old")] });
  expect(panel().getByText(OLD)).toBeTruthy();
  expect(panel().queryByText(/オフライン/)).toBeNull();
  expect(panel().getByText("前の木")).toBeTruthy();
  expect(panel().getByRole<HTMLInputElement>("textbox", { name: "コメント" }).value).toBe("書きかけ");
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "消す" }).disabled).toBe(true);
});

test("29. of a plugin of components alone, a working server that came back with an old gasho-daemon is told from one that is away and one that starts", async () => {
  const kit = daemonKit({ sessionPanel: [{ id: "list", label: "PR" }] }, { id: "late" });
  location.hash = "#/s/m1/s1/p/late/list";
  render(<App />);
  const hub = await connectHub({ plugins: [offline(kit)], machines: [m1({ connected: false })], server: serverOf() });
  const said = () => within(screen.getByRole("region", { name: "PR" })).getByRole("status").textContent;
  const icon = () => within(screen.getByRole("region", { name: "PR" })).getByRole("status").querySelector("svg");
  await waitFor(() => expect(said()).toBe("working server がオフラインです。つながると、続きから使えます。"));
  // gasho-hub calls it old until gasho-daemon has said which plugins it runs.
  await hub.say({ type: "machine", machine: m1() });
  await hub.say({ type: "plugins", plugins: [offline(kit, "old")] });
  expect(said()).toBe("起動しています…");
  expect(icon()).toBeNull();
  await hub.say({ type: "machine", machine: m1({ pluginApi: "1.23" }) });
  expect(said()).toBe(OLD);
  expect(icon()?.classList.contains("lucide-triangle-alert")).toBe(true);
});

// ---- 32. while the Gasho server is not connected ----

const LOST = "Gasho サーバーとの接続が切れたので、結果が分かりません。";

test("32. what waited for an answer when the connection was lost says so, and can be pressed again at once", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  await open(hub, "session-panel", work("木"));
  const panel = () => within(screen.getByRole("region", { name: "PR" }));
  const button = () => panel().getByRole<HTMLButtonElement>("button", { name: "消す" });
  await panel().findByText("木");
  await userEvent.click(button());
  await nth(() => sentOf(hub, "plugin.view.event"));
  expect(button().disabled).toBe(true);
  hub.drop();
  await waitFor(() => expect(button().disabled).toBe(false));
  expect(panel().getByRole("alert").textContent).toBe(LOST);
  // Nothing is known of the working server: it is not called away.
  expect(panel().queryByText(/オフライン/)).toBeNull();
});

test("32. what is pressed while there is no connection to the Gasho server says that there is none", async () => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  await open(hub, "session-panel", work("木"));
  await screen.findByText("木");
  hub.drop();
  await userEvent.click(screen.getByRole("button", { name: "消す" }));
  await waitFor(() => expect(errors().map((e) => e.textContent)).toEqual(["Gasho サーバーにつながっていません。"]));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "消す" }).disabled).toBe(false);
  expect(sentOf(hub, "plugin.view.event")).toEqual([]);
});

test("32. a tree that was on its way when the connection was lost is asked for again, and nothing is said of it", async () => {
  const hub = await start("#/s/m1/s1", [daemonKit({ sessionPanel: [{ id: "list", label: "PR" }], sessionHeader: [{ id: "session-header" }] })]);
  await give(hub, await nth(() => readsOf(hub, "session-header")), tree2((t) => t.row([t.button("前", "a")])));
  location.hash = "#/s/m1/s1/p/kit/list";
  const first = await open(hub, "session-panel", work("前の木"));
  await screen.findByText("前の木");
  await hub.say({ type: "plugin.view.refresh", plugin: "kit", machine: "m1" });
  await nth(() => rendersOf(hub, "session-panel"), 2);
  await nth(() => readsOf(hub, "session-header"), 2);
  vi.useFakeTimers();
  hub.drop();
  // More is asked for while there is no connection.
  await hub.say({ type: "machine", machine: m1({}, { status: "busy" }) });
  await pass(20);
  expect(document.body.textContent).not.toContain("届きませんでした");
  expect(screen.getByRole("button", { name: "前" })).toBeTruthy();
  const sent = await hub.reopen();
  vi.useRealTimers();
  await give(hub, await nth(() => readsOf({ sent }, "session-header")), tree2((t) => t.row([t.button("次", "a")])));
  const again = await nth(() => rendersOf({ sent }, "session-panel"));
  expect(again.instance).toBe(first.instance);
  await give(hub, again, work("新しい木"));
  expect(await screen.findByText("新しい木")).toBeTruthy();
  expect(screen.getByRole("button", { name: "次" })).toBeTruthy();
});

const choices = tree2((t) =>
  t.column([
    t.add("tabs", { tabs: ["a", "b"].map((id) => ({ id, label: `札 ${id}`, child: t.text(`中身 ${id}`) })), selected: "a", onChange: "tab" }, "t"),
    t.add("disclosure", { summary: "くわしく", onToggle: "toggle", children: [t.text("詳細")] }, "d"),
    t.add("field", { name: "q", label: "語", onChange: "text", onEdit: "edit" }, "f"),
    t.add("select", { name: "s", label: "状態", value: "a", onChange: "pick", options: ["a", "b"].map((value) => ({ value, label: value, disabled: false })) }, "s"),
    t.add("checkbox", { name: "c", label: "使う", onChange: "check" }, "c"),
    // Not touched, or with nothing to tell: these are not told.
    t.add("checkbox", { name: "o", label: "ほか", onChange: "other" }, "o"),
    t.add("select", { name: "n", label: "黙る", value: "a", options: ["a", "b"].map((value) => ({ value, label: value, disabled: false })) }, "n"),
  ]),
);

test.each([
  ["32. ", "the Gasho server is connected"],
  ["32. ", "the working server is connected"],
  ["35. ", "the hub part runs"],
  ["36. ", "another version of the daemon part draws the view"],
  ["36. ", "another version of the hub part draws the view"],
])("%swhat shows other than the new tree has it is told once %s again", async (_, which) => {
  const [slot, hash, kit] = which.includes("hub part") ? ["page", "#/p/kit/list", PAGES] : ["session-panel", "#/s/m1/s1/p/kit/list", PANEL];
  const hub = await start(hash, [kit]);
  const { instance } = await open(hub, slot, choices);
  await userEvent.click(await screen.findByRole("tab", { name: "札 b" }));
  await userEvent.click(screen.getByRole("button", { name: "くわしく" }));
  await userEvent.type(screen.getByRole("textbox", { name: "語" }), "猫");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "状態" }), "b");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "黙る" }), "b");
  await userEvent.click(screen.getByRole("checkbox", { name: "使う" }));
  const all = [
    { action: "check", key: "c", value: { tag: "flag", val: true } },
    { action: "edit", key: "f", value: { tag: "flag", val: true } },
    { action: "pick", key: "s", value: { tag: "text", val: "b" } },
    { action: "tab", key: "t", value: { tag: "text", val: "b" } },
    { action: "text", key: "f", value: { tag: "text", val: "猫" } },
    { action: "toggle", key: "d", value: { tag: "flag", val: true } },
  ];
  const told = (sent: typeof hub.sent) =>
    sentOf({ sent }, "plugin.view.event")
      .map((m) => m.event)
      .sort((a, b) => a.action.localeCompare(b.action));
  await waitFor(() => expect(told(hub.sent)).toEqual(all));
  for (const { requestId } of sentOf(hub, "plugin.view.event")) await hub.say({ type: "plugin.view.result", requestId });

  let since: () => typeof hub.sent;
  if (which === "the Gasho server is connected") {
    hub.drop();
    const sent = await hub.reopen();
    since = () => sent;
  } else if (which.startsWith("another version")) {
    const on = kit === PAGES ? {} : { machine: "m1" };
    const before = hub.sent.length;
    since = () => hub.sent.slice(before);
    // One asked of the version before is on its way: its tree is of a view that is no more.
    await hub.say({ type: "plugin.view.invalidate", plugin: "kit", instance, ...on });
    const old = await nth(() => rendersOf({ sent: since() }, slot));
    const again = hub.sent.length;
    since = () => hub.sent.slice(again);
    await hub.say({ type: "plugin.view.invalidate", plugin: "kit", instance, ...on, anew: true });
    await nth(() => rendersOf({ sent: since() }, slot));
    await give(hub, old, choices);
  } else {
    const before = hub.sent.length;
    await hub.say({ type: "plugins", plugins: [kit === PAGES ? hubStops(PAGES) : offline(PANEL)] });
    await hub.say({ type: "plugins", plugins: [kit] });
    since = () => hub.sent.slice(before);
  }
  const asked = await nth(() => rendersOf({ sent: since() }, slot));
  expect(told(since())).toEqual([]);
  await give(hub, asked, choices);
  await waitFor(() => expect(told(since())).toEqual(all));
  for (const { requestId } of sentOf({ sent: since() }, "plugin.view.event")) await hub.say({ type: "plugin.view.result", requestId });
  // Once: another tree is only another tree.
  await hub.say({ type: "plugin.view.refresh", plugin: "kit", ...(kit === PAGES ? {} : { machine: "m1" }) });
  await give(hub, await nth(() => rendersOf({ sent: since() }, slot), 2), choices);
  await act(() => new Promise((r) => setTimeout(r, 700)));
  expect(told(since())).toEqual(all);
});

// ---- 33. a question answered once the working server is away ----

const confirm = { text: "進めますか？", button: "はい" };
const asking = tree2((t) =>
  t.column([
    t.button("消す", "drop", { confirm }, "d"),
    t.add("form", { children: [t.add("field", { name: "text", label: "コメント", value: "本文" }, "comment")], submits: [submit("送る", "send", { confirm })] }, "f"),
  ]),
);

test.each(["消す", "送る"])("33. when the question of 「%s」 is answered once the working server is away, it says beside it that it was not sent", async (name) => {
  const hub = await start("#/s/m1/s1/p/kit/list", [PANEL]);
  await open(hub, "session-panel", asking);
  await userEvent.click(await screen.findByRole("button", { name }));
  await screen.findByRole("alertdialog");
  await hub.say({ type: "machine", machine: m1({ connected: false }) });
  await hub.say({ type: "plugins", plugins: [offline(PANEL)] });
  // It takes no answer in the first half second.
  await act(() => new Promise((r) => setTimeout(r, 600)));
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "はい" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(errors().map((e) => e.textContent)).toEqual(["送れませんでした。working server がオフラインです。"]);
  expect(errors()[0]!.closest("form") !== null).toBe(name === "送る");
  expect(sentOf(hub, "plugin.view.event")).toEqual([]);
});

test("32. 33. what a plugin has in the header of a session goes on in the same way", async () => {
  const hub = await start("#/s/m1/s1", [daemonKit({ sessionHeader: [{ id: "session-header" }] })]);
  const head = tree2((t) =>
    t.row([
      t.add("select", { name: "s", label: "状態", value: "a", onChange: "pick", options: ["a", "b"].map((value) => ({ value, label: value, disabled: false })) }, "s"),
      t.button("消す", "drop", { confirm }, "d"),
    ]),
  );
  const shown = daemonKit({ sessionHeader: [{ id: "session-header" }] });
  await give(hub, await nth(() => readsOf(hub, "session-header")), head);
  await userEvent.selectOptions(await screen.findByRole("combobox", { name: "状態" }), "b");
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"));
  await hub.say({ type: "plugin.view.result", requestId });
  hub.drop();
  const sent = await hub.reopen();
  await give(hub, await nth(() => readsOf({ sent }, "session-header")), head);
  expect((await nth(() => sentOf({ sent }, "plugin.view.event"))).event).toMatchObject({ action: "pick", value: { tag: "text", val: "b" } });

  await userEvent.click(screen.getByRole("button", { name: "消す" }));
  await screen.findByRole("alertdialog");
  await hub.say({ type: "machine", machine: m1({ connected: false }) });
  await hub.say({ type: "plugins", plugins: [offline(shown)] });
  await act(() => new Promise((r) => setTimeout(r, 600)));
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "はい" }));
  await waitFor(() => expect(errors().map((e) => e.textContent)).toEqual(["送れませんでした。working server がオフラインです。"]));
});

// ---- 35. while gasho-plugin-host starts again ----

/** What the Gasho server says of a plugin whose hub part ran, until it runs again. */
const hubStops = (info: PluginInfo): PluginInfo => ({ ...info, hub: { state: "stopped" } });
const HUB_GONE = "プラグインが止まったので、結果が分かりません。";
const HUB_KIT = hubKit({ page: [{ id: "list", label: "一覧" }], pagePanel: [{ id: "side", label: "くわしく" }], homeTile: [{ id: "count", label: "数" }], settings: [{ id: "more" }] });

test.each([
  ["a page", "page", "#/p/kit/list"],
  ["a panel beside a page", "page-panel", "#/p/kit/list/p/side"],
  ["a home tile", "home-tile", "#/"],
  ["the settings", "settings", "#/settings/p/kit"],
])("35. %s of the hub part keeps its tree and what was typed while the part starts again, and says why what waited has no answer", async (_, slot, hash) => {
  const hub = await start(hash, [HUB_KIT]);
  const first = await open(hub, slot, work("前の木"));
  const place = () => within(screen.getByText("前の木").closest<HTMLElement>("[data-gasho-view]")!);
  await screen.findByText("前の木");
  const field = place().getByRole<HTMLInputElement>("textbox", { name: "コメント" });
  await userEvent.type(field, "書きかけ");
  const button = () => place().getByRole<HTMLButtonElement>("button", { name: "消す" });
  await userEvent.click(button());
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event").filter((m) => m.event.action === "drop"));
  // gasho-hub answers what waited first, then tells that the part does not run.
  await hub.say({ type: "plugin.view.result", requestId, error: HUB_GONE });
  await hub.say({ type: "plugins", plugins: [hubStops(HUB_KIT)] });
  expect(place().getByText("起動しています…")).toBeTruthy();
  expect(place().queryByText(/オフライン/)).toBeNull();
  expect(place().getByRole("alert").textContent).toBe(HUB_GONE);
  expect(place().getByRole("textbox", { name: "コメント" })).toBe(field);
  expect(field.value).toBe("書きかけ");
  expect(button().disabled).toBe(true);
  expect(rendersOf(hub, slot)).toHaveLength(1);

  // As a new version, too.
  await hub.say({ type: "plugins", plugins: [{ ...HUB_KIT, hash: "h2" }] });
  const again = await nth(() => rendersOf(hub, slot), 2);
  expect(again.instance).toBe(first.instance);
  expect(place().getByText("起動しています…")).toBeTruthy();
  await give(hub, again, work("前の木"));
  expect(place().queryByText("起動しています…")).toBeNull();
  expect(place().getByRole("textbox", { name: "コメント" })).toBe(field);
  expect(field.value).toBe("書きかけ");
  expect(button().disabled).toBe(false);
  expect(sentOf(hub, "plugin.view.close").filter((m) => m.instance === first.instance)).toEqual([]);
});

test("35. a page of the hub part that could not start again says why", async () => {
  const hub = await start("#/p/kit/list", [HUB_KIT]);
  await open(hub, "page", work("前の木"));
  await screen.findByText("前の木");
  await hub.say({ type: "plugins", plugins: [hubStops(HUB_KIT)] });
  expect(screen.getByText("前の木")).toBeTruthy();
  await hub.say({ type: "plugins", plugins: [{ ...HUB_KIT, hub: { state: "failed", error: "hub.wasm を読めませんでした。" } }] });
  expect(screen.getByText("hub.wasm を読めませんでした。")).toBeTruthy();
  expect(screen.queryByText("前の木")).toBeNull();
});

// ---- 15. a session that goes on under a new id (/clear) ----

const S1 = "#/s/m1/s1/p/kit/list";
/** m1 once s1 goes on as `id`. */
const cleared = (id = "s1b", before = ["s1"]) => machine("m1", [session(id, { name: "作業", cwd: "/w/s1", worktree: { path: "/w/s1", repo: "/w/repo", branch: "b" }, previousSessionIds: before })], { name: "Mac" });
const closes = (hub: Hub) => sentOf(hub, "plugin.view.close").map((m) => m.instance);
const more = (t: Parameters<Parameters<typeof tree2>[0]>[0]) =>
  t.column([
    t.button("する", "do"),
    t.add("disclosure", { summary: "くわしく", open: false, children: [t.text("中身")] } as never, "more"),
    t.add("field", { name: "text", label: "コメント", keepDraft: true }, "comment"),
  ]);

test("15. after /clear, the open panel goes on as the same view, told of the new session, with what was typed", async () => {
  const hub = await start(S1, [PANEL]);
  const first = await open(hub, "session-panel", tree2(more));
  await userEvent.type(await screen.findByRole("textbox", { name: "コメント" }), "書きかけ");
  const field = screen.getByRole("textbox", { name: "コメント" });
  await hub.say({ type: "machine", machine: cleared() });
  const again = await nth(() => rendersOf(hub, "session-panel"), 2);
  expect(again).toMatchObject({ instance: first.instance, view: { sessionId: "s1b", drafts: ["comment"] } });
  expect(rendersOf(hub, "session-panel")).toHaveLength(2);
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s1b/p/kit/list"));
  await give(hub, again, tree2(more));
  expect(closes(hub)).not.toContain(first.instance);
  expect(screen.getByRole("textbox", { name: "コメント" })).toBe(field);
  expect((field as HTMLInputElement).value).toBe("書きかけ");
  await userEvent.click(screen.getByRole("button", { name: "する" }));
  expect(await nth(() => sentOf(hub, "plugin.view.event"))).toMatchObject({ instance: first.instance, sessionId: "s1b" });

  await hub.say({ type: "machine", machine: cleared("s1c", ["s1", "s1b"]) });
  expect(await nth(() => rendersOf(hub, "session-panel"), 3)).toMatchObject({ instance: first.instance, view: { sessionId: "s1c" } });
});

test("15. another session's panel is another view, also of one resumed from the same conversation", async () => {
  const other = cleared();
  const hub = await connected([...other.sessions, session("s1", { name: "前", cwd: "/w/s1" })]);
  const first = await open(hub, "session-panel", tree2((t) => t.text("前の画面")));
  await screen.findByText("前の画面");
  location.hash = "#/s/m1/s1b/p/kit/list";
  const second = await nth(() => rendersOf(hub, "session-panel"), 2);
  expect(second.view.sessionId).toBe("s1b");
  expect(second.instance).not.toBe(first.instance);
  expect(closes(hub)).toContain(first.instance);
  expect(screen.queryByText("前の画面")).toBeNull();
});
async function connected(sessions: MachineInfo["sessions"]): Promise<Hub> {
  location.hash = S1;
  render(<App />);
  return connectHub({ plugins: [PANEL], machines: [machine("m1", sessions, { name: "Mac" })], server: serverOf() });
}

test("15. a view of the first parts is made anew for the new session, as for other params", async () => {
  const hub = await start(S1, [PANEL]);
  const first = await open(hub, "session-panel", { nodes: [{ part: { tag: "text", val: { text: "はじめの組", style: "body" } } }] } as never, 1);
  await hub.say({ type: "machine", machine: cleared() });
  const again = await nth(() => rendersOf(hub, "session-panel"), 2);
  expect(again.view.sessionId).toBe("s1b");
  expect(again.instance).not.toBe(first.instance);
});

test("15. what a plugin asks after /clear is done: the person is where they were, and so after what it opened itself", async () => {
  const hub = await start(S1, [daemonKit({ sessionPanel: [{ id: "list", label: "PR" }, { id: "item" }] })]);
  await open(hub, "session-panel", tree2(more));
  await userEvent.click(await screen.findByRole("button", { name: "する" }));
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"));
  await hub.say({ type: "machine", machine: cleared() });
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s1b/p/kit/list"));
  await hub.say({
    type: "plugin.view.result",
    requestId,
    screen: [
      { type: "open-panel", panel: "item", params: {} },
      { type: "replace-panel", panel: "item", params: { n: "2" } },
    ],
  });
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s1b/p/kit/item?n=2"));
});

test("15. a draft goes to the new id with its session, also of a view that is not open, and is gone once it was sent from before", async () => {
  const form = tree2((t) => t.add("form", { children: [t.add("field", { name: "text", label: "コメント", keepDraft: true }, "comment")], submits: [submit("送る", "send")] }, "f"));
  const hub = await start(S1, [PANEL]);
  await open(hub, "session-panel", form);
  await userEvent.type(await screen.findByRole("textbox", { name: "コメント" }), "書きかけ");
  await userEvent.click(screen.getByRole("button", { name: "送る" }));
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"));
  location.hash = "#/";
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull());
  await hub.say({ type: "machine", machine: cleared() });

  location.hash = "#/s/m1/s1b/p/kit/list";
  const again = await nth(() => rendersOf(hub, "session-panel"), 2);
  expect(again.view.drafts).toEqual(["comment"]);
  await give(hub, again, form);
  expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "コメント" })).value).toBe("書きかけ");
  await hub.say({ type: "plugin.view.result", requestId });
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: "コメント" }).value).toBe(""));
  expect(Object.keys(localStorage).filter((k) => k.startsWith("gasho.pluginDraft:"))).toEqual([]);
});

// ---- 20. what plugins put in Gasho's own lists, while the page is out of sight ----

test.each(["2.2", "2.1"])("20. with a Gasho server of %s, a page out of sight does not ask for the lists again, and asks once when it is seen", async (wasmApi) => {
  const kit = daemonKit({ sessionHeader: [{ id: "session-header" }] });
  const hub = await start("#/s/m1/s1", [kit], serverOf(wasmApi));
  const refresh = () => hub.say({ type: "plugin.view.refresh", plugin: "kit", machine: "m1" });
  const reads = () => readsOf(hub, "session-header").length;
  const button = (label: string) => tree2((t) => t.row([t.button(label, "a")]));
  await give(hub, await nth(() => readsOf(hub, "session-header")), button("前"));
  await screen.findByRole("button", { name: "前" });
  vi.useFakeTimers();

  // Out of sight for less than 10 seconds, it is as it was.
  show("hidden");
  await pass(9_900);
  await refresh();
  expect(reads()).toBe(2);
  await give(hub, readsOf(hub, "session-header")[1]!, button("次"));

  await pass(200);
  for (let i = 0; i < 3; i++) await refresh();
  // Its session changed, and its plugin started again.
  await hub.say({ type: "machine", machine: m1({}, { status: "busy" }) });
  await hub.say({ type: "plugins", plugins: [offline(kit, "stopped")] });
  await hub.say({ type: "plugins", plugins: [kit] });
  await pass(60_000);
  expect(reads()).toBe(2);
  expect(screen.getByRole("button", { name: "次" })).toBeTruthy();

  show("visible");
  await pass(1_000);
  expect(reads()).toBe(3);
  expect(readsOf(hub, "session-header")[2]!.app).not.toHaveProperty("visible");
  await give(hub, readsOf(hub, "session-header")[2]!, button("新しい"));
  expect(screen.getByRole("button", { name: "新しい" })).toBeTruthy();
  await refresh();
  expect(reads()).toBe(4);
});

test("20. the connection made again while the page is out of sight asks for no list either", async () => {
  const hub = await start("#/s/m1/s1", [daemonKit({ sessionHeader: [{ id: "session-header" }] })]);
  await give(hub, await nth(() => readsOf(hub, "session-header")), tree2((t) => t.row([t.button("前", "a")])));
  vi.useFakeTimers();
  show("hidden");
  await pass(10_100);
  vi.useRealTimers();
  hub.drop();
  const sent = await hub.reopen();
  expect(readsOf({ sent }, "session-header")).toHaveLength(0);
  expect(screen.getByRole("button", { name: "前" })).toBeTruthy();
  show("visible");
  await nth(() => readsOf({ sent }, "session-header"));
  expect(readsOf({ sent }, "session-header")).toHaveLength(1);
});

// ---- 22. what failed after the part that was pressed is gone ----

/** The comments of an issue: another one's are other parts. */
const issue = (n: number) =>
  tree2((t) =>
    t.column([
      t.add("form", { children: [t.add("field", { name: "text", label: `#${n} へのコメント` }, `comment ${n}`)], submits: [submit("送る", "send")] }, `form ${n}`),
      t.add("disclosure", { summary: `#${n} のくわしく`, onToggle: "toggle", children: [t.text("中身")] }, `more ${n}`),
    ]),
  );
const errors = () => screen.queryAllByRole("alert").filter((a) => a.textContent !== "");
const NOT_SENT = "GitHub に送れませんでした。";
/** Has the page of issue 1 send its form, or open its disclosure. */
async function asked(name: "送る" | "#1 のくわしく") {
  const hub = await start("#/p/kit/list?n=1", [PAGES]);
  await open(hub, "page", issue(1));
  await userEvent.click(await screen.findByRole("button", { name }));
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"));
  return { hub, fail: () => hub.say({ type: "plugin.view.result", requestId, error: NOT_SENT }) };
}
const goOn = {
  "another issue in the view": async (hub: Hub) => {
    location.hash = "#/p/kit/list?n=2";
    await give(hub, await nth(() => rendersOf(hub, "page"), 2), issue(2));
    await screen.findByRole("textbox", { name: "#2 へのコメント" });
  },
  "another screen": async () => {
    location.hash = "#/settings";
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "#1 へのコメント" })).toBeNull());
  },
};
const ways = Object.keys(goOn) as (keyof typeof goOn)[];

test.each(ways)("22. what failed once the person went on to %s is told in a notice with the plugin's name", async (way) => {
  const { hub, fail } = await asked("送る");
  await goOn[way](hub);
  await fail();
  expect(errors()).toHaveLength(1);
  expect(errors()[0]!.dataset.notice).toBe("error");
  expect(within(errors()[0]!).getByText(`道具：${NOT_SENT}`)).toBeTruthy();
});

test("22. so is what failed of closing a dialog", async () => {
  const hub = await start("#/p/kit/list?n=1", [PAGES]);
  await open(hub, "page", tree2((t) => t.column([t.add("dialog", { title: "確かめる", children: [t.text("中身")], onClose: "close" }, "ask")])));
  await screen.findByRole("dialog", { name: "確かめる" });
  // It takes no answer in the first half second.
  await act(() => new Promise((r) => setTimeout(r, 600)));
  await userEvent.keyboard("{Escape}");
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"));
  location.hash = "#/settings";
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "確かめる" })).toBeNull());
  await hub.say({ type: "plugin.view.result", requestId, error: NOT_SENT });
  expect(within(errors()[0]!).getByText(`道具：${NOT_SENT}`)).toBeTruthy();
});

test("22. without an answer, nothing is known of what was done: nothing is told once its part is gone", async () => {
  const hub = await start("#/p/kit/list?n=1", [PAGES]);
  await open(hub, "page", issue(1));
  const button = await screen.findByRole("button", { name: "送る" });
  vi.useFakeTimers();
  fireEvent.click(button);
  await pass(0);
  expect(sentOf(hub, "plugin.view.event")).toHaveLength(1);
  // Told by the test DOM after a time of its own, which is not the test's.
  const gone = new Promise((r) => addEventListener("hashchange", r, { once: true }));
  location.hash = "#/settings";
  await act(() => gone);
  await pass(1_000);
  expect(screen.queryByRole("button", { name: "送る" })).toBeNull();
  await pass(80_000);
  expect(errors()).toEqual([]);
});

test("22. what failed while its part shows is told beside it alone, also once the person goes on", async () => {
  const { hub, fail } = await asked("送る");
  await fail();
  expect(errors().map((e) => e.textContent)).toEqual([NOT_SENT]);
  expect(errors()[0]!.dataset.notice).toBeUndefined();
  await goOn["another issue in the view"](hub);
  expect(errors()).toEqual([]);
});

test.each(ways)("22. that the plugin did not hear what was opened is no matter once the person went on to %s", async (way) => {
  const { hub, fail } = await asked("#1 のくわしく");
  await goOn[way](hub);
  await fail();
  expect(errors()).toEqual([]);
});
