// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts as one list for each working server (the Beta feature unified-accounts, 4rtofl/Gasho.Epic#777): the rows
// by kind and the default first, "home" as any other, the 「…」 of a row, the + and its dialogs, and a gasho-daemon that
// does not add a kind. Antigravity's mark in its colors with the feature, the stand-in without.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountLogin, AgentAccount, BetaFeature, BetaInfo, MachineAccounts, MachineInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AccountsButton, AccountsPanel } from "@/components/accounts";
import { AgentMark } from "@/components/agent-mark";
import { needsLoginUnified, unifiedAccounts } from "@/lib/accounts";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "unified-accounts",
  name: "アカウントの 1 つの一覧",
  description: "",
  epic: "4rtofl/Gasho.Epic#777",
  status: "trial",
  default: false,
  requires: {},
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (enabled = true): BetaInfo => ({ channel: "beta", features: [feature(enabled)], concluded: [] });

const claudeHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true };
const claudeWork: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const api: AgentAccount = { id: "p1", status: "available", default: false, api: { name: "ローカルの Qwen", model: "qwen3-coder-480b" } };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "plus", default: true };
const codexWork: AgentAccount = { id: "c1", status: "available", email: "work@example.com", plan: "team", default: false };
const agyHome: AgentAccount = { id: "home", status: "available", email: "me@gmail.com", default: true };
const all: MachineAccounts = { claude: { accounts: [claudeWork, api, claudeHome] }, codex: { accounts: [codexHome, codexWork] }, antigravity: { accounts: [agyHome] } };

const agents = { claude: { status: "available" as const, canLaunch: true }, codex: { status: "available" as const, canLaunch: true }, antigravity: { status: "available" as const, canLaunch: true } };
const caps = { canManageAccounts: true, canManageAntigravityAccounts: true, canAddApiAccount: true };
const linux = (accounts: MachineAccounts, extra: Partial<MachineInfo> = {}) => machine("linux", [], { name: "Linux", agents, ...caps, accounts, ...extra });

const list = () => screen.getByRole("list", { name: "Linux のアカウント" });
const row = (name: string) => within(list()).getByRole("listitem", { name });
const openRowMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("button", { name: `${name} の操作` }));
const openAdd = async (user: ReturnType<typeof userEvent.setup>, kind: string) => {
  await user.click(screen.getByRole("button", { name: "Linux にアカウントを追加" }));
  await user.click(screen.getByRole("menuitem", { name: new RegExp(`^${kind}`) }));
  return screen.getByRole("dialog");
};

test("one list for each working server: by kind, the default first, with its kind, plan and the default's mark", async () => {
  await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsPanel />);
  const rows = within(list()).getAllByRole("listitem");
  expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual([
    "Claude Code me@example.com",
    "Claude Code work@example.com",
    "Codex me@example.com",
    "Codex work@example.com",
    "Antigravity me@gmail.com",
    "API 接続 ローカルの Qwen",
  ]);
  expect(rows[0]!.textContent).toContain("Claude Code · Max");
  expect(rows[0]!.textContent).toContain("既定");
  expect(rows[1]!.textContent).not.toContain("既定");
  expect(rows[5]!.textContent).toContain("API 接続 · qwen3-coder-480b");
  expect(rows[5]!.textContent).not.toContain("既定");
  // No part for each agent, and no word of the home login.
  expect(screen.queryByRole("group", { name: "Claude Code" })).toBeNull();
  expect(document.body.textContent).not.toContain("この機械の既存のログイン");
  expect(within(rows[4]!).getByRole("img", { name: "Antigravity" })).toBeTruthy();
});

test("home is listed by its address, and not while it is not logged in (nor does it make the dot)", async () => {
  const notLoggedIn = { ...claudeHome, status: "loginRequired" as const, email: undefined, plan: undefined };
  const m = linux({ claude: { accounts: [notLoggedIn, claudeWork] } });
  await connectHub({ beta: beta(), machines: [m] });
  render(<AccountsPanel />);
  expect(within(list()).getAllByRole("listitem").map((r) => r.getAttribute("aria-label"))).toEqual(["Claude Code work@example.com"]);
  expect(unifiedAccounts(m).map((u) => u.account.id)).toEqual(["a1"]);
  expect(needsLoginUnified([m])).toBe(false);
  // Another account no longer logged in: shown so, with a login, and the dot.
  const expired = linux({ claude: { accounts: [{ ...claudeWork, status: "loginRequired" }] } });
  expect(needsLoginUnified([expired])).toBe(true);
  // A home logged in without an address is called as any other.
  const nameless = linux({ claude: { accounts: [{ ...claudeHome, email: undefined }] } });
  expect(needsLoginUnified([nameless])).toBe(false);
});

