// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a plugin of API 2.2 asks of the screen (WIT ui-types.screen, 4rtofl/Gasho.Web#443, condition 7): the same whether
// its handler asks as it answers (plugin.view.result) or later (plugin.view.screen).
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PluginInfo, PluginScreenAction } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { connectHub, machine, session, type Hub } from "./hub";
import { daemonKit, give, hubKit, nth, open, rendersOf, sentOf, serverOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

const endTerminal = vi.hoisted(() => vi.fn<(t: object) => { ok: boolean; error?: string }>(() => ({ ok: true })));
vi.mock("@/lib/terminals", async (original) => ({ ...(await original<typeof import("@/lib/terminals")>()), endTerminal }));

beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
  endTerminal.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  // They outlive the screen of a test, as they do a view.
  act(() => document.querySelectorAll<HTMLElement>("[data-notice] [aria-label=閉じる]").forEach((b) => b.click()));
});

const inWorktree = (id: string) => session(id, { name: `作業 ${id}`, cwd: `/w/${id}`, worktree: { path: `/w/${id}`, repo: "/w/repo", branch: id } });
const machines = () => [machine("m1", [inWorktree("s1"), inWorktree("s2")], { name: "Mac" })];
const permitted = { permissions: ["terminal", "session.input"] } as Partial<PluginInfo["manifest"]>;
const KIT = daemonKit({ sessionFooter: [{ id: "end" }], sessionPanel: [{ id: "list", label: "PR" }], worktreeView: [{ id: "board", label: "カンバン" }] }, {}, permitted);
const HUB_KIT = hubKit({ page: [{ id: "list", label: "一覧" }, { id: "other" }] }, { id: "hubkit" }, { name: "ハブ" });

/** The notice of an error; the screen has other places for what went wrong, empty ones among them. */
const failed = () => screen.queryAllByRole("alert").find((a) => a.dataset.notice === "error");

interface Asking {
  hub: Hub;
  /** Has the view that the test pressed ask for `actions`. */
  ask: (...actions: PluginScreenAction[]) => Promise<void>;
}

/** The screen at `hash`, whose view of `slot` was pressed: it asks by `how`. */
async function pressed(how: "result" | "screen", { hash = "#/s/m1/s1", slot = "session-footer", plugin = "kit" } = {}): Promise<Asking> {
  location.hash = hash;
  render(<App />);
  const hub = await connectHub({ plugins: [KIT, HUB_KIT], machines: machines(), server: serverOf() });
  const view = await open(hub, slot, tree2((t) => t.button("する", "do")));
  await userEvent.click(await screen.findByRole("button", { name: "する" }));
  const event = await nth(() => sentOf(hub, "plugin.view.event"));
  if (how === "screen") await hub.say({ type: "plugin.view.result", requestId: event.requestId });
  return {
    hub,
    ask: (...actions) =>
      hub.say(
        how === "result"
          ? { type: "plugin.view.result", requestId: event.requestId, screen: actions }
          : { type: "plugin.view.screen", plugin, ...(view.machine === undefined ? {} : { machine: view.machine }), instance: view.instance, actions },
      ),
  };
}

const HOWS = ["result", "screen"] as const;

test.each(HOWS)("7. (%s) a session's panel, Gasho's own screens and those it does not know are opened", async (how) => {
  const { ask } = await pressed(how);
  await ask({ type: "open-session-panel", machine: "m1", sessionId: "s2", panel: "list", params: { n: "1" } });
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s2/p/kit/list?n=1"));
});

test.each([
  ["home", "#/"],
  ["plugins", "#/plugins"],
  ["settings", "#/settings/p/kit"],
  ["elsewhere", "#/settings/p/kit"],
])("7. Gasho's screen %s is opened", async (name, hash) => {
  const { ask } = await pressed("result");
  await ask({ type: "open-gasho", name });
  await waitFor(() => expect(location.hash).toBe(hash));
});

