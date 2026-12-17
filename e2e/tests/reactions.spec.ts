// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Reactions (4rtofl/Gasho.Epic#823, Beta feature reactions, 4rtofl/Gasho.Web#268, #277), with the real gasho-hub and
// gasho-daemon, whose mocks of the agents (reactions-helpers.ts) put back their sample Reactions and runs at each start.
// While reactions is On, the sidebar has no 「自動処理」 but the Reactions' AvatarStack, in the order they ran (the latest
// on the left), with the initials of those without an emoji, the paused ones dim, and the rest in the dropdown of "+N"
// in the same order. 「新しい Reaction」 makes a draft and opens its conversation, where /mock:reaction decides it (the
// mock Claude runs `gasho-daemon automation edit`): it is enabled. The conversation starts right under its heading, with
// no band of what was decided (4rtofl/Gasho.Epic#950). The button at the right end of the row of the sidebar's
// 「Reactions」 folds the AvatarStack away, and it stays folded when the page is loaded again. A run is posted in the
// conversation, and one not open has a blue dot until it is opened. The switch, ▷, ✎ and 🗑 work, and a draft's switch
// and ▷ cannot be pressed. While reactions is Off, the sidebar and the screen are as before. On a phone's width (375px),
// the list and the conversation take turns, and the dialog and the dropdown stay on the screen.
import type { Browser, Locator, Page } from "@playwright/test";
import { type GashoHub, runsRust } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import {
  avatar,
  avatarStack,
  conversation,
  MACHINE,
  openScreen,
  pane,
  reactionChatBox,
  reactionList,
  reactionRow,
  reactionsBeta,
  SAMPLES,
  sidebarReactions,
  startMockDaemon,
} from "./reactions-helpers.ts";
import { closeSidebar, onPhone } from "./screen.ts";

test.describe.configure({ mode: "parallel" });

/** 「12/15 14:04」, as the tooltips and the dropdown say when a Reaction last ran. */
const MONTH_DAY_TIME = String.raw`\d{1,2}/\d{2} \d{2}:\d{2}`;

/** What the buttons of the AvatarStack show, in their order: each avatar's emoji or initials, and "+N". */
const stackTexts = (sidebar: Locator) => avatarStack(sidebar).getByRole("button");

/** The heading of the open conversation, with the Reaction's name. */
const heading = (page: Page, name: string) => pane(page).getByRole("heading", { level: 2, name });

/** The band of what was decided that was once under the heading (4rtofl/Gasho.Epic#950): no more. */
const decided = (page: Page) => pane(page).getByLabel("決めたこと");

/** Counts the tooltips added to the page from now on, in globalThis.e2eTooltips. */
const COUNT_TOOLTIPS = `
  globalThis.e2eTooltips = 0;
  new MutationObserver((list) => {
    for (const m of list)
      for (const n of m.addedNodes)
        if (n instanceof Element && (n.matches("[role=tooltip]") || n.querySelector("[role=tooltip]"))) globalThis.e2eTooltips++;
  }).observe(document.body, { childList: true, subtree: true });
`;

/** Presses `target`: a tap on a touch screen (the iPhone of the WebKit project), a click elsewhere. */
async function press(page: Page, target: Locator): Promise<void> {
  if (await page.evaluate("navigator.maxTouchPoints > 0")) await target.tap();
  else await target.click();
}

/** Opens a Reaction's conversation from the list of the Reactions screen. */
async function openFromList(page: Page, name: string): Promise<void> {
  if (!(await reactionList(page).isVisible())) await page.getByRole("button", { name: "Reactions の一覧" }).click();
  await press(page, reactionRow(page, name));
  await expect(heading(page, name)).toBeVisible();
}

/** Whether `box` lies within the page's window. */
async function expectOnScreen(page: Page, box: Locator): Promise<void> {
  const b = (await box.boundingBox())!;
  const v = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(v.width);
  expect(b.y + b.height).toBeLessThanOrEqual(v.height);
}

