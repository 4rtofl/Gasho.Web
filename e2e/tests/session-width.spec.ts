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
