// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountLogin, AgentAccount, MachineAccounts, MachineInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AccountsButton, AccountsPanel } from "@/components/accounts";
import { connectHub, machine, session } from "./hub";

const home = (extra: Partial<AgentAccount> = {}): AgentAccount => ({ id: "home", status: "available", email: "me@example.com", plan: "max", default: true, ...extra });
const work: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "plus", default: true };
const codexWork: AgentAccount = { id: "c1", status: "available", email: "work@example.com", plan: "team", default: false };

const agents = { claude: { status: "available" as const, canLaunch: true }, codex: { status: "available" as const, canLaunch: true } };
const linux = (accounts: MachineAccounts, extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], { name: "Linux", agents, canManageAccounts: true, accounts, ...extra });
const both: MachineAccounts = { claude: { accounts: [work, home()] }, codex: { accounts: [codexHome, codexWork] } };

const part = (agent: "Claude Code" | "Codex") => screen.getByRole("group", { name: agent });
const row = (where: HTMLElement, name: string) => within(where).getByRole("listitem", { name });

test("each working server lists Claude Code's and Codex's accounts, the default first, with its address, plan and state", async () => {
  await connectHub({ machines: [linux(both), machine("mac", [], { name: "Mac", connected: false, agents, canManageAccounts: true, accounts: both })] });
  render(<AccountsPanel />);
  const servers = screen.getAllByRole("region");
  expect(servers.map((s) => s.getAttribute("aria-label"))).toEqual(["Linux", "Mac"]);
  expect(within(servers[1]!).getByText("オフライン")).toBeTruthy();

  const claude = within(servers[0]!).getByRole("group", { name: "Claude Code" });
  const rows = within(claude).getAllByRole("listitem");
  expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual(["me@example.com", "work@example.com"]);
  expect(rows[0]!.textContent).toContain("既定");
  // A logged-in account shows its plan alone, and its logout button says so.
  expect(rows[0]!.textContent).toContain("Max");
  expect(rows[0]!.textContent).not.toContain("使えます");
  expect(within(rows[0]!).getByRole("button", { name: "me@example.com をログアウト" }).textContent).toBe("ログアウト");
  expect(within(rows[0]!).queryByRole("button", { name: "既定にする" })).toBeNull();
  expect(within(rows[1]!).getByRole("button", { name: "既定にする" })).toBeTruthy();
  // Offline: nothing can be done.
  for (const b of within(servers[1]!).getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
});

test("a gasho-daemon that does not keep accounts says whether its agents are logged in, and what to run to log in", async () => {
  await connectHub({
    machines: [
      machine("old", [], { name: "Old", claudeSubscriptionType: "max", agents: { claude: { status: "available" }, codex: { status: "loginRequired", canLaunch: true } } }),
    ],
  });
  render(<AccountsPanel />);
  const server = screen.getByRole("region", { name: "Old" });
  expect(server.textContent).toContain("使えます");
  expect(server.textContent).toContain("Max");
  expect(within(server).getByRole("button", { name: /codex login/ })).toBeTruthy();
  expect(within(server).queryByRole("button", { name: /ログイン$/ })).toBeNull();
  expect(within(server).getAllByText(/画面からのログインと切替に対応していません/)).toHaveLength(1);
});

test("Claude Code logs in with the page's URL and the code typed back here", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsPanel />);
  await user.click(within(part("Claude Code")).getByRole("button", { name: "アカウントを追加" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.start", machine: "linux", agent: "claude" });
  const login: AccountLogin = { loginId: "l1", url: "https://claude.ai/oauth/authorize?x=1", needsCode: true, startedAt: 0 };
  await hub.answer({ ok: true, login });

  const steps = screen.getByRole("group", { name: "Claude Code のログイン" });
  const link = within(steps).getByRole("link", { name: "認証のページを開く" });
  expect(link.getAttribute("href")).toBe(login.url);
  expect(link.getAttribute("target")).toBe("_blank");
  await user.type(within(steps).getByRole("textbox"), "  abc#123  ");
  await user.click(within(steps).getByRole("button", { name: "送る" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.code", loginId: "l1", code: "abc#123" });

  // A code that did not work: the login goes on, and says why.
  await hub.answer({ ok: false, error: "コードが違います" });
  expect(within(steps).getByRole("alert").textContent).toBe("コードが違います");
  // gasho-daemon tells it too: said once.
  await hub.say({ type: "machine", machine: linux({ ...both, claude: { accounts: [work, home()], login: { ...login, error: "コードが通りませんでした" } } }) });
  expect(within(part("Claude Code")).getAllByRole("alert").map((a) => a.textContent)).toEqual(["コードが通りませんでした"]);
  await hub.say({ type: "machine", machine: linux({ ...both, claude: { accounts: [work, home()], login } }) });
  expect(screen.getByRole("group", { name: "Claude Code のログイン" })).toBeTruthy();

  await user.click(within(screen.getByRole("group", { name: "Claude Code のログイン" })).getByRole("button", { name: "送る" }));
  await hub.answer({ ok: true });
  // Done: gasho-daemon lists one more, and no login.
  await hub.say({ type: "machine", machine: linux({ ...both, claude: { accounts: [work, home(), { id: "a2", status: "available", email: "new@example.com", default: false }] } }) });
  expect(screen.queryByRole("group", { name: "Claude Code のログイン" })).toBeNull();
  expect(within(part("Claude Code")).getByText("ログインしました。")).toBeTruthy();
});

test("Codex's login shows its device code, waits for the next capabilities, and can be cancelled", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsPanel />);
  await user.click(within(part("Codex")).getByRole("button", { name: "アカウントを追加" }));
  const login: AccountLogin = { loginId: "c-l1", url: "https://auth.openai.com/codex/device", userCode: "ABCD-1234", needsCode: false, startedAt: 0 };
  await hub.answer({ ok: true, login });
  let steps = screen.getByRole("group", { name: "Codex のログイン" });
  expect(within(steps).getByText("ABCD-1234")).toBeTruthy();
  expect(within(steps).getByText("ログインが終わるのを待っています…")).toBeTruthy();
  expect(within(steps).queryByRole("textbox")).toBeNull();

  // gasho-daemon tells it, then that it is done: one more account.
  await hub.say({ type: "machine", machine: linux({ ...both, codex: { accounts: [codexHome, codexWork], login } }) });
  expect(screen.getByRole("group", { name: "Codex のログイン" })).toBeTruthy();
  const added: AgentAccount = { id: "c2", status: "available", email: "new@example.com", default: false };
  await hub.say({ type: "machine", machine: linux({ ...both, codex: { accounts: [codexHome, codexWork, added] } }) });
  expect(screen.queryByRole("group", { name: "Codex のログイン" })).toBeNull();
  expect(row(part("Codex"), "new@example.com")).toBeTruthy();
  expect(within(part("Codex")).getByRole("status").textContent).toBe("ログインしました。");

  // Another, cancelled.
  await user.click(within(part("Codex")).getByRole("button", { name: "アカウントを追加" }));
  await hub.answer({ ok: true, login: { ...login, loginId: "c-l2" } });
  steps = screen.getByRole("group", { name: "Codex のログイン" });
  await user.click(within(steps).getByRole("button", { name: "取り消す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.login.cancel", loginId: "c-l2" });
  await hub.answer({ ok: true });
  expect(screen.queryByRole("group", { name: "Codex のログイン" })).toBeNull();
});

test("a login that cannot start says why", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux({ claude: { accounts: [home({ status: "loginRequired", email: undefined, plan: undefined })] } })] });
  render(<AccountsPanel />);
  const claude = part("Claude Code");
  // Nobody is logged in: ログイン, and no logout for the home login.
  expect(within(claude).queryByRole("button", { name: /をログアウト/ })).toBeNull();
  expect(row(claude, "この機械の既存のログイン").textContent).toContain("ログインしていません");
  await user.click(within(claude).getByRole("button", { name: "ログイン" }));
  await hub.answer({ ok: false, error: "claude が見つかりません" });
  expect(within(claude).getByRole("alert").textContent).toBe("claude が見つかりません");
});