/** Another browser registered with the same Gasho server, with reactions On too. */
async function otherPage(browser: Browser, hub: GashoHub, page: Page): Promise<Page> {
  const context = await browser.newContext({ baseURL: hub.screenUrl, viewport: page.viewportSize() });
  await context.addCookies([await hub.browserCookie("e2e-other")]);
  const beta = await reactionsBeta(context, true);
  const other = await context.newPage();
  await openScreen(other, beta, "/#/automations");
  return other;
}

test("Reactions が On なら、サイドバーに「自動処理」が無く、見本の Reaction が動いた順に絵文字か頭文字で並び、「+1」のドロップダウンに残りが出る", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, true);
  await startMockDaemon(hub);
  await openScreen(page, beta);

  const sidebar = await sidebarReactions(page);
  await expect(sidebar.getByRole("button", { name: "Reactions", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "自動処理", exact: true })).toHaveCount(0);
  // The latest first: 朝のまとめ ran 30 minutes ago, コメントに返す 5 hours, リリースを見張る 20 hours, 夜の片付け 3 days;
  // weekly report and nightly-e2e never ran. Without an emoji, the initials of the first two words.
  await expect(stackTexts(sidebar)).toHaveText(["☀️", "コ", "🚀", "🌙", "WR", "+1"]);
  await expect(avatar(sidebar, SAMPLES.morning)).toHaveAttribute("aria-description", new RegExp(`^${SAMPLES.morning} · ${MONTH_DAY_TIME}$`));
  await expect(avatar(sidebar, SAMPLES.weekly)).toHaveAttribute("aria-description", SAMPLES.weekly);
  // コメントに返す is paused.
  await expect(avatar(sidebar, SAMPLES.comment).locator("span")).toHaveClass(/opacity-45/);
  await expect(avatar(sidebar, SAMPLES.morning).locator("span")).not.toHaveClass(/opacity-45/);
  // Seen for the first time in this browser: what they posted before is not new.
  await expect(avatarStack(sidebar).getByRole("img", { name: "新しい投稿" })).toHaveCount(0);
  if (!onPhone(page)) {
    await avatar(sidebar, SAMPLES.release).hover();
    await expect(page.getByRole("tooltip")).toHaveText(new RegExp(`^${SAMPLES.release} · ${MONTH_DAY_TIME}$`));
  }

  // The rest, in the order they ran: nightly-e2e never did.
  await press(page, avatarStack(sidebar).getByRole("button", { name: "ほか 1 個の Reaction" }));
  const more = page.getByRole("menu", { name: "動いた順" });
  await expect(more.getByRole("menuitem")).toHaveText([new RegExp(`${SAMPLES.draft}まだ動いていません$`)]);
  await expectOnScreen(page, more);
  await press(page, more.getByRole("menuitem", { name: new RegExp(SAMPLES.draft) }));
  await expect(more).toBeHidden();
  await expect(heading(page, SAMPLES.draft)).toBeVisible();
  if (onPhone(page)) await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();

  // An avatar opens its conversation; the heading 「Reactions」 opens the one opened last (on a phone, the list).
  await press(page, avatar(await sidebarReactions(page), SAMPLES.night));
  await expect(heading(page, SAMPLES.night)).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "ホーム" })).toBeVisible();
  await press(page, (await sidebarReactions(page)).getByRole("button", { name: "Reactions", exact: true }));
  if (onPhone(page)) {
    await expect(reactionRow(page, SAMPLES.night)).toBeVisible();
    await expect(conversation(page)).toBeHidden();
  } else {
    await expect(heading(page, SAMPLES.night)).toBeVisible();
  }
});

