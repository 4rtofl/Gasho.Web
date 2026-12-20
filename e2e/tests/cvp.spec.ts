// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「CVP」 after the model's name of a session that the Cyber Verification Program is on for (the Beta feature
// cvp-model-label, 4rtofl/Gasho.Epic#1069), of Opus, Sonnet or Mythos only (not Fable): the home screen's card, the
// reply card and the chat box's model picker; and
// the switch 「CVP が有効」 in the 「…」 of an account of Claude Code (unified-accounts), sent as account.cvp.set. With
// fake gasho-daemons, of the version the feature needs, that say the Beta features they know (betaFeatures) as
// gasho-daemon does: whether the feature is enabled is gasho-hub's own judgment, which the page is told as it is. A
// working server that does not say cvp-model-label leaves it undeclared, and the names without 「CVP」. SessionInfo.cvp,
// AgentAccount.cvp, canSetAccountCvp and the feature go through a gasho-hub that has them (4rtofl/Gasho.Hub#315): the
// tests tell from what the page is told, and are skipped without it.
import type { BrowserContext, Page } from "@playwright/test";
import type { AgentAccount, BetaFeature, MachineAccounts, ModelOption, SessionCvp } from "@gasho/protocol";
import { commandResult, type FakeDaemonOptions, runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { entry, openSession, replyText, SESSION_ID } from "./session-helpers.ts";

const CVP_MODEL_LABEL = "cvp-model-label";
/** The Beta feature whose list of accounts has the rows' 「…」. */
const UNIFIED_ACCOUNTS = "unified-accounts";

/** What the page was told, as gasho-hub sent it: the session's cvp, a working server's canSetAccountCvp, the features. */
interface Told {
  sessionCvp: boolean;
  canSetAccountCvp: boolean;
  /** The Beta features, as gasho-hub last told them. */
  features?: BetaFeature[];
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
      const m = JSON.parse(text) as Machine & { type: string; machines?: Machine[]; machine?: Machine | string; beta?: { features: BetaFeature[] } };
      const machines = [...(m.machines ?? []), ...(typeof m.machine === "object" ? [m.machine] : []), ...(m.type === "machine.sessions" ? [m] : [])];
      for (const x of machines) {
        if (x.sessions?.some((s) => s.cvp !== undefined)) told.sessionCvp = true;
        if (x.canSetAccountCvp === true) told.canSetAccountCvp = true;
      }
      if ((m.type === "snapshot" || m.type === "beta") && m.beta) told.features = m.beta.features;
    });
  });
  return told;
}

const feature = (told: Told, id: string) => told.features?.find((f) => f.id === id);

/** The latest of the versions the features need of `part` (gasho-hub's list: requires). */
function needed(told: Told, part: "web" | "daemon"): string | undefined {
  const versions = [CVP_MODEL_LABEL, UNIFIED_ACCOUNTS].map((id) => feature(told, id)?.requires[part]).filter((v): v is string => !!v);
  return versions.sort((x, y) => x.localeCompare(y, undefined, { numeric: true })).at(-1);
}

/**
 * The parts as a person has them for cvp-model-label, gasho-hub's judgment left as it is. The page: served by a
 * gasho-web of the version the feature needs (requires.web), as /web/config.json says it. The gasho-web the tests build
 * from go/ says the version of its source at any commit (1.27.4, 4rtofl/Gasho.Epic#232), older than any such need, so
 * gasho-hub would judge the web too old; and building it under another version (in the harness) would change what
 * every other test runs with (web-update.spec.ts and the like). So only this file's pages are told so, and only the
 * version: gasho-hub judges as it does for a person. And what a fake gasho-daemon says of
 * itself: the version the feature needs (requires.daemon), and the Beta features it knows, with cvp-model-label when
 * `declares` (and unified-accounts). Skips the test with a gasho-hub that does not have the feature in its list.
 */
async function cvpParts(page: Page, told: Told, declares: boolean): Promise<Pick<FakeDaemonOptions, "version" | "capabilities">> {
  await page.goto("/");
  await expect.poll(() => told.features !== undefined, { message: "gasho-hub が Beta 機能を伝えない" }).toBe(true);
  test.skip(!feature(told, CVP_MODEL_LABEL), "Beta 機能 cvp-model-label を一覧に持つ gasho-hub（4rtofl/Gasho.Hub#315）が要る");
  const web = needed(told, "web");
  if (web) {
    await page.context().route("**/web/config.json", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), version: web } });
    });
    await page.reload();
    await expect.poll(() => feature(told, CVP_MODEL_LABEL)?.missing.some((m) => m.part === "web"), { message: `gasho-web ${web} と見られない` }).toBe(false);
  }
  const version = needed(told, "daemon");
  return { ...(version ? { version } : {}), capabilities: { betaFeatures: declares ? [CVP_MODEL_LABEL, UNIFIED_ACCOUNTS] : [UNIFIED_ACCOUNTS] } };
}