test("a row's 「…」 makes it its kind's default", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsPanel />);
  await openRowMenu(user, "Claude Code work@example.com");
  await user.click(screen.getByRole("menuitem", { name: "Claude Code の既定にする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.default.set", machine: "linux", agent: "claude", account: "a1" });
  await hub.answer({ ok: true });
  expect(screen.getByRole("status").textContent).toBe("work@example.com を Claude Code の既定にしました。新しく始めるセッションから使います。");

  // The default has none; an API connection is only removed.
  await openRowMenu(user, "Claude Code me@example.com");
  expect(screen.queryByRole("menuitem", { name: /既定にする/ })).toBeNull();
  expect(screen.getByRole("menuitem", { name: "ログアウト…" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await openRowMenu(user, "API 接続 ローカルの Qwen");
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["消す…"]);
});

test("switching Codex asks first when its turns under way would stop", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [{ ...linux(all), sessions: [session("busy", { agent: "codex", status: "busy" })] }] });
  render(<AccountsPanel />);
  await openRowMenu(user, "Codex work@example.com");
  await user.click(screen.getByRole("menuitem", { name: "Codex の既定にする" }));
  expect(screen.getByRole("alert").textContent).toContain("いま動いている Codex のターンが 1 個あります");
  expect(hub.commands()).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "止めて切り替える" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.default.set", agent: "codex", account: "c1" });
  await hub.answer({ ok: true, stoppedTurns: 1 });
  expect(screen.getByRole("status").textContent).toContain("Codex のターンが 1 個止まりました");
});

test("logging out asks only which account, and an API connection is removed with its key", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [{ ...linux(all), sessions: [session("s1", { title: "作業中のセッション" })] }] });
  render(<AccountsPanel />);
  await openRowMenu(user, "Antigravity me@gmail.com");
  await user.click(screen.getByRole("menuitem", { name: "ログアウト…" }));
  // The default: nothing of where the default goes back to.
  expect(screen.getByRole("alert").textContent).toBe("Antigravity の me@gmail.com をログアウトしますか？やめるログアウトする");
  await user.click(screen.getByRole("button", { name: "ログアウトする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.logout", agent: "antigravity", account: "home" });
  expect(hub.commands().at(-1)).not.toHaveProperty("force");
  await hub.answer({ ok: true });
  expect(screen.getByRole("status").textContent).toBe("me@gmail.com をログアウトしました。");

  await openRowMenu(user, "API 接続 ローカルの Qwen");
  await user.click(screen.getByRole("menuitem", { name: "消す…" }));
  expect(screen.getByRole("alert").textContent).toContain("API 接続「ローカルの Qwen」を消しますか？キーもこの機械から消えます。");
  await user.click(screen.getByRole("button", { name: "消す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.logout", agent: "claude", account: "p1" });
  // Sessions run with it: asked again, naming them, and sent with force.
  await hub.answer({ ok: false, inUse: ["s1"] });
  const asked = screen.getByRole("alert");
  expect(asked.textContent).toContain("次のセッションが使っています");
  expect(within(asked).getByRole("list", { name: "このアカウントを使っているセッション" }).textContent).toContain("作業中のセッション");
  await user.click(within(asked).getByRole("button", { name: "消す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.logout", agent: "claude", account: "p1", force: true });
  await hub.answer({ ok: true });
  expect(screen.getByRole("status").textContent).toBe("ローカルの Qwen を消しました。");
});

test("+ adds Claude Code: the page to open, then the code typed back, in a dialog of its steps", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsPanel />);
  const dialog = await openAdd(user, "Claude Code");
  expect(within(dialog).getByRole("heading", { name: "Claude Code のアカウントを追加" })).toBeTruthy();
  expect(dialog.textContent).toContain("Linux に保存します");
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.start", machine: "linux", agent: "claude" });
  const login: AccountLogin = { loginId: "l1", url: "https://claude.ai/oauth/authorize?x=1", needsCode: true, startedAt: 0 };
  await hub.answer({ ok: true, login });
  const steps = within(dialog).getByRole("list", { name: "Claude Code のログイン" });
  const link = within(steps).getByRole("link", { name: "認証のページを開く" });
  expect(link.getAttribute("href")).toBe(login.url);
  expect(link.getAttribute("target")).toBe("_blank");
  await user.type(within(steps).getByRole("textbox", { name: "コード" }), "  abc#123  ");
  await user.click(within(steps).getByRole("button", { name: "送る" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.code", loginId: "l1", code: "abc#123" });
  await hub.answer({ ok: false, error: "コードが違います" });
  expect(within(dialog).getByRole("alert").textContent).toBe("コードが違います");
  await user.click(within(steps).getByRole("button", { name: "送る" }));
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: linux({ ...all, claude: { accounts: [...all.claude!.accounts, { id: "a2", status: "available", email: "new@example.com", plan: "max", default: false }] } }) });
  expect(within(dialog).getByRole("status").textContent).toContain("new@example.com");
  expect(within(dialog).getByRole("status").textContent).toContain("Claude Code · Max を追加しました");
  await user.click(within(dialog).getAllByRole("button", { name: "閉じる" }).at(-1)!);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("new@example.com を追加しました。");
  expect(row("Claude Code new@example.com")).toBeTruthy();
  // Done: nothing cancelled.
  expect(hub.commands().some((c) => c.type === "account.login.cancel")).toBe(false);
});