test("サイドバーの「Reactions」の行の右端のボタンで AvatarStack を畳み・開け、読み直しても畳んだまま。畳んでも見出しで画面が開く", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, true);
  await startMockDaemon(hub);
  await openScreen(page, beta);

  let sidebar = await sidebarReactions(page);
  await expect(avatarStack(sidebar)).toBeVisible();
  const fold = sidebar.getByRole("button", { name: "Reactions を畳む", exact: true });
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await press(page, fold);
  await expect(avatarStack(sidebar)).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: "Reactions を開く", exact: true })).toHaveAttribute("aria-expanded", "false");

  // Loaded again, it stays folded; the heading opens the Reactions screen all the same.
  await page.reload();
  sidebar = await sidebarReactions(page);
  await expect(sidebar.getByRole("button", { name: "Reactions を開く", exact: true })).toBeVisible();
  await expect(avatarStack(sidebar)).toHaveCount(0);
  await press(page, sidebar.getByRole("button", { name: "Reactions", exact: true }));
  await expect(page).toHaveURL(/#\/automations/);
  await expect(reactionList(page)).toBeVisible();
  // On a phone the drawer closes as the screen opens: it is opened again only once it is shut.
  if (onPhone(page)) await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();

  // Unfolded, the AvatarStack is back, and stays when loaded again.
  sidebar = await sidebarReactions(page);
  await press(page, sidebar.getByRole("button", { name: "Reactions を開く", exact: true }));
  await expect(avatarStack(sidebar)).toBeVisible();
  await page.reload();
  sidebar = await sidebarReactions(page);
  await expect(avatarStack(sidebar)).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Reactions を畳む", exact: true })).toHaveAttribute("aria-expanded", "true");
});

