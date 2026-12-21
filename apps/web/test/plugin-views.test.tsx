// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins' daemon parts (plugin API 2.x, Beta feature wasm-plugins, 4rtofl/Gasho.Web#385): where the screen
// shows them, how it asks gasho-hub for their trees and sends what the person did, and what it shows while the feature
// is off.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, ClientToHub, PluginInfo, PluginTree } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { WASM_PLUGINS } from "@/lib/beta";
import { PluginAnswerSelection, PluginConversationEnd } from "@/plugins/parts";
import { connectHub, machine, session, type Hub } from "./hub";
import { treeOf } from "./tree-build";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

const s1 = session("s1");
const m1 = machine("m1", [s1]);

const feature = (enabled: boolean): BetaFeature => ({
  id: "wasm-plugins",
  name: "wasm のプラグイン",
  description: "",
  epic: "4rtofl/Gasho.Epic#1175",
  status: "trial",
  default: false,
  requires: {},
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});

/** A plugin with a web part (1.x) and a daemon part of 2.x, whose views name the parts that draw them. */
const info = (extra: Partial<PluginInfo["manifest"]> = {}): PluginInfo => ({
  id: "words",
  manifest: {
    id: "words",
    name: "語の意味",
    version: "1.1.0",
    api: "1.21",
    web: { js: "web.js" },
    daemon: { js: "daemon.js" },
    wasm: {
      api: "2.0",
      daemon: "daemon.wasm",
      app: "app.wasm",
      contributes: {
        answerSelection: [{ id: "meaning", label: "意味を調べる", parts: ["app", "daemon"] }],
        conversationEnd: [
          { id: "summary", parts: ["app", "daemon"] },
          { id: "only-app", parts: ["app"] },
        ],
      },
    },
    ...extra,
  },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
  daemon: { m1: { state: "running", wasm: true } },
});

async function connect(on: boolean, plugin: PluginInfo = info()): Promise<Hub> {
  return connectHub({ machines: [m1], plugins: [plugin], beta: { channel: "beta", features: [feature(on)], concluded: [] } });
}

type Sent<T extends ClientToHub["type"]> = Extract<ClientToHub, { type: T }>;
const sentOf = <T extends ClientToHub["type"]>(hub: Hub, type: T) => hub.sent.filter((m): m is Sent<T> => m.type === type);

const textTree = (text: string, button?: [string, string]): PluginTree =>
  treeOf((t) => {
    const shown = t.text(text);
    return button ? t.column([shown, t.button(button[0], button[1], "b")]) : t.column([shown]);
  });

test("the Beta feature's id is wasm-plugins, which the screen tells gasho-hub it knows", async () => {
  const { BETA_FEATURES } = await import("@/lib/beta");
  expect(WASM_PLUGINS).toBe("wasm-plugins");
  expect(BETA_FEATURES).toContain("wasm-plugins");
});

// ---- 4. a view whose parts are ["app", "daemon"] is drawn by the daemon part; one of ["app"] alone is not shown ----

test("a view whose parts are app then daemon is the daemon part's tree; a view of the app part alone is not shown", async () => {
  const hub = await connect(true);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  expect(open).toMatchObject({ plugin: "words", machine: "m1", view: { slot: "conversation-end", id: "summary", sessionId: "s1", app: { kind: "web", revision: 1 } } });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("まとめの木") });
  const shown = await screen.findByText("まとめの木");
  expect(shown.closest("[data-gasho-plugin]")?.getAttribute("data-gasho-plugin")).toBe("words");
  // The 1.x web part's parts of the same place are not drawn beside it.
  expect(screen.queryByText("会話の終わり")).toBeNull();
});

test("a view by the text selected in an answer gets the text and the answer, and its buttons reach its handle", async () => {
  const hub = await connect(true);
  const answer = document.createElement("div");
  answer.textContent = "Gasho の hub が中継する。";
  document.body.append(answer);
  const range = document.createRange();
  range.setStart(answer.firstChild!, 8);
  range.setEnd(answer.firstChild!, 11);
  render(
    <PluginAnswerSelection
      machine={m1}
      session={s1}
      selection={{ id: 1, text: "hub", answer: "Gasho の hub が中継する。", start: 8, end: 11, range, container: answer }}
      onClose={() => {}}
    />,
  );
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  expect(open.view).toMatchObject({ slot: "answer-selection", id: "meaning", sessionId: "s1", selectedText: "hub", replyText: "Gasho の hub が中継する。", textBefore: "Gasho の ", textAfter: " が中継する。" });
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("", ["意味を調べる", "ask"]) });
  // The popup is out of view in the test DOM: its button is pressed all the same.
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(await screen.findByText("意味を調べる"));
  const event = sentOf(hub, "plugin.view.event")[0]!;
  expect(event).toMatchObject({ plugin: "words", machine: "m1", instance: open.instance, event: { action: "ask", key: "b", value: { tag: "none" } } });
  await hub.say({ type: "plugin.view.result", requestId: event.requestId });
  answer.remove();
});

test("an error of the view's handle shows by what was pressed", async () => {
  const hub = await connect(true);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("木", ["調べる", "ask"]) });
  await userEvent.click(await screen.findByRole("button", { name: "調べる" }));
  const event = sentOf(hub, "plugin.view.event")[0]!;
  await hub.say({ type: "plugin.view.result", requestId: event.requestId, error: "claude が見つかりません。" });
  expect(await screen.findByText("claude が見つかりません。")).toBeTruthy();
});

