// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings screen (4rtofl/Gasho.Epic#320): on a computer the sidebar becomes the categories, each with what it is
// set to now, to be searched, and 「戻る」 goes back; on a phone the categories are the first screen.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PluginInfo, ServerInfo } from "@gasho/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { CATEGORY_WORDS, setSettingsQuery } from "@/lib/settings-categories";
import { connectHub, machine, session } from "./hub";

const server = (extra: Partial<ServerInfo> = {}): ServerInfo => ({
  version: "1.51.0",
  update: { canUpdate: true },
  defaultAgent: "claude",
  defaultModel: "opus",
  defaultEffort: "high",
  agentDefaults: {},
  ...extra,
});

/** A working server with Codex installed: there is a default agent to pick. */
const withCodex = machine("m1", [], { agents: { codex: { canLaunch: true, status: "available", models: [] } } });

const sidebar = () => screen.getByRole("navigation", { name: "メニュー" });
const row = (name: string) => within(sidebar()).getByRole("button", { name: new RegExp(`^${name}`) });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setSettingsQuery("");
});

test("「設定」 turns the sidebar into the categories, a category shows its content alone, and 「戻る」 goes back to where it was opened from", async () => {
  const user = userEvent.setup();
  location.hash = "#/plugins";
  render(<App />);
  await connectHub({ server: server(), machines: [withCodex] });

  await user.click(within(sidebar()).getByRole("button", { name: "設定" }));
  expect(location.hash).toBe("#/settings");
  expect(screen.getByRole("button", { name: "戻る" })).toBeTruthy();
  expect(within(sidebar()).queryByRole("button", { name: "ホーム" })).toBeNull();
  // The first category, and where it is kept beside its heading.
  expect(screen.getByRole("heading", { level: 1, name: "一般" }).parentElement?.textContent).toContain("このブラウザだけ");
  expect(row("一般").getAttribute("aria-current")).toBe("page");

  await user.click(row("Claude Code"));
  expect(location.hash).toBe("#/settings/claude");
  expect(screen.getByRole("heading", { level: 1, name: "Claude Code" }).parentElement?.textContent).toContain("どのブラウザでも同じ");
  expect(screen.queryByRole("slider", { name: "会話の文字の大きさ" })).toBeNull();
  expect(screen.getByRole("radiogroup", { name: "Claude Code の既定のモデル" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "戻る" }));
  expect(location.hash).toBe("#/plugins");
  expect(within(sidebar()).getByRole("button", { name: "ホーム" })).toBeTruthy();
});

