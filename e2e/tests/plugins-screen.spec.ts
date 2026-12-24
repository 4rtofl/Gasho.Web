// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins screen (#/plugins, docs/plugins.md P9 and P10, 4rtofl/Gasho.Epic#331): reading the catalog of GashoPlugins
// again and why it could not be read, the cards of the plugins in its tabs (入れているもの・探す・更新) and their detail,
// what they do, and adding a plugin of the catalog. The catalog and the
// plugins' releases come from the fake gh; the installed plugins are folders of e2e/plugins put in the Gasho server's
// plugins folder.
import fs from "node:fs";
import type { Page } from "@playwright/test";
import path from "node:path";
import {
  addPlugin,
  catalogAnswer,
  catalogWith,
  copyTestPlugin,
  type FakeAnswer,
  listedPlugin,
  NEEDS_COMPONENTS,
  pluginsDir,
  releasePlugin,
  takesComponents,
} from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { card, closeDetail, installedCard, installedPlugin, plugin, pluginStatus, showInstalled, sidebar } from "./plugin-helpers.ts";
import { OLD_MAKE, play, tree2 } from "./plugin-play.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const GENRES = [
  { id: "integration", name: "連携" },
  { id: "devtools", name: "開発ツール" },
  { id: "look", name: "見た目" },
];
const READ_CATALOG = ["release", "download", "catalog"];

