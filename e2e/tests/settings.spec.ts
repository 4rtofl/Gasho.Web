// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings screen (4rtofl/Gasho.Epic#320): its categories (in the sidebar on a computer, the first screen on a
// phone), each opening its content alone at #/settings/<category>; the size of the conversation's text (its buttons,
// slider, default, sample, another tab and a reload), and a page that does not scroll past its end (#94).
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { onPhone } from "./screen.ts";

const sizeShown = (page: Page) => page.getByText(/^\d+px(（標準）)?$/);
/** The sample's request, whose text is the conversation's body text. */
const sampleText = (page: Page) => page.getByText("ログインのボタンが押せないことがある。原因を調べて直して", { exact: true });
const categoryHeading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** A category's row: in the sidebar on a computer, in the first screen's list on a phone. */
const categoryRow = (page: Page, name: string) =>
  (onPhone(page) ? page.getByRole("navigation", { name: "設定の分類" }) : page.getByRole("navigation", { name: "メニュー" })).getByRole("button", {
    name: new RegExp(`^${name}`),
  });

test("分類を押すとその中身だけが出て、#/settings/<分類> になり、読み込み直しても同じ分類が出る。スマホでは「設定」で分類の一覧に戻る", async ({ page }) => {
  await page.goto("/#/settings");
  if (onPhone(page)) {
    // A phone lists the categories first.
    await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible();
    await expect(page.getByRole("slider", { name: "会話の文字の大きさ" })).toHaveCount(0);
  } else {
    // A computer shows the first, beside the categories in the sidebar.
    await expect(categoryHeading(page, "表示")).toBeVisible();
    await expect(categoryRow(page, "表示")).toHaveAttribute("aria-current", "page");
  }

  await categoryRow(page, "バージョン").click();
  await expect(page).toHaveURL(/#\/settings\/about$/);
  await expect(categoryHeading(page, "バージョン")).toBeVisible();
  await expect(page.getByRole("button", { name: "バージョンをコピー" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "会話の文字の大きさ" })).toHaveCount(0);

  await page.reload();
  await expect(categoryHeading(page, "バージョン")).toBeVisible();

  if (onPhone(page)) {
    await page.getByRole("main").getByRole("button", { name: "設定", exact: true }).click();
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(page.getByRole("navigation", { name: "設定の分類" })).toBeVisible();
  } else {
    await categoryRow(page, "表示").click();
    await expect(page).toHaveURL(/#\/settings\/display$/);
    await expect(page.getByRole("slider", { name: "会話の文字の大きさ" })).toBeVisible();
  }
});

test("会話の文字の大きさ: ボタンは 12px・20px で押せなくなり、スライダーと「標準に戻す」で変わり、見本の大きさも変わる", async ({ page }) => {
  await page.goto("/#/settings/display");
  const smaller = page.getByRole("button", { name: "小さくする" });
  const larger = page.getByRole("button", { name: "大きくする" });
  const slider = page.getByRole("slider", { name: "会話の文字の大きさ" });
  await expect(sizeShown(page)).toHaveText("14px（標準）");
  await expect(sampleText(page)).toHaveCSS("font-size", "14px");
  await expect(page.getByRole("button", { name: "標準に戻す" })).toHaveCount(0);

  await smaller.click();
  await smaller.click();
  await expect(sizeShown(page)).toHaveText("12px");
  await expect(smaller).toBeDisabled();
  await expect(larger).toBeEnabled();
  await expect(sampleText(page)).toHaveCSS("font-size", "12px");

  await slider.fill("20");
  await expect(sizeShown(page)).toHaveText("20px");
  await expect(larger).toBeDisabled();
  await expect(smaller).toBeEnabled();
  await expect(sampleText(page)).toHaveCSS("font-size", "20px");

  await page.getByRole("button", { name: "標準に戻す" }).click();
  await expect(sizeShown(page)).toHaveText("14px（標準）");
  await expect(slider).toHaveValue("14");
});

test("会話の文字の大きさ: 別のタブで変えると追いかけ、読み込み直しても残る", async ({ page, context }) => {
  await page.goto("/#/settings/display");
  await expect(sizeShown(page)).toHaveText("14px（標準）");

  const other = await context.newPage();
  await other.goto("/#/settings/display");
  await other.getByRole("button", { name: "大きくする" }).click();
  await other.getByRole("button", { name: "大きくする" }).click();
  await expect(sizeShown(other)).toHaveText("16px");
  await expect(sizeShown(page)).toHaveText("16px");
  await expect(sampleText(page)).toHaveCSS("font-size", "16px");
  await other.close();

  await page.reload();
  await expect(sizeShown(page)).toHaveText("16px");
});

test("設定の画面で、ページ全体が下までスクロールしない（#94）", async ({ page }) => {
  await page.goto("/#/settings/about");
  await expect(categoryHeading(page, "バージョン")).toBeVisible();
  const heights = () => page.evaluate<[number, number]>("[document.scrollingElement.scrollHeight, window.innerHeight]");
  const [scrollHeight, innerHeight] = await heights();
  expect(scrollHeight).toBe(innerHeight);
});