test("logging out is asked first", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsPanel />);
  const claude = part("Claude Code");
  await user.click(within(claude).getByRole("button", { name: "me@example.com をログアウト" }));
  expect(within(claude).getByRole("alert").textContent).toContain("既定はこの機械の既存のログインに戻ります");
  await user.click(within(claude).getByRole("button", { name: "やめる" }));
  expect(hub.commands()).toHaveLength(0);

  await user.click(within(claude).getByRole("button", { name: "work@example.com をログアウト" }));
  await user.click(within(claude).getByRole("button", { name: "ログアウトする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.logout", agent: "claude", account: "a1" });
  await hub.answer({ ok: true });
  expect(within(claude).getByText("work@example.com をログアウトしました。")).toBeTruthy();
});

test("Claude Code switches at once; Codex asks first when its turns under way would stop", async () => {
  const user = userEvent.setup();
  const sessions = [
    session("busy", { agent: "codex", status: "busy" }),
    session("asking", { agent: "codex", status: "waiting" }),
    session("idle", { agent: "codex", status: "idle" }),
    session("claude", { status: "busy" }),
  ];
  const hub = await connectHub({ machines: [{ ...linux(both), sessions }] });
  render(<AccountsPanel />);
  await user.click(within(row(part("Claude Code"), "work@example.com")).getByRole("button", { name: "既定にする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.default.set", agent: "claude", account: "a1" });
  await hub.answer({ ok: true });
  expect(within(part("Claude Code")).getByText(/work@example.com に切り替えました。新しく始めるセッションから使います。/)).toBeTruthy();

  const codex = part("Codex");
  await user.click(within(row(codex, "work@example.com")).getByRole("button", { name: "既定にする" }));
  expect(within(codex).getByRole("alert").textContent).toContain("いま動いている Codex のターンが 2 個あります");
  expect(hub.commands()).toHaveLength(1);
  await user.click(within(codex).getByRole("button", { name: "止めて切り替える" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.default.set", agent: "codex", account: "c1" });
  await hub.answer({ ok: true, stoppedTurns: 2 });
  expect(within(codex).getByText("work@example.com に切り替えました。Codex のターンが 2 個止まりました。")).toBeTruthy();
});

test("the sidebar's アカウント button opens the accounts beside it, with a dot when a login is needed", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsButton />);
  await user.click(screen.getByRole("button", { name: "アカウント" }));
  const popover = screen.getByRole("dialog", { name: "アカウント" });
  expect(within(popover).getByRole("region", { name: "Linux" })).toBeTruthy();
  await user.keyboard("{Escape}");

  await hub.say({ type: "machine", machine: linux({ ...both, codex: { accounts: [{ ...codexHome, status: "loginRequired" }] } }) });
  expect(screen.getByRole("button", { name: "アカウント（ログインが要ります）" })).toBeTruthy();
});

test("a login that gasho-daemon's capabilities never told ends once the accounts listed change", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsPanel />);
  await user.click(within(part("Codex")).getByRole("button", { name: "アカウントを追加" }));
  await hub.answer({ ok: true, login: { loginId: "x", url: "https://auth.openai.com/codex/device", userCode: "WXYZ-0000", needsCode: false, startedAt: 0 } });
  // Something else changes: the login stays.
  await hub.say({ type: "machine", machine: linux(both, { name: "Linux" }) });
  expect(screen.getByRole("group", { name: "Codex のログイン" })).toBeTruthy();
  await hub.say({ type: "machine", machine: linux({ ...both, codex: { accounts: [codexHome, codexWork, { id: "c3", status: "available", default: false }] } }) });
  expect(screen.queryByRole("group", { name: "Codex のログイン" })).toBeNull();
});