test("「新しい Reaction」で作ると作りかけの会話が開き、/mock:reaction を送ると有効になり、見出しの下に決めたことの帯は出ない", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, true);
  await startMockDaemon(hub);
  await openScreen(page, beta, "/#/automations");

  await press(page, reactionList(page).getByRole("button", { name: "新しい Reaction" }));
  const dialog = page.getByRole("dialog", { name: "新しい Reaction" });
  await expect(dialog).toBeVisible();
  await expectOnScreen(page, dialog);
  const emojis = dialog.getByRole("radiogroup", { name: "アイコンの絵文字" });
  await expect(emojis.getByRole("radio")).toHaveCount(24);
  await expect(emojis.getByRole("radio", { name: "絵文字なし（名前の頭文字）" })).toBeChecked();
  const name = dialog.getByRole("textbox", { name: "名前" });
  await name.fill(SAMPLES.morning);
  await expect(dialog.getByText("この working server に、同じ名前の Reaction があります。")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "作成する" })).toBeDisabled();
  await name.fill("e2e check");
  await expect(dialog.locator("[data-reaction-preview]")).toHaveText("EC");
  await emojis.getByRole("radio", { name: "🔍" }).click();
  await expect(emojis.getByRole("radio", { name: "🔍" })).toBeChecked();
  await expect(dialog.locator("[data-reaction-preview]")).toHaveText("🔍");
  await dialog.getByRole("button", { name: "作成する" }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });

  // A draft: its conversation opens, nothing is decided, and its switch and ▷ cannot be pressed.
  await expect(heading(page, "e2e check")).toBeVisible();
  await expect(pane(page).getByText(`${MACHINE} · Claude`)).toBeVisible();
  await expect(decided(page)).toHaveCount(0);
  await expect(pane(page).getByText("いつ何をするかは、まだ決まっていません。下の会話で決めます。")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "e2e check を有効にする" })).toBeDisabled();
  await expect(pane(page).getByRole("button", { name: "今すぐ動かす" })).toHaveCount(0);
  // Its conversation's session is in no list: not in the sidebar's worktrees (its folder is named for the Reaction's
  // id), even after the page reads again what it remembered.
  const id = /#\/automations\/[^/]+\/([^/?]+)/.exec(page.url())?.[1];
  expect(id).toBeTruthy();
  for (const again of [false, true]) {
    if (again) await page.reload();
    const sidebar = await sidebarReactions(page);
    // Never run: in the dropdown of "+2".
    await expect(stackTexts(sidebar).last()).toHaveText("+2");
    await expect(sidebar.getByRole("button", { name: id!, exact: true })).toHaveCount(0);
    await expect(sidebar.getByText(id!, { exact: true })).toHaveCount(0);
    await closeSidebar(page);
  }

  // The mock Claude of its conversation decides it: weekdays at 09:00, in the sample folder, /cur.
  const input = reactionChatBox(page);
  await expect(input).toBeVisible({ timeout: 60_000 });
  await expect(input).toHaveAttribute("aria-placeholder", "いつ何をするかを書く");
  await input.fill("/mock:reaction");
  await pane(page).getByRole("button", { name: "送信" }).click();
  // The mock Claude's reply. While it writes, the reply's text is a step of its turn too (transcript.tsx activityOf).
  await expect(pane(page).getByText("決めました。今から有効です。").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("switch", { name: "e2e check を有効にする" })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByRole("switch", { name: "e2e check を有効にする" })).toBeChecked();
  await expect(pane(page).getByRole("button", { name: "今すぐ動かす" })).toBeEnabled();
  // What was decided is not shown above the conversation.
  await expect(decided(page)).toHaveCount(0);
  await expect(pane(page).getByText("送る文：/cur")).toHaveCount(0);

  // In the list under 有効; in the sidebar, never run, at the right end: in the dropdown after nightly-e2e.
  if (onPhone(page)) await page.getByRole("button", { name: "Reactions の一覧" }).click();
  await expect(reactionList(page).getByRole("region", { name: "有効" }).getByRole("button", { name: "e2e check" })).toBeVisible();
  await expect(reactionList(page).getByRole("region", { name: "作りかけ" }).getByRole("button", { name: "e2e check" })).toHaveCount(0);
  const sidebar = await sidebarReactions(page);
  await expect(stackTexts(sidebar)).toHaveText(["☀️", "コ", "🚀", "🌙", "WR", "+2"]);
  await press(page, avatarStack(sidebar).getByRole("button", { name: "ほか 2 個の Reaction" }));
  await expect(page.getByRole("menu", { name: "動いた順" }).getByRole("menuitem")).toHaveText([new RegExp(`${SAMPLES.draft}まだ動いていません$`), /e2e checkまだ動いていません$/]);
  await page.keyboard.press("Escape");
  await closeSidebar(page);

  // Run now, it goes to the left end; and weekly report after it: 夜の片付け, which ran 3 days ago, goes into the
  // dropdown, above nightly-e2e, which never ran.
  // (e2e check's post is its conversation's second page, after the instruction that decided it.)
  for (const [n, page_] of [["e2e check", 2], [SAMPLES.weekly, 1]] as const) {
    await openFromList(page, n);
    await pane(page).getByRole("button", { name: "今すぐ動かす" }).click();
    await expect(pane(page).getByText(new RegExp(`^${page_} 件目 · ${n} が動いた · ${MONTH_DAY_TIME}$`))).toBeVisible({ timeout: 30_000 });
  }
  const after = await sidebarReactions(page);
  await expect(stackTexts(after)).toHaveText(["WR", "🔍", "☀️", "コ", "🚀", "+2"]);
  await press(page, avatarStack(after).getByRole("button", { name: "ほか 2 個の Reaction" }));
  await expect(page.getByRole("menu", { name: "動いた順" }).getByRole("menuitem")).toHaveText([
    new RegExp(`${SAMPLES.night}${MONTH_DAY_TIME}$`),
    new RegExp(`${SAMPLES.draft}まだ動いていません$`),
  ]);
});

