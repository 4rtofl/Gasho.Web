// The Beta features (4rtofl/Gasho.Epic#262, 4rtofl/Gasho.Web#129): on the Beta channel the sidebar has 「Beta 機能」,
// whose cards turn each feature On or Off for every browser; the one to try them with (hello) shows a word at the top of
// that screen while it is enabled; a feature whose parts are too old is not enabled and its card says which; the
// features whose trial is over are listed with what became of them; on Stable none of it shows, and back on Beta the
// On/Off chosen before holds. With the Go gasho-hub that has them (4rtofl/Gasho.Hub#118: the snapshot tells beta).
//
// gasho-web built for the tests says the version of go/internal/version (the release writes the real one), and hello
// needs web 1.43.0: the page is told another version, as /web/config.json would say it. The list of gasho-hub has no
// feature concluded yet: the test adds one to what the page is told.
import type { Browser, Page, WebSocketRoute } from "@playwright/test";
import type { BetaConcluded } from "@gasho/protocol";
import type { GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";

test.describe.configure({ mode: "parallel" });

/** What the test knows of the page's connection, and what it adds to it. */
interface BetaPage {
  /** What the Gasho server's first snapshot said: whether it tells the Beta features, and the release channel. */
  told(): Promise<{ beta: boolean; channel: boolean }>;
  /** Asks the Gasho server something on the page's connection, as the screen would (its answer goes to the page). */
  ask(message: Record<string, unknown>): void;
}

/**
 * Opens the 「Beta 機能」 screen of `page`, whose gasho-web says it is `web`, with `concluded` added to the features
 * whose trial is over in what the Gasho server tells it.
 */
async function openBeta(page: Page, o: { web?: string; concluded?: BetaConcluded[] } = {}): Promise<BetaPage> {
  if (o.web) {
    await page.route("**/web/config.json", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), version: o.web } });
    });
  }
  let first: { beta: boolean; channel: boolean } | undefined;
  let server: WebSocketRoute | undefined;
  await page.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const to = ws.connectToServer();
    server = to;
    ws.onMessage((m) => to.send(m));
    to.onMessage((text) => {
      const m = JSON.parse(String(text)) as { type: string; beta?: { concluded: BetaConcluded[] }; server?: { releaseChannel?: string } };
      if (m.type === "snapshot") first ??= { beta: m.beta !== undefined, channel: m.server?.releaseChannel !== undefined };
      if ((m.type === "snapshot" || m.type === "beta") && m.beta && o.concluded) m.beta.concluded = [...m.beta.concluded, ...o.concluded];
      ws.send(JSON.stringify(m));
    });
  });
  await page.goto("/#/beta");
  return {
    async told() {
      await expect.poll(() => first !== undefined).toBe(true);
      return first!;
    },
    ask(message) {
      if (!server) throw new Error("the page has not connected");
      server.send(JSON.stringify(message));
    },
  };
}

/** Skips the test unless the Gasho server tells the Beta features (the Go gasho-hub of 4rtofl/Gasho.Hub#118 on). */
async function needsBeta(b: BetaPage): Promise<void> {
  test.skip(!(await b.told()).beta, "Beta 機能を配る gasho-hub（4rtofl/Gasho.Hub#118 から。GASHO_E2E_HUB_BIN）が要る");
}

/** Another browser registered with the same Gasho server. */
async function otherPage(browser: Browser, hub: GashoHub, page: Page): Promise<Page> {
  const context = await browser.newContext({ baseURL: hub.screenUrl, viewport: page.viewportSize() });
  await context.addCookies([await hub.browserCookie("e2e-other")]);
  return context.newPage();
}