test("+ adds Antigravity with the code its page shows, and Codex with its device code; closed early, the login is cancelled", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsPanel />);
  let dialog = await openAdd(user, "Antigravity");
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.start", agent: "antigravity" });
  await hub.answer({ ok: true, login: { loginId: "g1", url: "https://accounts.google.com/o/oauth2/auth?x", needsCode: true, startedAt: 0 } });
  expect(dialog.textContent).toContain("Google アカウントでログインする");
  expect(dialog.textContent).toContain("ページに出た認可コードを貼り付ける");
  await user.click(within(dialog).getByRole("button", { name: "取り消す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.cancel", loginId: "g1" });
  expect(screen.queryByRole("dialog")).toBeNull();

  dialog = await openAdd(user, "Codex");
  const login: AccountLogin = { loginId: "x1", url: "https://auth.openai.com/codex/device", userCode: "ABCD-1234", needsCode: false, startedAt: 0 };
  await hub.answer({ ok: true, login });
  expect(dialog.textContent).toContain("ABCD-1234");
  expect(dialog.textContent).toContain("ログインが終わるのを待っています…");
  expect(within(dialog).queryByRole("textbox")).toBeNull();
  await hub.say({ type: "machine", machine: linux({ ...all, codex: { accounts: [codexHome, codexWork], login } }) });
  await hub.say({ type: "machine", machine: linux({ ...all, codex: { accounts: [codexHome, codexWork, { id: "c2", status: "available", email: "new@example.com", plan: "pro", default: false }] } }) });
  expect(within(dialog).getByRole("status").textContent).toContain("Codex · Pro を追加しました");
  await user.click(within(dialog).getAllByRole("button", { name: "閉じる" }).at(-1)!);
  expect(hub.commands().filter((c) => c.type === "account.login.cancel")).toHaveLength(1);
});

