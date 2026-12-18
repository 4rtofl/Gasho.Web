// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The bubble 「✋質問」 under a session's tab when the session comes to wait for an answer (the Beta feature
// tab-question-bubble, 4rtofl/Gasho.Epic#958): it comes down from the tab once the tab is in view, for 5 seconds, and
// follows the tab as the row scrolls. A tab scrolled out of the row, or on another worktree's tabs, shows it once seen.
// Not for a session already waiting as the page opened, nor while the Beta feature is Off.
//
// gasho-hub enables the feature only for the versions of gasho-web and gasho-daemon that have it, and those the tests
// run say others: as prompt-tools.spec.ts does, the test tells the page, in place of what gasho-hub tells of the Beta
// features, whether it is enabled. The last test makes the sessions wait as the staging does, with gasho-daemon's mocks
// of the agents (/mock:question, /mock:ask; docs/mock-agents.md of 4rtofl/Gasho.Daemon).
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { BetaFeature, BetaInfo, SessionInfo } from "@gasho/protocol";
import { type FakeDaemon, fakeSession, type GashoHub, runsGo, runsRust } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const BUBBLE_MS = 5000;

const feature = (enabled: boolean): BetaFeature => ({
  id: "tab-question-bubble",
  name: "回答待ちのタブの吹き出し",
  description: "",
  epic: "4rtofl/Gasho.Epic#958",
  status: "trial",
  default: true,
  requires: {},
  on: enabled,
  chosen: !enabled,
  enabled,
  missing: [],
});

/** Tells every page of the context, in place of what gasho-hub tells of the Beta features, whether the feature is enabled. Set before the page opens. */
async function questionBubbles(context: BrowserContext, enabled: boolean): Promise<void> {
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; beta?: BetaInfo };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      const features = (m.beta?.features ?? []).filter((f) => f.id !== "tab-question-bubble");
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", concluded: [], ...m.beta, features: [...features, feature(enabled)] } }));
    });
  });
}

const WORKTREE = { path: "/work/gasho", repo: "/work/gasho", branch: "main" };
const OTHER = { path: "/work/other", repo: "/work/gasho", branch: "other" };
const id = (n: number) => `7a1b2c3d-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NAMES = ["一つ目", "二つ目", "三つ目", "四つ目", "五つ目", "六つ目", "七つ目", "八つ目", "九つ目", "十個目", "十一個目", "十二個目", "十三個目", "十四個目", "十五個目", "十六個目"];

/** The session `n` (from 1) of the worktree, started after those before it: its tab comes after theirs. */
function tabSession(n: number, o: Partial<SessionInfo> = {}): SessionInfo {
  const at = Date.now() - (100 - n) * 60_000;
  return fakeSession({ sessionId: id(n), cwd: WORKTREE.path, name: NAMES[n - 1], worktree: WORKTREE, startedAt: at, lastActivityAt: at, ...o });
}

/** `count` sessions of the worktree, with the first one open. */
async function openTabs(page: Page, hub: GashoHub, count: number, o: { sessions?: SessionInfo[] } = {}): Promise<FakeDaemon> {
  const sessions = o.sessions ?? Array.from({ length: count }, (_, i) => tabSession(i + 1));
  const daemon = await hub.fakeDaemon({ name: "mac", sessions });
  await page.goto(`/#/s/${daemon.machineId}/${sessions[0]!.sessionId}`);
  await expect(tabsOf(page)).toBeVisible();
  return daemon;
}

const tabsOf = (page: Page) => page.getByRole("navigation", { name: "この worktree のセッション" });
/** The button of a session's tab, by the session's name (its title; the button's name may start with its agent's). */
const tabButton = (page: Page, name: string) => tabsOf(page).locator(`button[title="${name}"]`);
/** A session's tab (the element around its button and its ×). */
const tab = (page: Page, name: string) => tabButton(page, name).locator("..");
const bubble = (page: Page) => page.locator("[data-question-bubble]");
const told = (page: Page, name: string) => page.getByText(`「${name}」が質問しています`, { exact: true });