test("動いた結果が会話に投稿され、開いていない Reaction には青い点が付き、開くと消える。投稿から起動したセッションを開ける", async ({ page, hub, context, browser }) => {
  const beta = await reactionsBeta(context, true);
  await startMockDaemon(hub);
  await openScreen(page, beta, "/#/automations");

  // The posts of the sample runs: 朝のまとめ's three, the latest last, among its conversation's pages.
  await openFromList(page, SAMPLES.morning);
  await expect(pane(page).getByText(new RegExp(`^3 件目 · ${SAMPLES.morning} が動いた · ${MONTH_DAY_TIME}$`))).toBeVisible({ timeout: 60_000 });
  await expect(pane(page).getByText("出来事：今すぐ動かした")).toBeVisible();
  await expect(pane(page).getByText("今すぐ動かしたので、/cur を流しました。").first()).toBeVisible();

  // Another browser runs weekly report while this one shows 夜の片付け.
  await openFromList(page, SAMPLES.night);
  const other = await otherPage(browser, hub, page);
  await openFromList(other, SAMPLES.weekly);
  await pane(other).getByRole("button", { name: "今すぐ動かす" }).click();
  await expect(pane(other).getByText(new RegExp(`^1 件目 · ${SAMPLES.weekly} が動いた`))).toBeVisible({ timeout: 30_000 });

  // Here, it has a blue dot, in the list and in the sidebar, where it went to the left end.
  const sidebar = await sidebarReactions(page);
  await expect(stackTexts(sidebar).first()).toHaveText("WR");
  await expect(avatar(sidebar, SAMPLES.weekly).locator("xpath=..").getByRole("img", { name: "新しい投稿" })).toBeVisible();
  await closeSidebar(page);
  if (onPhone(page)) await page.getByRole("button", { name: "Reactions の一覧" }).click();
  await expect(reactionRow(page, SAMPLES.weekly).getByRole("img", { name: "新しい投稿" })).toBeVisible();
  await expect(reactionRow(page, SAMPLES.night).getByRole("img", { name: "新しい投稿" })).toHaveCount(0);

  // Opened, the post is there with its session's reply, and the dots go.
  await openFromList(page, SAMPLES.weekly);
  await expect(pane(page).getByText(new RegExp(`^1 件目 · ${SAMPLES.weekly} が動いた`))).toBeVisible();
  await expect(pane(page).getByText("これはモックのエージェントの返事です。AI は呼んでいません。").first()).toBeVisible({ timeout: 60_000 });
  await expect(reactionRow(page, SAMPLES.weekly).getByRole("img", { name: "新しい投稿" })).toHaveCount(0);
  const again = await sidebarReactions(page);
  await expect(avatarStack(again).getByRole("img", { name: "新しい投稿" })).toHaveCount(0);
  await closeSidebar(page);

  // 「セッションを開く」: the session the run started, in the sample folder.
  await pane(page).getByRole("button", { name: "セッションを開く" }).click();
  await expect(page).toHaveURL(/#\/s\//);
  // What weekly report sends.
  await expect(pane(page).getByText("今週マージした PR を一覧にして").first()).toBeVisible({ timeout: 30_000 });
  await other.context().close();
});

test("スイッチで止める・動かすと一覧の組とサイドバーの濃さが変わり、鉛筆で名前と絵文字を変え、ごみ箱で消せる。▷ は worktree の Reaction では押せない", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, true);
  await startMockDaemon(hub);
  await openScreen(page, beta, "/#/automations");

  // The worktree of a pull request's branch: no pull request to run for.
  await openFromList(page, SAMPLES.comment);
  await expect(pane(page).getByRole("button", { name: "今すぐ動かす" })).toBeDisabled();
  // A draft cannot be switched on.
  await openFromList(page, SAMPLES.draft);
  await expect(page.getByRole("switch", { name: `${SAMPLES.draft} を有効にする` })).toBeDisabled();

  await openFromList(page, SAMPLES.night);
  const toggle = page.getByRole("switch", { name: `${SAMPLES.night} を有効にする` });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  let sidebar = await sidebarReactions(page);
  await expect(avatar(sidebar, SAMPLES.night).locator("span")).toHaveClass(/opacity-45/);
  await closeSidebar(page);
  if (onPhone(page)) await page.getByRole("button", { name: "Reactions の一覧" }).click();
  await expect(reactionList(page).getByRole("region", { name: "停止中" }).getByRole("button", { name: SAMPLES.night })).toBeVisible();
  await openFromList(page, SAMPLES.night);
  await toggle.click();
  await expect(toggle).toBeChecked();
  sidebar = await sidebarReactions(page);
  await expect(avatar(sidebar, SAMPLES.night).locator("span")).not.toHaveClass(/opacity-45/);
  await closeSidebar(page);

  // ✎: the same dialog, with its name and emoji; without an emoji, the initials.
  await pane(page).getByRole("button", { name: "名前と絵文字を変える" }).click();
  const dialog = page.getByRole("dialog", { name: "名前と絵文字を変える" });
  await expectOnScreen(page, dialog);
  await expect(dialog.getByRole("textbox", { name: "名前" })).toHaveValue(SAMPLES.night);
  await expect(dialog.getByRole("radio", { name: "🌙" })).toBeChecked();
  await dialog.getByRole("textbox", { name: "名前" }).fill("夜の掃除");
  await dialog.getByRole("radio", { name: "絵文字なし（名前の頭文字）" }).click();
  await dialog.getByRole("button", { name: "変更する" }).click();
  await expect(dialog).toBeHidden();
  await expect(heading(page, "夜の掃除")).toBeVisible();
  sidebar = await sidebarReactions(page);
  await expect(avatar(sidebar, "夜の掃除")).toHaveText("夜");
  await closeSidebar(page);

  // 🗑: asked in the heading, and gone with its conversation.
  await pane(page).getByRole("button", { name: "削除", exact: true }).click();
  const asked = page.getByRole("group", { name: "Reaction の削除" });
  await expect(asked).toContainText("会話も消えます。");
  await expectOnScreen(page, asked);
  await asked.getByRole("button", { name: "削除する" }).click();
  await expect(reactionRow(page, "夜の掃除")).toHaveCount(0);
  sidebar = await sidebarReactions(page);
  await expect(avatar(sidebar, "夜の掃除")).toHaveCount(0);
  await expect(stackTexts(sidebar)).toHaveText(["☀️", "コ", "🚀", "WR", "🧪"]);
});

