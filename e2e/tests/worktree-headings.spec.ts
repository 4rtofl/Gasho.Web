// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho's own grouping 「手で決めた状態」 of the sidebar's worktrees (lib/grouping-manual, taken in from the plugin
// Worktree Status, 4rtofl/Gasho.Epic#221): the headings the person makes on the settings screen, and the worktrees
// dragged under them, which the Gasho server keeps for every browser (ServerInfo.headings, MachineInfo.worktreeHeadings,
// worktree.place, heading.*). What a browser kept of the plugin's (the grouping picked, the order dragged into, the
// folding) is its. The plugin still installed (a stand-in, e2e/plugins/worktree-status) is not loaded, and its card
// asks for it to be removed. A Gasho server that keeps no headings does not offer it.
import type { Browser, Locator, Page } from "@playwright/test";
import { fakeSession, type GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { drag, pointOn } from "./home-sidebar.ts";
import { installedCard, keepsHeadings, plugin, sidebar } from "./plugin-helpers.ts";
import { onPhone } from "./screen.ts";

const APP = "/work/app";

/** Two worktrees of /work/app (one waits for an answer), a folder outside a repository, and a registered repository. */
async function machine(hub: GashoHub): Promise<void> {
  const at = (n: number) => Date.now() - n * 60_000;
  await hub.fakeDaemon({
    name: "mac",
    repos: [{ path: "/work/lib", worktrees: [{ path: "/work/lib", branch: "main" }] }],
    sessions: [
      fakeSession({ sessionId: "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7e01", cwd: APP, status: "busy", gitBranch: "main", worktree: { path: APP, repo: APP, branch: "main" }, lastActivityAt: at(3) }),
      fakeSession({
        sessionId: "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7e02",
        cwd: `${APP}-1`,
        status: "waiting",
        gitBranch: "feat/1-a",
        worktree: { path: `${APP}-1`, repo: APP, branch: "feat/1-a" },
        lastActivityAt: at(1),
      }),
      fakeSession({ sessionId: "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7e03", cwd: "/work/notes", status: "idle", lastActivityAt: at(2) }),
    ],
  });
}

/**
 * The sidebar's items above the worktrees, and the buttons of the list's heading (アカウント in the drawer of a phone,
 * with a Gasho server that relays the accounts).
 */
const NOT_ROWS = new Set(["ホーム", "端末", "プラグイン", "自動処理", "Beta 機能", "設定", "アカウント", "リポジトリを clone", "最後に使った順に戻す", ""]);

/** The headings and rows of the sidebar's list of worktrees, each on one line (buttons of an icon alone left out). */
async function rows(nav: Locator): Promise<string[]> {
  return (await nav.getByRole("button").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => !NOT_ROWS.has(t));
}

/** A worktree's row, by the start of its first line. */
const row = (nav: Locator, label: string) => nav.locator("[data-sort-row]").filter({ has: nav.page().getByText(label, { exact: true }) });

async function pick(page: Page, grouping: string): Promise<void> {
  const nav = await sidebar(page);
  await nav.getByRole("button", { name: /^絞り込みと分け方/ }).click();
  await page.getByRole("menuitemradio", { name: grouping, exact: true }).click();
  await page.keyboard.press("Escape");
}

/** Moves a worktree's row with Alt+↑ (-1) or Alt+↓ (1): past the first or last row of a heading, into the next one. */
async function moveRow(page: Page, label: string, keys: ("Alt+ArrowUp" | "Alt+ArrowDown")[]): Promise<void> {
  const nav = await sidebar(page);
  await row(nav, label).getByRole("button").first().focus();
  for (const k of keys) await page.keyboard.press(k);
}

/** Closes the drawer of the sidebar on a phone, which stays open over another screen. */
async function closeSidebar(page: Page): Promise<void> {
  const drawer = page.getByRole("dialog", { name: "サイドバー" });
  if ((await drawer.count()) > 0) await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
}

/** Another browser, registered, that picked 「手で決めた状態」. */
async function otherBrowser(browser: Browser, hub: GashoHub, page: Page) {
  const context = await browser.newContext({ baseURL: hub.screenUrl, viewport: page.viewportSize(), isMobile: Boolean(page.viewportSize() && page.viewportSize()!.width < 768) });
  await context.addCookies([await hub.browserCookie("e2e-other")]);
  await context.addInitScript(() => localStorage.setItem("gasho.worktreeGrouping", JSON.stringify({ plugin: "@gasho", grouping: "manual" })));
  const other = await context.newPage();
  await other.goto("/");
  return { page: other, close: () => context.close() };
}

const ALL = ["feat/1-a app 確認", "notes", "main app", "main lib"];

test.describe("Gasho サーバーが見出しを持つとき", () => {
  test.skip(!keepsHeadings(), "見出しと入れた先を持つ gasho-hub（1.27.2 から。GASHO_E2E_HUB_BIN）が要る");

  test("「手で決めた状態」で、行を見出しへ入れ、読み込み直しても別のブラウザーでも同じ。「その他」へ戻すと外れる", async ({ page, hub, browser, isMobile }) => {
    await machine(hub);
    await page.goto("/");
    await pick(page, "手で決めた状態");

    await test.step("はじめは「進行中」「レビュー待ち」（行なし）と、すべての worktree の入った「その他」", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "絞り込みと分け方（分け方：手で決めた状態）" })).toBeVisible();
      await expect.poll(() => rows(nav)).toEqual(["進行中", "レビュー待ち", "その他", ...ALL]);
    });

    await test.step("Alt+↑ で行の無い見出しへ入れる", async () => {
      await moveRow(page, "feat/1-a", ["Alt+ArrowUp"]);
      const nav = await sidebar(page);
      await expect.poll(() => rows(nav)).toEqual(["進行中", "レビュー待ち", "feat/1-a app 確認", "その他", "notes", "main app", "main lib"]);
      await moveRow(page, "feat/1-a", ["Alt+ArrowUp"]);
      await moveRow(page, "notes", ["Alt+ArrowUp"]);
      await expect.poll(async () => rows(await sidebar(page))).toEqual(["進行中", "feat/1-a app 確認", "レビュー待ち", "notes", "その他", "main app", "main lib"]);
    });

    await test.step("読み込み直しても、別のブラウザーで開いても同じ。片方で変えると、もう片方に読み込み直さずに出る", async () => {
      await page.reload();
      await expect.poll(async () => rows(await sidebar(page))).toEqual(["進行中", "feat/1-a app 確認", "レビュー待ち", "notes", "その他", "main app", "main lib"]);
      const other = await otherBrowser(browser, hub, page);
      try {
        await expect.poll(async () => rows(await sidebar(other.page))).toEqual(["進行中", "feat/1-a app 確認", "レビュー待ち", "notes", "その他", "main app", "main lib"]);
        await moveRow(other.page, "notes", ["Alt+ArrowDown"]);
        await expect.poll(async () => rows(await sidebar(other.page))).toEqual(["進行中", "feat/1-a app 確認", "レビュー待ち", "その他", "notes", "main app", "main lib"]);
      } finally {
        await other.close();
      }
      // 「その他」 is in Gasho's order, the one used last first.
      await expect.poll(async () => rows(await sidebar(page))).toEqual(["進行中", "feat/1-a app 確認", "レビュー待ち", "その他", "notes", "main app", "main lib"]);
    });

    await test.step("ドラッグ（PC は行、スマホは右のつまみ）で「その他」へ落とすと、見出しから外れる", async () => {
      const nav = await sidebar(page);
      const from = row(nav, "feat/1-a");
      const grip = isMobile ? from.locator("[data-sort-handle]") : from.getByRole("button").first();
      const below = nav.locator("[data-sort-row]").filter({ hasText: "app" }).filter({ has: page.getByText("main", { exact: true }) });
      await drag(page, isMobile, grip, await pointOn(below, 0, -((await below.boundingBox())!.height / 2) + 2));
      // Where it lands among the rows of 「その他」 is this browser's order, and goes by where the finger holds the row.
      const after = async () => {
        const [a, b, c, ...rest] = await rows(await sidebar(page));
        return [a, b, c, ...rest.sort()];
      };
      const expected = ["進行中", "レビュー待ち", "その他", ...[...ALL].sort()];
      await expect.poll(after).toEqual(expected);
      await page.reload();
      await expect.poll(after).toEqual(expected);
    });
  });

  test("設定の画面で見出しを足す・名前を変える・並べ替える・消すと、読み込み直さずにサイドバーに出る。消した見出しの worktree は「その他」に戻る", async ({ page, hub }) => {
    await machine(hub);
    await page.goto("/");
    await pick(page, "手で決めた状態");
    await moveRow(page, "feat/1-a", ["Alt+ArrowUp"]);
    await expect.poll(async () => rows(await sidebar(page))).toEqual(["進行中", "レビュー待ち", "feat/1-a app 確認", "その他", "notes", "main app", "main lib"]);

    await closeSidebar(page);
    await page.goto("/#/settings/sidebar");
    const section = page.getByRole("region", { name: "worktree の見出し" });
    /**
     * The sidebar's rows as they are now, without loading the page again: on a computer the sidebar lists the settings'
     * categories while they are open, so 「戻る」 leaves them, and the hash comes back to them after.
     */
    const shown = async (expected: string[]) => {
      if (!onPhone(page)) await page.getByRole("button", { name: "戻る", exact: true }).click();
      await expect.poll(async () => rows(await sidebar(page))).toEqual(expected);
      await closeSidebar(page);
      if (!onPhone(page)) await page.evaluate("location.hash = '#/settings/sidebar'");
      await expect(section).toBeVisible();
    };
    await expect(section.getByRole("textbox", { name: "見出し 1 の名前" })).toHaveValue("進行中");

    await test.step("足す（Enter）・名前を変える（Enter）・↑ で並べ替える", async () => {
      await section.getByRole("textbox", { name: "新しい見出しの名前" }).fill("完了");
      await section.getByRole("textbox", { name: "新しい見出しの名前" }).press("Enter");
      await expect(section.getByRole("textbox", { name: "見出し 3 の名前" })).toHaveValue("完了");
      await section.getByRole("textbox", { name: "見出し 1 の名前" }).fill("作業中");
      await section.getByRole("textbox", { name: "見出し 1 の名前" }).press("Enter");
      await section.getByRole("button", { name: "見出し 3 を上へ" }).click();
      await expect(section.getByRole("textbox", { name: "見出し 2 の名前" })).toHaveValue("完了");
      // Emptied, a name goes back to the one before.
      await section.getByRole("textbox", { name: "見出し 1 の名前" }).fill("");
      await section.getByRole("textbox", { name: "見出し 1 の名前" }).press("Enter");
      await expect(section.getByRole("textbox", { name: "見出し 1 の名前" })).toHaveValue("作業中");
      await shown(["作業中", "完了", "レビュー待ち", "feat/1-a app 確認", "その他", "notes", "main app", "main lib"]);
    });

    await test.step("消すと、そこにあった worktree は「その他」に戻る", async () => {
      await section.getByRole("button", { name: "見出し 3 を消す" }).click();
      await expect(section.getByRole("textbox", { name: "見出し 3 の名前" })).toHaveCount(0);
      await shown(["作業中", "完了", "その他", ...ALL]);
    });
  });
});