/** How far the bubble's arrow is, across, from the tab's middle; and how far its top is below the tab's bottom. */
async function offset(page: Page, name: string): Promise<{ x: number; y: number }> {
  const t = await tab(page, name).boundingBox();
  const a = await bubble(page).locator(".rotate-45").boundingBox();
  const b = await bubble(page).boundingBox();
  if (!t || !a || !b) throw new Error("the tab or the bubble is not shown");
  return { x: a.x + a.width / 2 - (t.x + t.width / 2), y: b.y - (t.y + t.height) };
}

/** Expects the bubble to come down from the tab `name`, then go after about 5 seconds. */
async function expectBubble(page: Page, name: string): Promise<void> {
  await expect(bubble(page)).toBeVisible();
  const shown = Date.now();
  await expect(bubble(page)).toHaveText("✋質問");
  await expect(told(page, name)).toBeAttached();
  await expect.poll(async () => Math.abs((await offset(page, name)).x)).toBeLessThan(1);
  expect((await offset(page, name)).y).toBeGreaterThan(0);
  await expect(bubble(page)).toHaveCount(0, { timeout: BUBBLE_MS + 5000 });
  expect(Date.now() - shown).toBeGreaterThan(BUBBLE_MS - 1500);
}

/** Expects no bubble for a while (the page has had the time to show one). */
async function expectNoBubble(page: Page): Promise<void> {
  await page.waitForTimeout(1500);
  await expect(bubble(page)).toHaveCount(0);
}

test("見えているタブのセッションが回答待ちになると、タブから下へ「✋質問」が出て、5 秒ほどで消える。同じ回答待ちのあいだは 2 度出ない", async ({ page, hub, context }) => {
  await questionBubbles(context, true);
  const daemon = await openTabs(page, hub, 3);
  await expectNoBubble(page);
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "input needed" });
  await expectBubble(page, "二つ目");
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "permission prompt" });
  await expectNoBubble(page);
  // The open session's tab shows it too, each time it comes to wait.
  daemon.updateSession(id(1), { status: "waiting", waitingFor: "permission prompt" });
  await expectBubble(page, "一つ目");
});

test("ページを開いたときに既に回答待ちだったセッションには出ず、いったん回答待ちでなくなってからまた回答待ちになると出る", async ({ page, hub, context }) => {
  await questionBubbles(context, true);
  const daemon = await openTabs(page, hub, 3, { sessions: [tabSession(1), tabSession(2, { status: "waiting", waitingFor: "input needed" }), tabSession(3)] });
  await expectNoBubble(page);
  daemon.updateSession(id(2), { status: "busy", waitingFor: undefined });
  await expectNoBubble(page);
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "input needed" });
  await expectBubble(page, "二つ目");
});

test("行の外に隠れたタブのセッションが回答待ちになると、スクロールしてタブが見えたときに出る", async ({ page, hub, context }) => {
  await questionBubbles(context, true);
  const daemon = await openTabs(page, hub, NAMES.length);
  const last = NAMES.at(-1)!;
  await expect(tab(page, last)).not.toBeInViewport();
  daemon.updateSession(id(NAMES.length), { status: "waiting", waitingFor: "input needed" });
  await expectNoBubble(page);
  await tabsOf(page).evaluate((row) => row.scrollTo({ left: row.scrollWidth }));
  await expectBubble(page, last);
});

test("別の worktree のセッションが回答待ちになると、その worktree を開いてタブが見えたときに出る", async ({ page, hub, context }) => {
  await questionBubbles(context, true);
  const away = fakeSession({ sessionId: id(9), cwd: OTHER.path, name: "別の作業", worktree: OTHER });
  const daemon = await openTabs(page, hub, 2, { sessions: [tabSession(1), tabSession(2), away] });
  daemon.updateSession(id(9), { status: "waiting", waitingFor: "input needed" });
  await expectNoBubble(page);
  await page.evaluate((to) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = to;
  }, `#/s/${daemon.machineId}/${id(9)}`);
  await expectBubble(page, "別の作業");
});

/** What the function scrolling the row uses of the page (e2e/ is type-checked without the DOM's types). */
type Box = { left: number; width: number };
type PageNode = { scrollLeft: number; ownerDocument: { querySelector(q: string): { getBoundingClientRect(): Box; parentElement: { getBoundingClientRect(): Box } } | null; defaultView: { requestAnimationFrame(f: () => void): void } } };

/**
 * Scrolls the row by `by` pixels while the bubble shows under the tab `name`, and returns how far the arrow is from the
 * tab's middle at the frame after (read in the page, so that no frames go by meanwhile).
 */
