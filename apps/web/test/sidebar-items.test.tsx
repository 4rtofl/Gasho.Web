// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's items in the order set on the settings screen, and the plugins' items put away in 「その他のツール」
// (4rtofl/Gasho.Epic#768, a trial feature kept shown, 4rtofl/Gasho.Web#384): the card 「サイドバーの項目」 of 設定 › サイドバー, the sidebar that
// follows it, and the dropdown of 「その他のツール」. As before while the feature is off. The Gasho server sends no order
// while it is the default (4rtofl/Gasho.Web#280): that is the default, with the card.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ClientToHub, PluginInfo, ServerInfo, SidebarItemsPrefs } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { connectHub, OLD_BETA_OFF } from "./hub";

const kit: PluginInfo = {
  id: "kit",
  manifest: { id: "kit", name: "Kit", version: "1.0.0", api: "1.23", web: { js: "web.js" }, permissions: [] },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sidebar-plugin.ts" },
  values: {},
  shared: {},
};

const server = (sidebarItems?: SidebarItemsPrefs): ServerInfo => ({ version: "1.60.0", update: { canUpdate: true }, headings: [], ...(sidebarItems ? { sidebarItems } : {}) });
/** A Gasho server that tells no worktree headings and no order: nobody has changed them. */
const bare = (): ServerInfo => ({ version: "1.60.0", update: { canUpdate: true } });

const nav = () => screen.getByRole("navigation", { name: "メニュー" });
/** The names of the items at the top of the sidebar, up to 「設定」. */
const topItems = () => {
  const names = within(nav())
    .getAllByRole("button")
    .map((b) => b.textContent ?? "");
  return names.slice(0, names.indexOf("設定") + 1);
};
const sent = (sentAll: ClientToHub[]) => sentAll.filter((m) => m.type === "sidebarItems.set").map((m) => (m.type === "sidebarItems.set" ? { order: m.order, hidden: m.hidden } : null));

beforeEach(() => {
  localStorage.clear();
  location.hash = "#/";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the sidebar follows the order set, puts the hidden items away, and 「その他のツール」 opens them", async () => {
  const user = userEvent.setup();
  render(<App />);
  await connectHub({ plugins: [kit], server: server({ order: ["devices", "home", "plugins", "automations"], hidden: ["plugin:kit:review", "plugin:gone:x"] }) });
  await within(nav()).findByRole("button", { name: "チャット" });
  // The plugin's items, not in the order set, follow ホーム; the hidden one is out, its badge on 「その他のツール」.
  await waitFor(() => expect(topItems()).toEqual(["端末", "ホーム", "チャット", "プラグイン", "自動処理", "その他のツール2", "設定"]));
  const more = within(nav()).getByRole("button", { name: /^その他のツール/ });
  expect(more.getAttribute("aria-haspopup")).toBe("menu");
  expect(more.getAttribute("aria-expanded")).toBe("false");

  await user.click(more);
  const menu = await screen.findByRole("menu", { name: "その他のツール" });
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["レビューKit プラグイン2", "サイドバーの項目を設定する"]);
  // Nothing opened by opening the menu.
  expect(location.hash).toBe("#/");

  await user.click(within(menu).getByRole("menuitem", { name: /^レビュー/ }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(location.hash).toBe("#/p/kit/review");
  expect(await screen.findByText("レビューのページ")).toBeTruthy();
  // The page put away shows as 「その他のツール」 open.
  expect(within(nav()).getByRole("button", { name: /^その他のツール/ }).getAttribute("aria-current")).toBe("page");

  // Esc closes the menu; 「サイドバーの項目を設定する」 goes to 設定 › サイドバー.
  await user.click(within(nav()).getByRole("button", { name: /^その他のツール/ }));
  await screen.findByRole("menu");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await user.click(within(nav()).getByRole("button", { name: /^その他のツール/ }));
  await user.click(await screen.findByRole("menuitem", { name: "サイドバーの項目を設定する" }));
  expect(location.hash).toBe("#/settings/sidebar");
});

test("the menu goes with ↓ and Enter, and ⌘K's pages still list the hidden items, in the order set", async () => {
  const user = userEvent.setup();
  render(<App />);
  await connectHub({ plugins: [kit], server: server({ order: ["plugin:kit:review", "home", "plugin:kit:chat", "devices", "plugins", "automations"], hidden: ["plugin:kit:review"] }) });
  const more = await within(nav()).findByRole("button", { name: /^その他のツール/ });
  more.focus();
  await user.keyboard("{Enter}");
  const menu = await screen.findByRole("menu");
  await waitFor(() => expect(document.activeElement).toBe(within(menu).getAllByRole("menuitem")[0]));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "サイドバーの項目を設定する" }));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  await user.keyboard("{Control>}k{/Control}");
  const palette = await screen.findByRole("dialog");
  const pages = within(palette).getByRole("group", { name: "ページ" });
  expect(within(pages).getAllByRole("option").map((o) => o.textContent)).toEqual(["レビュー", "ホーム", "チャット", "端末", "プラグイン", "自動処理", "設定"]);
});

