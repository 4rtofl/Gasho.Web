// The Beta features (4rtofl/Gasho.Epic#262, #307, 4rtofl/Gasho.Web#129, #147): on the Beta channel the sidebar has
// 「Beta 機能」, whose screen lists the features under 「機能」 (and says when there are none), each card turning one On or
// Off for every browser; a feature whose parts are missing says which; on Stable none of it shows, and back on Beta the
// On/Off chosen before holds. With the Go gasho-hub that has them (4rtofl/Gasho.Hub#118: the snapshot tells beta).
//
// gasho-hub gives users no feature made for the tests, and refuses beta.set for an id not on its list. So the test
// makes its own features (BetaTrial): it puts them, in place of the list of gasho-hub, into what each page is told
// (snapshot and beta), and answers the pages' beta.set for them itself, telling every page of the test the new On/Off
// as gasho-hub would. The rest (the channel, the sidebar, the connection) is gasho-hub's, with or without hello.
import type { Browser, Page, WebSocketRoute } from "@playwright/test";
import type { BetaFeature, BetaMissing } from "@gasho/protocol";
import type { GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";

test.describe.configure({ mode: "parallel" });

/** A feature the test makes: what it is, the On/Off by default, and the parts that are not there. */
interface TrialFeature {
  id: string;
  name: string;
  default: boolean;
  missing?: BetaMissing[];
}

/** A page of the test, connected through BetaTrial. */
interface BetaPage {
  /** What the Gasho server's first snapshot said: whether it tells the Beta features, and the release channel. */
  told(): Promise<{ beta: boolean; channel: boolean }>;
  /** Asks the Gasho server something on the page's connection, as the screen would (its answer goes to the page). */
  ask(message: Record<string, unknown>): void;
}

/** The features the test makes, and the On/Off chosen for them: the same for every page of the test, as on gasho-hub. */
class BetaTrial {
  /** What was chosen for each feature; absent while it follows its default. */
  private readonly chosen = new Map<string, boolean>();
  /** Each connected page: how to tell it, and the channel gasho-hub last told it. */
  private readonly pages = new Set<{ send(text: string): void; channel: string }>();

  private readonly features: TrialFeature[];

  constructor(features: TrialFeature[]) {
    this.features = features;
  }

  /** The features as a page on `channel` is told them. */
  private told(channel: string): BetaFeature[] {
    return this.features.map((f) => {
      const on = this.chosen.get(f.id) ?? f.default;
      const missing = f.missing ?? [];
      return {
        id: f.id,
        name: f.name,
        description: `${f.name}の説明です。`,
        epic: "4rtofl/Gasho.Epic#900",
        status: "trial",
        default: f.default,
        requires: Object.fromEntries(missing.map((m) => [m.part, m.need])),
        on,
        chosen: this.chosen.has(f.id),
        enabled: channel === "beta" && on && missing.length === 0,
        missing,
      };
    });
  }

  /**
   * Opens the 「Beta 機能」 screen of `page`: what gasho-hub tells it of the Beta features has these features in place
   * of its own, and its beta.set for them is answered here.
   */
  async open(page: Page): Promise<BetaPage> {
    let first: { beta: boolean; channel: boolean } | undefined;
    let server: WebSocketRoute | undefined;
    await page.routeWebSocket(CLIENT_SOCKET, (ws) => {
      const to = ws.connectToServer();
      server = to;
      const me = { send: (text: string) => ws.send(text), channel: "beta" };
      this.pages.add(me);
      ws.onClose(() => this.pages.delete(me));
      ws.onMessage((text) => {
        const m = JSON.parse(String(text)) as { type: string; requestId?: string; id?: string; on?: boolean | null };
        const feature = m.type === "beta.set" ? this.features.find((f) => f.id === m.id) : undefined;
        if (!feature) return to.send(text);
        if (m.on === null || m.on === undefined) this.chosen.delete(feature.id);
        else this.chosen.set(feature.id, m.on);
        for (const p of this.pages) p.send(JSON.stringify({ type: "beta", beta: { channel: p.channel, features: this.told(p.channel), concluded: [] } }));
        ws.send(JSON.stringify({ type: "server.result", requestId: m.requestId, result: { ok: true } }));
      });
      to.onMessage((text) => {
        const m = JSON.parse(String(text)) as { type: string; beta?: { channel: string; features: BetaFeature[] }; server?: { releaseChannel?: string } };
        if (m.type === "snapshot") first ??= { beta: m.beta !== undefined, channel: m.server?.releaseChannel !== undefined };
        if ((m.type === "snapshot" || m.type === "beta") && m.beta) {
          me.channel = m.beta.channel;
          m.beta.features = this.told(m.beta.channel);
        }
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

const SAMPLE: TrialFeature = { id: "e2e-sample", name: "E2E の機能", default: true };
const card = (page: Page, name = SAMPLE.name) => page.getByRole("listitem", { name });
const theSwitch = (page: Page, name = SAMPLE.name) => card(page, name).getByRole("switch", { name: `${name} を On にする` });

test("Beta チャネルでサイドバーに「Beta 機能」が出て、見出しのすぐ下に「機能」が並び、機能が無いときはそう出る", async ({ page }) => {
  const b = await new BetaTrial([]).open(page);
  await needsBeta(b);
  await expectBetaInSidebar(page, true);
  const heading = page.getByRole("heading", { name: "Beta 機能", level: 1 });
  await expect(heading).toBeVisible();
  // The heading and 「機能」 come one after the other: no words between them.
  await expect(page.locator("h1 + section")).toHaveAccessibleName("機能");
  await expect(page.getByRole("region", { name: "機能" })).toContainText("今は、機能はありません。");
  await expect(page.getByText("判定を終えた機能")).toHaveCount(0);
  await expect(page.getByText("すべての端末で同じになります", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Beta 機能の試し", { exact: false })).toHaveCount(0);
});

test("機能のカードで On/Off でき、もう 1 つのブラウザーにも届き、既定に戻せる", async ({ page, hub, browser }) => {
  const trial = new BetaTrial([SAMPLE]);
  const b = await trial.open(page);
  await needsBeta(b);

  await test.step("既定で On の機能が有効で、カードに状態と Issue が出る", async () => {
    await expect(card(page)).toContainText("試用中");
    await expect(card(page)).toContainText("有効");
    await expect(card(page)).toContainText("要る部品：なし");
    await expect(card(page).getByRole("link", { name: "4rtofl/Gasho.Epic#900" })).toHaveAttribute("href", "https://github.com/4rtofl/Gasho.Epic/issues/900");
    await expect(theSwitch(page)).toBeChecked();
  });

  const page2 = await otherPage(browser, hub, page);
  await trial.open(page2);
  await expect(theSwitch(page2)).toBeChecked();

  await test.step("Off にすると、もう 1 つのブラウザーでも Off になる", async () => {
    await theSwitch(page).click();
    await expect(theSwitch(page)).not.toBeChecked();
    await expect(card(page)).toContainText("Off");
    await expect(theSwitch(page2)).not.toBeChecked();
  });

  await test.step("もう 1 つのブラウザーで On にすると、両方で On になる。読み込み直しても On のまま", async () => {
    await theSwitch(page2).click();
    await expect(theSwitch(page2)).toBeChecked();
    await expect(theSwitch(page)).toBeChecked();
    await page.reload();
    await expect(theSwitch(page)).toBeChecked();
  });

  await test.step("既定に戻すと、選んだ値を忘れて既定（On）に従う", async () => {
    await card(page).getByRole("button", { name: "既定に戻す" }).click();
    await expect(card(page).getByRole("button", { name: "既定に戻す" })).toBeHidden();
    await expect(card(page2).getByRole("button", { name: "既定に戻す" })).toBeHidden();
    await expect(theSwitch(page2)).toBeChecked();
  });
  await page2.context().close();
});

test("要る部品が足りない機能は、On でも有効にならず、足りない部品がカードに出る", async ({ page }) => {
  const old: TrialFeature = { id: "e2e-old", name: "E2E の古い機能", default: true, missing: [{ part: "web", need: "1.43.0", reason: "version", have: "1.42.0" }] };
  const b = await new BetaTrial([old]).open(page);
  await needsBeta(b);
  await expect(theSwitch(page, old.name)).toBeChecked();
  await expect(card(page, old.name)).toContainText("部品が足りないので、有効になっていません");
  await expect(card(page, old.name)).toContainText("要る部品：gasho-web 1.43.0 以上");
  await expect(card(page, old.name).getByRole("list", { name: "足りない部品" })).toHaveText("gasho-web の更新が要ります（1.43.0 以上。今は 1.42.0）。");
});

test("Stable チャネルにすると「Beta 機能」と機能が消え、Beta に戻すと前の On/Off に戻る", async ({ page }) => {
  const b = await new BetaTrial([SAMPLE]).open(page);
  await needsBeta(b);
  test.skip(!(await b.told()).channel, "チャネルを持つ gasho-hub（4rtofl/Gasho.Hub#119 から）が要る");
  const channel = (to: "beta" | "stable") => b.ask({ type: "server.channel.set", requestId: `e2e-${to}-${Date.now()}`, channel: to });

  await test.step("On のまま Stable にすると、サイドバーの「Beta 機能」と機能が消え、Beta に戻すと出る", async () => {
    await expect(theSwitch(page)).toBeChecked();
    channel("stable");
    await expect(page.getByText("Stable チャネルでは、Beta 機能はすべて Off です。")).toBeVisible();
    await expect(card(page)).toBeHidden();
    await expectBetaInSidebar(page, false);
    channel("beta");
    await expectBetaInSidebar(page, true);
    await expect(theSwitch(page)).toBeChecked();
    await expect(card(page)).toContainText("有効");
  });

  await test.step("Off にして Stable から Beta に戻すと、Off のまま", async () => {
    await theSwitch(page).click();
    await expect(theSwitch(page)).not.toBeChecked();
    channel("stable");
    await expectBetaInSidebar(page, false);
    channel("beta");
    await expectBetaInSidebar(page, true);
    await expect(theSwitch(page)).not.toBeChecked();
  });
});
