// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen (4rtofl/Gasho.Epic#337): a registration code and its time in the dialog of a section's 「＋」, the
// command that registers a working server, the cards of the working servers (connected or not) and the list of the
// browsers, renaming and revoking them from a card's 「…」, and what a revoked working server leaves in the sidebar and
// in the commands sent to it (#98).
import type { Browser, Locator, Page } from "@playwright/test";
import { fakeSession, type GashoHub } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { closeSidebar, openSidebar } from "./screen.ts";

/** A working server's card, or a browser's line in the list of the browsers. */
const deviceOf = (page: Page, name: string): Locator =>
  page.getByRole("main").getByRole("article", { name, exact: true }).or(page.getByRole("list", { name: "ブラウザ" }).getByRole("listitem", { name, exact: true }));
/** Picks an item of a card's 「…」. */
async function fromMenu(page: Page, name: string, item: string): Promise<void> {
  await deviceOf(page, name).getByRole("button", { name: "その他の操作" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}
/** The registration code shown (ABCD-2345). */
const codeOf = (page: Page) => page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
/** The time left of the code shown (あと 9:59). */
const leftOf = (page: Page) => page.getByText(/^あと \d+:\d\d$/);

/** Opens the dialog of a section's 「＋」, which issues a code at once. */
async function register(page: Page, what: "ブラウザ" | "working server"): Promise<Locator> {
  await page.getByRole("button", { name: what === "ブラウザ" ? "ブラウザを登録" : "working server を登録" }).click();
  const dialog = page.getByRole("dialog", { name: "端末を登録" });
  await expect(codeOf(page)).toBeVisible();
  return dialog;
}

/** Another browser, registered, on the 端末 screen. */
async function otherBrowser(browser: Browser, hub: GashoHub): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL: hub.screenUrl });
  await context.addCookies([await hub.browserCookie("e2e-other")]);
  const page = await context.newPage();
  await page.goto("/#/devices");
  return { page, close: () => context.close() };
}

test("「＋」で開くとコードを発行し、残り時間が 1 秒ごとに減り、0 で「期限切れ」になる。「新しいコードを発行」で替わる", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#/devices");
  await register(page, "ブラウザ");
  const left = leftOf(page);
  await expect(left).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);

  const seconds = async () => {
    const m = /^あと (\d+):(\d\d)$/.exec(await left.innerText());
    if (!m) throw new Error("no time left shown");
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const first = await seconds();
  // A code lasts 10 minutes.
  expect(first).toBeGreaterThan(9 * 60);
  expect(first).toBeLessThanOrEqual(10 * 60);
  await page.clock.runFor(1000);
  expect(await seconds()).toBe(first - 1);
  await page.clock.runFor(3000);
  expect(await seconds()).toBe(first - 4);

  await page.clock.fastForward((first - 4) * 1000);
  await expect(page.getByText("期限切れ", { exact: true })).toBeVisible();

  const code = await codeOf(page).innerText();
  await page.getByRole("button", { name: "新しいコードを発行" }).click();
  await expect(codeOf(page)).not.toHaveText(code);
});

test("登録コードと残り時間は、iPhone の幅でもそれぞれ 1 行に収まる", async ({ page }) => {
  await page.goto("/#/devices");
  await register(page, "ブラウザ");
  const left = leftOf(page);
  await expect(left).toBeVisible();
  // One line each: the code is 36px high (text-3xl), the time 16px (text-xs).
  expect((await codeOf(page).boundingBox())?.height).toBeLessThan(50);
  expect((await left.boundingBox())?.height).toBeLessThan(24);
});

test("gasho-daemon の更新の失敗の文は、空白やハイフンの無い長いパスも、カードの中で折り返す", async ({ page, hub }) => {
  const error = "Error: Cannot find module '/Users/me/.nvm/versions/node/v24.11.1/lib/node_modules/@4rtofl/gasho_daemon_cli/dist/cli.js'";
  await hub.fakeDaemon({ name: "mac", capabilities: { update: { canUpdate: true, failed: { version: "0.99.0", error, at: Date.now() } } } });
  await page.goto("/#/devices/updates");
  const card = deviceOf(page, "mac");
  await expect(card.getByText(/^0\.99\.0 への更新に失敗しました/)).toBeVisible();
  const detail = card.getByText(error, { exact: true });
  await expect(detail).toBeVisible();
  expect(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const main = page.getByRole("main");
  expect(await main.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("working server を登録するコマンドを押すと、そのコマンドがコピーされる", async ({ page, hub }) => {
  // The clipboard is the browser's: what the page hands it is kept here instead.
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(globalThis, "e2eCopied", { value: copied });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void copied.push(text) } });
  });
  await page.goto("/#/devices");
  const dialog = await register(page, "working server");
  const code = await codeOf(page).innerText();
  const command = `curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh -s -- --server ${hub.url} --code ${code}`;
  await dialog.getByRole("button", { name: command }).click();
  await expect.poll(() => page.evaluate("globalThis.e2eCopied")).toEqual([command]);
});

test("working server のカードに「接続中」「オフライン」を出し、ブラウザの一覧でこのブラウザに「この端末」を出す", async ({ page, hub }) => {
  const mac = await hub.fakeDaemon({ name: "mac" });
  await hub.fakeDaemon({ name: "linux" });
  await page.goto("/#/devices");
  const main = page.getByRole("main");
  await expect(main.getByRole("article").filter({ hasText: /^(mac|linux)/ })).toHaveCount(2);
  await expect(deviceOf(page, "e2e-browser")).toContainText("この端末");
  await expect(page.getByRole("list", { name: "ブラウザ" }).getByRole("listitem")).toHaveCount(1);
  await expect(deviceOf(page, "mac")).toContainText("接続中");

  await mac.disconnect();
  await expect(deviceOf(page, "mac")).toContainText("オフライン");
  await expect(deviceOf(page, "linux")).toContainText("接続中");
});