test("with no item hidden there is no 「その他のツール」, a Gasho server that tells sidebar-items Off (an older one, on Stable) does not put the sidebar back as before, and with no order sent it is in the default order", async () => {
  render(<App />);
  const hub = await connectHub({ plugins: [kit], server: server({ order: ["devices", "home", "plugin:kit:chat", "plugin:kit:review", "plugins", "automations"], hidden: [] }) });
  await waitFor(() => expect(topItems()).toContain("レビュー2"));
  expect(topItems()).toEqual(["端末", "ホーム", "チャット", "レビュー2", "プラグイン", "自動処理", "設定"]);
  await hub.say({ type: "beta", beta: OLD_BETA_OFF });
  await hub.say({ type: "server", server: server({ order: ["devices", "home", "plugin:kit:chat", "plugin:kit:review", "plugins", "automations"], hidden: ["plugin:kit:chat"] }) });
  await waitFor(() => expect(topItems()).toEqual(["端末", "ホーム", "レビュー2", "プラグイン", "自動処理", "その他のツール", "設定"]));
  await hub.say({ type: "server", server: server() });
  await waitFor(() => expect(topItems()).toEqual(["ホーム", "チャット", "レビュー2", "端末", "プラグイン", "自動処理", "設定"]));
});

test("設定 › サイドバー's card moves an item with ↑↓, puts a plugin's item away, goes back to the default, and sends each change at once", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/sidebar";
  render(<App />);
  const hub = await connectHub({ plugins: [kit], server: server({ order: ["plugin:gone:x"], hidden: [] }) });
  const card = (await screen.findByRole("heading", { name: /^サイドバーの項目/ })).closest("section")!;
  // Where it is kept, beside the category's heading (the card's and 「worktree の見出し」's are the same).
  expect(screen.getByRole("heading", { level: 1, name: "サイドバー" }).parentElement?.textContent).toContain("どのブラウザでも同じ");
  const list = () => within(card).getByRole("list", { name: "サイドバーの項目の並び" });
  const rows = () => within(list()).getAllByRole("listitem").map((r) => r.textContent);
  await waitFor(() => expect(rows()).toHaveLength(6));
  expect(rows()).toEqual(["ホームGasho の項目", "チャットKit プラグイン", "レビューKit プラグイン", "端末Gasho の項目", "プラグインGasho の項目", "自動処理Gasho の項目"]);
  // A switch on the plugins' items only; the fixed rows under them; nothing to go back to yet.
  expect(within(list()).getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual(["チャットをサイドバーに出す", "レビューをサイドバーに出す"]);
  expect(within(card).getByRole("list", { name: "いつも最後に置く項目" }).textContent).toBe("その他のツール隠した項目が無いときは出ません設定いつも最後に置きます");
  expect(within(card).queryByRole("button", { name: "はじめの並びに戻す" })).toBeNull();
  expect(within(list()).getByRole("button", { name: "ホームを上へ" })).toHaveProperty("disabled", true);

  await user.click(within(list()).getByRole("button", { name: "端末を上へ" }));
  // Shown at once, the whole order sent (the id no screen shows kept), and read out.
  expect(rows()[2]).toBe("端末Gasho の項目");
  expect(sent(hub.sent).at(-1)).toEqual({ order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations", "plugin:gone:x"], hidden: [] });
  expect(screen.getByText("端末を 3 番目にしました")).toBeTruthy();
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: server({ order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations", "plugin:gone:x"], hidden: [] }) });
  expect(rows()[2]).toBe("端末Gasho の項目");

  await user.click(within(list()).getByRole("switch", { name: "チャットをサイドバーに出す" }));
  expect(sent(hub.sent).at(-1)).toEqual({ order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations", "plugin:gone:x"], hidden: ["plugin:kit:chat"] });
  expect(rows()[1]).toBe("チャットKit プラグイン・「その他のツール」に入っています");
  expect(screen.getByText("チャットを隠しました。「その他のツール」から開けます")).toBeTruthy();
  expect(within(card).getByRole("list", { name: "いつも最後に置く項目" }).textContent).toContain("隠した 1 個が入っています");
  await hub.answer({ ok: true });

  await user.click(within(card).getByRole("button", { name: "はじめの並びに戻す" }));
  expect(sent(hub.sent).at(-1)).toEqual({ order: [], hidden: [] });
  expect(rows()[1]).toBe("チャットKit プラグイン");
  expect(rows()[3]).toBe("端末Gasho の項目");
  expect(screen.getByText("はじめの並びに戻しました")).toBeTruthy();
  expect(within(card).queryByRole("button", { name: "はじめの並びに戻す" })).toBeNull();
});

test("a change the Gasho server refuses goes back, and says so", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/sidebar";
  render(<App />);
  const hub = await connectHub({ plugins: [kit], server: server({ order: [], hidden: [] }) });
  const card = (await screen.findByRole("heading", { name: /^サイドバーの項目/ })).closest("section")!;
  await within(card).findByRole("switch", { name: "レビューをサイドバーに出す" });
  await user.click(within(card).getByRole("button", { name: "プラグインを下へ" }));
  expect(within(card).getAllByRole("listitem")[5]?.textContent).toBe("プラグインGasho の項目");
  await hub.answer({ ok: false, error: "多すぎます" });
  await waitFor(() => expect(within(card).getAllByRole("listitem")[4]?.textContent).toBe("プラグインGasho の項目"));
  expect(within(card).getByText("保存できませんでした：多すぎます")).toBeTruthy();
});

test("the card is shown also with a Gasho server that tells sidebar-items Off (an older one, on Stable), and stays with one that sends no order (the default)", async () => {
  location.hash = "#/settings/sidebar";
  render(<App />);
  const hub = await connectHub({ beta: OLD_BETA_OFF, plugins: [kit], server: server({ order: [], hidden: [] }) });
  expect(await screen.findByRole("heading", { name: /^worktree の見出し/ })).toBeTruthy();
  expect(await screen.findByRole("heading", { name: /^サイドバーの項目/ })).toBeTruthy();
  await hub.say({ type: "server", server: server() });
  const card = screen.getByRole("heading", { name: /^サイドバーの項目/ }).closest("section")!;
  await waitFor(() => expect(within(card).getAllByRole("listitem")[0]?.textContent).toBe("ホームGasho の項目"));
  expect(within(card).getByRole("list", { name: "サイドバーの項目の並び" }).textContent).toContain("レビューKit プラグイン");
});

test("with no order sent, 設定 lists 「サイドバー」 with no worktree headings, and a change in its card shows in the sidebar at once", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ plugins: [kit], server: bare() });
  await within(nav()).findByRole("button", { name: "チャット" });
  await user.click(within(nav()).getByRole("button", { name: "設定" }));
  const row = within(nav()).getByRole("button", { name: /^サイドバー/ });
  expect(row.textContent).toContain("項目 6 個・隠した 0 個");
  await user.click(row);
  expect(location.hash).toBe("#/settings/sidebar");
  const card = (await screen.findByRole("heading", { name: /^サイドバーの項目/ })).closest("section")!;
  expect(screen.queryByRole("heading", { name: /^worktree の見出し/ })).toBeNull();
  const rows = () => within(within(card).getByRole("list", { name: "サイドバーの項目の並び" })).getAllByRole("listitem").map((r) => r.textContent);
  await waitFor(() => expect(rows()).toHaveLength(6));

  // Before the Gasho server answers: shown at once, and sent.
  await user.click(within(card).getByRole("button", { name: "端末を上へ" }));
  expect(rows()[2]).toBe("端末Gasho の項目");
  expect(sent(hub.sent)).toEqual([{ order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations"], hidden: [] }]);
  await user.click(within(card).getByRole("switch", { name: "チャットをサイドバーに出す" }));
  expect(sent(hub.sent).at(-1)).toEqual({ order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations"], hidden: ["plugin:kit:chat"] });
  expect(within(nav()).getByRole("button", { name: /^サイドバー/ }).textContent).toContain("項目 5 個・隠した 1 個");
  await user.click(screen.getByRole("button", { name: "戻る" }));
  await waitFor(() => expect(topItems()).toEqual(["ホーム", "端末", "レビュー2", "プラグイン", "自動処理", "その他のツール", "設定"]));

  await hub.answer({ ok: true });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: { ...bare(), sidebarItems: { order: ["home", "plugin:kit:chat", "devices", "plugin:kit:review", "plugins", "automations"], hidden: ["plugin:kit:chat"] } } });
  expect(topItems()).toEqual(["ホーム", "端末", "レビュー2", "プラグイン", "自動処理", "その他のツール", "設定"]);
});

test("after 「はじめの並びに戻す」 the Gasho server sends no order, and the card stays, in the default order", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/sidebar";
  render(<App />);
  const hub = await connectHub({ plugins: [kit], server: { ...bare(), sidebarItems: { order: ["devices"], hidden: ["plugin:kit:review"] } } });
  const card = (await screen.findByRole("heading", { name: /^サイドバーの項目/ })).closest("section")!;
  await user.click(await within(card).findByRole("button", { name: "はじめの並びに戻す" }));
  expect(sent(hub.sent).at(-1)).toEqual({ order: [], hidden: [] });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: bare() });
  const rows = () => within(within(card).getByRole("list", { name: "サイドバーの項目の並び" })).getAllByRole("listitem").map((r) => r.textContent);
  await waitFor(() => expect(rows()).toEqual(["ホームGasho の項目", "チャットKit プラグイン", "レビューKit プラグイン", "端末Gasho の項目", "プラグインGasho の項目", "自動処理Gasho の項目"]));
  expect(screen.getByRole("heading", { name: /^サイドバーの項目/ })).toBeTruthy();
  expect(within(card).queryByRole("button", { name: "はじめの並びに戻す" })).toBeNull();

  // Changed again from there: shown at once.
  await user.click(within(card).getByRole("button", { name: "端末を上へ" }));
  expect(rows()[2]).toBe("端末Gasho の項目");
});

test("a Gasho server that tells sidebar-items Off (an older one, on Stable), with no order and no worktree headings, still has 「サイドバー」 in 設定", async () => {
  const user = userEvent.setup();
  render(<App />);
  await connectHub({ beta: OLD_BETA_OFF, plugins: [kit], server: bare() });
  await within(nav()).findByRole("button", { name: "チャット" });
  await user.click(within(nav()).getByRole("button", { name: "設定" }));
  await user.click(within(nav()).getByRole("button", { name: /^サイドバー/ }));
  expect(await screen.findByRole("heading", { name: /^サイドバーの項目/ })).toBeTruthy();
});

test("on a phone, 「その他のツール」 is in the drawer, and what is picked opens and closes the drawer", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  const user = userEvent.setup();
  render(<App />);
  await connectHub({ plugins: [kit], server: server({ order: [], hidden: ["plugin:kit:chat"] }) });
  await user.click(screen.getByRole("button", { name: "サイドバーを開く" }));
  const drawer = screen.getByRole("dialog", { name: "サイドバー" });
  await user.click(await within(drawer).findByRole("button", { name: /^その他のツール/ }));
  // The drawer stays open with the menu.
  expect(screen.getByRole("dialog", { name: "サイドバー" })).toBeTruthy();
  await user.click(await screen.findByRole("menuitem", { name: /^チャット/ }));
  expect(location.hash).toBe("#/p/kit/chat");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "サイドバー" })).toBeNull());
});

// 「worktree の見出し」, in the same category (4rtofl/Gasho.Epic#1633).
test("a heading's name typed stays in its field until the Gasho server has added it, and one typed meanwhile stays", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/sidebar";
  render(<App />);
  const hub = await connectHub({ server: server() });
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "新しい見出しの名前" });
  const added = () => hub.sent.filter((m) => m.type === "heading.add").map((m) => m.title);

  // Refused: the name can be sent again. Enter pressed again before the answer does not add it twice.
  await user.type(field, "レビュー待ち{Enter}{Enter}");
  expect(added()).toEqual(["レビュー待ち"]);
  await hub.answer({ ok: false, error: "多すぎます" });
  expect(field.value).toBe("レビュー待ち");
  expect(screen.getByText("保存できませんでした：多すぎます")).toBeTruthy();
  await user.type(field, "{Enter}");
  expect(added()).toEqual(["レビュー待ち", "レビュー待ち"]);
  await hub.answer({ ok: true, headingId: "h1" });
  expect(field.value).toBe("");

  await user.type(field, "保留{Enter}");
  await user.clear(field);
  await user.type(field, "次の版");
  await hub.answer({ ok: true, headingId: "h2" });
  expect(field.value).toBe("次の版");
});
