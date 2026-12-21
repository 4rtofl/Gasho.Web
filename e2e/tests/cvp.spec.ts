// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「CVP」 after the model's name of a session that the Cyber Verification Program is on for (4rtofl/Gasho.Epic#1069), of
// Opus, Sonnet or Mythos only (not Fable): the home screen's card, the reply card and the chat box's model picker; and
// the switch 「CVP が有効」 in the 「…」 of an account of Claude Code (unified-accounts), sent as account.cvp.set.
// SessionInfo.cvp, AgentAccount.cvp and canSetAccountCvp go through a gasho-hub that has them (4rtofl/Gasho.Hub#315):
// the tests tell from what the page is told, and are skipped without it.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, MachineAccounts, ModelOption, SessionCvp } from "@gasho/protocol";
import { commandResult, runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { entry, openSession, replyText, SESSION_ID } from "./session-helpers.ts";

/** What the page was told, as gasho-hub sent it: the session's cvp and a working server's canSetAccountCvp. */
interface Told {
  sessionCvp: boolean;
  canSetAccountCvp: boolean;
}

/** Watches what gasho-hub tells every page of the context, and lets it through unchanged. */
async function watch(context: BrowserContext): Promise<Told> {
  const told: Told = { sessionCvp: false, canSetAccountCvp: false };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      ws.send(text);
      if (typeof text !== "string") return;
      type Machine = { sessions?: { cvp?: unknown }[]; canSetAccountCvp?: boolean };
      // The snapshot's machines, a machine that changed, and the sessions of one that changed (machine.sessions).
      const m = JSON.parse(text) as Machine & { type: string; machines?: Machine[]; machine?: Machine | string };
      const machines = [...(m.machines ?? []), ...(typeof m.machine === "object" ? [m.machine] : []), ...(m.type === "machine.sessions" ? [m] : [])];
      for (const x of machines) {
        if (x.sessions?.some((s) => s.cvp !== undefined)) told.sessionCvp = true;
        if (x.canSetAccountCvp === true) told.canSetAccountCvp = true;
      }
    });
  });
  return told;
}

const MODELS: ModelOption[] = [
  { id: "default", name: "Opus 5.5" },
  { id: "opus", name: "Opus 5.5" },
  { id: "fable", name: "Fable 5.2" },
  { id: "sonnet", name: "Sonnet 5.5" },
];
const transcript = [entry("user", [{ type: "text", text: "脆弱性を調べて" }]), entry("assistant", [{ type: "text", text: "調べました。" }])];

/** The session's model where it shows: the home screen's card, the reply card and the chat box's picker. */
async function openCvpSession(page: Page, hub: Parameters<typeof openSession>[1], cvp: SessionCvp) {
  const daemon = await openSession(page, hub, {
    session: { model: "Opus 5.5", cvp, lastActivityAt: Date.now() },
    transcript,
    // The turns listed, so that the reply is in its card (session-pages.spec.ts).
    daemon: {
      turns: true,
      capabilities: { features: ["model", "effort", "files"], models: MODELS, modelsAt: Date.now() },
    },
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

  test("アカウントの設定で CVP が有効なセッションのモデル名が、ホームのカード・返答カード・入力欄で「Opus 5.5 CVP」になる", async ({ page, hub, context }) => {
    const told = await watch(context);
    const daemon = await openCvpSession(page, hub, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");

    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "アカウントの設定で CVP が有効");
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5 CVP（選び直す）");
    await expect(picker(page)).toHaveAttribute("title", "アカウントの設定で CVP が有効");

    // CVP no longer on for the session: the model alone.
    daemon.updateSession(SESSION_ID, { cvp: undefined });
    await expect(badge(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5（選び直す）");

    daemon.updateSession(SESSION_ID, { cvp: { enabled: true, source: "account" } });
    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toBeVisible();
    await page.goto("/");
    await expect(homeCard(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "アカウントの設定で CVP が有効");
  });

  test("CVP はモデルごと：アカウントの設定で有効でも、Fable のセッションでは「CVP」を出さず、途中で Opus から Fable に変えると消える", async ({ page, hub, context }) => {
    const told = await watch(context);
    const daemon = await openCvpSession(page, hub, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toBeVisible();

    daemon.updateSession(SESSION_ID, { model: "Fable 5.2" });
    await expect(badge(page).getByText("Fable 5.2", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Fable 5.2（選び直す）");
    await expect(page.getByRole("main")).not.toContainText("CVP");
    await page.goto("/");
    await expect(homeCard(page).getByText("Fable 5.2", { exact: true })).toBeVisible();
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
  const told = await watch(context);
  await page.goto("/");
  const d = await hub.fakeDaemon({
    name: "linux",
    capabilities: { agents, accounts: accounts(false), canManageAccounts: true, canSetAccountCvp: true },
  });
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