test("「…」の「名前を変更」は今の名前を選んだダイアログで名前を変え、「登録を取り消す」はダイアログで確かめてから取り消す", async ({ page, hub }) => {
  await hub.fakeDaemon({ name: "mac" });
  await hub.fakeDaemon({ name: "linux" });
  await page.goto("/#/devices");

  const rename = page.getByRole("dialog", { name: "名前を変更" });
  await fromMenu(page, "mac", "名前を変更");
  const field = rename.getByRole("textbox", { name: "名前" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("mac");
  // The whole name is selected: what is typed takes its place.
  await page.keyboard.type("  mac-mini  ");
  await page.keyboard.press("Enter");
  await expect(rename).toHaveCount(0);
  // A regular expression: a string would be compared with the spaces around the name taken away.
  await expect(deviceOf(page, "mac-mini").getByText("mac-mini", { exact: true })).toHaveText(/^mac-mini$/);

  // Closed with Esc: nothing changes.
  await fromMenu(page, "linux", "名前を変更");
  await expect(rename.getByRole("button", { name: "変更する" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(rename).toHaveCount(0);

  const revoke = page.getByRole("alertdialog");
  await fromMenu(page, "linux", "登録を取り消す");
  await expect(revoke.getByRole("heading")).toHaveText("working server「linux」の登録を取り消しますか？");
  await revoke.getByRole("button", { name: "キャンセル" }).click();
  await expect(revoke).toHaveCount(0);
  await expect(deviceOf(page, "linux")).toHaveCount(1);

  await fromMenu(page, "linux", "登録を取り消す");
  await revoke.getByRole("button", { name: "登録を取り消す" }).click();
  await expect(revoke).toHaveCount(0);
  await expect(deviceOf(page, "linux")).toHaveCount(0);
  await expect(deviceOf(page, "mac-mini")).toHaveCount(1);
});

test("この端末を取り消すと、登録の画面に戻る", async ({ page }) => {
  await page.goto("/#/devices");
  await fromMenu(page, "e2e-browser", "登録を取り消す");
  const revoke = page.getByRole("alertdialog");
  await expect(revoke.getByRole("heading")).toHaveText("このブラウザの登録を取り消しますか？");
  await expect(revoke).toContainText("いま開いているこのブラウザ（「e2e-browser」）です。");
  await revoke.getByRole("button", { name: "登録を取り消す" }).click();
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
  // The cookie is gone with it: the next visit is not registered either.
  await page.reload();
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
});

test("取り消した working server が、サイドバーと実行中の指示に残らない（#98）", async ({ page, hub, browser }) => {
  const sessionId = "6f8a0c2e-4b6d-4f1a-8c3e-5a7b9d1f3e5c";
  const mac = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId, cwd: "/work/gasho", name: "e2e-session" })] });
  const linux = await hub.fakeDaemon({ name: "linux", sessions: [fakeSession({ sessionId: "1a3c5e7a-9b2d-4f6a-8c0e-2b4d6f8a0c1e", cwd: "/work/other" })] });
  await linux.disconnect();
  // Typed into the session, but never answered: the screen waits for it.
  mac.handle("session.input", () => undefined);

  // The results of commands the page hears of: the screen of the session goes with the working server, and with it the
  // chat box that would tell the result.
  const results: { ok?: boolean; error?: string }[] = [];
  page.on("websocket", (ws) =>
    ws.on("framereceived", (f) => {
      const m = JSON.parse(String(f.payload)) as { type?: string; result?: { ok?: boolean; error?: string } };
      if (m.type === "command.result" && m.result) results.push(m.result);
    }),
  );
  await page.goto(`/#/s/${encodeURIComponent(mac.machineId)}/${sessionId}`);
  await expect(page.getByRole("heading", { name: "e2e-session" })).toBeVisible();
  const sidebar = page.getByRole("navigation", { name: "メニュー" });
  await openSidebar(page);
  await expect(sidebar.getByRole("button", { name: /^gasho/ })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: /^other/ })).toContainText("オフライン");
  await closeSidebar(page);

  const box = chatBox(page);
  await box.fill("README を読んで");
  await page.getByRole("button", { name: "送信" }).click();
  await mac.waitFor("session.input");

  const other = await otherBrowser(browser, hub);
  try {
    for (const name of ["mac", "linux"]) {
      await fromMenu(other.page, name, "登録を取り消す");
      await other.page.getByRole("alertdialog").getByRole("button", { name: "登録を取り消す" }).click();
      await expect(deviceOf(other.page, name)).toHaveCount(0);
    }
  } finally {
    await other.close();
  }

  // At once, not after the 160 s the screen waits for an answer. Only the failures: opening the session sends other
  // commands too, which are answered.
  await expect.poll(() => results.filter((r) => r.ok === false)).toEqual([{ ok: false, error: "working server の登録が外されました。" }]);
  await expect(page.getByText("このセッションは見つかりません。", { exact: false })).toBeVisible();
  await openSidebar(page);
  await expect(sidebar.getByRole("button", { name: /^gasho/ })).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: /^other/ })).toHaveCount(0);
});
