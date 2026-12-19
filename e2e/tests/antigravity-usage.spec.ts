// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The usage limits of Antigravity's accounts (the Beta feature antigravity-usage, 4rtofl/Gasho.Epic#1053): each group of
// models' 5-hour and weekly ones in the accounts' rows, and in the footer of a session of Antigravity those of its
// model's group, with the details they open. With a fake gasho-daemon that answers usage.get as gasho-daemon reads
// `agy usage --json`. As accounts.spec.ts does, the test tells the page, in place of what gasho-hub tells of the Beta
// features, that they are enabled.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, AntigravityUsage, BetaFeature, MachineAccounts } from "@gasho/protocol";
import { type FakeDaemon, goHubFrom } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { openSession } from "./session-helpers.ts";

const HOUR = 3_600_000;
const agyHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const agyWork: AgentAccount = { id: "g1", status: "available", email: "work@example.com", default: false };
const accounts: MachineAccounts = { antigravity: { accounts: [agyHome, agyWork] } };
const models = [
  { id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "high"] },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", efforts: [] },
];
const capabilities = {
  agents: { antigravity: { status: "available" as const, canLaunch: true, models } },
  accounts,
  canManageAccounts: true,
  canManageAntigravityAccounts: true,
  canReadUsage: true,
  canReadAccountUsage: true,
  canReadAntigravityUsage: true,
};

/** What gasho-daemon read of an account with `agy usage --json`: the Gemini models' limits, and the others' unused. */
const read = (five: number, week: number): AntigravityUsage => ({
  at: Date.now(),
  groups: [
    {
      name: "Gemini Models",
      models: ["Gemini 4 Neon", "Gemini 4 Carbon"],
      fiveHour: { percent: five, resetsAt: Date.now() + 2 * HOUR },
      weekly: { percent: week, resetsAt: Date.now() + 43 * HOUR },
    },
    { name: "Claude and GPT models", models: ["Claude Opus 5.5"], fiveHour: { percent: 0 }, weekly: { percent: 0 } },
  ],
});

/** Answers usage.get for Antigravity's accounts: home has used a little, g1 is not logged in to agy (no groups). */
function answersUsage(d: FakeDaemon): void {
  d.handle("usage.get", (msg) => ({
    type: "usage",
    agent: msg.agent,
    ...(msg.account !== undefined ? { account: msg.account } : {}),
    antigravity: msg.account === "g1" ? { at: Date.now(), groups: [] } : read(12, 40),
  }));
}

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#1053",
  status: "trial",
  default: true,
  requires: {},
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
});

/**
 * Tells every page of the context that unified-accounts and antigravity-usage are enabled, and whether gasho-hub passed
 * on canReadAntigravityUsage: one older than 4rtofl/Gasho.Hub#310 leaves it out of what a working server can do.
 */
async function enable(context: BrowserContext): Promise<{ relayed: () => boolean }> {
  let relayed = false;
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      if (text.includes('"canReadAntigravityUsage":true')) relayed = true;
      const m = JSON.parse(text) as { type: string };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature("unified-accounts"), feature("antigravity-usage")], concluded: [] } }));
    });
  });
  return { relayed: () => relayed };
}

async function openAccounts(page: Page) {
  await page.goto("/");
  if (onPhone(page)) {
    await page.getByRole("button", { name: "サイドバーを開く" }).click();
    await page.getByRole("dialog", { name: "サイドバー" }).getByRole("button", { name: /^アカウント/ }).click();
    return page.getByRole("main");
  }
  await page.getByRole("button", { name: /^アカウント/ }).click();
  const popover = page.getByRole("dialog", { name: "アカウント" });
  await expect(popover).toBeVisible();
  return popover;
}

test.describe("Antigravity の使用量", () => {
  test.skip(!goHubFrom("1.24.0"), "アカウントを中継する gasho-hub（1.24.0 から。GASHO_E2E_HUB_BIN）が要る");

  test("アカウントの行に、モデルのグループごとの 5 時間と週の使用率を出す。agy にログインしていないアカウントには出さない", async ({ page, hub, context }) => {
    const { relayed } = await enable(context);
    const d = await hub.fakeDaemon({ name: "linux", capabilities });
    answersUsage(d);
    const where = await openAccounts(page);
    const home = where.getByRole("listitem", { name: "Antigravity me@example.com" });
    await expect(home).toBeVisible();
    test.skip(!relayed(), "Antigravity の使用量を中継する gasho-hub（4rtofl/Gasho.Hub#310 から）が要る");
    await expect(home.getByText("Gemini Models 5時間 12% · 週 40%")).toBeVisible();
    await expect(home.getByText("Claude and GPT models 5時間 0% · 週 0%")).toBeVisible();
    const work = where.getByRole("listitem", { name: "Antigravity work@example.com" });
    await expect(work).toBeVisible();
    await expect(work.getByText(/5時間|読め/)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("accounts.png") });
  });

  test("Antigravity のセッションのフッターに、そのモデルのグループの 5 時間と週の使用率を出し、押すと詳細を出す", async ({ page, hub, context, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
    const { relayed } = await enable(context);
    await openSession(page, hub, {
      session: { agent: "antigravity", model: "gemini-4-neon", context: { used: 52_000, size: 1_000_000, percent: 5, at: Date.now() - 60_000 } },
      daemon: { name: "linux", capabilities },
      setup: answersUsage,
    });
    const footer = page.getByTestId("session-footer");
    await expect(footer).toBeVisible();
    const limits = footer.getByRole("button", { name: /上限/ });
    await expect
      .poll(() => relayed())
      .toBe(true)
      .catch(() => test.skip(true, "Antigravity の使用量を中継する gasho-hub（4rtofl/Gasho.Hub#310 から）が要る"));
    await expect(limits).toHaveAccessibleName(`5時間の上限（Gemini Models） 12%、週の上限（Gemini Models） 40%。${isMobile ? "" : "使用量の"}詳細を開く`);
    await page.screenshot({ path: test.info().outputPath("footer.png") });
    await limits.click();
    const details = page.getByRole("dialog", { name: "使用量" });
    await expect(details.getByRole("meter", { name: "週の上限（Gemini Models）" })).toHaveAttribute("aria-valuenow", "40");
    await expect(details.getByText(/agy usage から読んだ値/)).toBeVisible();
    await expect(details.getByText(/Claude and GPT models/)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("footer-details.png") });
  });
});
