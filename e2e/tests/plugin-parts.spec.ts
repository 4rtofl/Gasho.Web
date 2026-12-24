// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a plugin's component adds to Gasho's screen (docs/plugins.md): the sidebar's item, a page, the session header's
// buttons, a panel, a home tile, the end of the conversation, the line under the chat box, a worktree's tab and screen,
// the view of a file attached in the conversation, the bottom of the latest reply's card; what shows when the plugin is
// not there or disabled, or gives no tree; and a page in a window of its own (4rtofl/Gasho.Epic#316). The plugin is
// e2e/plugins/e2e-parts, linked before the Gasho server starts, whose component the test plays (plugin-play.ts).
import type { BrowserContext } from "@playwright/test";
import { type FakeDaemon, fakeSession, type GashoHub, runsGo, textEntry } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { installedPlugin, plugin, showHeader, sidebar } from "./plugin-helpers.ts";
import { type Component, play, tree2, WORKTREE_TABS } from "./plugin-play.ts";
import { onPhone } from "./screen.ts";

const SESSION = "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7d10";
const FOLDER = "/work/app";

/**
 * A working server with one session in the worktree of the branch feat/1-x; `turns`: one that lists the turns, so that
 * the session screen shows its pages, with the cards.
 */
function machine(hub: GashoHub, turns = false): Promise<FakeDaemon> {
  return hub.fakeDaemon({
    name: "mac",
    turns,
    sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業", gitBranch: "feat/1-x", worktree: { path: FOLDER, repo: FOLDER, branch: "feat/1-x" } })],
    transcripts: { [SESSION]: [textEntry("user", "こんにちは"), textEntry("assistant", "はい、どうぞ。")] },
  });
}

/** What the test decides of the component as it goes. */
interface Playing {
  /** Why the page has no tree. */
  broken?: string;
  /** Answers the press of 「E2E 押す」. */
  fail?: () => void;
}

/** The component of e2e-parts: something in each place, which says what it was given. */
function parts(machine: string, playing: Playing = {}): Component {
  const session = { machine, sessionId: SESSION };
  const target = { tag: "open", val: { tag: "session", val: session } } as const;
  return {
    permissions: ["session.input"],
    contributes: {
      ...WORKTREE_TABS.contributes,
      page: [{ id: "notes", label: "E2E メモ" }],
      homeTile: [{ id: "tile", label: "E2E タイル", size: "small", after: "operations" }],
      sessionHeader: [{ id: "session-header" }],
      sessionPanel: [{ id: "notes", label: "E2E パネル", title: "E2E のパネルを開く" }],
      conversationEnd: [{ id: "end" }],
      replyCardEnd: [{ id: "card" }],
      composerFooter: [{ id: "footer" }],
      sessionFooter: [{ id: "right" }],
      answerSelection: [{ id: "selection" }],
      attachmentViewer: [{ id: "attached", extensions: ["png"] }],
    },
    tree: (asked) => {
      const { place, view, sessionId } = asked;
      if (place === "worktree-tabs" || place === "worktree-view") return WORKTREE_TABS.tree(asked);
      if (place === "page" && playing.broken !== undefined) return { error: playing.broken };
      return tree2((t) => {
        switch (place) {
          case "page":
            return t.column([
              t.text(`ページの引数 ${view?.params?.tag ?? "なし"}`),
              t.add("button", { label: "セッションを開く", press: target }),
              t.add("link", { label: "セッションへのリンク", press: target }),
            ]);
          case "home-tile":
            return t.text("タイルの中身");
          case "session-header":
            return t.row([
              t.add("button", { label: "E2E ページ", press: { tag: "open", val: { tag: "page", val: { id: "notes", params: [["tag", "ヘッダー"]] } } } }),
              t.add("button", { label: "E2E リンク", press: { tag: "open", val: { tag: "url", val: "https://example.com/e2e-parts" } } }),
              t.button("E2E 押す", "fail"),
              t.add("button", { label: "E2E 無いパネル", press: { tag: "open", val: { tag: "session-panel", val: { session, panel: "nothing", params: [] } } } }),
            ]);
          case "session-panel":
            return t.column([t.text(`パネルのセッション ${sessionId}`), t.button("続けてと送る", "send")]);
          case "answer-selection":
            return t.text(`選んだ文 ${view?.selectedText}、前 ${view?.textBefore}、後 ${view?.textAfter}`);
          case "attachment-viewer":
            return t.text(`添付 ${view?.attachment?.name} ${sessionId}`);
          case "composer-footer":
            return t.text("入力欄の下");
          case "session-footer":
            return t.text("フッター右");
          default:
            return t.text(`${place} ${sessionId}`);
        }
      });
    },
    handle: ({ action }) => {
      if (action === "send") return [{ type: "send-input", ...session, text: "続けて" }];
      return new Promise((resolve) => {
        playing.fail = () => resolve({ error: "押せませんでした" });
      });
    },
  };
}

