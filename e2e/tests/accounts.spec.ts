// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts of Claude Code and Codex on each working server (4rtofl/Gasho.Epic#161): on a computer from the
// sidebar's アカウント button (its popover), on a phone from アカウント under 設定 (#/accounts). Logging in, switching
// the default, and a gasho-daemon that does not keep accounts. With the Beta feature unified-accounts
// (4rtofl/Gasho.Epic#777), one list for each working server, its rows' 「…」 and its + with a dialog for each kind. With
// fake gasho-daemons.
import type { BrowserContext, Page } from "@playwright/test";
import type { AccountLogin, AgentAccount, BetaFeature, MachineAccounts } from "@gasho/protocol";
import { commandResult, type FakeDaemon, fakeSession, goHubFrom } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";

test.describe.configure({ mode: "parallel" });

/** The Go gasho-hub relays the accounts (MachineInfo.accounts) and account.* from 1.24.0 on (4rtofl/Gasho.Hub#90). */
const relaysAccounts = () => goHubFrom("1.24.0");

const agents = { claude: { status: "available" as const, canLaunch: true }, codex: { status: "available" as const, canLaunch: true } };
const claudeHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true };
const claudeWork: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "plus", default: true };
const accounts: MachineAccounts = { claude: { accounts: [claudeHome, claudeWork] }, codex: { accounts: [codexHome] } };

/** Opens the accounts: the sidebar's button's popover on a computer, #/accounts from the drawer on a phone. */
async function openAccounts(page: Page) {
  await page.goto("/");
  if (onPhone(page)) {
    await page.getByRole("button", { name: "サイドバーを開く" }).click();
    await page.getByRole("dialog", { name: "サイドバー" }).getByRole("button", { name: /^アカウント/ }).click();
    await expect(page).toHaveURL(/#\/accounts$/);
    return page.getByRole("main");
  }
  await page.getByRole("button", { name: /^アカウント/ }).click();
  const popover = page.getByRole("dialog", { name: "アカウント" });
  await expect(popover).toBeVisible();
  return popover;
}

test.describe("アカウント", () => {
  test.skip(!relaysAccounts(), "アカウントを中継する gasho-hub（1.24.0 から。GASHO_E2E_HUB_BIN）が要る");

  test("working server ごとの Claude Code と Codex のアカウントが出て、既定を切り替えると表示に出る", async ({ page, hub }) => {
    const d = await hub.fakeDaemon({ name: "linux", capabilities: { agents, accounts, canManageAccounts: true } });
    d.handle("account.default.set", (msg) => {
      d.setCapabilities({
        accounts: { ...accounts, claude: { accounts: [{ ...claudeHome, default: false }, { ...claudeWork, default: msg.account === "a1" }] } },
      });
      return commandResult(msg);
    });
    const where = await openAccounts(page);
    const server = where.getByRole("region", { name: "linux", exact: true });
    const claude = server.getByRole("group", { name: "Claude Code", exact: true });
    await expect(claude.getByRole("listitem")).toHaveCount(2);
    await expect(claude.getByRole("listitem").first()).toContainText("me@example.com");
    await expect(claude.getByRole("listitem").first()).toContainText("既定");
    await expect(claude.getByRole("listitem").first()).toContainText("Max");
    // A logged-in account shows its plan alone, and its logout button says so.
    await expect(claude.getByRole("listitem").first()).not.toContainText("使えます");
    await expect(claude.getByRole("button", { name: "me@example.com をログアウト" })).toHaveText("ログアウト");

    await claude.getByRole("listitem", { name: "work@example.com" }).getByRole("button", { name: "既定にする" }).click();
    await expect(claude.getByRole("status")).toContainText("work@example.com に切り替えました");
    // The default first.
    await expect(claude.getByRole("listitem").first()).toHaveAccessibleName("work@example.com");
    await expect(claude.getByRole("listitem").first()).toContainText("既定");
  });

  test("Codex の切替は、動いているターンがあると先に確かめる", async ({ page, hub }) => {
    const d: FakeDaemon = await hub.fakeDaemon({
      name: "linux",
      capabilities: { agents, accounts: { codex: { accounts: [codexHome, { ...codexHome, id: "c1", email: "work@example.com", default: false }] } }, canManageAccounts: true },
      sessions: [fakeSession({ sessionId: "s1", cwd: "/work", agent: "codex", status: "busy" })],
    });
    d.handle("account.default.set", (msg) => commandResult(msg, { ok: true, stoppedTurns: 1 }));
    const where = await openAccounts(page);
    const codex = where.getByRole("group", { name: "Codex", exact: true });
    await codex.getByRole("listitem", { name: "work@example.com" }).getByRole("button", { name: "既定にする" }).click();
    await expect(codex.getByRole("alert")).toContainText("いま動いている Codex のターンが 1 個あります");
    expect(d.received.some((m) => m.type === "account.default.set")).toBe(false);
    await codex.getByRole("button", { name: "止めて切り替える" }).click();
    await expect(codex.getByRole("status")).toContainText("Codex のターンが 1 個止まりました");
  });

  test("Claude Code はページのコードを入れてログインし、Codex は device code を出してログインが終わるのを待つ", async ({ page, hub }) => {
    const d = await hub.fakeDaemon({ name: "linux", capabilities: { agents, accounts, canManageAccounts: true } });
    const claudeLogin: AccountLogin = { loginId: "l1", url: "https://claude.ai/oauth/authorize?code=true", needsCode: true, startedAt: Date.now() };
    const codexLogin: AccountLogin = { loginId: "l2", url: "https://auth.openai.com/codex/device", userCode: "ABCD-1234", needsCode: false, startedAt: Date.now() };
    d.handle("account.login.start", (msg) => commandResult(msg, { ok: true, login: msg.agent === "claude" ? claudeLogin : codexLogin }));
    const codes: string[] = [];
    d.handle("account.login.code", (msg) => {
      codes.push(msg.code);
      return commandResult(msg);
    });
    const where = await openAccounts(page);

    const claude = where.getByRole("group", { name: "Claude Code", exact: true });
    await claude.getByRole("button", { name: "アカウントを追加" }).click();
    const steps = where.getByRole("group", { name: "Claude Code のログイン" });
    await expect(steps.getByRole("link", { name: "認証のページを開く" })).toHaveAttribute("href", claudeLogin.url);
    // Enter sends it, as the 送る button does.
    await steps.getByRole("textbox").fill("the-code#state");
    await steps.getByRole("textbox").press("Enter");
    await expect(claude.getByRole("status")).toContainText("ログインしました");
    expect(codes).toEqual(["the-code#state"]);

    const codex = where.getByRole("group", { name: "Codex", exact: true });
    await codex.getByRole("button", { name: "アカウントを追加" }).click();
    const codexSteps = where.getByRole("group", { name: "Codex のログイン" });
    await expect(codexSteps).toContainText("ABCD-1234");
    await expect(codexSteps).toContainText("ログインが終わるのを待っています");
    // Done: the next capabilities have one more account, and no login.
    d.setCapabilities({ accounts: { ...accounts, codex: { accounts: [codexHome, { id: "c2", status: "available", email: "new@example.com", default: false }] } } });
    await expect(codexSteps).toHaveCount(0);
    await expect(codex.getByRole("listitem", { name: "new@example.com" })).toBeVisible();
  });
});

test("アカウントを扱えない gasho-daemon では、ログインの有無とログインのコマンドを出す", async ({ page, hub }) => {
  await hub.fakeDaemon({ name: "old", capabilities: { agents: { claude: { status: "loginRequired", canLaunch: true } } } });
  const where = await openAccounts(page);
  const server = where.getByRole("region", { name: "old" });
  await expect(server).toContainText("ログインしていません");
  await expect(server.getByRole("button", { name: /claude auth login/ })).toBeVisible();
});

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, that unified-accounts is
 * enabled: whether gasho-hub has it, and the parts it needs, are gasho-hub's to test.
 */
async function unifiedAccounts(context: BrowserContext): Promise<void> {
  const feature: BetaFeature = {
    id: "unified-accounts",
    name: "unified-accounts",
    description: "",
    epic: "4rtofl/Gasho.Epic#777",
    status: "trial",
    default: true,
    requires: {},
    on: true,
    chosen: false,
    enabled: true,
    missing: [],
  };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; beta?: unknown };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
}

