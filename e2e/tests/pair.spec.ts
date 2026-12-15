// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Registering a browser on the screen: the registration screen of a browser not registered, its code and name, the codes
// the Gasho server refuses and how often it lets one try, the name it starts with, and a Gasho server that is down.
import { DatabaseSync } from "node:sqlite";
import type { Page } from "@playwright/test";
import path from "node:path";
import { fakeSession, type GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { expectConnection } from "./screen.ts";

const SESSION = "5d2a7c1e-3b4f-4e8a-9c6d-1f0e2b3a4c5d";
const WRONG_CODE = "コードが正しくないか、使用済みか、期限が切れています。";

/** The 8 boxes of the registration code. */
const codeBoxes = (page: Page) => page.getByRole("group", { name: "登録コード" }).getByRole("textbox");

/** Types a code into the boxes from the first, as it is typed by hand (the "-" is skipped). */
async function typeCode(page: Page, code: string): Promise<void> {
  await codeBoxes(page).first().click();
  await page.keyboard.type(code);
}

/** Pastes a code into the boxes, as from the clipboard. */
async function pasteCode(page: Page, code: string): Promise<void> {
  await codeBoxes(page).first().focus();
  await codeBoxes(page)
    .first()
    .evaluate((el, text) => {
      // The e2e project has no DOM types: the page's constructors, typed as far as used.
      const page = globalThis as unknown as {
        DataTransfer: new () => { setData(type: string, data: string): void };
        ClipboardEvent: new (type: string, init: object) => object;
      };
      const data = new page.DataTransfer();
      data.setData("text/plain", text);
      (el as unknown as { dispatchEvent(e: object): boolean }).dispatchEvent(new page.ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, code);
}

/** What the boxes hold, "_" for an empty one. */
async function shownCode(page: Page): Promise<string> {
  return (await codeBoxes(page).evaluateAll((els) => els.map((el) => (el as unknown as { value: string }).value || "_"))).join("");
}

/** Uses up a code, as another browser that registered with it. */
async function useCode(hub: GashoHub, code: string): Promise<void> {
  const res = await fetch(`${hub.url}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, kind: "browser", name: "other" }) });
  expect(res.status).toBe(201);
}

/** Makes the codes not used yet expire: the Gasho server's clock cannot be moved from the test. */
function expireCodes(hub: GashoHub): void {
  const db = new DatabaseSync(path.join(hub.root, "hub", "hub.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.prepare("UPDATE pairing_codes SET expires_at = 1 WHERE used_at IS NULL").run();
  } finally {
    db.close();
  }
}

// The fixture registers the context's browser; these scenarios start from one that is not.
test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

test("登録していないブラウザーで開くと登録の画面が出て、正しいコードと名前で登録するとホームが出る", async ({ page, hub }) => {
  await page.goto("/");
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();

  await typeCode(page, await hub.pairingCode());
  // The 8 characters in, the name's box has the focus; the code is not sent yet.
  await expect(page.getByLabel("この端末の名前")).toBeFocused();
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
  await page.getByLabel("この端末の名前").fill("e2e-new");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { name: "ホーム" })).toBeVisible();
  // A session's footer names this browser.
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  await page.goto(`/#/s/${encodeURIComponent(d.machineId)}/${SESSION}`);
  await expectConnection(page, true, "e2e-new");

  // Registered: the Gasho server set the cookie, and the next visit opens the home screen.
  await page.goto("/");
  await page.reload();
  await expect(page.getByRole("heading", { name: "ホーム" })).toBeVisible();
});

test("コードは 4・「-」・4 の 8 マスで、貼ると大文字で埋まり、打てない文字は入らず、8 文字そろうまでと名前が空のあいだは「登録する」を押せず、名前は 60 文字まで", async ({ page }) => {
  await page.goto("/");
  const boxes = codeBoxes(page);
  const name = page.getByLabel("この端末の名前");
  const submit = page.getByRole("button", { name: "登録する" });

  await expect(boxes).toHaveCount(8);
  await expect(page.getByRole("group", { name: "登録コード" })).toHaveText("-");
  await expect(boxes.nth(4)).toHaveAccessibleName("8 文字中 5 文字め");

  // I, L, O, 0, 1 and marks do not go in.
  await typeCode(page, "a!IbL-O0c1");
  expect(await shownCode(page)).toBe("ABC_____");
  await expect(submit).toBeDisabled();

  // Backspace empties the box, and in an empty one goes back and empties the one before.
  await page.keyboard.press("Backspace");
  expect(await shownCode(page)).toBe("AB______");
  await expect(boxes.nth(2)).toBeFocused();

  await pasteCode(page, "  abcd-ef23 ");
  expect(await shownCode(page)).toBe("ABCDEF23");
  await expect(name).toBeFocused();
  await expect(submit).toBeEnabled();

  await name.fill("");
  await expect(submit).toBeDisabled();
  await name.fill("   ");
  await expect(submit).toBeDisabled();
  await name.fill("e2e");
  await expect(submit).toBeEnabled();
  await boxes.last().click();
  await page.keyboard.press("Backspace");
  expect(await shownCode(page)).toBe("ABCDEF2_");
  await expect(submit).toBeDisabled();

  await name.fill("");
  await name.pressSequentially("あ".repeat(61));
  await expect(name).toHaveValue("あ".repeat(60));
});

test("誤ったコード・使用済みのコード・期限の切れたコードで「コードが正しくないか…」が出る", async ({ page, hub }) => {
  await page.goto("/");
  const submit = page.getByRole("button", { name: "登録する" });
  const error = page.getByText(WRONG_CODE);

  await pasteCode(page, "ZZZZ-9999");
  await submit.click();
  await expect(error).toBeVisible();

  const used = await hub.pairingCode();
  await useCode(hub, used);
  await pasteCode(page, used);
  await submit.click();
  // The same text as before: it shows again once the answer came (the button says 登録しています… meanwhile).
  await expect(submit).toBeEnabled();
  await expect(error).toBeVisible();

  const expired = await hub.pairingCode();
  expireCodes(hub);
  await pasteCode(page, expired);
  await submit.click();
  await expect(submit).toBeEnabled();
  await expect(error).toBeVisible();
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
});

test("10 分に 11 回目の試行で「試行が多すぎます」が出て、正しいコードでも登録できない", async ({ page, hub }) => {
  // The 9 wrong codes before it, from the same address as the browser's (the loopback).
  for (let i = 0; i < 9; i++) {
    const res = await fetch(`${hub.url}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "ZZZZ-9999", kind: "browser", name: "x" }) });
    expect(res.status).toBe(400);
  }
  await page.goto("/");
  const submit = page.getByRole("button", { name: "登録する" });

  await pasteCode(page, "ZZZZ-9999");
  await submit.click();
  await expect(page.getByText(WRONG_CODE)).toBeVisible();

  await pasteCode(page, await hub.pairingCode());
  await submit.click();
  await expect(page.getByText("試行が多すぎます。数分待ってから、もう一度入力してください。")).toBeVisible();
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
});

test("端末名の初期値が、ブラウザーの UA で変わる", async ({ browser, hub }) => {
  const cases: { ua: string; touch?: number; name: string }[] = [
    { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", name: "iPhone" },
    { ua: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", name: "iPad" },
    // An iPad says it is a Mac; it is told apart by its touch points.
    { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", touch: 5, name: "iPad" },
    { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", touch: 0, name: "Mac" },
    { ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", name: "Android" },
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", name: "Windows" },
    { ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", name: "Linux" },
    { ua: "e2e-unknown-browser", name: "ブラウザ" },
  ];
  for (const c of cases) {
    const context = await browser.newContext({ userAgent: c.ua, baseURL: hub.screenUrl });
    try {
      if (c.touch !== undefined) {
        const touch = c.touch;
        await context.addInitScript((n) => Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => n }), touch);
      }
      const page = await context.newPage();
      await page.goto("/");
      await expect(page.getByLabel("この端末の名前"), c.ua).toHaveValue(c.name);
    } finally {
      await context.close();
    }
  }
});

test("Gasho サーバーが止まっていると「つながりません」が出て、戻ると自動で登録の画面に進む", async ({ page, hub }) => {
  // The page itself comes from the Gasho server, so it stops once the page has loaded: when the page asks who it is.
  let stopped = false;
  await page.route("**/api/me", async (route) => {
    if (!stopped) {
      stopped = true;
      await hub.stopServer();
      await route.abort("connectionrefused");
      return;
    }
    await route.continue();
  });
  await page.goto("/");
  await expect(page.getByText("Gasho サーバーにつながりません。再試行しています…")).toBeVisible();

  await hub.startServer();
  // It tries again every 5 s.
  await expect(page.getByText("このブラウザを登録する")).toBeVisible({ timeout: 30_000 });
});