test("the order the sidebar held while 「設定」 was pressed in it is let go: left without 「戻る」, the one used last comes first", async () => {
  const user = userEvent.setup();
  const used = (alpha: number, beta: number) =>
    machine("m1", [session("a", { cwd: "/r/alpha", lastActivityAt: alpha }), session("b", { cwd: "/r/beta", lastActivityAt: beta })]);
  const order = () =>
    within(sidebar())
      .getAllByRole("button", { name: /alpha|beta/ })
      .map((b) => (b.textContent?.includes("alpha") ? "alpha" : "beta"));
  location.hash = "#/";
  render(<App />);
  const hub = await connectHub({ server: server(), machines: [used(2, 1)] });
  expect(order()).toEqual(["alpha", "beta"]);

  fireEvent.mouseOver(sidebar());
  await user.click(within(sidebar()).getByRole("button", { name: "設定" }));
  // The browser's back, the pointer away from the sidebar.
  await act(async () => {
    location.hash = "#/";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await hub.say({ type: "machine", machine: used(2, 3) });
  expect(order()).toEqual(["beta", "alpha"]);
});

test("a category's row says what it is set to now, and follows a change at once", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/claude";
  render(<App />);
  const hub = await connectHub({ server: server({ defaultAgent: "codex" }), machines: [withCodex] });
  expect(row("Claude Code").textContent).toContain("Opus・High");
  // The default agent's row says so.
  expect(row("Codex").textContent).toContain("既定");
  expect(row("Claude Code").textContent).not.toContain("既定");

  await user.click(within(screen.getByRole("radiogroup", { name: "Claude Code の既定の Effort" })).getByRole("radio", { name: "Max" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultEffort.set", effort: "max" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: server({ defaultAgent: "codex", defaultEffort: "max" }) });
  expect(row("Claude Code").textContent).toContain("Opus・Max");

  await user.click(screen.getByRole("switch", { name: "既定のエージェントにする" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultAgent.set", agent: "claude" });
});

test("「設定を探す」 leaves the categories whose name, value or settings have every word typed", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  await connectHub({ server: server(), machines: [withCodex] });
  const search = screen.getByRole("searchbox", { name: "設定を探す" });

  await user.type(search, "effort");
  expect(within(sidebar()).getAllByRole("button", { name: /^(表示|通知|Claude Code|Codex|サイドバー|バージョン)/ })).toEqual([row("Claude Code"), row("Codex")]);
  await user.clear(search);
  await user.type(search, "ホームに出す通知");
  expect(row("通知")).toBeTruthy();
  expect(within(sidebar()).queryByRole("button", { name: /^表示/ })).toBeNull();
  await user.type(search, " zzz");
  expect(screen.getByText("当てはまる設定はありません。")).toBeTruthy();
});

test("「設定を探す」 finds nothing by the names of the Beta features' switch and the release channels, which are gone", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  await connectHub({ server: server(), machines: [withCodex] });
  const search = screen.getByRole("searchbox", { name: "設定を探す" });

  for (const word of ["Beta", "Beta を有効にする", "Stable", "チャネル"]) {
    await user.clear(search);
    await user.type(search, word);
    expect(screen.getByText("当てはまる設定はありません。")).toBeTruthy();
  }
  for (const words of Object.values(CATEGORY_WORDS)) expect(words).not.toMatch(/Beta|Stable|チャネル/i);
});

test("「設定を探す」 still finds 「バージョン」 by バージョン, 更新 and the names of the programs", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  await connectHub({ server: server(), machines: [withCodex] });
  const search = screen.getByRole("searchbox", { name: "設定を探す" });

  for (const word of ["バージョン", "更新", "gasho-hub", "gasho-daemon", "gasho-web"]) {
    await user.clear(search);
    await user.type(search, word);
    expect(row("バージョン")).toBeTruthy();
  }
});

test("on a phone the categories are the first screen: a row opens its content, and 「設定」 goes back to them", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  await connectHub({ server: server({ homeNotificationKinds: ["done"] }), machines: [withCodex] });
  const list = screen.getByRole("navigation", { name: "設定の分類" });
  expect(within(list).getAllByRole("button").length).toBeGreaterThan(3);

  await user.click(within(list).getByRole("button", { name: /^通知/ }));
  expect(location.hash).toBe("#/settings/notify");
  // Its sections are kept in different places: each says where.
  const heading = screen.getByRole("heading", { level: 1, name: "通知" });
  expect(heading.parentElement?.textContent).toBe("通知");
  expect(screen.getByRole("region", { name: /この端末に通知する/ }).textContent).toContain("このブラウザだけ");
  expect(screen.getByRole("region", { name: /ホームに出す通知/ }).textContent).toContain("どのブラウザでも同じ");

  // The sidebar's own 「設定」 is drawn too (it is hidden by the screen's width).
  await user.click(within(screen.getByRole("main")).getByRole("button", { name: "設定" }));
  expect(location.hash).toBe("#/settings");
  expect(screen.getByRole("navigation", { name: "設定の分類" })).toBeTruthy();
});

const notes: PluginInfo = {
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.8", settings: { shown: { label: "表示する", scope: "server", type: "boolean", default: false } } },
  dev: false,
  enabled: true,
  values: { shown: true },
  shared: {},
};

test("the plugins' settings are in 「プラグイン」: a plugin's detail on the plugins screen opens its section there, and its settings find it", async () => {
  const user = userEvent.setup();
  const scrolled: Element[] = [];
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    scrolled.push(this);
  });
  location.hash = "#/plugins";
  render(<App />);
  const hub = await connectHub({ server: server(), plugins: [notes] });

  await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
  await user.click(screen.getByRole("button", { name: "メモ の詳細を開く" }));
  await user.click(screen.getByRole("button", { name: "このプラグインの設定を開く" }));
  expect(location.hash).toBe("#/settings/p/notes");
  expect(row("プラグイン").getAttribute("aria-current")).toBe("page");
  expect(row("プラグイン").textContent).toContain("メモ");
  expect(screen.getByRole("heading", { level: 1, name: "プラグイン" })).toBeTruthy();
  const section = screen.getByRole("region", { name: "メモ" });
  expect(scrolled).toContain(section);
  await user.click(within(section).getByRole("checkbox", { name: "表示する" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "plugin.setting", plugin: "notes", key: "shown", value: false });

  await user.type(screen.getByRole("searchbox", { name: "設定を探す" }), "表示する");
  expect(within(sidebar()).getAllByRole("button", { name: /^(表示|通知|Claude Code|Codex|サイドバー|プラグイン|バージョン)/ })).toEqual([row("プラグイン")]);
});

test("a plugin whose settings are a part of its own, as Just Chat's, has its section in 「プラグイン」, and its detail opens it there", async () => {
  const user = userEvent.setup();
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  const chat: PluginInfo = {
    id: "just-chat",
    manifest: { id: "just-chat", name: "Just Chat", version: "1.2.2", api: "1.8", web: { js: "web.js" } },
    dev: false,
    enabled: true,
    hash: "h1",
    web: { js: "/test/settings-part-plugin.ts" },
    values: {},
    shared: {},
  };
  location.hash = "#/plugins";
  render(<App />);
  await connectHub({ server: server(), plugins: [chat] });

  await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
  await user.click(screen.getByRole("button", { name: "Just Chat の詳細を開く" }));
  await user.click(await screen.findByRole("button", { name: "このプラグインの設定を開く" }));
  expect(location.hash).toBe("#/settings/p/just-chat");
  expect(within(screen.getByRole("region", { name: "Just Chat" })).getByText("チャットを始めるときの既定")).toBeTruthy();
});
