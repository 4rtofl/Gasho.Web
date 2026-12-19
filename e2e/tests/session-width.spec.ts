// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The column of the conversation and the chat box under it (4rtofl/Gasho.Epic#1055): the reply's card on the pages, and
// the rows of the conversation as a whole, have the left and right edges of the chat box. 768px in the middle of a wide
// window, 16px from its sides under md (24px from md), and in the middle whether the column has a scrollbar or not.
import type { Locator, Page } from "@playwright/test";
import { runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { entry, openSession } from "./session-helpers.ts";

// The scrollbars as the screen has them: Chromium's headless shell hides them (--hide-scrollbars), and the column's
// would then take no room.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** A reply longer than the screen: the column scrolls, and shows its scrollbar. */
const ANSWER = Array.from({ length: 40 }, (_, i) => `段落 ${i + 1}：返答のカードの左右の端は、入力欄の左右の端とそろいます。`).join("\n\n");
const transcript = [entry("user", [{ type: "text", text: "列の幅を確かめて" }]), entry("assistant", [{ type: "text", text: ANSWER }])];

/** The chat box's card, whose edges are the chat box's. */
const chatCard = (page: Page) => chatBox(page).locator("xpath=ancestor::div[contains(@class,'rounded-[24px]')][1]");

/** The left and right edges of `l`, in px from the left of the window. */
async function edges(l: Locator): Promise<{ left: number; right: number }> {
  const b = (await l.boundingBox())!;
  return { left: b.x, right: b.x + b.width };
}

/** The left and right edges of the screen's main box, the room of the conversation and the chat box. */
const room = (page: Page) => edges(page.getByRole("main"));

/**
 * The left and right edges of the room inside the scrolling box of the conversation as a whole, without its scrollbar:
 * the rows and the chat box are both in that box, the scrollbar at the right of both.
 */
async function scrollRoom(page: Page): Promise<{ left: number; right: number }> {
  const scroller = page.locator(".chat-text").locator("xpath=ancestor::div[contains(@class, 'overflow-y-auto')][1]");
  const b = (await scroller.boundingBox())!;
  const inner = await scroller.evaluate((el) => el.clientWidth);
  return { left: b.x, right: b.x + inner };
}

/** That `a` has the edges of `b`, to a px (the layout's rounding). */
function expectSameEdges(a: { left: number; right: number }, b: { left: number; right: number }) {
  expect(Math.abs(a.left - b.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.right - b.right)).toBeLessThanOrEqual(1);
}

/** The widths the column is checked at: wide, between md and the column's 768px with its padding, and under md. */
const WIDTHS = [
  { name: "広い窓", width: 1440, inset: undefined },
  { name: "md 以上で 768px より狭い窓", width: 800, inset: 24 },
  { name: "md より狭い窓", width: 600, inset: 16 },
] as const;

test.describe("めくる形のページ", () => {
  test.skip(!runsGo("hub"), "やりとりの一覧を中継する Go の gasho-hub（GASHO_E2E_HUB_BIN）が要る");

  for (const w of WIDTHS) {
    test(`${w.name}で、返答のカードの左右の端が入力欄の左右の端とそろい、ページの列にスクロールバーがあっても真ん中がずれない`, async ({ page, hub, isMobile }, info) => {
      test.skip(isMobile && w.width !== 600, "iPhone は、その幅で次の試験が確かめる");
      if (!isMobile) await page.setViewportSize({ width: w.width, height: 800 });
      await openSession(page, hub, { transcript, daemon: { turns: true } });
      const card = page.getByRole("main").getByRole("article", { name: "AI の返答" });
      await expect(card.getByText("段落 40：", { exact: false })).toBeAttached();
      await expect(chatCard(page)).toBeVisible();
      await page.screenshot({ path: info.outputPath(`pages-${w.width}.png`) });

      // The page's column scrolls: the reply is longer than the screen.
      const scroller = page.locator(".chat-text").locator("xpath=ancestor::div[contains(@class, 'overflow-y-auto')][1]");
      expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

      const [c, input, main] = await Promise.all([edges(card), edges(chatCard(page)), room(page)]);
      expectSameEdges(c, input);
      if (w.inset === undefined) {
        expect(Math.round(c.right - c.left)).toBe(768);
        expect(Math.abs((c.left + c.right) / 2 - (main.left + main.right) / 2)).toBeLessThanOrEqual(1);
      } else {
        expectSameEdges(c, { left: main.left + w.inset, right: main.right - w.inset });
      }
    });
  }

  test("iPhone の幅で、返答のカードの左右の端が入力欄の左右の端とそろい、左右に 16px を取る", async ({ page, hub, isMobile }, info) => {
    test.skip(!isMobile, "iPhone の幅だけ");
    await openSession(page, hub, { transcript, daemon: { turns: true } });
    const card = page.getByRole("main").getByRole("article", { name: "AI の返答" });
    await expect(card).toBeVisible();
    await expect(chatCard(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath("pages-iphone.png") });
    const [c, input, main] = await Promise.all([edges(card), edges(chatCard(page)), room(page)]);
    expectSameEdges(c, input);
    expectSameEdges(c, { left: main.left + 16, right: main.right - 16 });
  });
});

/** Two turns, each with a reply longer than the screen: a page before the latest one shows the pill to go back. */
const twoTurns = [
  entry("user", [{ type: "text", text: "1 件目の指示" }]),
  entry("assistant", [{ type: "text", text: ANSWER }]),
  entry("user", [{ type: "text", text: "2 件目の指示" }]),
  entry("assistant", [{ type: "text", text: ANSWER }]),
];

// The page's column goes on under the top of the chat box, by its corners' radius (4rtofl/Gasho.Web#363): outside the
// rounded corners, the reply's card shows, not the screen's ground. The chat box, the pill and the end of the page are
// where they were.
test.describe("めくる形のページと入力欄の角", () => {
  test.skip(!runsGo("hub"), "やりとりの一覧を中継する Go の gasho-hub（GASHO_E2E_HUB_BIN）が要る");

  test("入力欄の上の左右の角の丸みの外側に、返答のカードがある", async ({ page, hub, isMobile }, info) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 800 });
    await openSession(page, hub, { transcript, daemon: { turns: true } });
    const card = page.getByRole("main").getByRole("article", { name: "AI の返答" });
    await expect(card.getByText("段落 40：", { exact: false })).toBeAttached();
    await expect(chatCard(page)).toBeVisible();
    const box = (await chatCard(page).boundingBox())!;
    await page.screenshot({ path: info.outputPath("corners.png"), clip: { x: box.x - 16, y: box.y - 40, width: box.width + 32, height: 80 } });

    // 4px in from each top corner: outside the curve of 24px, under the chat box's top.
    for (const x of [box.x + 4, box.x + box.width - 4]) {
      // What is there, said when it is not in the card: the tag, the classes and the place of the box.
      const at = await card.evaluate((el, [px, py]) => {
        const hit = el.ownerDocument.elementFromPoint(px!, py!);
        if (!hit) return { inCard: false, what: "なし" };
        const r = hit.getBoundingClientRect();
        const what = `<${hit.tagName.toLowerCase()} class="${hit.getAttribute("class") ?? ""}"> (${r.x}, ${r.y}, ${r.width}×${r.height})`;
        return { inCard: el.contains(hit), what };
      }, [x, box.y + 4]);
      expect(at.inCard, `(${x}, ${box.y + 4}) は返答のカードの中。そこにあるのは ${at.what}`).toBe(true);
    }
  });

  test("最後まで送ると、ページの最後と入力欄の間は 32px で、最後の行は入力欄に隠れない", async ({ page, hub, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 800 });
    await openSession(page, hub, { transcript, daemon: { turns: true } });
    const card = page.getByRole("main").getByRole("article", { name: "AI の返答" });
    const lastLine = card.getByText("段落 40：", { exact: false });
    await expect(lastLine).toBeAttached();
    await expect(chatCard(page)).toBeVisible();
    const scroller = page.locator(".chat-text").locator("xpath=ancestor::div[contains(@class, 'overflow-y-auto')][1]");
    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    const [c, line, input] = await Promise.all([card.boundingBox(), lastLine.boundingBox(), chatCard(page).boundingBox()]);
    expect(Math.abs(input!.y - (c!.y + c!.height) - 32)).toBeLessThanOrEqual(1);
    expect(line!.y + line!.height).toBeLessThan(input!.y);
  });

  test("前のページで、「最新に戻る」の丸いボタンは入力欄の 8px 上にある", async ({ page, hub, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 800 });
    await openSession(page, hub, { transcript: twoTurns, daemon: { turns: true } });
    await expect(chatCard(page)).toBeVisible();
    await page.getByRole("button", { name: "前のやりとり" }).click();
    const pill = page.getByRole("button", { name: /最新（2 件目）に戻る/ });
    await expect(pill).toBeVisible();
    // On a page before the latest one, the chat box's placeholder says what sending does from there.
    const input = await page.locator("[aria-placeholder^='送ると']").locator("xpath=ancestor::div[contains(@class,'rounded-[24px]')][1]").boundingBox();
    const p = await pill.boundingBox();
    expect(Math.abs(input!.y - (p!.y + p!.height) - 8)).toBeLessThanOrEqual(1);
    // The pill takes the click, over the page's column.
    await pill.click();
    await expect(pill).toBeHidden();
  });
});