test.each(HOWS)("7. (%s) a page and a worktree's screen take the place of the one that is open", async (how) => {
  const replaced = vi.spyOn(location, "replace");
  const page = await pressed(how, { hash: "#/p/hubkit/list?n=1", slot: "page", plugin: "hubkit" });
  await page.ask({ type: "replace-page", page: "list", params: { n: "2" } });
  await waitFor(() => expect(location.hash).toBe("#/p/hubkit/list?n=2"));
  expect(replaced).toHaveBeenCalledTimes(1);
  replaced.mockRestore();
});

test("7. a worktree's screen takes the place of the one that is open", async () => {
  const { ask } = await pressed("result", { hash: "#/w/m1/%2Fw%2Fs1/p/kit/board?n=1", slot: "worktree-view" });
  const replaced = vi.spyOn(location, "replace");
  await ask({ type: "replace-worktree-view", machine: "m1", path: "/w/s1", view: "board", params: { n: "2" } });
  await waitFor(() => expect(location.hash).toBe("#/w/m1/%2Fw%2Fs1/p/kit/board?n=2"));
  expect(replaced).toHaveBeenCalledTimes(1);
  replaced.mockRestore();
});

test.each(HOWS)("7. (%s) a notice shows its words, and its button does its action in the view it came from", async (how) => {
  const { hub, ask } = await pressed(how);
  await ask({ type: "notify", message: "消しました", tone: "success", detail: "feat/x", action: { label: "元に戻す", action: "undo" } });
  const notice = (await screen.findByText("消しました")).closest<HTMLElement>("[data-notice]")!;
  expect(notice.dataset.notice).toBe("success");
  expect(within(notice).getByText("feat/x")).toBeTruthy();
  const instance = rendersOf(hub, "session-footer")[0]!.instance;
  await userEvent.click(within(notice).getByRole("button", { name: "元に戻す" }));
  const undo = await nth(() => sentOf(hub, "plugin.view.event"), 2);
  expect(undo).toMatchObject({ plugin: "kit", machine: "m1", instance, sessionId: "s1", event: { action: "undo", value: { tag: "none" } } });
  await hub.say({ type: "plugin.view.result", requestId: undo.requestId });
  await waitFor(() => expect(screen.queryByText("消しました")).toBeNull());
});

test("34. why the button of a notice did not do its action is told with the name of the plugin", async () => {
  const { hub, ask } = await pressed("result");
  await ask({ type: "notify", message: "消しました", tone: "success", action: { label: "元に戻す", action: "undo" } });
  await userEvent.click(await screen.findByRole("button", { name: "元に戻す" }));
  const { requestId } = await nth(() => sentOf(hub, "plugin.view.event"), 2);
  await hub.say({ type: "plugin.view.result", requestId, error: "もうありません。" });
  await waitFor(() => expect(failed()?.textContent).toContain("道具：もうありません。"));
});

test("7. a notice goes by itself, and one of an error stays until it is closed", async () => {
  const { ask } = await pressed("result");
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await ask({ type: "notify", message: "できました", tone: "info" }, { type: "notify", message: "だめでした", tone: "error" });
  expect(screen.getByText("できました")).toBeTruthy();
  expect(failed()?.textContent).toContain("だめでした");
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(screen.queryByText("できました")).toBeNull();
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(within(failed()!).getByRole("button", { name: "閉じる" }));
  expect(screen.queryByText("だめでした")).toBeNull();
});

test.each(HOWS)("7. (%s) what a plugin keeps reaches its open views, stays on the device for all of them, and is forgotten", async (how) => {
  const { hub, ask } = await pressed(how);
  await ask({ type: "keep", name: "order", value: "new" }, { type: "keep", name: "tab", value: "b" });
  const again = await nth(() => rendersOf(hub, "session-footer"), 2);
  expect(again.view.app.kept).toEqual({ order: "new", tab: "b" });
  expect(again.instance).toBe(rendersOf(hub, "session-footer")[0]!.instance);
  // Another plugin's are its own.
  location.hash = "#/p/hubkit/list";
  expect((await nth(() => rendersOf(hub, "page"))).view.app.kept).toBeUndefined();
  location.hash = "#/s/m1/s1/p/kit/list";
  expect((await nth(() => rendersOf(hub, "session-panel"))).view.app.kept).toEqual({ order: "new", tab: "b" });
});