test("+ registers an API connection: its key is sent once, and the dialog says what was added", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsPanel />);
  const dialog = await openAdd(user, "API 接続");
  expect(within(dialog).getByRole("heading", { name: "API 接続を登録" })).toBeTruthy();
  const send = within(dialog).getByRole("button", { name: "登録する" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  await user.type(within(dialog).getByRole("textbox", { name: "名前" }), "社内の推論サーバー");
  await user.type(within(dialog).getByRole("textbox", { name: /URL/ }), "https://llm.example.com/anthropic");
  await user.type(within(dialog).getByRole("textbox", { name: "モデル名" }), "qwen3");
  await user.type(within(dialog).getByRole("textbox", { name: "コンテキスト（任意）" }), "12a8000");
  const key = within(dialog).getByLabelText(/API キー/) as HTMLInputElement;
  expect(key.type).toBe("password");
  await user.type(key, "sk-secret");
  await user.click(within(dialog).getByRole("button", { name: "キーを見る" }));
  expect(key.type).toBe("text");
  await user.click(send);
  expect(hub.commands().at(-1)).toMatchObject({
    type: "account.api.add",
    machine: "linux",
    name: "社内の推論サーバー",
    url: "https://llm.example.com/anthropic",
    model: "qwen3",
    contextTokens: 128000,
    key: "sk-secret",
  });
  await hub.answer({ ok: false, error: "URL は https にしてください。" });
  expect(within(dialog).getByRole("alert").textContent).toBe("URL は https にしてください。");
  await user.click(send);
  await hub.answer({ ok: true, account: "p2" });
  expect(within(dialog).getByRole("status").textContent).toContain("社内の推論サーバー");
  expect(within(dialog).getByRole("status").textContent).toContain("API 接続 · qwen3 を追加しました");
  expect(document.body.innerHTML).not.toContain("sk-secret");
});

test("a gasho-daemon that does not add a kind says so in the + menu; one that keeps no accounts shows its agents' state", async () => {
  const user = userEvent.setup();
  await connectHub({
    beta: beta(),
    machines: [
      linux(all, { canManageAntigravityAccounts: undefined, canAddApiAccount: undefined }),
      machine("old", [], { name: "Old", agents: { claude: { status: "loginRequired", canLaunch: true } } }),
    ],
  });
  render(<AccountsPanel />);
  await user.click(screen.getByRole("button", { name: "Linux にアカウントを追加" }));
  const items = screen.getAllByRole("menuitem");
  expect(items.map((i) => i.getAttribute("aria-disabled") === "true")).toEqual([false, false, true, true]);
  expect(items[2]!.textContent).toContain("gasho-daemon を更新すると使えます");
  await user.keyboard("{Escape}");
  const old = screen.getByRole("region", { name: "Old" });
  expect(within(old).queryByRole("button", { name: "Old にアカウントを追加" })).toBeNull();
  expect(old.textContent).toContain("ログインしていません");
  expect(within(old).getByRole("button", { name: /claude auth login/ })).toBeTruthy();
});

test("the popover stays open while a dialog of its + is open", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux(all)] });
  render(<AccountsButton />);
  await user.click(screen.getByRole("button", { name: "アカウント" }));
  await user.click(screen.getByRole("button", { name: "Linux にアカウントを追加" }));
  await user.click(screen.getByRole("menuitem", { name: /^API 接続/ }));
  await user.type(screen.getByRole("textbox", { name: "名前" }), "x");
  // The popover is there, under the dialog (hidden from assistive technology while the dialog is open).
  expect(screen.getByRole("dialog", { name: "アカウント", hidden: true })).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "API 接続を登録" })).toBeTruthy();
  expect(hub.commands()).toHaveLength(0);
});

test("Antigravity's mark is its own, in its colors, with the feature, each with ids of its own; the stand-in without", async () => {
  await connectHub({ beta: beta() });
  const { container, unmount } = render(
    <p>
      <AgentMark agent="antigravity" />
      <AgentMark agent="antigravity" />
    </p>,
  );
  const masks = [...container.querySelectorAll("mask")].map((m) => m.id);
  expect(masks).toHaveLength(2);
  expect(new Set(masks).size).toBe(2);
  expect(container.querySelectorAll("filter")).toHaveLength(22);
  expect(container.querySelector('path[fill="#3186FF"]')).toBeTruthy();
  unmount();
  await connectHub({ beta: beta(false) });
  const off = render(<AgentMark agent="antigravity" />);
  expect(off.container.querySelector("mask")).toBeNull();
  expect(off.container.querySelector("svg")?.getAttribute("class")).toContain("text-[#9B7BF7]");
});

test("without the feature, the accounts stay as they were", async () => {
  await connectHub({ beta: beta(false), machines: [linux(all)] });
  render(<AccountsPanel />);
  expect(screen.getByRole("group", { name: "Claude Code" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Linux にアカウントを追加" })).toBeNull();
});
