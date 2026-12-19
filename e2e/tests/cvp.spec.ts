// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「CVP」 after the model's name of a session that the Cyber Verification Program is on for (the Beta feature
// cvp-model-label, 4rtofl/Gasho.Epic#1069): the home screen's card, the reply card and the chat box's model picker; and
// the switch 「CVP が有効」 in the 「…」 of an account of Claude Code (unified-accounts), sent as account.cvp.set. With
// fake gasho-daemons. SessionInfo.cvp, AgentAccount.cvp and canSetAccountCvp go through a gasho-hub that relays them
// (4rtofl/Gasho.Hub#315): the tests tell from what the page is told, and are skipped without it.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, BetaFeature, MachineAccounts, ModelOption, SessionCvp } from "@gasho/protocol";
import { commandResult, runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { entry, openSession, replyText, SESSION_ID } from "./session-helpers.ts";

const beta = (id: string, enabled: boolean): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#1069",
  status: "trial",
  default: false,
  requires: {},
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});

/** What the page was told: whether gasho-hub relayed a session's cvp, and a working server's canSetAccountCvp. */
interface Told {
  sessionCvp: boolean;
  canSetAccountCvp: boolean;
}

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, that cvp-model-label is
 * enabled or not (and unified-accounts is, whose rows have the 「…」).
 */
async function cvpModelLabel(context: BrowserContext, enabled: boolean): Promise<Told> {
  const features = [beta("cvp-model-label", enabled), beta("unified-accounts", true)];
  const told: Told = { sessionCvp: false, canSetAccountCvp: false };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      type Machine = { sessions?: { cvp?: unknown }[]; canSetAccountCvp?: boolean };
      const m = JSON.parse(text) as { type: string; machines?: Machine[]; machine?: Machine };
      for (const x of [...(m.machines ?? []), ...(m.machine ? [m.machine] : [])]) {
        if (x.sessions?.some((s) => s.cvp !== undefined)) told.sessionCvp = true;
        if (x.canSetAccountCvp === true) told.canSetAccountCvp = true;
      }
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features, concluded: [] } }));
    });
  });
  return told;
}

const MODELS: ModelOption[] = [
  { id: "default", name: "Opus 5.5" },
  { id: "opus", name: "Opus 5.5" },
  { id: "sonnet", name: "Sonnet 5.5" },
];
const transcript = [entry("user", [{ type: "text", text: "脆弱性を調べて" }]), entry("assistant", [{ type: "text", text: "調べました。" }])];

/** The session's model where it shows: the home screen's card, the reply card and the chat box's picker. */
async function openCvpSession(page: Page, hub: Parameters<typeof openSession>[1], cvp: SessionCvp) {
  const daemon = await openSession(page, hub, {
    session: { model: "Opus 5.5", cvp, lastActivityAt: Date.now() },
    transcript,
    // The turns listed, so that the reply is in its card (session-pages.spec.ts).
    daemon: { turns: true, capabilities: { features: ["model", "effort", "files"], models: MODELS, modelsAt: Date.now() } },
  });
  await expect(chatBox(page)).toBeVisible();
  await expect(replyText(page, "調べました。")).toBeVisible();
  return daemon;
}
const badge = (page: Page) => page.getByRole("main").getByRole("article", { name: "AI の返答" }).locator("header");
const picker = (page: Page) => page.getByRole("button", { name: /^モデル：/ });
const homeCard = (page: Page) => page.getByRole("main").getByRole("button", { name: /e2e-session/ }).first();

