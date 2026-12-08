// The accounts of Claude Code and Codex on each working server (4rtofl/Gasho.Epic#161): on a computer from the
// sidebar's アカウント button (its popover), on a phone from アカウント under 設定 (#/accounts). Logging in, switching
// the default, and a gasho-daemon that does not keep accounts. With fake gasho-daemons.
import type { Page } from "@playwright/test";
import type { AccountLogin, AgentAccount, MachineAccounts } from "@gasho/protocol";
import { commandResult, type FakeDaemon, fakeSession, gashoVersion, runsGo } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { onPhone } from "./screen.ts";

test.describe.configure({ mode: "parallel" });

/** The Go gasho-hub relays the accounts (MachineInfo.accounts) and account.* from 1.24.0 on (4rtofl/Gasho.Hub#90). */
const relaysAccounts = () => {
  const [major = 0, minor = 0] = gashoVersion("hub").split(".").map(Number);
  return runsGo("hub") && (major > 1 || (major === 1 && minor >= 24));
};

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
