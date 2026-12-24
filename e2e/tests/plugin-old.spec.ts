// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin of the old make (4rtofl/Gasho.Epic#1702): one with a web.js, written for plugin API 1, and no view of a
// component, as a Gasho server from before gives it (OLD_MAKE). The screen does not read its files; where the plugin's page, panel or screen was, and on the plugins
// screen, it says that the plugin needs an update, and offers it when the catalog has one.
import { addPlugin, catalogWith, fakeSession, listedPlugin } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { closeDetail, installedCard, installedPlugin, plugin, sidebar } from "./plugin-helpers.ts";
import { OLD_MAKE, play, tree2 } from "./plugin-play.ts";

const OLD = "このプラグインは古い作り（web.js）なので、動かせません。新しいバージョンに更新してください。";
const SESSION = "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7d30";
const FOLDER = "/work/app";

test.use({
  hubOptions: {
    plugins: [plugin("e2e-parts")],
    gh: catalogWith({ plugins: [listedPlugin({ id: "e2e-broken", name: "E2E 壊れた", version: "2.0.0" })] }),
  },
});

test("web.js だけのプラグインは読みにいかず、プラグインの画面と、ページ・パネル・worktree の画面に、更新するようにと出す", async ({ page, hub, context }, testInfo) => {
  const read: string[] = [];
  context.on("request", (r) => {
    if (/\/e2e-(broken|parts)\//.test(new URL(r.url()).pathname)) read.push(r.url());
  });
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業", worktree: { path: FOLDER, repo: FOLDER, branch: "main" } })],
  });
  await play(context, { "e2e-broken": OLD_MAKE, "e2e-parts": { contributes: { page: [{ id: "notes", label: "E2E メモ" }] }, tree: () => tree2((t) => t.text("component のページ")) } });

  // A copy, as one installed from the catalog: one being developed (a link) is not updated.
  await addPlugin(hub, plugin("e2e-broken"));

  await test.step("プラグインの画面のカードに文と「更新」を、詳細に新しいバージョンに更新するボタンを出す", async () => {
    await page.goto("/#/plugins");
    const card = await installedCard(page, "E2E 壊れた");
    await expect(card.getByText(OLD)).toBeVisible();
    await expect(card.getByRole("button", { name: "更新", exact: true })).toBeVisible();
    await expect((await installedCard(page, "E2E 部品")).getByText(OLD)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("old-plugins.png") });
    const detail = await installedPlugin(page, "E2E 壊れた");
    await expect(detail.getByText(OLD)).toBeVisible();
    await expect(detail.getByRole("button", { name: "v2.0.0 に更新", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("old-detail.png") });
    await closeDetail(page);
  });

  await test.step("ページ・セッションのパネル・worktree の画面のリンクを開くと、同じ文を出す", async () => {
    const machine = encodeURIComponent(d.machineId);
    for (const [name, url] of [
      ["page", "/#/p/e2e-broken/notes"],
      ["panel", `/#/s/${machine}/${SESSION}/p/e2e-broken/notes`],
      ["worktree", `/#/w/${machine}/${encodeURIComponent(FOLDER)}/p/e2e-broken/view`],
    ] as const) {
      await page.goto(url);
      await expect(page.getByText(OLD)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`old-${name}.png`) });
    }
  });

  await test.step("ほかのプラグインの component の画面は出る。web.js は読みにいかない", async () => {
    await (await sidebar(page)).getByRole("button", { name: "E2E メモ" }).click();
    await expect(page.getByRole("main").getByText("component のページ")).toBeVisible();
    expect(read).toEqual([]);
  });
});
