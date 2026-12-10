// What a plugin adds to Gasho's screen (docs/plugins.md): the sidebar's item and badge (P1), a page (P2), the session
// header's items (P3), a panel (P4), a home tile (P6), the end of the conversation (P13), the line under the chat box
// (P14), a worktree's tab and screen (P15), the view of a file attached in the conversation (P23), the bottom of the latest
// reply's card (P24, with the Beta feature ai-response-cards); what shows when the
// plugin is not there, disabled, or cannot be loaded; a part that throws while it is drawn; and a page in a window of
// its own (4rtofl/Gasho.Epic#316). The plugin is e2e/plugins/e2e-parts, linked before the Gasho server starts.
import type { BrowserContext } from "@playwright/test";
import type { BetaFeature } from "@gasho/protocol";
import { type FakeDaemon, fakeSession, type GashoHub, textEntry } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { card, plugin, showHeader, sidebar } from "./plugin-helpers.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";
import { mediaAnswer, PNG } from "./session-helpers.ts";

const SESSION = "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7d10";
const FOLDER = "/work/app";

/** A working server with one session in the worktree of the branch feat/1-x. */
function machine(hub: GashoHub): Promise<FakeDaemon> {
  return hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業", gitBranch: "feat/1-x", worktree: { path: FOLDER, repo: FOLDER, branch: "feat/1-x" } })],
    transcripts: { [SESSION]: [textEntry("user", "こんにちは"), textEntry("assistant", "はい、どうぞ。")] },
  });
}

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

  test("サイドバーの項目とバッジ・ページ・ホームのタイル・worktree のタブと画面", async ({ page, hub }) => {
    const d = await machine(hub);
    await page.goto("/");
    const main = page.getByRole("main");

    await test.step("ホームのタイルを、after に書いたタイルのあとに置く", async () => {
      await expect(main.getByRole("heading", { name: "E2E タイル" })).toBeVisible();
      await expect(main.getByText("タイルの中身")).toBeVisible();
      const titles = await main.getByRole("heading", { level: 2 }).allTextContents();
      expect(titles.indexOf("E2E タイル")).toBe(titles.indexOf("最近の操作") + 1);
    });

    await test.step("サイドバーの項目は、ホームと端末のあいだにバッジを付けて出す", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "E2E メモ 7" })).toBeVisible();
      const names = await nav.getByRole("button").allInnerTexts();
      const at = names.findIndex((n) => n.startsWith("E2E メモ"));
      expect(names.slice(at - 1, at + 2).map((n) => n.split("\n")[0])).toEqual(["ホーム", "E2E メモ", "端末"]);
    });

    await test.step("押すとそのページを引数つきで開き、項目を選んだ状態で出す", async () => {
      await (await sidebar(page)).getByRole("button", { name: "E2E メモ 7" }).click();
      await expect(page).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
      await expect(main.getByRole("heading", { name: "E2E メモ", level: 1 })).toBeVisible();
      await expect(main.getByText("ページの引数 横")).toBeVisible();
      await expect((await sidebar(page)).getByRole("button", { name: "E2E メモ 7" })).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
    });

    await test.step("worktree のタブを、セッションのタブのあとに出し、押すとプラグインの画面を出す", async () => {
      await page.goto(sessionUrl(d));
      const tabs = page.getByRole("navigation", { name: "この worktree のセッション" });
      const tab = tabs.getByRole("button", { name: "E2E タブ 2" });
      await tab.click();
      await expect(page).toHaveURL(/#\/w\/.+\/p\/e2e-parts\/view\?n=1$/);
      await expect(main.getByText("worktree の画面 feat/1-x 1")).toBeVisible();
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

  test("会話の添付は、拡張子が合う部品があるときだけ押せ、押すとダイアログで部品が開いて Gasho サーバーから読む", async ({ page, hub }) => {
    const dir = `/Users/e2e/.local/share/gasho/attachments/${SESSION}`;
    const shot = `${dir}/20261208T090000-1-shot.png`;
    const d = await hub.fakeDaemon({
      name: "mac",
      sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })],
      transcripts: { [SESSION]: [textEntry("user", `見て\n\n@${shot}\n@${dir}/20261208T090000-2-notes.pdf`)] },
    });
    d.handle("media.get", (msg) => (msg.path === shot ? mediaAnswer(msg, PNG, "image/png") : { type: "media", requestId: msg.requestId, notFound: true }));
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");
    const chip = main.getByRole("button", { name: "shot.png" });
    await expect(chip).toBeVisible();
    await expect(main.getByText("notes.pdf", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "notes.pdf" })).toHaveCount(0);

    await chip.click();
    const dialog = page.getByRole("dialog", { name: "shot.png" });
    const image = dialog.getByRole("img", { name: "添付 shot.png 作業" });
    await expect.poll(() => image.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("セッションのヘッダーの項目・パネル・会話の末尾・入力欄の下・Footer", async ({ page, hub, context, isMobile }) => {
    const d = await machine(hub);
    await context.route("https://example.com/**", (r) => r.fulfill({ contentType: "text/plain", body: "e2e" }));
    const opened: string[] = [];
    context.on("page", (p) => opened.push(p.url()));
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");

    await test.step("会話の末尾に、最後の発言のあとで部品を出す。入力欄の下にも出す", async () => {
      const end = main.getByText("会話の末尾 作業");
      await expect(end).toBeVisible();
      await expect(main.getByText("入力欄の下", { exact: true })).toBeVisible();
      // The footer of the session's screen (P21): "left" after the memory, the others on the right.
      const footer = page.getByTestId("session-footer");
      const left = (await footer.getByText("フッター左").boundingBox())!;
      const rightPart = footer.getByText("フッター右");
      await expect(rightPart).toBeInViewport({ ratio: 0.99 });
      const right = (await rightPart.boundingBox())!;
      expect(left.x).toBeLessThan(right.x);
      if (!isMobile) expect((await footer.getByText("mac メモリ").boundingBox())!.x).toBeLessThan(left.x);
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
      const left = (await footer.getByText("フッター左").boundingBox())!;
      const line = (await footer.boundingBox())!;
      const narrow = Math.ceil(left.x + left.width - line.x + rightBox.width / 2 + 8);
      await footer.evaluate(
        (el, width) => (el as unknown as { style: { width: string } }).style.width = width, `${narrow}px`,
      );
      await expect(right).not.toBeInViewport();
      expect((await right.boundingBox())!.height).toBe(rightBox.height);
      await footer.evaluate((el) => (el as unknown as { style: { width: string } }).style.width = "");
    });

    await test.step("回答の文を選ぶと、選んだ範囲の下に部品を出し、Esc で消す", async () => {
      // As a long press on a phone or a double click selects a word.
      const bottom = await page.evaluate<number>(SELECT_DOUZO);
      const part = page.getByText("選んだ文 どうぞ 3〜6 はい、どうぞ。 作業");
      await expect(part).toBeVisible();
      expect((await part.boundingBox())!.y).toBeGreaterThan(bottom);
      await page.keyboard.press("Escape");
      await expect(part).toBeHidden();
    });

    await test.step("panel の項目は、そのパネルを開き、開いているあいだ選んだ状態で出す", async () => {
      await showHeader(page);
      await main.getByRole("button", { name: "E2E パネル" }).click();
      await expect(page).toHaveURL(/\/p\/e2e-parts\/notes\?kind=/);
      await expect(page.getByText("種類 一覧")).toBeVisible();
      await expect(page.getByText("パネルのセッション 作業")).toBeVisible();
      // On a phone, the panel takes the session's place, header and all.
      if (!isMobile) await expect(main.getByRole("button", { name: "E2E パネル" })).toHaveAttribute("aria-pressed", "true");
    });

    await test.step("権限を書いていないプラグインは、発言を送れず、セッションを起動できない", async () => {
      await page.getByRole("button", { name: "続けてと送る" }).click();
      await expect(page.getByText("E2E 部品 には、セッションに発言を送る権限がありません（gasho-plugin.json の permissions）。")).toBeVisible();
      await page.getByRole("button", { name: "起動する" }).click();
      await expect(page.getByText("E2E 部品 には、セッションを起動する権限がありません（gasho-plugin.json の permissions）。")).toBeVisible();
      expect(d.received.filter((m) => m.type === "session.input" || m.type === "session.launch")).toEqual([]);
      await page.goBack();
      await expect(page.getByText("パネルのセッション 作業")).toBeHidden();
    });

    await test.step("無いパネルの項目は、パネルにそのことを出す", async () => {
      await showHeader(page);
      await main.getByRole("button", { name: "E2E 無いパネル" }).click();
      await expect(page.getByText("このパネルはありません。")).toBeVisible();
      await page.goBack();
    });

    await test.step("page の項目は、そのページを開く", async () => {
      await showHeader(page);
      await main.getByRole("button", { name: "E2E ページ" }).click();
      await expect(main.getByText("ページの引数 ヘッダー")).toBeVisible();
      await page.goBack();
    });

    await test.step("href の項目は、https の URL だけを新しいタブで開く", async () => {
      const popup = context.waitForEvent("page");
      await showHeader(page);
      await main.getByRole("button", { name: "E2E リンク" }).click();
      await (await popup).close();
      await main.getByRole("button", { name: "E2E http" }).click();
    });

    await test.step("onClick の項目は、終わるまで押せなくし、失敗したときは理由を出す", async () => {
      await showHeader(page);
      const button = main.getByRole("button", { name: "E2E 押す" });
      await button.click();
      await expect(button).toBeDisabled();
      await page.evaluate("window.e2ePartsFail()");
      await expect(main.getByText("押せませんでした")).toBeVisible();
      await expect(button).toBeEnabled();
      // By now the http link would have opened a tab too.
      expect(opened).toEqual(["https://example.com/e2e-parts"]);
    });
  });
});

