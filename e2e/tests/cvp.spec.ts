// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「CVP」 after the model's name of a session that the Cyber Verification Program is on for (4rtofl/Gasho.Epic#1069), of
// Opus, Sonnet or Mythos only (not Fable): the home screen's card, the reply card and the chat box's model picker; and
// in the row of an account of Claude Code that it is on for (unified-accounts), whose 「…」 has no switch for it
// (4rtofl/Gasho.Epic#1442). SessionInfo.cvp and AgentAccount.cvp go through a gasho-hub that has them
// (4rtofl/Gasho.Hub#315): the tests tell from what the page is told, and are skipped without it.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, MachineAccounts, ModelOption, SessionCvp } from "@gasho/protocol";
import { runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { entry, openSession, replyText, SESSION_ID } from "./session-helpers.ts";

/** What the page was told, as gasho-hub sent it: a session's cvp and an account's. */
interface Told {
  sessionCvp: boolean;
  accountCvp: boolean;
}

/** Watches what gasho-hub tells every page of the context, and lets it through unchanged. */
async function watch(context: BrowserContext): Promise<Told> {
  const told: Told = { sessionCvp: false, accountCvp: false };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      ws.send(text);
      if (typeof text !== "string") return;
      type Machine = { sessions?: { cvp?: unknown }[]; accounts?: MachineAccounts };
      // The snapshot's machines, a machine that changed, and the sessions of one that changed (machine.sessions).
      const m = JSON.parse(text) as Machine & { type: string; machines?: Machine[]; machine?: Machine | string };
      const machines = [...(m.machines ?? []), ...(typeof m.machine === "object" ? [m.machine] : []), ...(m.type === "machine.sessions" ? [m] : [])];
      for (const x of machines) {
        if (x.sessions?.some((s) => s.cvp !== undefined)) told.sessionCvp = true;
        if (x.accounts?.claude?.accounts.some((a) => a.cvp !== undefined)) told.accountCvp = true;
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

  test("CVP が有効なアカウントのセッションのモデル名が、ホームのカード・返答カード・入力欄で「Opus 5.5 CVP」になる", async ({ page, hub, context }) => {
    const told = await watch(context);
    const daemon = await openCvpSession(page, hub, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");

    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "CVP が有効");
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5 CVP（選び直す）");
    await expect(picker(page)).toHaveAttribute("title", "CVP が有効");

    // CVP no longer on for the session: the model alone.
    daemon.updateSession(SESSION_ID, { cvp: undefined });
    await expect(badge(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5（選び直す）");

    daemon.updateSession(SESSION_ID, { cvp: { enabled: true, source: "account" } });
    await expect(badge(page).getByText("Opus 5.5 CVP", { exact: true })).toBeVisible();
    await page.goto("/");
    await expect(homeCard(page).getByText("Opus 5.5 CVP", { exact: true })).toHaveAttribute("title", "CVP が有効");
  });

  test("CVP はモデルごと：アカウントで有効でも、Fable のセッションでは「CVP」を出さず、途中で Opus から Fable に変えると消える", async ({ page, hub, context }) => {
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

test("CVP が有効なアカウントの行に CVP と出て、「…」に「CVP が有効」は無い", async ({ page, hub, context }) => {
  const told = await watch(context);
  await page.goto("/");
  // canSetAccountCvp: what a gasho-daemon from before 4rtofl/Gasho.Epic#1442 says, whose CVP a person switched.
  const older = { canSetAccountCvp: true };
  const d = await hub.fakeDaemon({
    name: "linux",
    capabilities: { agents, accounts: accounts(true), canManageAccounts: true, ...older },
  });
  const where = await openAccounts(page);
  const row = where.getByRole("listitem", { name: "Claude Code work@example.com" });
  await expect(row).toBeVisible();
  test.skip(!told.accountCvp, "AgentAccount.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
  await expect(row).toContainText("Claude Code · Pro · CVP");

  await where.getByRole("button", { name: "Claude Code work@example.com の操作" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Claude Code の既定にする", "ログアウト…"]);
  await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(0);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // gasho-daemon tells it is no longer on: the row follows.
  d.setCapabilities({ accounts: accounts(false) });
  await expect(row).not.toContainText("CVP");
});