const playParts = (context: BrowserContext, d: FakeDaemon, playing?: Playing) => play(context, { "e2e-parts": parts(d.machineId, playing) }, [d.machineId]);

/** Selects "どうぞ" in Claude's answer, and says where the bottom of the selection is. */
const SELECT_DOUZO = `(() => {
  const walker = document.createTreeWalker(document.querySelector("[data-answer]"), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const at = n.nodeValue.indexOf("どうぞ");
    if (at < 0) continue;
    document.getSelection().setBaseAndExtent(n, at, n, at + 3);
    return document.getSelection().getRangeAt(0).getBoundingClientRect().bottom;
  }
  throw new Error("回答がありません");
})()`;

const sessionUrl = (d: FakeDaemon, more = "") => `/#/s/${encodeURIComponent(d.machineId)}/${SESSION}${more}`;
const worktreeUrl = (d: FakeDaemon, more = "") => `/#/w/${encodeURIComponent(d.machineId)}/${encodeURIComponent(FOLDER)}${more}`;

test.describe("部品", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("サイドバーの項目・ページ・ホームのタイル・worktree のタブと画面", async ({ page, hub, context }) => {
    const d = await machine(hub);
    await playParts(context, d);
    await page.goto("/");
    const main = page.getByRole("main");

    await test.step("ホームのタイルを、after に書いたタイルのあとに置く", async () => {
      await expect(main.getByRole("heading", { name: "E2E タイル" })).toBeVisible();
      await expect(main.getByText("タイルの中身")).toBeVisible();
      const titles = await main.getByRole("heading", { level: 2 }).allTextContents();
      expect(titles.indexOf("E2E タイル")).toBe(titles.indexOf("最近の操作") + 1);
    });

    await test.step("サイドバーの項目は、ホームと端末のあいだに出す", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "E2E メモ" })).toBeVisible();
      const names = await nav.getByRole("button").allInnerTexts();
      const at = names.findIndex((n) => n.startsWith("E2E メモ"));
      expect(names.slice(at - 1, at + 2).map((n) => n.split("\n")[0])).toEqual(["ホーム", "E2E メモ", "端末"]);
    });

    await test.step("押すとそのページを開き、項目を選んだ状態で出す", async () => {
      await (await sidebar(page)).getByRole("button", { name: "E2E メモ" }).click();
      await expect(page).toHaveURL(/#\/p\/e2e-parts\/notes$/);
      await expect(main.getByRole("heading", { name: "E2E メモ", level: 1 })).toBeVisible();
      await expect(main.getByText("ページの引数 なし")).toBeVisible();
      await expect((await sidebar(page)).getByRole("button", { name: "E2E メモ" })).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
    });

    await test.step("worktree のタブを、セッションのタブのあとに出し、押すとプラグインの画面を出す", async () => {
      await page.goto(sessionUrl(d));
      const tabs = page.getByRole("navigation", { name: "この worktree のセッション" });
      const tab = tabs.getByRole("button", { name: "E2E タブ 2" });
      await tab.click();
      await expect(page).toHaveURL(/#\/w\/.+\/p\/e2e-parts\/view\?n=1$/);
      await expect(main.getByText(`worktree の画面 ${FOLDER} 1`)).toBeVisible();
      await expect(tab).toHaveAttribute("aria-current", "page");
      // exact: the tab's button that removes the session is named "作業 を削除".
      await expect(tabs.getByRole("button", { name: "作業", exact: true })).toBeVisible();
      // The button that hides a session's header is there only while a session is open.
      await expect(page.getByRole("button", { name: /^ヘッダーを(隠す|表示)$/ })).toHaveCount(0);
    });

    await test.step("無い画面のタブは、そのことを出す", async () => {
      await page.getByRole("navigation", { name: "この worktree のセッション" }).getByRole("button", { name: "E2E 無い画面" }).click();
      await expect(main.getByText("この画面はありません。")).toBeVisible();
    });
  });

  test("会話の添付は、拡張子が合う view があるときだけ押せ、押すとダイアログで view が開く", async ({ page, hub, context }) => {
    const dir = `/Users/e2e/.local/share/gasho/attachments/${SESSION}`;
    const shot = `${dir}/20261208T090000-1-shot.png`;
    const d = await hub.fakeDaemon({
      name: "mac",
      sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })],
      transcripts: { [SESSION]: [textEntry("user", `見て\n\n@${shot}\n@${dir}/20261208T090000-2-notes.pdf`)] },
    });
    await playParts(context, d);
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");
    const chip = main.getByRole("button", { name: "shot.png" });
    await expect(chip).toBeVisible();
    await expect(main.getByText("notes.pdf", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "notes.pdf" })).toHaveCount(0);

    await chip.click();
    const dialog = page.getByRole("dialog", { name: "shot.png" });
    await expect(dialog.getByText(`添付 shot.png ${SESSION}`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("セッションのヘッダーの項目・パネル・会話の末尾・入力欄の下・Footer", async ({ page, hub, context, isMobile }) => {
    const d = await machine(hub);
    const playing: Playing = {};
    await playParts(context, d, playing);
    await context.route("https://example.com/**", (r) => r.fulfill({ contentType: "text/plain", body: "e2e" }));
    const opened: string[] = [];
    context.on("page", (p) => opened.push(p.url()));
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");

    await test.step("会話の末尾に、最後の発言のあとで部品を出す。入力欄の下にも出す", async () => {
      const end = main.getByText(`conversation-end ${SESSION}`);
      await expect(end).toBeVisible();
      await expect(main.getByText("入力欄の下", { exact: true })).toBeVisible();
      // The footer of the session's screen: on its right, after the memory.
      const footer = page.getByTestId("session-footer");
      const right = footer.getByText("フッター右");
      await expect(right).toBeInViewport({ ratio: 0.99 });
      if (!isMobile) expect((await footer.getByText("mac メモリ").boundingBox())!.x).toBeLessThan((await right.boundingBox())!.x);
      const last = (await main.getByText("はい、どうぞ。").boundingBox())!;
      const box = (await end.boundingBox())!;
      const input = (await chatBox(page).boundingBox())!;
      expect(last.y).toBeLessThan(box.y);
      expect(box.y).toBeLessThan(input.y);
    });

    await test.step("狭い Footer では右側のプラグイン部品を1行のまま省く", async () => {
      const footer = page.getByTestId("session-footer");
      const right = footer.getByText("フッター右");
      const rightBox = (await right.boundingBox())!;
      const memory = (await footer.getByText(isMobile ? "MEM" : "mac メモリ").boundingBox())!;
      const line = (await footer.boundingBox())!;
      const narrow = Math.ceil(memory.x + memory.width - line.x + rightBox.width / 2 + 8);
      // With room for a part of it on the line, then with less room than it has words.
      const room = () => footer.evaluate((el) => el.lastElementChild!.clientWidth);
      for (const less of [async () => 0, async () => (await room()) - rightBox.width / 2]) {
        const width = Math.ceil(narrow - (await less()));
        await footer.evaluate((el, px) => (el as unknown as { style: { width: string } }).style.width = px, `${width}px`);
        await expect(right).not.toBeInViewport();
        const at = (await right.boundingBox())!;
        expect([at.width, at.height]).toEqual([rightBox.width, rightBox.height]);
      }
      await footer.evaluate((el) => (el as unknown as { style: { width: string } }).style.width = "");
    });

    await test.step("回答の文を選ぶと、選んだ範囲の下に部品を出し、Esc で消す", async () => {
      // As a long press on a phone or a double click selects a word.
      const bottom = await page.evaluate<number>(SELECT_DOUZO);
      const part = page.getByText("選んだ文 どうぞ、前 はい、、後 。");
      await expect(part).toBeVisible();
      expect((await part.boundingBox())!.y).toBeGreaterThan(bottom);
      await page.keyboard.press("Escape");
      await expect(part).toBeHidden();
    });

    await test.step("ラベルのあるパネルは、ヘッダーのボタンから開き、開いているあいだ選んだ状態で出す", async () => {
      await showHeader(page);
      await main.getByRole("button", { name: "E2E パネル" }).click();
      await expect(page).toHaveURL(/\/p\/e2e-parts\/notes$/);
      await expect(page.getByText(`パネルのセッション ${SESSION}`)).toBeVisible();
      // On a phone, the panel takes the session's place, header and all.
      if (!isMobile) await expect(main.getByRole("button", { name: "E2E パネル" })).toHaveAttribute("aria-pressed", "true");
    });

    await test.step("押したことの答えで、セッションに発言を送る", async () => {
      await page.getByRole("button", { name: "続けてと送る" }).click();
      expect(await d.waitFor("session.input")).toMatchObject({ sessionId: SESSION, text: "続けて", via: "e2e-parts" });
      await page.goBack();
      await expect(page.getByText(`パネルのセッション ${SESSION}`)).toBeHidden();
    });

    await test.step("無いパネルを開くボタンは、パネルにそのことを出す", async () => {
      await showHeader(page);
      await main.getByRole("link", { name: "E2E 無いパネル" }).click();
      await expect(page.getByText("このパネルはありません。")).toBeVisible();
      await page.goBack();
    });

    await test.step("ページを開くボタンは、そのページを引数つきで開く", async () => {
      await showHeader(page);
      await main.getByRole("link", { name: "E2E ページ" }).click();
      await expect(main.getByText("ページの引数 ヘッダー")).toBeVisible();
      await page.goBack();
    });

    await test.step("URL を開くボタンは、新しいタブで開く", async () => {
      const popup = context.waitForEvent("page");
      await showHeader(page);
      await main.getByRole("link", { name: "E2E リンク" }).click();
      await (await popup).close();
      expect(opened).toEqual(["https://example.com/e2e-parts"]);
    });

    await test.step("component に知らせるボタンは、終わるまで押せなくし、失敗したときは理由を出す", async () => {
      await showHeader(page);
      const button = main.getByRole("button", { name: "E2E 押す" });
      await button.click();
      await expect(button).toBeDisabled();
      await expect.poll(() => playing.fail).toBeDefined();
      playing.fail?.();
      await expect(main.getByText("押せませんでした")).toBeVisible();
      await expect(button).toBeEnabled();
    });
  });
});

