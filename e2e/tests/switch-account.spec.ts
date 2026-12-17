// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「アカウントを切り替え」 in a session's "＋" menu (the Beta feature session-account-switch, 4rtofl/Gasho.Epic#994):
// offered for a session of Claude Code by a gasho-daemon that switches (canSwitchAccount), not chosen mid-turn, and
// switching from a dialog that tells of the prompt cache, with gasho-daemon's answer when it cannot. It needs a
// gasho-hub that relays canSwitchAccount and session.switchAccount (4rtofl/Gasho.Hub#295), which the test tells from
// what the page is told.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, BetaFeature, MachineAccounts } from "@gasho/protocol";
import { commandResult } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET } from "./screen.ts";
import { openSession, SESSION_ID } from "./session-helpers.ts";

const home: AgentAccount = { id: "home", status: "available", email: "home@example.com", default: true };
const work: AgentAccount = { id: "work", status: "available", email: "work@example.com", default: false };
const accounts: MachineAccounts = { claude: { accounts: [home, work] } };

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, whether
 * session-account-switch is enabled. What it gives: whether gasho-hub told the page of a working server that switches.
 */
async function switchAccount(context: BrowserContext, enabled: boolean): Promise<() => boolean> {
  const feature: BetaFeature = {
    id: "session-account-switch",
    name: "セッションのアカウントの切り替え",
    description: "",
    epic: "4rtofl/Gasho.Epic#994",
    status: "trial",
    default: true,
    requires: {},
    on: enabled,
    chosen: true,
    enabled,
    missing: [],
  };
  let relays = false;
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; machines?: { canSwitchAccount?: boolean }[]; machine?: { canSwitchAccount?: boolean } };
      if ([...(m.machines ?? []), ...(m.machine ? [m.machine] : [])].some((x) => x.canSwitchAccount)) relays = true;
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
  return () => relays;
}

const menu = (page: Page) => page.getByRole("button", { name: "メニュー" });
const item = (page: Page) => page.getByRole("menuitem", { name: /^アカウントを切り替え/ });
const dialog = (page: Page) => page.getByRole("dialog", { name: "アカウントを切り替え" });
const daemonOptions = { capabilities: { accounts, canPickAccount: true, canSwitchAccount: true, features: ["files" as const] } };

test("Beta 機能が On なら、「＋」の「アカウントを切り替え」から、選んだアカウントへ切り替える。ターンの最中は選べず、理由が出る", async ({ page, hub, context }) => {
  const relays = await switchAccount(context, true);
  const daemon = await openSession(page, hub, { session: { account: "home" }, daemon: daemonOptions });
  await expect(chatBox(page)).toBeVisible();
  if (!relays()) {
    // A gasho-hub that does not relay canSwitchAccount leaves the item out: the box keeps its attach button.
    await expect(menu(page)).toHaveCount(0);
    test.skip(true, "canSwitchAccount と session.switchAccount を中継する gasho-hub（4rtofl/Gasho.Hub#295）が要る");
  }

  await test.step("ターンの最中は選べず、理由が出る", async () => {
    daemon.updateSession(SESSION_ID, { status: "busy" });
    await menu(page).click();
    await expect(item(page)).toHaveAttribute("aria-disabled", "true");
    await expect(item(page)).toContainText("ターンの最中は、アカウントを切り替えられません。");
    await page.keyboard.press("Escape");
    daemon.updateSession(SESSION_ID, { status: "idle" });
  });

  await test.step("選ぶと、キャッシュが切れることを伝えるダイアログが出て、切り替えると session.switchAccount が送られ、閉じる", async () => {
    daemon.handle("session.switchAccount", (msg) => commandResult(msg));
    await menu(page).click();
    await expect(item(page)).not.toHaveAttribute("aria-disabled", "true");
    await item(page).click();
    await expect(dialog(page)).toContainText("プロンプトのキャッシュが切れる");
    await expect(dialog(page)).toContainText("今のアカウント：home@example.com");
    await expect(dialog(page).getByRole("radio", { name: /work@example\.com/ })).toBeChecked();
    await dialog(page).getByRole("button", { name: "切り替える" }).click();
    expect(await daemon.waitFor("session.switchAccount")).toMatchObject({ sessionId: SESSION_ID, account: "work" });
    await expect(dialog(page)).toHaveCount(0);
  });

  await test.step("gasho-daemon が断ると、ダイアログは開いたままで、その理由が出る", async () => {
    const why = "セッションの中で予約した作業があります。終わるか取り消してから切り替えてください。";
    daemon.handle("session.switchAccount", (msg) => commandResult(msg, { ok: false, error: why }));
    await menu(page).click();
    await item(page).click();
    await dialog(page).getByRole("button", { name: "切り替える" }).click();
    await expect(dialog(page)).toContainText(why);
    await expect(dialog(page).getByRole("button", { name: "切り替える" })).toBeEnabled();
  });
});

test("Beta 機能が Off なら、「アカウントを切り替え」は無く、入力欄は添付のボタンのまま", async ({ page, hub, context }) => {
  await switchAccount(context, false);
  await openSession(page, hub, { session: { account: "home" }, daemon: daemonOptions });
  await expect(chatBox(page)).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toBeVisible();
});
