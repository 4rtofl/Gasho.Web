// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-web updated from Gasho (4rtofl/Gasho.Web#9): installed by its `gasho-web install` and run as its service
// (HubOptions.webService, harness/web-service.ts), it is updated from the 「…」 of the 端末 screen's card, goes on
// trial, and can go back to the version before. A gasho-hub whose protocol this screen does not speak has the page say which to update,
// and take to that card, which still works. Run where gasho-web serves the screen and its service can be faked (Linux).
import type { Locator, Page } from "@playwright/test";
import { WEB_SERVICE_VERSIONS, webServiceProblem } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";

const [OLD, NEW] = WEB_SERVICE_VERSIONS;

/** Picks `item` of a card's 「…」. */
async function fromMenu(page: Page, card: Locator, item: string): Promise<void> {
  await card.getByRole("button", { name: "その他の操作" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}
const problem = webServiceProblem();
test.skip(problem !== undefined, problem ?? "");

test.use({ hubOptions: { webService: { version: OLD } } });
// Two updates of gasho-web, each with its restart and its trial (5 s).
test.setTimeout(180_000);

test("gasho-hub より古い画面は案内を出し、端末の画面から gasho-web を更新して、前の版に戻せる", async ({ page, hub }) => {
  // gasho-hub tells a protocol above what this build speaks: the screen (gasho-web) is the one to update.
  await page.route(`${hub.url}/api/health`, (route) => route.fulfill({ json: { ok: true, version: "9.0.0", protocol: 99 } }));
  await page.goto("/");
  const band = page.getByRole("status").filter({ hasText: "Web（gasho-web）が、Gasho サーバーより古いバージョンです" });
  await expect(band).toBeVisible();
  // The page still works under it.
  await expect(page.getByRole("heading", { name: "ホーム", exact: true })).toBeVisible();

  await band.getByRole("button", { name: "端末の画面を開く" }).click();
  await expect(page).toHaveURL(/#\/devices\/updates$/);
  // On the updates already: the band does not offer to go there again.
  await expect(band.getByRole("button", { name: "端末の画面を開く" })).toHaveCount(0);
  const card = page.getByRole("main").getByRole("article", { name: "Web", exact: true });
  await expect(card).toContainText(`gasho-web ${OLD}`);
  await fromMenu(page, card, `${NEW} に更新`);
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(`Web（gasho-web）を ${NEW} に更新しますか？`)).toBeVisible();
  await dialog.getByRole("button", { name: "更新する" }).click();

  // gasho-web restarts on the new version; the page reloads to it (nothing was being written), and says it was updated.
  await expect(card).toContainText(`gasho-web ${NEW}`, { timeout: 90_000 });
  // Running the new version, on its trial (5 s) or past it.
  await expect(card.getByRole("img", { name: "更新しました" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("region", { name: "全体の状態" })).toContainText(`${NEW} に更新しました`);
  expect(await (await fetch(`${hub.screenUrl}/web/config.json`)).json()).toMatchObject({ version: NEW, hub: hub.url });
  // The band is still there: gasho-hub still says protocol 99 (this build is the same).
  await expect(band).toBeVisible();

  // 「前の版に戻す」: back to OLD, installed already.
  await fromMenu(page, card, `${OLD} に戻す`);
  await expect(dialog.getByText(`Web（gasho-web）を ${OLD} に戻しますか？`)).toBeVisible();
  await expect(dialog.getByText(`入っている ${OLD} に切り替えて、gasho-web を起動し直します。`)).toBeVisible();
  await dialog.getByRole("button", { name: "戻す" }).click();
  await expect(card).toContainText(`gasho-web ${OLD}`, { timeout: 90_000 });
  // Gone back, it can be updated again: its mark says that rather than 「更新しました」.
  await expect(card.getByText(`→ ${NEW}`, { exact: true })).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "その他の操作" }).click();
  await expect(page.getByRole("menuitem", { name: `${NEW} に更新`, exact: true })).toBeVisible();
});

test("protocol が合う gasho-hub では案内を出さず、gasho-web のカードの「…」に更新を出す", async ({ page }) => {
  await page.goto("/#/devices/updates");
  const card = page.getByRole("main").getByRole("article", { name: "Web", exact: true });
  await expect(card).toContainText(`gasho-web ${OLD}`);
  await expect(card.getByText(`→ ${NEW}`, { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "その他の操作" }).click();
  await expect(page.getByRole("menuitem", { name: `${NEW} に更新`, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("status").filter({ hasText: "より古いバージョンです" })).toHaveCount(0);
});