test.describe("使えないとき", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("入っていない・無いページ・無効なプラグインの場所に、そのことを出す", async ({ page, hub, context }) => {
    const d = await machine(hub);
    await playParts(context, d);
    const main = page.getByRole("main");

    await test.step("入っていないプラグインのページ・パネル・worktree の画面", async () => {
      await page.goto("/#/p/e2e-none/notes");
      await expect(main.getByRole("heading", { name: "e2e-none" })).toBeVisible();
      await expect(main.getByText("このプラグインは、Gasho サーバーに入っていません。")).toBeVisible();
      await page.goto(sessionUrl(d, "/p/e2e-none/notes"));
      await expect(page.getByText("このプラグインは、Gasho サーバーに入っていません。")).toBeVisible();
      await page.goto(worktreeUrl(d, "/p/e2e-none/view"));
      await expect(main.getByText("このプラグインは、Gasho サーバーに入っていません。")).toBeVisible();
      await main.getByRole("link", { name: "プラグインの画面" }).click();
      await expect(page).toHaveURL(/#\/plugins$/);
    });

    await test.step("無いページ", async () => {
      await page.goto("/#/p/e2e-parts/nothing");
      await expect(main.getByText("このページはありません。")).toBeVisible();
    });

    await test.step("無効にしたプラグインのページ・パネル・worktree の画面", async () => {
      await page.goto("/#/plugins");
      const detail = await installedPlugin(page, "E2E 部品");
      await detail.getByRole("button", { name: "無効にする", exact: true }).click();
      await expect(detail.getByRole("button", { name: "有効にする", exact: true })).toBeVisible();
      await page.goto("/#/p/e2e-parts/notes");
      await expect(main.getByText("E2E 部品 は無効になっています。")).toBeVisible();
      await page.goto(sessionUrl(d, "/p/e2e-parts/notes"));
      await expect(page.getByText("E2E 部品 は無効になっています。")).toBeVisible();
      await page.goto(worktreeUrl(d, "/p/e2e-parts/view"));
      await expect(main.getByText("E2E 部品 は無効になっています。")).toBeVisible();
    });
  });

  test("入っているプラグインのページを開くと、読み込むまで「入っていません」と出さない", async ({ page, hub, context }) => {
    await playParts(context, await machine(hub));
    // Browser code as text: e2e/tsconfig.json has no DOM types.
    await page.addInitScript({
      content: `new MutationObserver(() => {
        if (document.documentElement.innerText.includes("Gasho サーバーに入っていません")) window.e2eNotInstalled = true;
      }).observe(document, { subtree: true, childList: true, characterData: true });`,
    });
    await page.goto("/#/p/e2e-parts/notes");
    await expect(page.getByText("ページの引数 なし")).toBeVisible();
    expect(await page.evaluate("window.e2eNotInstalled ?? false")).toBe(false);
  });

  test("木が返らないと、その場所に理由を出し、ほかの画面は動き続ける", async ({ page, hub, context }) => {
    const playing: Playing = { broken: "ページが壊れました" };
    await playParts(context, await machine(hub), playing);
    const main = page.getByRole("main");
    await page.goto("/#/p/e2e-parts/notes");
    await expect(main.getByText("ページが壊れました")).toBeVisible();

    await (await sidebar(page)).getByRole("button", { name: "ホーム" }).click();
    await expect(main.getByText("タイルの中身")).toBeVisible();

    playing.broken = undefined;
    await (await sidebar(page)).getByRole("button", { name: "E2E メモ" }).click();
    await expect(main.getByText("ページの引数 なし")).toBeVisible();
  });
});