test.describe("会話の一覧", () => {
  for (const w of WIDTHS) {
    test(`${w.name}で、会話の行の左右の端が入力欄の左右の端とそろう`, async ({ page, hub, isMobile }, info) => {
      test.skip(isMobile, "iPhone の幅は、次の試験が確かめる");
      await page.setViewportSize({ width: w.width, height: 800 });
      await openSession(page, hub, { transcript });
      const rows = page.locator(".chat-text");
      await expect(rows.getByText("段落 40：", { exact: false })).toBeAttached();
      await expect(chatCard(page)).toBeVisible();
      await page.screenshot({ path: info.outputPath(`list-${w.width}.png`) });

      // A paragraph of the reply: as wide as the rows.
      const [r, input, inner] = await Promise.all([edges(rows.getByText("段落 1：", { exact: false })), edges(chatCard(page)), scrollRoom(page)]);
      expectSameEdges(r, input);
      if (w.inset === undefined) {
        expect(Math.round(r.right - r.left)).toBe(768);
      } else {
        expectSameEdges(r, { left: inner.left + w.inset, right: inner.right - w.inset });
      }
    });
  }

  test("iPhone の幅で、会話の行の左右の端が入力欄の左右の端とそろい、左右に 16px を取る", async ({ page, hub, isMobile }, info) => {
    test.skip(!isMobile, "iPhone の幅だけ");
    await openSession(page, hub, { transcript });
    await expect(chatCard(page)).toBeVisible();
    const rows = page.locator(".chat-text");
    await expect(rows.getByText("段落 1：", { exact: false })).toBeAttached();
    await page.screenshot({ path: info.outputPath("list-iphone.png") });
    const [r, input, inner] = await Promise.all([edges(rows.getByText("段落 1：", { exact: false })), edges(chatCard(page)), scrollRoom(page)]);
    expectSameEdges(r, input);
    expectSameEdges(r, { left: inner.left + 16, right: inner.right - 16 });
  });
});