test.describe("アカウント（1 つの一覧）", () => {
  test.skip(!relaysAccounts(), "アカウントを中継する gasho-hub（1.24.0 から。GASHO_E2E_HUB_BIN）が要る");

  const caps = { agents, accounts, canManageAccounts: true, canManageAntigravityAccounts: true, canAddApiAccount: true };

  test("機械ごとの 1 つの一覧に並び、「…」で既定にし、ログアウトはどのアカウントかだけを確かめる", async ({ page, hub, context }) => {
    await unifiedAccounts(context);
    const d = await hub.fakeDaemon({ name: "linux", capabilities: caps });
    d.handle("account.default.set", (msg) => {
      d.setCapabilities({ accounts: { ...accounts, claude: { accounts: [{ ...claudeHome, default: false }, { ...claudeWork, default: true }] } } });
      return commandResult(msg);
    });
    d.handle("account.logout", (msg) => {
      d.setCapabilities({ accounts: { ...accounts, codex: { accounts: [] } } });
      return commandResult(msg);
    });
    const where = await openAccounts(page);
    const list = where.getByRole("list", { name: "linux のアカウント" });
    await expect(list.getByRole("listitem")).toHaveText([/me@example\.com.*Claude Code · Max/, /work@example\.com.*Claude Code · Pro/, /me@example\.com.*Codex · Plus/]);
    await expect(list.getByRole("listitem").first()).toContainText("既定");
    await expect(where).not.toContainText("この機械の既存のログイン");
    // No part for each agent.
    await expect(where.getByRole("group", { name: "Claude Code", exact: true })).toHaveCount(0);

    await where.getByRole("button", { name: "Claude Code work@example.com の操作" }).click();
    await page.getByRole("menuitem", { name: "Claude Code の既定にする" }).click();
    await expect(where.getByRole("status")).toContainText("work@example.com を Claude Code の既定にしました");
    await expect(list.getByRole("listitem").first()).toHaveAccessibleName("Claude Code work@example.com");

    await where.getByRole("button", { name: "Codex me@example.com の操作" }).click();
    await page.getByRole("menuitem", { name: "ログアウト…" }).click();
    await expect(where.getByRole("alert")).toHaveText(/^Codex の me@example\.com をログアウトしますか？/);
    await where.getByRole("button", { name: "ログアウトする" }).click();
    await expect(where.getByRole("status")).toContainText("me@example.com をログアウトしました");
    await expect(list.getByRole("listitem")).toHaveCount(2);
  });

  test("＋から Claude Code を選ぶと、手順のダイアログでコードを貼ってログインし、一覧に加わる", async ({ page, hub, context }) => {
    await unifiedAccounts(context);
    const d = await hub.fakeDaemon({ name: "linux", capabilities: caps });
    const login: AccountLogin = { loginId: "l1", url: "https://claude.ai/oauth/authorize?code=true", needsCode: true, startedAt: Date.now() };
    d.handle("account.login.start", (msg) => commandResult(msg, { ok: true, login }));
    const added: AgentAccount = { id: "a2", status: "available", email: "new@example.com", plan: "max", default: false };
    d.handle("account.login.code", (msg) => {
      d.setCapabilities({ accounts: { ...accounts, claude: { accounts: [claudeHome, claudeWork, added] } } });
      return commandResult(msg);
    });
    const where = await openAccounts(page);
    await where.getByRole("button", { name: "linux にアカウントを追加" }).click();
    await expect(page.getByRole("menu")).toContainText("linux に追加");
    await page.getByRole("menuitem", { name: /^Claude Code/ }).click();
    const dialog = page.getByRole("dialog", { name: "Claude Code のアカウントを追加" });
    await expect(dialog.getByRole("link", { name: "認証のページを開く" })).toHaveAttribute("href", login.url);
    await dialog.getByRole("textbox", { name: "コード" }).fill("the-code#state");
    await dialog.getByRole("textbox", { name: "コード" }).press("Enter");
    await expect(dialog.getByRole("status")).toContainText("new@example.com");
    await expect(dialog.getByRole("status")).toContainText("Claude Code · Max を追加しました");
    await dialog.getByRole("button", { name: "閉じる" }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(where.getByRole("listitem", { name: "Claude Code new@example.com" })).toBeVisible();
    expect(d.received.some((m) => m.type === "account.login.cancel")).toBe(false);
  });

  test("＋から API 接続を登録すると、キーを送って一覧に加わる", async ({ page, hub, context }) => {
    await unifiedAccounts(context);
    const d = await hub.fakeDaemon({ name: "linux", capabilities: caps });
    const where = await openAccounts(page);
    await where.getByRole("button", { name: "linux にアカウントを追加" }).click();
    const item = page.getByRole("menuitem", { name: /^API 接続/ });
    // A gasho-hub that does not relay canAddApiAccount and account.api.add yet (4rtofl/Gasho.Hub#201): the menu says so.
    test.skip((await item.getAttribute("aria-disabled")) === "true", "account.api.add を中継する gasho-hub（4rtofl/Gasho.Hub#201）が要る");
    d.handle("account.api.add", (msg) => {
      d.setCapabilities({ accounts: { ...accounts, claude: { accounts: [claudeHome, claudeWork, { id: "p1", status: "available", default: false, api: { name: msg.name, model: msg.model } }] } } });
      return commandResult(msg, { ok: true, account: "p1" });
    });
    await item.click();
    const dialog = page.getByRole("dialog", { name: "API 接続を登録" });
    await dialog.getByLabel("名前").fill("社内の推論サーバー");
    await dialog.getByLabel("URL").fill("https://llm.example.com/anthropic");
    await dialog.getByLabel("モデル名").fill("qwen3");
    await dialog.getByLabel("API キー").fill("sk-e2e");
    await dialog.getByRole("button", { name: "登録する" }).click();
    await expect(dialog.getByRole("status")).toContainText("API 接続 · qwen3 を追加しました");
    const sent = await d.waitFor("account.api.add");
    expect(sent).toMatchObject({ name: "社内の推論サーバー", url: "https://llm.example.com/anthropic", model: "qwen3", key: "sk-e2e" });
    await dialog.getByRole("button", { name: "閉じる" }).last().click();
    await expect(where.getByRole("listitem", { name: "API 接続 社内の推論サーバー" })).toContainText("API 接続 · qwen3");
  });
});