test.describe("別ウィンドウ", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("ページの上の帯のボタンで、ページだけを別ウィンドウに開き、そこからのセッションは Gasho のウィンドウで開く", async ({ page, hub, context }) => {
    test.skip(onPhone(page), "別ウィンドウのボタンは、パソコンの幅でだけ出す");
    const d = await machine(hub);
    await playParts(context, d);
    await page.goto("/#/p/e2e-parts/notes?tag=%E6%A8%AA");
    const popups: unknown[] = [];
    page.on("popup", (p) => popups.push(p));
    const button = page.getByRole("button", { name: "別ウィンドウで開く" });
    const [popup] = await Promise.all([page.waitForEvent("popup"), button.click()]);

    await test.step("別ウィンドウには、サイドバーも帯も出さず、ページだけを出す", async () => {
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=%E6%A8%AA$/);
      await expect(popup.getByRole("heading", { name: "E2E メモ", level: 1 })).toBeVisible();
      await expect(popup.getByText("ページの引数 横")).toBeVisible();
      await expect(popup.getByRole("navigation", { name: "メニュー" })).toHaveCount(0);
      await expect(popup.getByRole("button", { name: "別ウィンドウで開く" })).toHaveCount(0);
      await expect(popup).toHaveTitle("E2E 部品 - Gasho");
    });

    await test.step("もう一度押しても、新しいウィンドウを開かず、開いているウィンドウを読み込み直さない", async () => {
      await popup.evaluate(() => {
        (globalThis as unknown as { e2eMark: string }).e2eMark = "そのまま";
      });
      await button.click();
      // A window that opened would have shown by now; none should.
      await page.waitForTimeout(500);
      expect(popups).toHaveLength(1);
      expect(context.pages()).toHaveLength(2);
      expect(await popup.evaluate(() => (globalThis as unknown as { e2eMark?: string }).e2eMark)).toBe("そのまま");
    });

    const session = new RegExp(`#/s/${encodeURIComponent(d.machineId)}/${SESSION}$`);
    await test.step("別ウィンドウでセッションを開く部品（button）を押すと、元のウィンドウにセッションが開き、別ウィンドウはページのまま", async () => {
      await popup.getByRole("link", { name: "セッションを開く" }).click();
      await expect(page).toHaveURL(session);
      await expect(page.getByRole("main").getByText("はい、どうぞ。")).toBeVisible();
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
      await expect(popup.getByText("ページの引数 横")).toBeVisible();
    });

    await test.step("別ウィンドウのセッションへのリンク（link）も、元のウィンドウで開く", async () => {
      await page.evaluate('location.hash = "#/"');
      await expect(page).toHaveURL(/#\/$/);
      await popup.getByRole("link", { name: "セッションへのリンク" }).click();
      await expect(page).toHaveURL(session);
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
    });

    await test.step("元のウィンドウを閉じてからセッションを開くと、Gasho の新しいウィンドウで開く", async () => {
      await page.close();
      const [other] = await Promise.all([context.waitForEvent("page"), popup.getByRole("link", { name: "セッションを開く" }).click()]);
      await expect(other).toHaveURL(session);
      await expect(other.getByRole("navigation", { name: "メニュー" })).toBeVisible();
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
    });
  });

});

test.describe("返答のカードの下端", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("最新の返答のカードの下端に view を出す", async ({ page, hub, context }) => {
    test.skip(!runsGo("hub"), "やりとりの一覧を中継する Go の gasho-hub（GASHO_E2E_HUB_BIN）が要る");
    const d = await machine(hub, true);
    await playParts(context, d);
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");
    const card = main.getByRole("article", { name: "AI の返答" });
    await expect(card.getByText("はい、どうぞ。")).toBeVisible();
    await expect(card.getByText(`reply-card-end ${SESSION}`)).toBeVisible();
    // Below the card's body, above the chat box.
    const answer = (await card.getByText("はい、どうぞ。").boundingBox())!;
    const part = (await card.getByText(`reply-card-end ${SESSION}`).boundingBox())!;
    expect(answer.y).toBeLessThan(part.y);
    expect(part.y).toBeLessThan((await chatBox(page).boundingBox())!.y);
  });

});
