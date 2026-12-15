// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho's own groupings of the sidebar's worktrees (lib/worktree-groupings, taken in from the plugin Better
// WorktreeList, 4rtofl/Gasho.Epic#219): 「リポジトリごと」, which a browser that never picked one gets, and 「作業中・待機中」.
// What a browser kept of the plugin's (the grouping picked, the order dragged into, the folding) is theirs. The plugin
// still installed (a stand-in, e2e/plugins/better-worktree-list) is not loaded, and its card asks for it to be removed.
import type { Locator, Page } from "@playwright/test";
import { fakeSession, type GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { installedCard, keepsHeadings, plugin, sidebar } from "./plugin-helpers.ts";

const APP = "/work/app";

/**
 * Two worktrees of /work/app (one waits for an answer, one works), a folder outside a repository, and a registered
 * repository without sessions (/work/lib).
 */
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

async function pick(page: Page, grouping: string): Promise<void> {
  const nav = await sidebar(page);
  await nav.getByRole("button", { name: /^絞り込みと分け方/ }).click();
  await page.getByRole("menuitemradio", { name: grouping, exact: true }).click();
  await page.keyboard.press("Escape");
}

test.describe("まだ分け方を選んだことのないブラウザー", () => {
  test.use({ grouping: null });

  test("「リポジトリごと」で分け、「作業中・待機中」と「分けない」に替えられ、選んだものを覚える", async ({ page, hub }) => {
    await machine(hub);
    await page.goto("/");

    await test.step("リポジトリごとに分ける。リポジトリには「＋」が付き、リポジトリの外には付かず、行に 2 行目は出ない", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "絞り込みと分け方（分け方：リポジトリごと）" })).toBeVisible();
      await expect.poll(() => rows(nav)).toEqual(["app", "feat/1-a 確認", "main", "リポジトリの外", "notes", "lib", "main"]);
      for (const repo of ["app", "lib"]) await expect(nav.getByRole("button", { name: new RegExp(`^${repo} で新しいセッションを起動`) })).toHaveCount(1);
      await expect(nav.getByRole("button", { name: /^リポジトリの外 で新しいセッションを起動/ })).toHaveCount(0);
    });

    await test.step("「作業中・待機中」では、確認待ち・作業中・待機中・オフライン・セッションなしに分け、行の 2 行目にリポジトリ名を出す", async () => {
      await pick(page, "作業中・待機中");
      const nav = await sidebar(page);
      await expect.poll(() => rows(nav)).toEqual(["確認待ち", "feat/1-a app 確認", "作業中", "main app", "待機中", "notes", "オフライン", "セッションなし", "main lib"]);
    });

    await test.step("読み込み直しても選んだ分け方のまま。「分けない」に替えると分けずに並べ、読み込み直してもそのまま", async () => {
      await page.reload();
      await expect((await sidebar(page)).getByRole("button", { name: "絞り込みと分け方（分け方：作業中・待機中）" })).toBeVisible();
      await pick(page, "分けない");
      await page.reload();
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "絞り込みと分け方" })).toBeVisible();
      await expect(nav.getByRole("button", { name: /^確認待ち/ })).toHaveCount(0);
      await expect(nav.getByRole("button", { name: "app", exact: true })).toHaveCount(0);
    });
  });
});

test.describe("Better WorktreeList で分けていたブラウザー", () => {
  test.use({ grouping: { plugin: "better-worktree-list", grouping: "status" } });

  test("同じ分け方・並べた順・畳んだ状態で出る", async ({ page, hub }) => {
    await machine(hub);
    await page.addInitScript(() => {
      const key = "gasho.worktreeGrouping.better-worktree-list/status";
      if (localStorage.getItem("gasho.worktreeGrouping.@gasho/status") === null && localStorage.getItem(key) === null) {
        localStorage.setItem(key, JSON.stringify({ categories: ["none", "idle", "busy", "waiting", "offline"], folded: ["none"] }));
      }
    });
    await page.goto("/");
    const nav = await sidebar(page);
    await expect(nav.getByRole("button", { name: "絞り込みと分け方（分け方：作業中・待機中）" })).toBeVisible();
    // Folded, セッションなし shows no row.
    await expect.poll(() => rows(nav)).toEqual(["セッションなし", "待機中", "notes", "作業中", "main app", "確認待ち", "feat/1-a app 確認", "オフライン"]);
    await expect(nav.getByRole("button", { name: /^セッションなし/ })).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("Better WorktreeList を入れたままの Gasho", () => {
  test.use({ hubOptions: { plugins: [plugin("better-worktree-list")] }, grouping: null });

  test("プラグインを読み込まず、メニューに同じ分け方を 2 つ出さず、プラグインのカードに外すように出す", async ({ page, hub }) => {
    await machine(hub);
    await page.goto("/");
    const nav = await sidebar(page);
    await expect(nav.getByRole("button", { name: "app", exact: true })).toBeVisible();
    await expect(nav.getByRole("button", { name: /^プラグインの分け方/ })).toHaveCount(0);
    await nav.getByRole("button", { name: /^絞り込みと分け方/ }).click();
    const menu = page.getByRole("menu");
    // 「手で決めた状態」 too, with a Gasho server that keeps headings (e2e/tests/worktree-headings.spec.ts).
    await expect(menu.getByRole("menuitemradio")).toHaveText(["分けない", "リポジトリごと", "作業中・待機中", ...(keepsHeadings() ? ["手で決めた状態"] : [])]);
    await page.keyboard.press("Escape");
    await page.goto("/#/plugins");
    await expect((await installedCard(page, "Better WorktreeList")).getByText("Gasho の本体に取り込みました。外してください。")).toBeVisible();
  });
});