test.describe("長い説明", () => {
  const description = "詳しくは https://github.com/4rtofl/GashoPlugins/tree/main/plugins/e2e_plugin_with_a_long_name を見てください。";
  test.use({ hubOptions: { gh: catalogWith({ plugins: [listedPlugin({ id: "e2e-first", name: "E2E 最初", description })] }) } });

  test("GashoPlugins にあるもののカードは、説明の長い URL もカードの中で折り返す", async ({ page }) => {
    await page.goto("/#/plugins");
    const text = page.getByText(description);
    await expect(text).toBeVisible();
    expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.getByRole("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test.describe("一覧の読み込み", () => {
  test.use({ hubOptions: { gh: catalogWith({ plugins: [listedPlugin({ id: "e2e-first", name: "E2E 最初" })] }) } });

  test("読んだリポジトリと時刻は出さず、読めなかった理由を出し、つなぎ直すと読み直しを求める", async ({ page, hub }) => {
    // Every message the screen sends the Gasho server, on every connection.
    const sent: { type: string; refresh?: boolean }[] = [];
    const connections: { close: () => Promise<void> }[] = [];
    await page.routeWebSocket(CLIENT_SOCKET, (ws) => {
      connections.push(ws);
      const server = ws.connectToServer();
      ws.onMessage((m) => {
        sent.push(JSON.parse(String(m)) as { type: string; refresh?: boolean });
        server.send(m);
      });
    });
    await page.goto("/#/plugins");
    const main = page.getByRole("main");
    const reload = main.getByRole("button", { name: "再読み込み" });
    const source = main.getByText("GashoPlugins の一覧（");

    await test.step("Gasho サーバーが起動したときに読んだ一覧を、読んだリポジトリと時刻を出さずに出す", async () => {
      // The tab 「探す」, open at first: the plugins of the catalog.
      await expect(card(page, "E2E 最初")).toBeVisible();
      await expect(source).toHaveCount(0);
    });

    await test.step("「再読み込み」を押すと、読んでいるあいだは押せなくし、読んだ一覧に替える", async () => {
      const [catalog] = catalogWith({ plugins: [listedPlugin({ id: "e2e-first", name: "E2E 最初" }), listedPlugin({ id: "e2e-second", name: "E2E 二つめ" })] });
      await hub.gh.set({ answers: [{ ...catalog!, delayMs: 5_000 }] });
      await reload.click();
      await expect(reload).toBeDisabled();
      await expect(source).toHaveCount(0);
      await expect(card(page, "E2E 二つめ")).toBeVisible({ timeout: 30_000 });
      await expect(reload).toBeEnabled();
    });

    await test.step("gh が失敗すると理由を出し、前に読んだ一覧を出し続ける", async () => {
      const failures: [FakeAnswer, string][] = [
        [{ args: READ_CATALOG, stderr: "release not found\n", exitCode: 1 }, "4rtofl/GashoPlugins にカタログ（リリース catalog）がまだありません。"],
        [{ args: READ_CATALOG, stderr: "no assets match the file pattern\n", exitCode: 1 }, "リリースにファイルがありません。"],
        [{ args: READ_CATALOG, stderr: "To get started with GitHub CLI, please run:  gh auth login\n", exitCode: 4 }, "Gasho サーバーのマシンの gh が GitHub にログインしていません（gh auth login）。"],
        [{ args: READ_CATALOG, stderr: "HTTP 502: Bad Gateway (https://api.github.com/repos/4rtofl/GashoPlugins/releases)\n", exitCode: 1 }, "HTTP 502: Bad Gateway (https://api.github.com/repos/4rtofl/GashoPlugins/releases)"],
        [catalogAnswer({ catalog: "ではない" }), "catalog.json の形が正しくありません。"],
      ];
      for (const [answer, why] of failures) {
        await hub.gh.set({ answers: [answer] });
        await reload.click();
        await expect(main.getByText(`一覧を読めませんでした：${why}`)).toBeVisible({ timeout: 30_000 });
        await expect(source).toHaveCount(0);
        await expect(card(page, "E2E 二つめ")).toBeVisible();
      }
    });

    await test.step("つなぎ直すと、画面が一覧の読み直しを求める", async () => {
      // Not "再読み込み", which asks with refresh.
      const asked = () => sent.filter((m) => m.type === "plugin.catalog.get" && !m.refresh).length;
      await expect.poll(asked).toBe(1);
      await connections[0]!.close();
      await expect.poll(() => connections.length, { timeout: 30_000 }).toBe(2);
      await expect.poll(asked, { timeout: 30_000 }).toBe(2);
    });
  });
});

test.describe("入れているもの", () => {
  test.beforeEach(() => test.skip(!takesComponents(), NEEDS_COMPONENTS));
  test.use({
    hubOptions: {
      gh: catalogWith({
        genres: GENRES,
        plugins: [
          listedPlugin({ id: "e2e-daemon", name: "E2E daemon", version: "1.1.0", genre: "integration", daemon: true }),
          listedPlugin({ id: "e2e-theme-a", name: "E2E 夜", version: "2.0.0", api: "1.99" }),
        ],
      }),
    },
  });

  test("カードと詳細に版・更新できる版・ジャンル・一覧にないこと・問題と注意・頼む操作・working server ごとの状態を出す", async ({ page, hub, context }) => {
    await play(context, { "e2e-broken": OLD_MAKE });
    await page.goto("/#/plugins");
    await showInstalled(page);
    const installed = page.getByRole("tabpanel");

    await test.step("何も入れていないときの文", async () => {
      await expect(installed.getByText("まだプラグインは入っていません。")).toBeVisible();
    });

    await addPlugin(hub, plugin("e2e-daemon"));
    await addPlugin(hub, plugin("e2e-theme-a"));
    await addPlugin(hub, plugin("e2e-theme-b"), { link: true });
    await addPlugin(hub, plugin("e2e-broken"), { link: true });
    // Not in the catalog, like a plugin renamed in GashoPlugins.
    await addPlugin(hub, plugin("e2e-reload"));
    const daemon = card(page, "E2E daemon");
    const night = card(page, "E2E 夜");
    const morning = card(page, "E2E 朝");
    const broken = card(page, "E2E 壊れた");
    const gone = card(page, "E2E 入れ替え");

    await test.step("版、カタログの新しい版、ジャンル、頼む操作を出す", async () => {
      await expect(daemon.getByText("v1.0.0", { exact: true })).toBeVisible();
      await expect(daemon.getByRole("button", { name: "更新", exact: true })).toBeVisible();
      await expect(daemon.getByText("連携", { exact: true })).toBeVisible();
      await expect(daemon.getByText("操作 2", { exact: true })).toBeVisible();
      const detail = await installedPlugin(page, "E2E daemon");
      await expect(detail.getByRole("button", { name: "v1.1.0 に更新", exact: true })).toBeVisible();
      await expect(detail.getByRole("list", { name: "Gasho に頼む操作" }).getByRole("listitem")).toHaveText(["セッションに発言を送る", "セッションを起動する"]);
      await expect(detail.getByText("すべての working server", { exact: true })).toBeVisible();
      await expect(detail.getByText(/^開発中/)).toHaveCount(0);
      await closeDetail(page);
      // The catalog's new version needs an API this Gasho does not have: it cannot be updated to.
      await expect(night.getByRole("button", { name: "更新", exact: true })).toHaveCount(0);
      const nightDetail = await installedPlugin(page, "E2E 夜");
      await expect(nightDetail.getByText("2.0.0 は API 1.99 が要ります。", { exact: true })).toBeVisible();
      await expect(nightDetail.getByRole("button", { name: /に更新$/ })).toHaveCount(0);
      await closeDetail(page);
    });

    await test.step("開発中であること・テーマが 2 つ以上有効なときの注意・動かせない古い作りであること", async () => {
      // Linked plugins count as enabled until switched: two themes are enabled, and the first by id is used.
      await expect(morning.getByText("テーマが2つ以上有効です。当てているのは E2E 夜 です。使わないテーマを無効にしてください。")).toBeVisible();
      await expect(night.getByText(/テーマが2つ以上有効です/)).toHaveCount(0);
      const detail = await installedPlugin(page, "E2E 朝");
      await expect(detail.getByText("開発中（リンクで入れたもの）", { exact: true })).toBeVisible();
      await closeDetail(page);
      await expect(broken.getByText("このプラグインは古い作り（web.js）なので、動かせません。新しいバージョンに更新してください。")).toBeVisible();
    });

    await test.step("カタログにないプラグインにはそう出し、開発中のものには出さない", async () => {
      await expect(gone.getByText("GashoPlugins の一覧にありません。")).toBeVisible();
      await expect(installed.getByText("GashoPlugins の一覧にありません。")).toHaveCount(1);
    });

    await test.step("サイドバーの「プラグイン」に、更新できるプラグインとカタログにないプラグインの数を出す", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "プラグイン 2" })).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("カタログを読めなかったときは、カタログにないことを出さない", async () => {
      await hub.gh.set({ answers: [{ args: READ_CATALOG, stderr: "HTTP 502: Bad Gateway\n", exitCode: 1 }] });
      await page.getByRole("main").getByRole("button", { name: "再読み込み" }).click();
      await expect(page.getByText("一覧を読めませんでした：HTTP 502: Bad Gateway")).toBeVisible({ timeout: 30_000 });
      await expect(installed.getByText("GashoPlugins の一覧にありません。")).toHaveCount(0);
      // The catalog read before still has the newer version.
      await expect(daemon.getByRole("button", { name: "更新", exact: true })).toBeVisible();
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "プラグイン 1" })).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("daemon の部分の、working server ごとの状態を詳細に出す", async () => {
      let detail = await installedPlugin(page, "E2E daemon");
      await expect(detail.getByText("working server はまだ登録されていません。")).toBeVisible();
      await closeDetail(page);
      const running = await hub.fakeDaemon({ name: "m-running" });
      pluginStatus(running, [{ id: "e2e-daemon", state: "running" }]);
      const starting = await hub.fakeDaemon({ name: "m-starting" });
      pluginStatus(starting, []);
      const off = await hub.fakeDaemon({ name: "m-off" });
      pluginStatus(off, [{ id: "e2e-daemon", state: "off" }]);
      // Says nothing of plugins: a gasho-daemon from before them.
      await hub.fakeDaemon({ name: "m-old" });
      const failed = await hub.fakeDaemon({ name: "m-failed" });
      pluginStatus(failed, [{ id: "e2e-daemon", state: "failed", error: "start が失敗しました" }]);
      const offline = await hub.fakeDaemon({ name: "m-offline" });
      await offline.disconnect();

      detail = await installedPlugin(page, "E2E daemon");
      const states = detail.getByRole("list", { name: "working server ごとの状態" });
      const expected = { "m-running": "動いている", "m-starting": "起動中", "m-off": "動かさない", "m-old": "gasho-daemon が古い", "m-failed": "失敗", "m-offline": "オフライン" };
      await expect(states.getByRole("listitem")).toHaveCount(Object.keys(expected).length);
      for (const [name, state] of Object.entries(expected)) {
        await expect(states.getByRole("listitem").filter({ hasText: name }).getByText(state, { exact: true })).toBeVisible();
      }
      await expect(states.getByRole("listitem").filter({ hasText: "m-failed" }).getByText("start が失敗しました", { exact: true })).toBeVisible();
      await expect(detail.getByText("working server で動かせていません。", { exact: true })).toBeVisible();
      await closeDetail(page);
    });

    await test.step("空白やハイフンの無い長いパスのエラー文も、詳細の中で折り返す", async () => {
      const failed = await hub.fakeDaemon({ name: "m-long" });
      const error = "Cannot find module '/Users/me/.gasho/plugins/e2edaemon/1.0.0/daemon/dist/index.js'";
      pluginStatus(failed, [{ id: "e2e-daemon", state: "failed", error }]);
      const detail = await installedPlugin(page, "E2E daemon");
      const line = detail.getByText(error, { exact: true });
      await expect(line).toBeVisible();
      expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await closeDetail(page);
    });

    await test.step("working server の名前が長くても、状態は 1 行で出る（名前のほうを「…」で切る）", async () => {
      const name = "mac-studio-of-the-office-on-the-third-floor";
      const running = await hub.fakeDaemon({ name });
      pluginStatus(running, [{ id: "e2e-daemon", state: "running" }]);
      const detail = await installedPlugin(page, "E2E daemon");
      const item = detail.getByRole("list", { name: "working server ごとの状態" }).getByRole("listitem").filter({ hasText: name });
      const state = item.getByText("動いている", { exact: true });
      await expect(state).toBeVisible();
      // One line: 16px high (text-xs).
      expect((await state.boundingBox())!.height).toBeLessThan(20);
    });
  });
});