/** The sidebar's 「Beta 機能」: in the drawer on a phone (opened, and closed again after). */
async function expectBetaInSidebar(page: Page, shown: boolean): Promise<void> {
  if (onPhone(page)) {
    await page.getByRole("button", { name: "サイドバーを開く" }).click();
    const drawer = page.getByRole("dialog", { name: "サイドバー" });
    await expect(drawer.getByRole("button", { name: "設定", exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Beta 機能", exact: true })).toHaveCount(shown ? 1 : 0);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    return;
  }
  const menu = page.getByRole("navigation", { name: "メニュー" });
  await expect(menu.getByRole("button", { name: "設定", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Beta 機能", exact: true })).toHaveCount(shown ? 1 : 0);
}

const helloCard = (page: Page) => page.getByRole("listitem", { name: "Beta 機能の試し" });
const helloSwitch = (page: Page) => helloCard(page).getByRole("switch", { name: "Beta 機能の試し を On にする" });
/** The word hello shows at the top of the screen while it is enabled. */
const helloWord = (page: Page) => page.getByRole("status").filter({ hasText: "Beta 機能の試しが On です" });

test("Beta チャネルでサイドバーに「Beta 機能」が出て、試し用の機能を On/Off でき、もう 1 つのブラウザーにも出る", async ({ page, hub, browser }) => {
  const b = await openBeta(page, { web: "1.43.0" });
  await needsBeta(b);
  await expectBetaInSidebar(page, true);
  await expect(page.getByRole("heading", { name: "Beta 機能", level: 1 })).toBeVisible();

  await test.step("既定で On の試し用の機能が有効で、カードに状態・要る部品・Issue が出る", async () => {
    await expect(helloCard(page)).toContainText("試用中");
    await expect(helloCard(page)).toContainText("有効");
    await expect(helloCard(page)).toContainText("要る部品：gasho-web 1.43.0 以上");
    await expect(helloCard(page).getByRole("link", { name: "4rtofl/Gasho.Epic#262" })).toHaveAttribute("href", "https://github.com/4rtofl/Gasho.Epic/issues/262");
    await expect(helloSwitch(page)).toBeChecked();
    await expect(helloWord(page)).toBeVisible();
  });

  const page2 = await otherPage(browser, hub, page);
  await openBeta(page2, { web: "1.43.0" });
  await expect(helloWord(page2)).toBeVisible();

  await test.step("Off にすると試し用の機能が消え、もう 1 つのブラウザーでも消える", async () => {
    await helloSwitch(page).click();
    await expect(helloSwitch(page)).not.toBeChecked();
    await expect(helloWord(page)).toBeHidden();
    await expect(helloCard(page)).toContainText("Off");
    await expect(helloSwitch(page2)).not.toBeChecked();
    await expect(helloWord(page2)).toBeHidden();
  });

  await test.step("もう 1 つのブラウザーで On にすると、両方に出る。読み込み直しても On のまま", async () => {
    await helloSwitch(page2).click();
    await expect(helloWord(page2)).toBeVisible();
    await expect(helloWord(page)).toBeVisible();
    await page.reload();
    await expect(helloSwitch(page)).toBeChecked();
    await expect(helloWord(page)).toBeVisible();
  });

  await test.step("既定に戻すと、選んだ値を忘れて既定（On）に従う", async () => {
    await helloCard(page).getByRole("button", { name: "既定に戻す" }).click();
    await expect(helloCard(page).getByRole("button", { name: "既定に戻す" })).toBeHidden();
    await expect(helloCard(page2).getByRole("button", { name: "既定に戻す" })).toBeHidden();
    await expect(helloWord(page2)).toBeVisible();
  });
  await page2.context().close();
});

test("要る部品の版が足りない機能は、On でも有効にならず、足りない部品がカードに出る", async ({ page }) => {
  const b = await openBeta(page, { web: "1.42.0" });
  await needsBeta(b);
  await expect(helloSwitch(page)).toBeChecked();
  await expect(helloCard(page)).toContainText("部品が足りないので、有効になっていません");
  await expect(helloCard(page).getByRole("list", { name: "足りない部品" })).toHaveText("gasho-web の更新が要ります（1.43.0 以上。今は 1.42.0）。");
  await expect(helloWord(page)).toBeHidden();
});

test("判定を終えた機能が、結果と理由つきで並び、プラグインになった機能はプラグインの画面へつながる", async ({ page }) => {
  const concluded: BetaConcluded[] = [
    {
      id: "e2e-plugin",
      name: "E2E のプラグインになった機能",
      description: "プラグインに切り出した。",
      epic: "4rtofl/Gasho.Epic#900",
      judge: "4rtofl/Gasho.Epic#901",
      result: "plugin",
      reason: "使う人が限られるため。",
      plugin: "e2e-parts",
    },
    { id: "e2e-ga", name: "E2E の正規版になった機能", description: "本体に入れた。", epic: "4rtofl/Gasho.Epic#902", result: "ga", reason: "みんなが使ったため。" },
    { id: "e2e-drop", name: "E2E の廃止した機能", description: "やめた。", epic: "4rtofl/Gasho.Epic#903", result: "drop", reason: "使われなかったため。" },
  ];
  const b = await openBeta(page, { web: "1.43.0", concluded });
  await needsBeta(b);
  const done = page.getByRole("region", { name: "判定を終えた機能" });
  await expect(done.getByRole("listitem")).toHaveCount(3);
  const plugin = done.getByRole("listitem", { name: "E2E のプラグインになった機能" });
  await expect(plugin).toContainText("プラグインになった");
  await expect(plugin).toContainText("理由：使う人が限られるため。");
  await expect(plugin.getByRole("link", { name: "4rtofl/Gasho.Epic#901" })).toHaveAttribute("href", "https://github.com/4rtofl/Gasho.Epic/issues/901");
  await expect(done.getByRole("listitem", { name: "E2E の正規版になった機能" })).toContainText("正規版になった");
  await expect(done.getByRole("listitem", { name: "E2E の正規版になった機能" })).toContainText("理由：みんなが使ったため。");
  await expect(done.getByRole("listitem", { name: "E2E の廃止した機能" })).toContainText("廃止した");
  await plugin.getByRole("link", { name: "プラグインの画面を開く" }).click();
  await expect(page).toHaveURL(/#\/plugins$/);
});

test("Stable チャネルにすると「Beta 機能」と試し用の機能が消え、Beta に戻すと前の On/Off に戻る", async ({ page }) => {
  const b = await openBeta(page, { web: "1.43.0" });
  await needsBeta(b);
  test.skip(!(await b.told()).channel, "チャネルを持つ gasho-hub（4rtofl/Gasho.Hub#119 から）が要る");
  const channel = (to: "beta" | "stable") => b.ask({ type: "server.channel.set", requestId: `e2e-${to}-${Date.now()}`, channel: to });

  await test.step("On のまま Stable にすると、サイドバーの「Beta 機能」と試し用の機能が消え、Beta に戻すと出る", async () => {
    await expect(helloWord(page)).toBeVisible();
    channel("stable");
    await expect(helloWord(page)).toBeHidden();
    await expect(page.getByText("Stable チャネルでは、Beta 機能はすべて Off です。")).toBeVisible();
    await expectBetaInSidebar(page, false);
    channel("beta");
    await expectBetaInSidebar(page, true);
    await expect(helloWord(page)).toBeVisible();
    await expect(helloSwitch(page)).toBeChecked();
  });

  await test.step("Off にして Stable から Beta に戻すと、Off のまま", async () => {
    await helloSwitch(page).click();
    await expect(helloWord(page)).toBeHidden();
    channel("stable");
    await expectBetaInSidebar(page, false);
    channel("beta");
    await expectBetaInSidebar(page, true);
    await expect(helloSwitch(page)).not.toBeChecked();
    await expect(helloWord(page)).toBeHidden();
  });
});