test.describe("使えないとき", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts"), plugin("e2e-broken")] } });

  test("入っていない・無いページ・読み込めない・無効なプラグインの部品の場所に、そのことを出す", async ({ page, hub }) => {
    const d = await machine(hub);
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

    await test.step("読み込めないプラグインのページは、理由を出す", async () => {
      await page.goto("/#/p/e2e-broken/notes");
      await expect(main.getByText("読み込めませんでした：読み込みで壊れました")).toBeVisible();
    });

    await test.step("無効にしたプラグインのページ・パネル・worktree の画面", async () => {
      await page.goto("/#/plugins");
      const toggle = card(page.getByRole("region", { name: "入れたもの" }), "E2E 部品").getByRole("switch", { name: "E2E 部品 を有効にする" });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await page.goto("/#/p/e2e-parts/notes");
      await expect(main.getByText("E2E 部品 は無効になっています。")).toBeVisible();
      await page.goto(sessionUrl(d, "/p/e2e-parts/notes"));
      await expect(page.getByText("E2E 部品 は無効になっています。")).toBeVisible();
      await page.goto(worktreeUrl(d, "/p/e2e-parts/view"));
      await expect(main.getByText("E2E 部品 は無効になっています。")).toBeVisible();
    });
  });

  test("入っているプラグインのページを開くと、読み込むまで「入っていません」と出さない", async ({ page }) => {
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

  test("部品が描くときにエラーを投げると、その場所にエラーと「もう一度」を出し、ほかの画面は動き続ける", async ({ page }) => {
    await page.goto("/#/p/e2e-parts/boom");
    const main = page.getByRole("main");

    await test.step("エラーの文と「もう一度」を出す", async () => {
      await expect(main.getByText("E2E 部品 の表示でエラーが起きました。")).toBeVisible();
      await expect(main.getByRole("button", { name: "もう一度" })).toBeVisible();
    });

    await test.step("ほかの画面とプラグインのほかの部品は動き続け、プラグインの画面に理由を出す", async () => {
      await (await sidebar(page)).getByRole("button", { name: "ホーム" }).click();
      await expect(main.getByText("タイルの中身")).toBeVisible();
      await expect((await sidebar(page)).getByRole("button", { name: "E2E メモ 7" })).toBeVisible();
      await page.keyboard.press("Escape");
      await page.goto("/#/plugins");
      await expect(card(page.getByRole("region", { name: "入れたもの" }), "E2E 部品").getByText("表示でエラーが起きました：ページが壊れました")).toBeVisible();
    });

    await test.step("「もう一度」で描き直す", async () => {
      await page.goto("/#/p/e2e-parts/boom");
      await expect(main.getByRole("button", { name: "もう一度" })).toBeVisible();
      await page.evaluate(() => localStorage.setItem("e2e-parts.boom", "fixed"));
      await main.getByRole("button", { name: "もう一度" }).click();
      await expect(main.getByText("直りました")).toBeVisible();
    });
  });
});

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, that the one of a page's own
 * window (plugin-page-popout) is enabled, or not: whether gasho-hub has it, and the version of the screen it needs, are
 * gasho-hub's to test (4rtofl/Gasho.Hub#129).
 */
function popoutFeature(context: BrowserContext, enabled: boolean): Promise<void> {
  return betaFeature(context, "plugin-page-popout", enabled);
}

/** Tells every page of the context that the Beta feature `id` is enabled, or not, in place of what gasho-hub tells. */
async function betaFeature(context: BrowserContext, id: string, enabled: boolean): Promise<void> {
  const feature: BetaFeature = {
    id,
    name: id,
    description: "",
    epic: "4rtofl/Gasho.Epic#316",
    status: "trial",
    default: true,
    requires: {},
    on: enabled,
    chosen: !enabled,
    enabled,
    missing: [],
  };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; beta?: unknown };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
}