async function scrollRow(page: Page, name: string, by: number): Promise<number> {
  return tabsOf(page).evaluate(
    (el, { by, name }) => {
      const row = el as unknown as PageNode;
      const doc = row.ownerDocument;
      row.scrollLeft += by;
      return new Promise<number>((done) =>
        doc.defaultView.requestAnimationFrame(() => {
          const t = doc.querySelector(`button[title="${name}"]`)?.parentElement.getBoundingClientRect();
          const a = doc.querySelector("[data-question-bubble] .rotate-45")?.getBoundingClientRect();
          done(t && a ? a.left + a.width / 2 - (t.left + t.width / 2) : Number.NaN);
        }),
      );
    },
    { by, name },
  );
}

test("吹き出しを出しているあいだに行をスクロールすると、吹き出しはなめらかにタブへ追いつく", async ({ page, hub, context }) => {
  await questionBubbles(context, true);
  const daemon = await openTabs(page, hub, NAMES.length);
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "input needed" });
  await expect(bubble(page)).toBeVisible();
  await expect.poll(async () => Math.abs((await offset(page, "二つ目")).x)).toBeLessThan(1);
  // Behind the tab, just after: the bubble catches up over some frames.
  expect(Math.abs(await scrollRow(page, "二つ目", 40))).toBeGreaterThan(5);
  await expect.poll(async () => Math.abs((await offset(page, "二つ目")).x)).toBeLessThan(1);
});

test("動きを減らす設定では、行をスクロールすると吹き出しはすぐタブに合う", async ({ page, hub, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await questionBubbles(context, true);
  const daemon = await openTabs(page, hub, NAMES.length);
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "input needed" });
  await expect(bubble(page)).toBeVisible();
  await expect.poll(async () => Math.abs((await offset(page, "二つ目")).x)).toBeLessThan(1);
  expect(Math.abs(await scrollRow(page, "二つ目", 40))).toBeLessThan(1);
});

test("Beta 機能 tab-question-bubble が Off なら、回答待ちになっても吹き出しは出ない", async ({ page, hub, context }) => {
  await questionBubbles(context, false);
  const daemon = await openTabs(page, hub, 3);
  daemon.updateSession(id(2), { status: "waiting", waitingFor: "input needed" });
  await expectNoBubble(page);
  await expect(told(page, "二つ目")).toHaveCount(0);
});

/** The session's chat box: chatBox's 「Agent への指示を入力…」, or 「続けて指示する」 while the screen shows its turns. */
const sessionChatBox = (page: Page) => chatBox(page).or(page.locator('[aria-placeholder="続けて指示する"]'));

/** Sends `text` from the open session's chat box. */
async function send(page: Page, text: string): Promise<void> {
  await sessionChatBox(page).fill(text);
  await page.getByRole("main").getByRole("button", { name: "送信" }).click();
}

test("モック: /mock:question と /mock:ask で回答待ちになったセッションのタブから、吹き出しが出て消える", async ({ page, hub, context }) => {
  test.skip(!runsGo("hub") || !runsRust("daemon"), "エージェントのモックを動かす Go の gasho-hub と Rust の gasho-daemon（GASHO_E2E_HUB_BIN・GASHO_E2E_DAEMON_BIN）が要る");
  test.slow();
  await questionBubbles(context, true);
  const folder = `${hub.home}/work/mock`;
  const daemon = await hub.startDaemon({
    name: "mac",
    folders: ["work/mock"],
    env: { GASHO_MOCK_AGENTS: "1", GASHO_MOCK_AGENTS_FOLDER: folder, GASHO_MOCK_AGENTS_DELAY_MS: "10" },
  });
  const launch = async (name: string): Promise<string> => (JSON.parse(await daemon.session("launch", "--cwd", folder, "--name", name, "--trust")) as { sessionId: string }).sessionId;
  const question = await launch("質問を出す");
  await launch("許可を求める");

  await page.goto(`/#/s/${daemon.machineId}/${question}`);
  await expect(tab(page, "許可を求める")).toBeVisible({ timeout: 30_000 });
  await send(page, "/mock:question");
  await expectBubble(page, "質問を出す");

  await tabButton(page, "許可を求める").click();
  await send(page, "/mock:ask");
  await expectBubble(page, "許可を求める");
});