test("a view that could not be made says why, in its place", async () => {
  const hub = await connect(true);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, error: "daemon.wasm を動かせませんでした。" });
  expect(await screen.findByText("daemon.wasm を動かせませんでした。")).toBeTruthy();
});

test("a view no longer shown is closed", async () => {
  const hub = await connect(true);
  const { unmount } = render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  unmount();
  expect(sentOf(hub, "plugin.view.close")).toEqual([{ type: "plugin.view.close", plugin: "words", machine: "m1", instance: open.instance }]);
});

// ---- 6. on the notice that a view's tree changed, the screen asks for it again ----

test("when its daemon part says the view changed, its tree is asked for again and drawn anew", async () => {
  const hub = await connect(true);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  const open = sentOf(hub, "plugin.view.render")[0]!;
  await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("調べています") });
  expect(await screen.findByText("調べています")).toBeTruthy();

  // Another view's notice asks for nothing.
  await hub.say({ type: "plugin.view.invalidate", plugin: "words", machine: "m1", instance: "someone-else" });
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(1);

  await hub.say({ type: "plugin.view.invalidate", plugin: "words", machine: "m1", instance: open.instance });
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(2));
  const again = sentOf(hub, "plugin.view.render")[1]!;
  expect(again).toMatchObject({ plugin: "words", machine: "m1", instance: open.instance });
  await hub.say({ type: "plugin.view.tree", requestId: again.requestId, revision: 1, tree: textTree("中継する所") });
  expect(await screen.findByText("中継する所")).toBeTruthy();
  expect(screen.queryByText("調べています")).toBeNull();
});

test("when the plugin's views changed on every screen (refresh), its open views are drawn anew; another plugin's ask for nothing", async () => {
  const hub = await connect(true);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
  await hub.say({ type: "plugin.view.refresh", plugin: "other" });
  await hub.say({ type: "plugin.view.refresh", plugin: "words", machine: "m2" });
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(1);
  await hub.say({ type: "plugin.view.refresh", plugin: "words", machine: "m1" });
  await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(2));
  // Without a machine, the hub part's views changed (4rtofl/Gasho.Web#386): not the daemon part's.
  await hub.say({ type: "plugin.view.refresh", plugin: "words" });
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(2);
});

test("what a view's handler asks of the screen is done in order: a URL opened, a session opened", async () => {
  const hub = await connect(true);
  const opened: string[] = [];
  const open0 = window.open;
  window.open = ((url: string) => {
    opened.push(url);
    return null;
  }) as typeof window.open;
  try {
    render(<PluginConversationEnd machine={m1} session={s1} />);
    await waitFor(() => expect(sentOf(hub, "plugin.view.render")).toHaveLength(1));
    const open = sentOf(hub, "plugin.view.render")[0]!;
    await hub.say({ type: "plugin.view.tree", requestId: open.requestId, revision: 1, tree: textTree("木", ["開く", "open"]) });
    await userEvent.click(await screen.findByRole("button", { name: "開く" }));
    const event = sentOf(hub, "plugin.view.event")[0]!;
    await hub.say({
      type: "plugin.view.result",
      requestId: event.requestId,
      screen: [
        { type: "open-url", url: "https://example.com/a" },
        // Only https links leave Gasho.
        { type: "open-url", url: "javascript:alert(1)" },
        { type: "open-session", machine: "m1", sessionId: "s1" },
      ],
    });
    await waitFor(() => expect(opened).toEqual(["https://example.com/a"]));
    expect(location.hash).toContain("s1");
  } finally {
    window.open = open0;
  }
});

test("on a working server whose gasho-daemon runs the plugin's daemon.js, the web part's parts are shown", async () => {
  const plugin = info();
  const hub = await connect(true, { ...plugin, daemon: { m1: { state: "running" } } });
  render(<PluginConversationEnd machine={m1} session={s1} />);
  expect(await screen.findByText("会話の終わり")).toBeTruthy();
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(0);
});

// ---- 7. with the Beta feature off, a plugin with `wasm` shows its web.js parts, as now ----

test("with wasm-plugins off, a plugin with wasm shows its web part's parts, and no view is opened", async () => {
  const hub = await connect(false);
  render(<PluginConversationEnd machine={m1} session={s1} />);
  expect(await screen.findByText("会話の終わり")).toBeTruthy();
  await new Promise((r) => setTimeout(r, 50));
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(0);
});

test("on the stable channel, where no Beta feature is on, a plugin with wasm shows its web part's parts", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()], beta: { channel: "stable", features: [], concluded: [] } });
  render(<PluginConversationEnd machine={m1} session={s1} />);
  expect(await screen.findByText("会話の終わり")).toBeTruthy();
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(0);
});

test("with wasm-plugins on, a plugin whose wasm is of an API this screen does not know shows its web part's parts", async () => {
  const hub = await connect(true, info({ wasm: { api: "3.0", daemon: "daemon.wasm", contributes: { conversationEnd: [{ id: "summary", parts: ["daemon"] }] } } }));
  render(<PluginConversationEnd machine={m1} session={s1} />);
  expect(await screen.findByText("会話の終わり")).toBeTruthy();
  expect(sentOf(hub, "plugin.view.render")).toHaveLength(0);
});