test.describe("別ウィンドウ", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("ページの上の帯のボタンで、ページだけを別ウィンドウに開き、そこからのセッションは Gasho のウィンドウで開く", async ({ page, hub, context }) => {
    test.skip(onPhone(page), "別ウィンドウのボタンは、パソコンの幅でだけ出す");
    const d = await machine(hub);
    await popoutFeature(context, true);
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
    await test.step("別ウィンドウで openSession を呼ぶと、元のウィンドウにセッションが開き、別ウィンドウはページのまま", async () => {
      await popup.getByRole("button", { name: "セッション 作業 を開く" }).click();
      await expect(page).toHaveURL(session);
      await expect(page.getByRole("main").getByText("はい、どうぞ。")).toBeVisible();
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
      await expect(popup.getByText("ページの引数 横")).toBeVisible();
    });

    await test.step("別ウィンドウのセッションへのリンクも、元のウィンドウで開く", async () => {
      await page.evaluate('location.hash = "#/"');
      await expect(page).toHaveURL(/#\/$/);
      await popup.getByRole("link", { name: "セッション 作業 へのリンク" }).click();
      await expect(page).toHaveURL(session);
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
    });

    await test.step("元のウィンドウを閉じてからセッションを開くと、Gasho の新しいウィンドウで開く", async () => {
      await page.close();
      const [other] = await Promise.all([context.waitForEvent("page"), popup.getByRole("button", { name: "セッション 作業 を開く" }).click()]);
      await expect(other).toHaveURL(session);
      await expect(other.getByRole("navigation", { name: "メニュー" })).toBeVisible();
      await expect(popup).toHaveURL(/#\/p\/e2e-parts\/notes\?tag=/);
    });
  });

  test("Beta 機能が Off なら、ページの上に帯もボタンも出さない", async ({ page, context }) => {
    await popoutFeature(context, false);
    await page.goto("/#/p/e2e-parts/notes");
    await expect(page.getByRole("main").getByText("ページの引数 なし")).toBeVisible();
    await expect(page.getByRole("button", { name: "別ウィンドウで開く" })).toHaveCount(0);
  });
});

test.describe("返答のカードの下端", () => {
  test.use({ hubOptions: { plugins: [plugin("e2e-parts")] } });

  test("ai-response-cards が On なら、最新の返答のカードの下端に部品を出し、プラグインは場所があると知る", async ({ page, hub, context }) => {
    const d = await machine(hub);
    await betaFeature(context, "ai-response-cards", true);
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");
    const card = main.getByRole("article", { name: "AI の返答" });
    await expect(card.getByText("はい、どうぞ。")).toBeVisible();
    await expect(card.getByText("カードの下端 作業 あり")).toBeVisible();
    // Below the card's body, above the chat box.
    const answer = (await card.getByText("はい、どうぞ。").boundingBox())!;
    const part = (await card.getByText("カードの下端 作業 あり").boundingBox())!;
    expect(answer.y).toBeLessThan(part.y);
    expect(part.y).toBeLessThan((await chatBox(page).boundingBox())!.y);
  });

  test("ai-response-cards が Off なら、その場所は無く、部品を出さない", async ({ page, hub, context }) => {
    const d = await machine(hub);
    await betaFeature(context, "ai-response-cards", false);
    await page.goto(sessionUrl(d));
    const main = page.getByRole("main");
    await expect(main.getByText("会話の末尾 作業")).toBeVisible();
    await expect(main.getByText(/カードの下端/)).toHaveCount(0);
    await expect(main.getByRole("article", { name: "AI の返答" })).toHaveCount(0);
  });
});