/** Removes an installed plugin from its detail's ▾, as 「外す」 (「外す（リンクを消す）」 for one linked). */
async function removePlugin(page: Page, name: string, item: string): Promise<void> {
  const detail = await installedPlugin(page, name);
  await detail.getByRole("button", { name: `${name} のほかの操作` }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.describe("操作", () => {
  test.beforeEach(() => test.skip(!takesComponents(), NEEDS_COMPONENTS));
  test("「更新」でカタログの版に入れ替え、詳細の「設定」で設定の画面に移り、有効と無効を切り替え、外す（「元に戻す」で外さない）", async ({ page, hub, context }) => {
    // Linked to a copy: should removing the plugin delete the linked folder too, it deletes the copy, not the checkout's files.
    const partsDir = await copyTestPlugin(hub, "e2e-parts");
    await addPlugin(hub, partsDir, { link: true });
    await play(context, { "e2e-parts": { contributes: { page: [{ id: "notes", label: "E2E メモ" }] }, tree: () => tree2((t) => t.text("ページ")) } });
    await addPlugin(hub, plugin("e2e-daemon"));
    const next = await copyTestPlugin(hub, "e2e-daemon", (m) => ({ ...m, version: "1.1.0" }));
    const release = await releasePlugin(hub, next, { delayMs: 3_000 });
    await hub.gh.set({ answers: catalogWith({ genres: GENRES, releases: [release] }) });
    await page.goto("/#/plugins");
    const main = page.getByRole("main");
    await showInstalled(page);
    const daemon = card(page, "E2E daemon");
    const parts = card(page, "E2E 部品");
    await main.getByRole("button", { name: "再読み込み" }).click();

    await test.step("「更新」を押すと、カタログの版を取ってきて入れ替える", async () => {
      await daemon.getByRole("button", { name: "更新", exact: true }).click({ timeout: 30_000 });
      await expect(daemon.getByRole("button", { name: "更新しています" })).toBeDisabled();
      await expect(daemon.getByText("v1.1.0", { exact: true })).toBeVisible({ timeout: 60_000 });
      await expect(daemon.getByRole("button", { name: "更新", exact: true })).toHaveCount(0);
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "プラグイン", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("無効にすると部品が外れ、有効にすると戻る", async () => {
      await expect((await sidebar(page)).getByRole("button", { name: /E2E メモ/ })).toBeVisible();
      await page.keyboard.press("Escape");
      const detail = await installedPlugin(page, "E2E 部品");
      await detail.getByRole("button", { name: "無効にする", exact: true }).click();
      await expect(detail.getByRole("button", { name: "有効にする", exact: true })).toBeVisible();
      await expect(detail.getByRole("button", { name: "このプラグインの設定を開く" })).toHaveCount(0);
      await closeDetail(page);
      await expect((await sidebar(page)).getByRole("button", { name: /E2E メモ/ })).toHaveCount(0);
      await page.keyboard.press("Escape");
      const again = await installedPlugin(page, "E2E 部品");
      await again.getByRole("button", { name: "有効にする", exact: true }).click();
      await expect(again.getByRole("button", { name: "無効にする", exact: true })).toBeVisible();
      await closeDetail(page);
      await expect((await sidebar(page)).getByRole("button", { name: /E2E メモ/ })).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("詳細の「このプラグインの設定を開く」を押すと、設定の画面に移り、そのプラグインの欄がある", async () => {
      const detail = await installedPlugin(page, "E2E 部品");
      await detail.getByRole("button", { name: "このプラグインの設定を開く" }).click();
      await expect(page).toHaveURL(/#\/settings\/p\/e2e-parts$/);
      await expect(page.getByRole("region", { name: "E2E 部品" })).toBeVisible();
      await page.goBack();
      await showInstalled(page);
    });

    await test.step("「外す」は「元に戻す」を押すと外さず、押さなければ外す。開発中のプラグインは、リンクだけを消す", async () => {
      await removePlugin(page, "E2E 部品", "外す（リンクを消す）");
      const toast = page.getByRole("status").filter({ hasText: "E2E 部品 を外しました" });
      await expect(toast).toBeVisible();
      await expect(parts).toHaveCount(0);
      await toast.getByRole("button", { name: "元に戻す" }).click();
      await expect(parts).toBeVisible();
      // Longer than 「元に戻す」 is offered: nothing was removed.
      await page.waitForTimeout(6_000);
      expect(fs.existsSync(path.join(pluginsDir(hub), "e2e-parts"))).toBe(true);
      await expect(parts).toBeVisible();

      await removePlugin(page, "E2E 部品", "外す（リンクを消す）");
      await expect(parts).toHaveCount(0);
      await expect.poll(() => fs.existsSync(path.join(pluginsDir(hub), "e2e-parts")), { timeout: 30_000 }).toBe(false);
      expect(fs.existsSync(path.join(partsDir, "gasho-plugin.json"))).toBe(true);
      await expect(parts).toHaveCount(0);
    });

    await test.step("カタログから入れたプラグインを外すと、ファイルを消す", async () => {
      await removePlugin(page, "E2E daemon", "外す");
      await expect(page.getByRole("tabpanel").getByText("まだプラグインは入っていません。")).toBeVisible();
      await expect.poll(() => fs.existsSync(path.join(pluginsDir(hub), "e2e-daemon")), { timeout: 30_000 }).toBe(false);
      // Removed, it can be added again from the catalog.
      await page.getByRole("tab", { name: /^探す/ }).click();
      await expect(daemon.getByRole("button", { name: "入れる" })).toBeVisible();
    });
  });

  test("詳細の「設定」を押すと、設定の画面のそのプラグインの欄が開き、見える位置に出る", async ({ page, hub }) => {
    await addPlugin(hub, plugin("e2e-parts"), { link: true });
    await page.goto("/#/plugins");
    await (await installedPlugin(page, "E2E 部品")).getByRole("button", { name: "このプラグインの設定を開く" }).click();
    await expect(page.getByRole("heading", { name: "E2E 部品" })).toBeInViewport();
    const section = page.getByRole("region", { name: "E2E 部品" });
    await expect(section.getByRole("button", { name: "E2E 部品", exact: true })).toHaveAttribute("aria-expanded", "true");
    await expect(section.getByLabel("E2E 出す")).toBeVisible();
  });
});

test.describe("すべて更新", () => {
  test.beforeEach(() => test.skip(!takesComponents(), NEEDS_COMPONENTS));
  test("更新できるプラグインを確かめてから 1 つずつ更新し、失敗したものはカードに理由を出して残りを続ける", async ({ page, hub }) => {
    await addPlugin(hub, plugin("e2e-daemon"));
    await addPlugin(hub, plugin("e2e-reload"));
    await addPlugin(hub, plugin("e2e-theme-a"));
    await addPlugin(hub, plugin("e2e-theme-b"), { link: true });
    const next = await copyTestPlugin(hub, "e2e-daemon", (m) => ({ ...m, version: "1.1.0" }));
    const release = await releasePlugin(hub, next, { delayMs: 3_000 });
    await hub.gh.set({
      answers: catalogWith({
        releases: [release],
        plugins: [
          // Listed without a release to download: its update fails.
          listedPlugin({ id: "e2e-reload", name: "E2E 入れ替え", version: "1.2.0" }),
          // Not counted: one needs an API this Gasho does not have, the other is being developed (linked).
          listedPlugin({ id: "e2e-theme-a", name: "E2E 夜", version: "2.0.0", api: "1.99" }),
          listedPlugin({ id: "e2e-theme-b", name: "E2E 朝", version: "2.0.0" }),
        ],
      }),
    });
    await page.goto("/#/plugins");
    const main = page.getByRole("main");
    await showInstalled(page);
    const daemon = card(page, "E2E daemon");
    const reload = card(page, "E2E 入れ替え");
    await main.getByRole("button", { name: "再読み込み" }).click();

    await test.step("「再読み込み」の隣に、更新できるプラグインの数を出す", async () => {
      await expect(main.getByRole("button", { name: "すべて更新（2）" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("tab", { name: /^更新/ })).toContainText("2");
    });

    const dialog = page.getByRole("alertdialog", { name: "2 個のプラグインを更新しますか？" });
    await test.step("押すと、更新するプラグインとバージョンを出して確かめる。キャンセルすると何もしない", async () => {
      await main.getByRole("button", { name: "すべて更新（2）" }).focus();
      await page.keyboard.press("Enter");
      const items = dialog.getByRole("list", { name: "更新するもの" }).getByRole("listitem");
      await expect(items).toHaveText([/E2E daemon\s*1\.0\.0 → 1\.1\.0/, /E2E 入れ替え\s*1\.0\.0 → 1\.2\.0/]);
      await dialog.getByRole("button", { name: "キャンセル" }).click();
      await expect(dialog).toBeHidden();
      await expect(main.getByRole("button", { name: "すべて更新（2）" })).toBeFocused();
      await expect(daemon.getByRole("button", { name: "更新", exact: true })).toBeVisible();
    });

    await test.step("「更新する」で 1 つずつ更新し、更新しているプラグインをボタンとカードに出す", async () => {
      await main.getByRole("button", { name: "すべて更新（2）" }).click();
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(main.getByRole("button", { name: "更新しています（1/2）：E2E daemon" })).toBeDisabled();
      await expect(daemon.getByRole("button", { name: "更新しています" })).toBeDisabled();
      await expect(reload.getByRole("button", { name: "更新", exact: true })).toBeDisabled();
    });

    await test.step("失敗したプラグインのカードに理由を出し、ほかのものは更新を終える", async () => {
      await expect(reload.getByText(/^1\.2\.0 に更新できませんでした。/)).toBeVisible({ timeout: 60_000 });
      await expect(daemon.getByText("v1.1.0", { exact: true })).toBeVisible();
      await expect(daemon.getByRole("button", { name: "更新", exact: true })).toHaveCount(0);
      await expect(main.getByRole("button", { name: "すべて更新（1）" })).toBeEnabled();
      await expect(reload.getByRole("button", { name: "更新", exact: true })).toBeEnabled();
    });
  });

  test("更新できるプラグインが無いときは、ボタンを出さない", async ({ page, hub }) => {
    await addPlugin(hub, plugin("e2e-daemon"));
    await hub.gh.set({ answers: catalogWith({ plugins: [listedPlugin({ id: "e2e-daemon", name: "E2E daemon" })] }) });
    await page.goto("/#/plugins");
    await page.getByRole("main").getByRole("button", { name: "再読み込み" }).click();
    // Shown in 「探す」 once the catalog has been read: before it, there would be no button anyway.
    await expect(card(page, "E2E daemon")).toBeVisible({ timeout: 30_000 });
    await expect(card(page, "E2E daemon").getByRole("button", { name: "入れている" })).toBeVisible();
    await expect(page.getByRole("button", { name: /すべて更新/ })).toHaveCount(0);
    await expect(await installedCard(page, "E2E daemon")).toBeVisible();
  });
});

test.describe("探す", () => {
  test.beforeEach(() => test.skip(!takesComponents(), NEEDS_COMPONENTS));
  // The first reading fails: no list has been read yet.
  test.use({ hubOptions: { gh: [{ args: READ_CATALOG, stderr: "HTTP 502: Bad Gateway\n", exitCode: 1 }] } });

  test("ジャンルで絞り込み、使えない API の理由を出し、頼む操作のあるプラグインは確かめてから入れる", async ({ page, hub }) => {
    // Paused: the clock would go on with real time, and a slow machine would pass 150 seconds before the test looks.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1_000);
    await page.goto("/#/plugins");
    const main = page.getByRole("main");
    const found = page.getByRole("tabpanel");

    await test.step("一覧をまだ読めていないときと、読んでいるときの文", async () => {
      await expect(found.getByText("一覧をまだ読めていません。")).toBeVisible();
      await expect(main.getByText("一覧を読めませんでした：HTTP 502: Bad Gateway")).toBeVisible();
      const release = await releasePlugin(hub, plugin("e2e-daemon"), { delayMs: 3_000 });
      const [catalog, ...files] = catalogWith({
        genres: GENRES,
        releases: [release],
        plugins: [
          listedPlugin({ id: "e2e-tool", name: "E2E 道具", genre: "devtools", description: "道具の説明" }),
          listedPlugin({ id: "e2e-future", name: "E2E 新しい", genre: "devtools", api: "1.99" }),
          listedPlugin({ id: "e2e-other", name: "E2E ほか", genre: "unknown" }),
        ],
      });
      await hub.gh.set({
        answers: [
          { ...catalog!, delayMs: 5_000 },
          ...files,
          { args: ["release", "download", "e2e-tool-v1.0.0"], stderr: "release not found\n", exitCode: 1 },
          // Longer than the test waits: the screen gives up first (page.clock).
          { args: ["release", "download", "e2e-other-v1.0.0"], delayMs: 60_000 },
        ],
      });
      await main.getByRole("button", { name: "再読み込み" }).click();
      await expect(found.getByText("一覧を読んでいます…")).toBeVisible();
    });

    const names = () => found.getByRole("button", { name: /の詳細を開く$/ });
    await test.step("ジャンルを選ぶと、そのジャンルのプラグインだけを出す", async () => {
      await expect(names()).toHaveCount(4, { timeout: 30_000 });
      const genres = main.getByRole("radiogroup", { name: "ジャンル" });
      await expect(genres.getByRole("radio")).toHaveText(["すべて", "連携", "開発ツール", "見た目"]);
      await genres.getByRole("radio", { name: "開発ツール" }).click();
      await expect(names()).toHaveCount(2);
      await expect(card(page, "E2E 道具")).toBeVisible();
      await expect(card(page, "E2E 新しい")).toBeVisible();
      await genres.getByRole("radio", { name: "すべて" }).click();
      await expect(names()).toHaveCount(4);
    });

    await test.step("この Gasho が対応しない API のプラグインは、理由を出して「入れる」を押せなくする", async () => {
      const future = card(page, "E2E 新しい");
      await expect(future.getByText("この Gasho では使えません（プラグインの API 1.99 が要ります）。")).toBeVisible();
      await expect(future.getByRole("button", { name: "入れる" })).toBeDisabled();
      await expect(card(page, "E2E 道具").getByRole("button", { name: "入れる" })).toBeEnabled();
    });

    await test.step("キーボードで開いた確かめのダイアログを閉じると、押した「入れる」にフォーカスが戻る", async () => {
      const add = card(page, "E2E daemon").getByRole("button", { name: "入れる" });
      await add.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "E2E daemon を入れますか？" });
      await dialog.getByRole("button", { name: "やめる" }).click();
      await expect(dialog).toBeHidden();
      // The dialog gives the focus back on a timer of 0 ms, which the paused clock holds.
      await page.clock.runFor(1);
      await expect(add).toBeFocused();
    });

    await test.step("確かめのダイアログは、版・説明・頼む操作を出し、「入れる」で閉じて入れる", async () => {
      await card(page, "E2E daemon").getByRole("button", { name: "入れる" }).click();
      const dialog = page.getByRole("dialog", { name: "E2E daemon を入れますか？" });
      await expect(dialog.getByText("v1.0.0　E2E テストで、daemon の部分の状態を出す")).toBeVisible();
      await expect(dialog.getByRole("list", { name: "Gasho に頼む操作" }).getByRole("listitem")).toHaveText(["セッションに発言を送る", "セッションを起動する"]);
      await expect(dialog.getByText("入れると、すぐに有効になります。コマンド・リポジトリのファイル・GitHub・セッションについて、できるのは上に挙げたことだけです。セッションと worktree の一覧は、どのプラグインも読めます。")).toBeVisible();
      await expect(dialog.getByText("working server で動く部分は、すべての working server で動かします（あとから登録したものでも）。")).toBeVisible();
      await dialog.getByRole("button", { name: "入れる", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(card(page, "E2E daemon").getByRole("button", { name: "入れています" })).toBeDisabled();
      await expect(card(page, "E2E daemon").getByRole("button", { name: /^(入れました|入れている)$/ })).toBeVisible({ timeout: 60_000 });
      const detail = await installedPlugin(page, "E2E daemon");
      await expect(detail.getByRole("button", { name: "無効にする", exact: true })).toBeVisible();
      await expect(detail.getByText(/^開発中/)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(detail).toBeHidden();
      await page.getByRole("tab", { name: /^探す/ }).click();
    });

    await test.step("取ってこられなかったときは、カードに理由を出す", async () => {
      // Asks Gasho to do nothing: added at once, without the dialog.
      await card(page, "E2E 道具").getByRole("button", { name: "入れる" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(card(page, "E2E 道具").getByText("リリース e2e-tool-v1.0.0 が見つかりません。カタログを読み直してください。")).toBeVisible({ timeout: 30_000 });
      await expect(card(page, "E2E 道具").getByRole("button", { name: "入れる" })).toBeEnabled();
    });

    await test.step("入れるのは 150 秒待って答えが無ければ諦める", async () => {
      const other = card(page, "E2E ほか");
      await other.getByRole("button", { name: "入れる" }).click();
      await expect(other.getByRole("button", { name: "入れています" })).toBeDisabled();
      await page.clock.fastForward("02:29");
      await expect(other.getByRole("button", { name: "入れています" })).toBeDisabled();
      await page.clock.fastForward("00:02");
      await expect(other.getByText("応答がありませんでした。")).toBeVisible();
      await expect(other.getByRole("button", { name: "入れる" })).toBeEnabled();
    });
  });
});