test("7. what is kept without a value is forgotten, and what goes past 16 KiB is not kept", async () => {
  const { hub, ask } = await pressed("result");
  await ask({ type: "keep", name: "a", value: "1" }, { type: "keep", name: "big", value: "あ".repeat(6000) }, { type: "keep", name: "b", value: "2" }, { type: "keep", name: "a" });
  expect((await nth(() => rendersOf(hub, "session-footer"), 2)).view.app.kept).toEqual({ b: "2" });
});

test("7. the shell of a terminal is ended, and why it was not is told", async () => {
  const { ask } = await pressed("screen");
  endTerminal.mockReturnValueOnce({ ok: true }).mockReturnValueOnce({ ok: false, error: "開いていません。" });
  await ask({ type: "end-terminal", machine: "m1", sessionId: "s2" });
  expect(endTerminal).toHaveBeenCalledWith({ plugin: "kit", machine: "m1", sessionId: "s2" });
  expect(failed()).toBeUndefined();
  await ask({ type: "end-terminal", machine: "m1", sessionId: "s2" });
  // 34. Whose notice it is is told first.
  expect(failed()?.textContent).toContain("道具：開いていません。");
});

test("7. a message goes to the session as the person's own, and why it did not is told", async () => {
  const { hub, ask } = await pressed("screen");
  await ask({ type: "send-input", machine: "m1", sessionId: "s2", text: "続けて" });
  const sent = await nth(() => hub.commands().filter((c) => c.type === "session.input"));
  expect(sent).toMatchObject({ machine: "m1", sessionId: "s2", text: "続けて", via: "kit" });
  await hub.answer({ ok: false, error: "セッションが終わっています。" }, sent as never);
  await waitFor(() => expect(failed()?.textContent).toContain("道具：セッションが終わっています。"));
});

test.each(HOWS)("7. (%s) of a view closed since, the notice shows without its button, and the other screen is not left", async (how) => {
  const { ask } = await pressed(how);
  location.hash = "#/settings";
  await waitFor(() => expect(screen.queryByRole("button", { name: "する" })).toBeNull());
  await ask(
    { type: "open-session", machine: "m1", sessionId: "s2" },
    { type: "open-page", page: "x", params: {} },
    { type: "open-session-panel", machine: "m1", sessionId: "s2", panel: "list", params: {} },
    { type: "open-gasho", name: "home" },
    { type: "replace-page", page: "x", params: {} },
    { type: "close-panel" },
    { type: "notify", message: "worktree を消しました", tone: "success", action: { label: "元に戻す", action: "undo" } },
  );
  expect(await screen.findByText("worktree を消しました")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
  expect(location.hash).toBe("#/settings");
});

test("7. after what the plugin itself opened, the rest of what it asked is still done", async () => {
  const { ask } = await pressed("result");
  await ask({ type: "open-session", machine: "m1", sessionId: "s2" }, { type: "open-session-panel", machine: "m1", sessionId: "s2", panel: "list", params: {} });
  await waitFor(() => expect(location.hash).toBe("#/s/m1/s2/p/kit/list"));
});

test("7. what a view on the screen now asks, nobody having pressed anything in it, is done", async () => {
  location.hash = "#/p/hubkit/list";
  render(<App />);
  const hub = await connectHub({ plugins: [HUB_KIT], machines: machines(), server: serverOf() });
  const view = await open(hub, "page", tree2((t) => t.text("本文")));
  location.hash = "#/p/hubkit/list?n=1";
  await give(hub, await nth(() => rendersOf(hub, "page"), 2), tree2((t) => t.text("本文")));
  await hub.say({ type: "plugin.view.screen", plugin: "hubkit", instance: view.instance, actions: [{ type: "open-page", page: "other", params: {} }] });
  await waitFor(() => expect(location.hash).toBe("#/p/hubkit/other"));
});
