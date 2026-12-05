// gasho-web updated from Gasho (4rtofl/Gasho.Web#9): installed by its `gasho-web install` and run as its service
// (HubOptions.webService, harness/web-service.ts), it is updated from the 端末 screen's row, goes on trial, and can go
// back to the version before. A gasho-hub whose protocol this screen does not speak has the page say which to update,
// and take to that row, which still works. Run where gasho-web serves the screen and its service can be faked (Linux).
import { WEB_SERVICE_VERSIONS, webServiceProblem } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";

const [OLD, NEW] = WEB_SERVICE_VERSIONS;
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
  const row = page.getByRole("listitem").filter({ has: page.getByText(`gasho-web ${OLD}`, { exact: true }) });
  await expect(row.getByText(`${NEW} に更新できます。`)).toBeVisible();

  await row.getByRole("button", { name: `${NEW} に更新` }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(`Web（gasho-web）を ${NEW} に更新しますか？`)).toBeVisible();
  await dialog.getByRole("button", { name: "更新する" }).click();

  // gasho-web restarts on the new version; the page reloads to it (nothing was being written), and says it was updated.
  const updated = page.getByRole("listitem").filter({ has: page.getByText(`gasho-web ${NEW}`, { exact: true }) });
  await expect(updated.getByText(`${NEW} に更新しました。`)).toBeVisible({ timeout: 90_000 });
  expect(await (await fetch(`${hub.screenUrl}/web/config.json`)).json()).toMatchObject({ version: NEW, hub: hub.url });
  // The band is still there: gasho-hub still says protocol 99 (this build is the same).
  await expect(band).toBeVisible();

  // 「前の版に戻す」: back to OLD, installed already.
  await updated.getByRole("button", { name: `${OLD} に戻す` }).click();
  await expect(dialog.getByText(`Web（gasho-web）を ${OLD} に戻しますか？`)).toBeVisible();
  await expect(dialog.getByText(`入っている ${OLD} に切り替えて、gasho-web を起動し直します。`)).toBeVisible();
  await dialog.getByRole("button", { name: "戻す" }).click();
  const back = page.getByRole("listitem").filter({ has: page.getByText(`gasho-web ${OLD}`, { exact: true }) });
  await expect(back.getByText(`${OLD} に更新しました。`)).toBeVisible({ timeout: 90_000 });
  await expect(back.getByRole("button", { name: `${NEW} に更新` })).toBeVisible();
});

test("protocol が合う gasho-hub では案内を出さず、gasho-web の行に更新を出す", async ({ page }) => {
  await page.goto("/#/devices/updates");
  const row = page.getByRole("listitem").filter({ has: page.getByText(`gasho-web ${OLD}`, { exact: true }) });
  await expect(row.getByRole("button", { name: `${NEW} に更新` })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "より古いバージョンです" })).toHaveCount(0);
});