test("Reactions が Off なら、サイドバーは「自動処理」のままで、自動処理の画面が出る", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, false);
  await startMockDaemon(hub);
  await openScreen(page, beta);

  const sidebar = await sidebarReactions(page);
  await expect(sidebar.getByRole("button", { name: "自動処理", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Reactions", exact: true })).toHaveCount(0);
  await expect(avatarStack(sidebar)).toHaveCount(0);
  await press(page, sidebar.getByRole("button", { name: "自動処理", exact: true }));
  await expect(page.getByRole("heading", { level: 1, name: "自動処理" })).toBeVisible();
  await expect(page.getByText(SAMPLES.morning, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "新しい Reaction" })).toHaveCount(0);
});

test("Reaction が 1 つもないと、サイドバーと Reactions の画面にそう出る。スマホの幅では一覧に出る", async ({ page, hub, context }) => {
  const beta = await reactionsBeta(context, true);
  // Without the mocks: none of the samples.
  test.skip(!runsRust("daemon"), "Reactions を扱う Rust の gasho-daemon（GASHO_E2E_DAEMON_BIN）が要る");
  await hub.startDaemon({ name: MACHINE });
  await openScreen(page, beta, "/#/automations");

  const none = (onPhone(page) ? reactionList(page) : pane(page)).getByText("Reaction はまだありません", { exact: true });
  await expect(none).toBeVisible();
  // A computer says it on the right only.
  if (!onPhone(page)) await expect(reactionList(page).getByText("Reaction はまだありません", { exact: true })).toBeHidden();
  await expect(reactionList(page).getByRole("button", { name: "新しい Reaction" })).toBeVisible();
  const sidebar = await sidebarReactions(page);
  await expect(sidebar.getByText("Reaction はまだありません", { exact: true })).toBeVisible();
});