test.describe("モデル名", () => {
  // The TypeScript Gasho server (gasho-hub 0.x) does not relay the turns: the reply would not be in its card.
  test.skip(!runsGo("hub"), "やりとりの一覧を中継する Go の gasho-hub（GASHO_E2E_HUB_BIN）が要る");

  test("Beta 機能 cvp-model-label が On なら、CVP のセッションのモデル名が、ホームのカード・返答カード・入力欄で「Opus 5.5 CVP」になり、段階はマウスを載せると出る", async ({ page, hub, context }) => {
    const told = await cvpModelLabel(context, true);
    const daemon = await openCvpSession(page, hub, { enabled: true, tier: "defense", source: "refusal" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");

    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "CVP（Defense Access）");
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5 CVP（選び直す）");
    await expect(picker(page)).toHaveAttribute("title", "CVP（Defense Access）");

    // A refusal that says CVP is not on: the model alone.
    daemon.updateSession(SESSION_ID, { cvp: { enabled: false, source: "refusal" } });
    await expect(badge(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5（選び直す）");

    // The account's setting.
    daemon.updateSession(SESSION_ID, { cvp: { enabled: true, source: "account" } });
    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "アカウントの設定で CVP が有効");
    await page.goto("/");
    await expect(homeCard(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "アカウントの設定で CVP が有効");
  });

  test("Beta 機能 cvp-model-label が Off なら、CVP のセッションでもモデル名だけが出る", async ({ page, hub, context }) => {
    await cvpModelLabel(context, false);
    await openCvpSession(page, hub, { enabled: true, source: "account" });
    await expect(badge(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5（選び直す）");
    await expect(page.getByRole("main")).not.toContainText("CVP");
    await page.goto("/");
    await expect(homeCard(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(homeCard(page)).not.toContainText("CVP");
  });

});

const agents = { claude: { status: "available" as const, canLaunch: true } };
const claudeHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true };
const claudeWork: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const accounts = (cvp: boolean): MachineAccounts => ({ claude: { accounts: [claudeHome, { ...claudeWork, cvp }] } });

/** Opens the accounts: the sidebar's button's popover on a computer, #/accounts from the drawer on a phone. */
async function openAccounts(page: Page) {
  await page.goto("/");
  if (onPhone(page)) {
    await page.getByRole("button", { name: "サイドバーを開く" }).click();
    await page.getByRole("dialog", { name: "サイドバー" }).getByRole("button", { name: /^アカウント/ }).click();
    return page.getByRole("main");
  }
  await page.getByRole("button", { name: /^アカウント/ }).click();
  return page.getByRole("dialog", { name: "アカウント" });
}
const cvpItem = (page: Page) => page.getByRole("menuitemcheckbox", { name: /CVP が有効/ });

test("アカウントの「…」の「CVP が有効」で account.cvp.set を送り、行に CVP と出て、もう一度押すと消える", async ({ page, hub, context }) => {
  const told = await cvpModelLabel(context, true);
  const d = await hub.fakeDaemon({ name: "linux", capabilities: { agents, accounts: accounts(false), canManageAccounts: true, canSetAccountCvp: true } });
  d.handle("account.cvp.set", (msg) => {
    d.setCapabilities({ accounts: accounts(msg.enabled) });
    return commandResult(msg);
  });
  const where = await openAccounts(page);
  const row = where.getByRole("listitem", { name: "Claude Code work@example.com" });
  await expect(row).toBeVisible();
  test.skip(!told.canSetAccountCvp, "canSetAccountCvp と account.cvp.set を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");

  await where.getByRole("button", { name: "Claude Code work@example.com の操作" }).click();
  await expect(cvpItem(page)).toHaveAttribute("aria-checked", "false");
  await cvpItem(page).click();
  expect(await d.waitFor("account.cvp.set")).toMatchObject({ agent: "claude", account: "a1", enabled: true });
  await expect(where.getByRole("status")).toContainText("work@example.com の CVP を有効にしました");
  await expect(row).toContainText("Claude Code · Pro · CVP");

  await where.getByRole("button", { name: "Claude Code work@example.com の操作" }).click();
  await expect(cvpItem(page)).toHaveAttribute("aria-checked", "true");
  await cvpItem(page).click();
  expect(await d.waitFor("account.cvp.set", (m) => m.enabled === false)).toMatchObject({ account: "a1" });
  await expect(row).not.toContainText("CVP");
});