/** Waits until gasho-hub tells the page cvp-model-label as enabled (`enabled`) or not, and gives what it said. */
async function cvpFeature(told: Told, enabled: boolean): Promise<BetaFeature> {
  await expect.poll(() => feature(told, CVP_MODEL_LABEL)?.enabled, { message: `cvp-model-label の enabled が ${enabled} にならない` }).toBe(enabled);
  return feature(told, CVP_MODEL_LABEL)!;
}

const MODELS: ModelOption[] = [
  { id: "default", name: "Opus 5.5" },
  { id: "opus", name: "Opus 5.5" },
  { id: "fable", name: "Fable 5.2" },
  { id: "sonnet", name: "Sonnet 5.5" },
];
const transcript = [entry("user", [{ type: "text", text: "脆弱性を調べて" }]), entry("assistant", [{ type: "text", text: "調べました。" }])];

/** The session's model where it shows: the home screen's card, the reply card and the chat box's picker. */
async function openCvpSession(page: Page, hub: Parameters<typeof openSession>[1], told: Told, declares: boolean, cvp: SessionCvp) {
  const said = await cvpParts(page, told, declares);
  const daemon = await openSession(page, hub, {
    session: { model: "Opus 5.5", cvp, lastActivityAt: Date.now() },
    transcript,
    // The turns listed, so that the reply is in its card (session-pages.spec.ts).
    daemon: {
      turns: true,
      ...said,
      capabilities: { ...said.capabilities, features: ["model", "effort", "files"], models: MODELS, modelsAt: Date.now() },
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

  test("作業サーバーが cvp-model-label を申告すると、アカウントの設定で CVP が有効なセッションのモデル名が、ホームのカード・返答カード・入力欄で「Opus 5.5 CVP」になる", async ({ page, hub, context }) => {
    const told = await watch(context);
    const daemon = await openCvpSession(page, hub, told, true, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
    await cvpFeature(told, true);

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

  test("作業サーバーが cvp-model-label を申告しなければ、Hub の判定で無効になり、CVP のセッションでもモデル名だけが出る", async ({ page, hub, context }) => {
    const told = await watch(context);
    await openCvpSession(page, hub, told, false, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
    const said = await cvpFeature(told, false);
    expect(said.missing).toContainEqual(expect.objectContaining({ part: "daemon", reason: "undeclared" }));

    await expect(badge(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(picker(page)).toHaveAccessibleName("モデル：Opus 5.5（選び直す）");
    await expect(page.getByRole("main")).not.toContainText("CVP");
    await page.goto("/");
    await expect(homeCard(page).getByText("Opus 5.5", { exact: true })).toBeVisible();
    await expect(homeCard(page)).not.toContainText("CVP");
  });

  test("CVP はモデルごと：アカウントの設定で有効でも、Fable のセッションでは「CVP」を出さず、途中で Opus から Fable に変えると消える", async ({ page, hub, context }) => {
    const told = await watch(context);
    const daemon = await openCvpSession(page, hub, told, true, { enabled: true, source: "account" });
    test.skip(!told.sessionCvp, "SessionInfo.cvp を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
    await cvpFeature(told, true);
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
  const said = await cvpParts(page, told, true);
  const d = await hub.fakeDaemon({
    name: "linux",
    ...said,
    capabilities: { ...said.capabilities, agents, accounts: accounts(false), canManageAccounts: true, canSetAccountCvp: true },
  });
  d.handle("account.cvp.set", (msg) => {
    d.setCapabilities({ accounts: accounts(msg.enabled) });
    return commandResult(msg);
  });
  const where = await openAccounts(page);
  const row = where.getByRole("listitem", { name: "Claude Code work@example.com" });
  await expect(row).toBeVisible();
  test.skip(!told.canSetAccountCvp, "canSetAccountCvp と account.cvp.set を中継する gasho-hub（4rtofl/Gasho.Hub#315）が要る");
  await cvpFeature(told, true);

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