// iPhone SE's width, with touch: the list and the conversation take turns (as Just Chat's on a phone), the drawer's
// avatars open with one tap (no tooltip: on an iPhone, what a mouseover shows takes the tap as a hover), and the
// dropdown and the dialog stay on the screen.
test.describe("スマホの幅（375px）", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test("一覧と会話を行き来でき、ドロワーの絵文字は 1 回のタップで開き、ツールチップは出ない", async ({ page, hub, context }) => {
    const beta = await reactionsBeta(context, true);
    await startMockDaemon(hub);
    await openScreen(page, beta, "/#/automations");

    // The list only, then the conversation only, and back.
    await expect(reactionList(page)).toBeVisible();
    await expect(conversation(page)).toBeHidden();
    await reactionRow(page, SAMPLES.morning).tap();
    await expect(heading(page, SAMPLES.morning)).toBeVisible();
    await expect(reactionList(page)).toBeHidden();
    await expectOnScreen(page, pane(page).locator("header"));
    await page.getByRole("button", { name: "Reactions の一覧" }).tap();
    await expect(reactionList(page)).toBeVisible();
    await expect(conversation(page)).toBeHidden();
    // The records too.
    await reactionList(page).getByRole("button", { name: "記録" }).tap();
    await expect(pane(page).getByRole("heading", { level: 2, name: "記録" })).toBeVisible();
    await expect(reactionList(page)).toBeHidden();
    await page.getByRole("button", { name: "Reactions の一覧" }).tap();
    await expect(reactionList(page)).toBeVisible();

    // The drawer: one tap on an avatar opens its conversation, and no tooltip is ever shown.
    const sidebar = await sidebarReactions(page);
    await page.evaluate(COUNT_TOOLTIPS);
    await avatar(sidebar, SAMPLES.release).tap();
    await expect(heading(page, SAMPLES.release)).toBeVisible();
    await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();
    expect(await page.evaluate("globalThis.e2eTooltips")).toBe(0);

    // "+1": its dropdown on the screen, and its row opens the conversation.
    const again = await sidebarReactions(page);
    await avatarStack(again).getByRole("button", { name: "ほか 1 個の Reaction" }).tap();
    const more = page.getByRole("menu", { name: "動いた順" });
    await expect(more).toBeVisible();
    await expectOnScreen(page, more);
    await more.getByRole("menuitem", { name: new RegExp(SAMPLES.draft) }).tap();
    await expect(heading(page, SAMPLES.draft)).toBeVisible();
    await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();
    expect(await page.evaluate("globalThis.e2eTooltips")).toBe(0);
  });

  test("Reaction が 1 つもないと、一覧に「Reaction はまだありません」と出る", async ({ page, hub, context }) => {
    const beta = await reactionsBeta(context, true);
    test.skip(!runsRust("daemon"), "Reactions を扱う Rust の gasho-daemon（GASHO_E2E_DAEMON_BIN）が要る");
    await hub.startDaemon({ name: MACHINE });
    await openScreen(page, beta, "/#/automations");

    await expect(reactionList(page).getByText("Reaction はまだありません", { exact: true })).toBeVisible();
    await expect(reactionList(page).getByRole("button", { name: "新しい Reaction" })).toBeVisible();
    await expect(conversation(page)).toBeHidden();
  });

  test("「新しい Reaction」と鉛筆の Modal が画面の中に収まり、作ると会話に移る", async ({ page, hub, context }) => {
    const beta = await reactionsBeta(context, true);
    await startMockDaemon(hub);
    await openScreen(page, beta, "/#/automations");

    await reactionList(page).getByRole("button", { name: "新しい Reaction" }).tap();
    const dialog = page.getByRole("dialog", { name: "新しい Reaction" });
    await expect(dialog).toBeVisible();
    await expectOnScreen(page, dialog);
    await expectOnScreen(page, dialog.getByRole("radio").last());
    await dialog.getByRole("textbox", { name: "名前" }).fill("phone check");
    await dialog.getByRole("radio", { name: "📝" }).tap();
    await dialog.getByRole("button", { name: "作成する" }).tap();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(heading(page, "phone check")).toBeVisible();
    await expect(reactionList(page)).toBeHidden();

    await pane(page).getByRole("button", { name: "名前と絵文字を変える" }).tap();
    const edit = page.getByRole("dialog", { name: "名前と絵文字を変える" });
    await expect(edit).toBeVisible();
    await expectOnScreen(page, edit);
    await edit.getByRole("button", { name: "キャンセル" }).tap();
    await expect(edit).toBeHidden();
  });
});
