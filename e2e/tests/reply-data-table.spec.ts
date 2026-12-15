// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The table of a reply's figures (the Beta feature reply-data-table, 4rtofl/Gasho.Epic#851): a data-table block of
// Claude's reply is EasyUI's DataTable, sorted, searched past 10 rows and shown 20 rows at a time, cards on a narrow
// screen; Off, it is a block that cannot be read. On the pages (a conversation whose turns gasho-daemon lists) and on
// the conversation drawn whole (one whose turns it does not), scrolled to its end, the screen's main box does not
// scroll (4rtofl/Gasho.Web#229).
import { readFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import type { BetaFeature } from "@gasho/protocol";
import { transcriptPage } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET } from "./screen.ts";
import { entry, openSession, scrollConversation } from "./session-helpers.ts";

type Fixture = { name: string; json: string };
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "../../apps/web/test/fixtures/reply-visuals.json"), "utf8"));
const block = (name: string) => "```gasho-ui\n" + fixtures.find((f) => f.name === name)!.json + "\n```";

/** Tells every page of the context, in place of what gasho-hub tells of the Beta features, whether reply-data-table is On. */
async function replyDataTable(context: BrowserContext, enabled: boolean): Promise<void> {
  const feature: BetaFeature = {
    id: "reply-data-table",
    name: "返答の表",
    description: "",
    epic: "4rtofl/Gasho.Epic#851",
    status: "trial",
    default: false,
    requires: {},
    on: enabled,
    chosen: true,
    enabled,
    missing: [],
  };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
}

const reply = [
  "リポジトリごとの試験を、試験の数の多い順に並べました。",
  block("ok:table-four-types"),
  "依存の版は次のとおりです。",
  block("ok:table-minimal"),
  "どちらも、見出しを押すと並べ替えられます。",
].join("\n\n");

/**
 * Opens a session whose one turn asks for the tables and answers with them: on the pages when `paged` (gasho-daemon
 * lists its turns), else drawn whole.
 */
async function openTables(page: Page, hub: Parameters<typeof openSession>[1], paged: boolean): Promise<void> {
  const ask = entry("user", [{ type: "text", text: "試験の結果と依存を表で見せて" }]);
  await openSession(page, hub, {
    transcript: [ask, entry("assistant", [{ type: "text", text: reply }])],
    setup: (daemon) =>
      daemon.handle("transcript.get", (msg) => {
        const p = transcriptPage(daemon, msg);
        if (!paged || !msg.turns || p.type !== "transcript.page") return p;
        return { ...p, turns: [{ index: 0, uuid: ask.uuid, ts: ask.ts, prompt: "試験の結果と依存を表で見せて" }] };
      }),
  });
}

const figure = (page: Page, name: string) => page.locator(`figure[data-reply-visual="data-table"][aria-label="${name}"]`);

for (const paged of [true, false]) {
  for (const width of [400, 800, 1280]) {
    test(`${paged ? "ページ表示" : "会話の全体"}・幅 ${width}：表が出て、最後まで回しても main がずれない`, async ({ page, hub, context, browserName }) => {
      test.skip(browserName !== "chromium", "幅を決めて測るのは Chromium で");
      await replyDataTable(context, true);
      await page.setViewportSize({ width, height: 900 });
      await openTables(page, hub, paged);
      const tests = figure(page, "リポジトリごとの試験");
      await expect(tests.getByRole("table", { name: "リポジトリごとの試験" })).toBeVisible();
      await expect(figure(page, "依存の版").getByRole("table", { name: "依存の版" })).toBeVisible();
      // Past 10 rows a search box, and 20 rows at first; 3 rows have neither.
      await expect(tests.getByRole("searchbox", { name: "行を検索" })).toBeVisible();
      await expect(tests.getByRole("button", { name: "さらに 4 件を表示" })).toBeVisible();
      await expect(figure(page, "依存の版").getByRole("searchbox")).toHaveCount(0);
      // A narrow table is cards, sorted by a menu.
      const cards = (await tests.locator('[role="columnheader"]').count()) === 0;
      if (width === 400) expect(cards).toBe(true);
      if (width === 1280) expect(cards).toBe(false);

      await scrollConversation(page, "bottom");
      await page.mouse.move(width / 2, 450);
      await page.mouse.wheel(0, 4000);
      await page.waitForTimeout(300);
      const main = await page.getByRole("main").evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTop: el.scrollTop }));
      await test.info().attach("main", { body: JSON.stringify({ ...main, cards }), contentType: "application/json" });
      expect(main.scrollHeight).toBeLessThanOrEqual(main.clientHeight + 1);
      expect(main.scrollTop).toBe(0);
      await tests.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: test.info().outputPath(`data-table-${paged ? "pages" : "whole"}-${width}.png`) });
    });
  }
}

test("見出しで並べ替え、検索で絞り、「さらに表示」で 20 行ずつ出す", async ({ page, hub, context, browserName }) => {
  test.skip(browserName !== "chromium", "広い画面の表の操作");
  await replyDataTable(context, true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTables(page, hub, true);
  const tests = figure(page, "リポジトリごとの試験");
  const table = tests.getByRole("table", { name: "リポジトリごとの試験" });
  const firstRepo = () => table.getByRole("row").nth(1).getByRole("cell").first();
  // defaultSort: 試験の数, most first.
  await expect(table.getByRole("columnheader", { name: "試験の数" })).toHaveAttribute("aria-sort", "descending");
  await expect(firstRepo()).toHaveText("Legacy");
  await table.getByRole("button", { name: "リポジトリ" }).click();
  await expect(table.getByRole("columnheader", { name: "リポジトリ" })).toHaveAttribute("aria-sort", "ascending");
  await expect(firstRepo()).toHaveText("Beta");
  // The sparkline's column is not sorted.
  await expect(table.getByRole("columnheader", { name: "14 日の失敗" }).getByRole("button")).toHaveCount(0);

  await expect(table.getByRole("row")).toHaveCount(21);
  await tests.getByRole("button", { name: "さらに 4 件を表示" }).click();
  await expect(table.getByRole("row")).toHaveCount(25);
  await expect(tests.getByRole("button", { name: /さらに/ })).toHaveCount(0);

  await tests.getByRole("searchbox", { name: "行を検索" }).fill("hub");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(firstRepo()).toHaveText("Hub");
  // The 4 kinds of columns.
  const cells = table.getByRole("row").nth(1).getByRole("cell");
  await expect(cells.nth(1)).toHaveText("114 件");
  await expect(cells.nth(2)).toHaveText("2 分 46 秒");
  await expect(cells.nth(3).getByRole("img")).toHaveAttribute("aria-label", /^14 日の失敗：/);
  await expect(cells.nth(4)).toHaveText("-2.1%");
  // No row is selected: no checkbox.
  await expect(tests.getByRole("checkbox")).toHaveCount(0);
  await tests.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: test.info().outputPath("data-table-search.png") });
});

test("Beta 機能 reply-data-table が Off なら、data-table のブロックは描けないブロックとして出る", async ({ page, hub, context }) => {
  await replyDataTable(context, false);
  await openTables(page, hub, true);
  const errors = page.locator("[data-reply-visual-error]");
  await expect(errors).toHaveCount(2);
  await expect(errors.first()).toContainText("「data-table」という部品はありません");
  await expect(page.locator('figure[data-reply-visual="data-table"]')).toHaveCount(0);
});