test.describe("Worktree Status で「手で決めた状態」を選んでいたブラウザー", () => {
  test.skip(!keepsHeadings(), "見出しと入れた先を持つ gasho-hub（1.27.2 から。GASHO_E2E_HUB_BIN）が要る");
  test.use({ grouping: { plugin: "worktree-status", grouping: "manual" }, hubOptions: { plugins: [plugin("worktree-status")] } });

  test("本体の分け方で、並べ替えた順と畳んだ状態のまま出る。プラグインは読み込まず、メニューに同じ分け方を 2 つ出さない", async ({ page, hub }) => {
    await machine(hub);
    await page.addInitScript(() => {
      const key = "gasho.worktreeGrouping.worktree-status/manual";
      if (localStorage.getItem("gasho.worktreeGrouping.@gasho/manual") === null && localStorage.getItem(key) === null) {
        // As Gasho kept it once the categories were dragged: every one shown, 「その他」 too.
        localStorage.setItem(key, JSON.stringify({ categories: ["in-review", "\u001fother", "in-progress"], folded: ["in-progress"] }));
      }
    });
    await page.goto("/");
    const nav = await sidebar(page);
    await expect(nav.getByRole("button", { name: "絞り込みと分け方（分け方：手で決めた状態）" })).toBeVisible();
    await expect.poll(() => rows(nav)).toEqual(["レビュー待ち", "その他", ...ALL, "進行中"]);
    await expect(nav.getByRole("button", { name: /^進行中/ })).toHaveAttribute("aria-expanded", "false");
    await expect(nav.getByRole("button", { name: /^プラグインの見出し/ })).toHaveCount(0);
    await nav.getByRole("button", { name: /^絞り込みと分け方/ }).click();
    await expect(page.getByRole("menu").getByRole("menuitemradio")).toHaveText(["分けない", "リポジトリごと", "作業中・待機中", "手で決めた状態"]);
    await page.keyboard.press("Escape");
    await page.goto("/#/plugins");
    await expect((await installedCard(page, "Worktree Status")).getByText("Gasho の本体に取り込みました。外してください。")).toBeVisible();
  });
});

test.describe("見出しを持たない Gasho サーバー", () => {
  test.skip(keepsHeadings(), "見出しを持たない gasho-hub（1.27.2 より前）で");

  test("「手で決めた状態」をメニューにも設定の画面にも出さない", async ({ page, hub }) => {
    await machine(hub);
    await page.goto("/");
    const nav = await sidebar(page);
    await nav.getByRole("button", { name: /^絞り込みと分け方/ }).click();
    await expect(page.getByRole("menu").getByRole("menuitemradio")).toHaveText(["分けない", "リポジトリごと", "作業中・待機中"]);
    await page.keyboard.press("Escape");
    // Not the category 「サイドバー」, nor its section: #/settings/sidebar shows the first category, or on a phone the list.
    await page.goto("/#/settings/sidebar");
    await expect(page.getByRole("heading", { name: "設定", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^サイドバー\s*worktree の見出し/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "worktree の見出し" })).toHaveCount(0);
  });
});
