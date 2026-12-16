// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen's updates (apps/web/src/views/devices-cards.tsx, 4rtofl/Gasho.Epic#337): the sentence at the top
// (「全体の状態」) with 「すべて更新」 and 「今すぐ調べる」, each card's notes and mark, and the updates of a card's 「…」;
// the latest versions published,
// as the fake npm says them (to the Go gasho-hub, as latest.json: harness/releases.ts); the Gasho server's row, run
// from the published package, and as `service install` installs it (HubOptions.service; the Go one, as `gasho-hub
// install` does, updated from its releases, with the screen served by gasho-web beside it since gasho-hub 1.2.0:
// harness/hub-service-go.ts) through a whole update, its trial and going back by itself; the working servers' cards, which
// fake daemons drive; and the sidebar's 更新 badge. Times shown relative to now are moved on with Playwright's clock.
import type { Locator, Page } from "@playwright/test";
import type { HubToDaemon } from "@gasho/protocol";
import {
  commandResult,
  fakeSession,
  gashoVersion,
  HUB_PACKAGE,
  hubServiceProblem,
  hubServiceVersions,
  npmLatestAnswer,
  runsFromClone,
  runsGo,
  runsRust,
  WEB_SERVICE_VERSIONS,
  webServiceProblem,
} from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";

const DAEMON_PACKAGE = "@4rtofl/gasho-daemon";
const DAEMON = gashoVersion("daemon");
/** What the screen says to run to install gasho-daemon (apps/web/src/lib/daemon-update.ts). */
const DAEMON_INSTALL_COMMAND = "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh";
/**
 * A version of gasho-daemon newer than any published (made up), of the major version the tests run: 0.99.0 beside the
 * TypeScript gasho-daemon (0.x), 1.99.0 beside the Rust one (1.x, GASHO_E2E_DAEMON_BIN).
 */
const NEWER = `${DAEMON.split(".")[0]}.99.0`;
/** The versions of the Gasho server that its updates go between (HubOptions.service): 0.90.x, or 1.90.x for the Go one. */
const [OLD, NEW] = hubServiceVersions();
/** A Gasho server's update gets through a restart, its trial, and a page connecting again. */
const AFTER_RESTART = { timeout: 90_000 };
/**
 * Whether each version of the Gasho server serves its own build of the screen, which a page reloads to once it
 * connects to another version (the TypeScript one); the Go one (1.2.0 and after) serves none: gasho-web serves the
 * screen, which an update of the Gasho server leaves as it is, and the page connects again without reloading.
 */
const HUB_SERVES_SCREEN = !runsGo("hub");

/** The sentence at the top, of everything at once, with 「すべて更新」 and 「今すぐ調べる」. */
function updates(page: Page): Locator {
  return page.getByRole("region", { name: "全体の状態" });
}

/** A card of the 端末 screen: 「Gasho サーバー」, 「Web」, or a working server's. */
function cardOf(page: Page, name: string): Locator {
  return page.getByRole("main").getByRole("article", { name, exact: true });
}

function serverRow(page: Page): Locator {
  return cardOf(page, "Gasho サーバー");
}

function machineRow(page: Page, name: string): Locator {
  return cardOf(page, name);
}

/** gasho-web's card, while it runs `version`. */
function webRow(page: Page, version: string): Locator {
  return cardOf(page, "Web").filter({ has: page.getByText(`gasho-web ${version}`, { exact: true }) });
}

/** What a card's 「…」 offers, the menu left closed. */
async function menuOf(page: Page, card: Locator): Promise<string[]> {
  await expect(card).toBeVisible();
  const more = card.getByRole("button", { name: "その他の操作" });
  if ((await more.count()) === 0) return [];
  await more.click();
  const items = page.getByRole("menuitem");
  await expect(items.first()).toBeVisible();
  const labels = await items.allInnerTexts();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  return labels.map((l) => l.trim());
}

/** Picks `item` of a card's 「…」. */
async function fromMenu(page: Page, card: Locator, item: string): Promise<void> {
  await card.getByRole("button", { name: "その他の操作" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** The updates a card's 「…」 offers (「X に更新」「X に戻す」). */
const updatesIn = async (page: Page, card: Locator) => (await menuOf(page, card)).filter((l) => / に(更新|戻す)$/.test(l));

const narrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/** The sidebar's 端末 item; on an iPhone, the sidebar is a drawer, opened first. */
async function devicesItem(page: Page): Promise<Locator> {
  if (!narrow(page)) return page.getByRole("navigation", { name: "メニュー" }).getByRole("button", { name: /^端末/ });
  await page.getByRole("button", { name: "サイドバーを開く" }).click();
  return page.getByRole("dialog", { name: "サイドバー" }).getByRole("button", { name: /^端末/ });
}

/** Chooses the 端末 item, which opens the 端末 screen; on an iPhone, once the drawer has closed. */
async function openDevices(page: Page, item: Locator): Promise<void> {
  await item.click();
  if (narrow(page)) await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();
}

/**
 * Moves the page's clock on by `ms` (after page.clock.install). Not clock.fastForward: after it, WebKit does not end
 * motion's animations (the sidebar's drawer stays open). The times shown follow at useNow's next tick (5 s).
 */
async function moveClock(page: Page, ms: number): Promise<void> {
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + ms);
}

/** What the page copies, recorded in place of the clipboard (a test cannot read WebKit's). */
async function recordCopies(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Run in the page (e2e/ is type-checked without the DOM's types).
    const w = globalThis as unknown as { copied: string[]; navigator: object };
    w.copied = [];
    Object.defineProperty(w.navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void w.copied.push(text) } });
  });
}

const copied = (page: Page) => page.evaluate(() => (globalThis as unknown as { copied: string[] }).copied);

/** Marks this page, to tell whether it was loaded again (the mark goes with it). */
const mark = (page: Page) => page.evaluate("window.e2eMark = true");
// undefined while the page is being loaded again (it has nothing to evaluate in), for expect.poll to ask again.
const marked = (page: Page) => page.evaluate("window.e2eMark === true").catch(() => undefined);

test.describe("公開されている最新のバージョンを調べない Gasho サーバー", () => {
  test.use({ hubOptions: { env: { GASHO_LATEST_CHECK: "off" } } });

  test("調べていないと出て、「今すぐ調べる」が無い", async ({ page, hub }) => {
    await page.goto("/#/devices");
    await expect(updates(page)).toContainText("この Gasho サーバーは、最新のバージョンを調べていません");
    await expect(updates(page).getByRole("button", { name: "今すぐ調べる" })).toHaveCount(0);
    await expect(page.getByText("working server はまだありません")).toBeVisible();
    expect(await hub.npm.calls()).toEqual([]);
  });
});

test.describe("公開されている最新のバージョンを調べられない Gasho サーバー", () => {
  test.use({
    hubOptions: {
      npm: [
        { args: ["view", DAEMON_PACKAGE, "version"], exitCode: 1, stderr: "npm error code ETIMEDOUT\nnpm error network request to https://npm.pkg.github.com/ failed" },
        { args: ["view", HUB_PACKAGE, "version"], exitCode: 1, stderr: "npm error code E404\nnpm error 404 Not Found - GET https://npm.pkg.github.com/@4rtofl%2fgasho-hub" },
      ],
    },
  });

  test("調べられなかったと理由が出て、「今すぐ調べる」で調べ直すと、公開されているバージョンが出る", async ({ page, hub }) => {
    await page.clock.install();
    await page.goto("/#/devices");
    const section = updates(page);

    await test.step("調べられないと、調べられなかったと出て、その理由が出る", async () => {
      await expect(section).toContainText("最新のバージョンを調べられませんでした");
      // The Go gasho-hub reads latest.json, which the fake npm's error makes a 503 (harness/releases.ts).
      const reason = runsGo("hub") ? /http:\/\/127\.0\.0\.1:\d+\/daemon\/latest\.json を読めませんでした：HTTP 503/ : /npm error code ETIMEDOUT/;
      await expect(section).toContainText(reason);
    });
    const failedAt = Date.now();

    await test.step("「今すぐ調べる」を押すと、調べている途中と出る", async () => {
      await hub.npm.set({
        answers: [
          { ...npmLatestAnswer(DAEMON_PACKAGE, NEWER), delayMs: 3000 },
          { ...npmLatestAnswer(HUB_PACKAGE, NEWER), delayMs: 3000 },
        ],
      });
      // The Gasho server looks the versions up again no sooner than 15 s after the last time (latest.ts of gasho-hub).
      await new Promise((r) => setTimeout(r, Math.max(0, 15_500 - (Date.now() - failedAt))));
      await section.getByRole("button", { name: "今すぐ調べる" }).click();
      await expect(section).toContainText("最新のバージョンを調べています");
      await expect(section.getByRole("button", { name: "今すぐ調べる" })).toBeDisabled();
    });

    await test.step("調べ終えると、公開されている最新のバージョンが出る", async () => {
      await expect(section).toContainText(`${NEWER} が出ています`);
      await expect(section).not.toContainText("調べられませんでした");
      await expect(section.getByRole("button", { name: "今すぐ調べる" })).toBeEnabled();
    });

    await test.step("clone から動かしている Gasho サーバーは、更新できない理由を出し、更新のメニューもバッジも出さない", async (step) => {
      // The published package run as it is (the default, harness/gasho.ts) is no clone: it tells how to make it updatable
      // instead ("常駐させずに動かしている Gasho サーバー" below). Only a clone of 4rtofl/Gasho.Legacy given by GASHO_E2E_HUB_CLI is,
      // and the Go gasho-hub (GASHO_E2E_HUB_BIN), which says so of its go build until it installs as gasho-daemon
      // does (step 5 of 4rtofl/Gasho.Hub#4; tests/parity/differences.md of Gasho.Hub at 4ee3638, gone
      // with its parity tests).
      step.skip(!runsFromClone("hub") && !runsGo("hub"), "公開済みの gasho-hub は clone から動かしていないので、clone のときの表示は出ない");
      const row = serverRow(page);
      await expect(section).toContainText("Gasho サーバーは、そのマシンでコマンドを実行して更新します");
      if (runsGo("hub")) {
        await expect(row).toContainText(
          "リポジトリの clone からビルドして動かしているので、Gasho からは更新できません。git pull して go build し直し、Gasho サーバーを動かし直してください。",
        );
      } else {
        await expect(row).toContainText(
          "リポジトリの clone から動かしているので、Gasho からは更新できません。git pull して画面をビルドし直し（npm run web:build）、Gasho サーバーを動かし直してください。",
        );
      }
      expect(await updatesIn(page, row)).toEqual([]);
      await expect(section.getByRole("button", { name: /すべて更新/ })).toHaveCount(0);
      const item = await devicesItem(page);
      await expect(item).not.toContainText("更新");
      await openDevices(page, item);
    });
  });
});

test.describe("gasho-daemon を更新できる working server", () => {
  test.use({ hubOptions: { npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, gashoVersion("hub"))] } });

  test("確認のダイアログから更新し、段階が出て、つなぎ直すと更新したと出て、前のバージョンに戻せる", async ({ page, hub }) => {
    const sessionId = "6f0c2a8e-3d1b-4b7a-9e55-2b9d6c1a7f30";
    const daemon = await hub.fakeDaemon({
      name: "mac",
      capabilities: { update: { canUpdate: true } },
      sessions: [
        fakeSession({
          sessionId,
          cwd: "/work/gasho",
          name: "e2e-session",
          pendingInputs: 2,
          permissionRequests: [
            { id: "toolu_e2e_1", toolName: "Bash", input: '{ "command": "npm test" }', summary: "npm test", at: Date.now() },
            // Read again from the session's screen after the restart: not counted.
            { id: "question:e2e", toolName: "AskUserQuestion", input: "{}", at: Date.now() },
          ],
        }),
      ],
    });
    await page.clock.install();
    await page.goto("/");
    const row = machineRow(page, "mac");
    const section = updates(page);

    await test.step("サイドバーの「端末」に「更新」のバッジが出る", async () => {
      const item = await devicesItem(page);
      await expect(item).toContainText("更新");
      await openDevices(page, item);
    });

    await test.step("working server のカードに、更新できるバージョンが出て、「…」から更新できる", async () => {
      await expect(row).toContainText(`gasho-daemon ${DAEMON}`);
      await expect(row.getByText(`→ ${NEWER}`, { exact: true })).toBeVisible();
      await expect(section).toContainText(`${NEWER} が出ています`);
      await fromMenu(page, row, `${NEWER} に更新`);
    });

    const dialog = page.getByRole("alertdialog");
    await test.step("確認のダイアログに、取り込むこと、送るのを待っている入力と権限の確認の件数、変更のリンクが出る", async () => {
      await expect(dialog.getByRole("heading")).toHaveText(`「mac」の gasho-daemon を ${NEWER} に更新しますか？`);
      await expect(dialog).toContainText(`${NEWER} を取り込み、起動できることを確かめてから切り替えて、gasho-daemon を動かし直します。`);
      await expect(dialog).toContainText("送るのを待っている入力が 2 件あります。送り終えてから切り替えます。");
      await expect(dialog).toContainText("権限の確認を待っているものが 1 件あります。");
      await expect(dialog.getByRole("link", { name: `${DAEMON} からの変更を GitHub で見る` })).toHaveAttribute(
        "href",
        // The TypeScript gasho-daemon's releases (0.x) are 4rtofl/Gasho.Legacy's, the Rust one's (1.x) Gasho.Daemon's.
        `https://github.com/${runsRust("daemon") ? "4rtofl/Gasho.Daemon" : "4rtofl/Gasho.Legacy"}/compare/daemon-v${DAEMON}...daemon-v${NEWER}`,
      );
    });

    await test.step("「更新する」で working server に daemon.update が届き、ダイアログが閉じる", async () => {
      await dialog.getByRole("button", { name: "更新する" }).click();
      expect(await daemon.waitFor("daemon.update")).toMatchObject({ version: NEWER });
      await expect(dialog).toBeHidden();
    });

    await test.step("更新の段階が順に上に出て、カードに更新している印が出て、そのあいだは「…」に更新が無い", async () => {
      const steps = [
        ["install", "新しいバージョンを取り込んでいます"],
        ["check", "起動できるか確かめています"],
        ["wait", "送るのを待っている入力を、送り終えるまで待っています"],
        ["restart", "切り替えて、動かし直しています"],
      ] as const;
      for (const [step, label] of steps) {
        daemon.setCapabilities({ update: { canUpdate: true, progress: { version: NEWER, step, at: Date.now() } } });
        await expect(section).toContainText(`${NEWER} に更新しています`);
        await expect(section).toContainText(`mac：${label}`);
        await expect(row.getByRole("img", { name: "更新しています" })).toBeVisible();
      }
      expect(await updatesIn(page, row)).toEqual([]);
    });

    await test.step("動かし直すあいだにつながらないまま 2 分を超えると、ログを見るよう出る", async () => {
      await daemon.disconnect();
      const slow = row.getByText("動かし直してから2分以上たっても、つながりません。", { exact: false });
      await expect(section).toContainText(`mac：切り替えて、動かし直しています`);
      await expect(slow).toHaveCount(0);
      await moveClock(page, 121_000);
      await expect(slow).toBeVisible();
      await expect(section).toContainText("mac につながりません");
    });

    const updated = await test.step("新しいバージョンでつながると、更新したと出て、「…」に前のバージョンに戻すが出る", async () => {
      const d = await daemon.startAgain({ version: NEWER, capabilities: { update: { canUpdate: true, previous: DAEMON, installed: [DAEMON] } } });
      await expect(row).toContainText(`gasho-daemon ${NEWER}`);
      await expect(row.getByRole("img", { name: "更新しました" })).toBeVisible();
      await expect(section).toContainText(`${NEWER} に更新しました`);
      expect(await updatesIn(page, row)).toEqual([`${DAEMON} に戻す`]);
      return d;
    });

    await test.step("ページを読み込み直しても、更新したと出る", async () => {
      await page.reload();
      await expect(row.getByRole("img", { name: "更新しました" })).toBeVisible();
      await expect(section).toContainText(`${NEWER} に更新しました`);
    });

    await test.step("端末の画面を離れて戻ると、更新したとは出なくなる", async () => {
      await page.goto("/#/");
      await openDevices(page, await devicesItem(page));
      await expect(section).toContainText("すべて最新です");
      await expect(row.getByRole("img", { name: "更新しました" })).toHaveCount(0);
    });

    await test.step("更新できるものが無くなると、バッジが消える", async () => {
      const item = await devicesItem(page);
      await expect(item).not.toContainText("更新");
      await openDevices(page, item);
    });

    await test.step("「前のバージョンに戻す」は、入っているバージョンへ切り替えると確かめてから送る", async () => {
      await fromMenu(page, row, `${DAEMON} に戻す`);
      await expect(dialog.getByRole("heading")).toHaveText(`「mac」の gasho-daemon を ${DAEMON} に戻しますか？`);
      await expect(dialog).toContainText(`入っている ${DAEMON} に切り替えて、gasho-daemon を動かし直します。`);
      await expect(dialog.getByRole("link")).toHaveCount(0);
      await dialog.getByRole("button", { name: "戻す", exact: true }).click();
      expect(await updated.waitFor("daemon.update")).toMatchObject({ version: DAEMON });
      await expect(dialog).toBeHidden();
    });
  });
});

test.describe("前のバージョンに戻せて、新しいバージョンにも更新できる working server", () => {
  test.use({ hubOptions: { npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, gashoVersion("hub"))] } });

  test("「…」に「戻す」と「更新」が並び、名前とバージョンは 1 行に収まる", async ({ page, hub }) => {
    await hub.fakeDaemon({ name: "macbook-air", capabilities: { update: { canUpdate: true, previous: "0.20.0" } } });
    await page.goto("/#/devices/updates");
    const row = machineRow(page, "macbook-air");
    await expect(row).toContainText(`gasho-daemon ${DAEMON}`);
    expect(await updatesIn(page, row)).toEqual([`${NEWER} に更新`, "0.20.0 に戻す"]);
    // On one line: 24px high (text-base). The line under it (「接続中・gasho-daemon …」, 16px) wraps on an iPhone, beside
    // the mark and 「…」.
    expect((await row.getByText("macbook-air", { exact: true }).boundingBox())!.height).toBeLessThan(30);
    if (!narrow(page)) expect((await row.getByText(`gasho-daemon ${DAEMON}`, { exact: true }).boundingBox())!.height).toBeLessThan(24);
  });
});

test.describe("gasho-daemon をまとめて更新できる working server", () => {
  test.use({ hubOptions: { npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, gashoVersion("hub"))] } });

  test("「すべて更新」で確かめてから 1 台ずつ、前の更新が終わってから次を更新し、失敗したカードに理由を出す", async ({ page, hub }) => {
    const alpha = await hub.fakeDaemon({ name: "alpha", capabilities: { update: { canUpdate: true } } });
    const beta = await hub.fakeDaemon({ name: "beta", capabilities: { update: { canUpdate: true } } });
    // Not counted: one from before updates from Gasho, and one offline.
    await hub.fakeDaemon({ name: "old" });
    const offline = await hub.fakeDaemon({ name: "offline", capabilities: { update: { canUpdate: true } } });
    await offline.disconnect();
    await page.goto("/#/devices");
    const section = updates(page);
    const all = section.getByRole("button", { name: "すべて更新（2）" });

    await test.step("「今すぐ調べる」の隣に、更新できる gasho-daemon の数を出す", async () => {
      await expect(all).toBeVisible();
      await expect(section.getByRole("button", { name: "今すぐ調べる" })).toBeVisible();
    });

    await test.step("幅 360px では「今すぐ調べる」が文の右端に並び、「変更を見る」と「すべて更新」は文の下に出る。広い画面では 1 行に並ぶ", async () => {
      const size = page.viewportSize()!;
      // The sentence's block: its title, and the line under it.
      const sentence = section.getByText(`${NEWER} が出ています`, { exact: true }).locator("..");
      const check = section.getByRole("button", { name: "今すぐ調べる" });
      const changes = section.getByRole("link", { name: "変更を見る" });
      const box = async (l: Locator) => (await l.boundingBox())!;
      const boxes = () => Promise.all([box(sentence), box(check), box(changes), box(all)]);
      const besideSentence = (s: { y: number; height: number }, b: { y: number; height: number }) => b.y < s.y + s.height && b.y + b.height > s.y;

      await page.setViewportSize({ width: 360, height: size.height });
      await expect(async () => {
        const [s, c, l, a] = await boxes();
        expect(besideSentence(s, c)).toBe(true);
        expect(c.x).toBeGreaterThanOrEqual(s.x + s.width);
        expect(c.x + c.width).toBeGreaterThanOrEqual(a.x + a.width);
        for (const b of [l, a]) expect(b.y).toBeGreaterThanOrEqual(s.y + s.height);
      }).toPass();

      await page.setViewportSize({ width: 1280, height: size.height });
      await expect(async () => {
        const [s, c, l, a] = await boxes();
        for (const b of [c, l, a]) expect(besideSentence(s, b)).toBe(true);
        expect(l.x).toBeGreaterThanOrEqual(s.x + s.width);
        expect(l.x + l.width).toBeLessThanOrEqual(a.x);
        expect(a.x + a.width).toBeLessThanOrEqual(c.x);
      }).toPass();
      await page.setViewportSize(size);
    });

    const dialog = page.getByRole("alertdialog", { name: `2 つを ${NEWER} に更新しますか？` });
    await test.step("押すと、更新する working server とバージョンを出して確かめる", async () => {
      await all.click();
      await expect(dialog.getByRole("list", { name: "更新するもの" }).getByRole("listitem")).toHaveText([
        new RegExp(`^alpha\\s*${DAEMON.replaceAll(".", "\\.")} → ${NEWER.replaceAll(".", "\\.")}`),
        new RegExp(`^beta\\s*${DAEMON.replaceAll(".", "\\.")} → ${NEWER.replaceAll(".", "\\.")}`),
      ]);
      await expect(dialog).toContainText("上から順に更新します。");
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("1 台目の更新が終わるまで、次の working server には送らない", async () => {
      expect(await alpha.waitFor("daemon.update")).toMatchObject({ version: NEWER });
      await expect(section).toContainText("更新しています（1/2）");
      await expect(machineRow(page, "beta").getByText("待っています", { exact: true })).toBeVisible();
      alpha.setCapabilities({ update: { canUpdate: true, progress: { version: NEWER, step: "install", at: Date.now() } } });
      await expect(section).toContainText("alpha：新しいバージョンを取り込んでいます");
      alpha.setCapabilities({ update: { canUpdate: true, progress: { version: NEWER, step: "restart", at: Date.now() } } });
      await alpha.disconnect();
      await expect(section).toContainText("alpha：切り替えて、動かし直しています");
      expect(beta.received.filter((m) => m.type === "daemon.update")).toEqual([]);
    });

    const alphaAgain = await test.step("新しいバージョンでつながると、次の working server を更新する", async () => {
      const d = await alpha.startAgain({ version: NEWER, capabilities: { update: { canUpdate: true, previous: DAEMON, progress: { version: NEWER, step: "trial", at: Date.now() } } } });
      expect(await beta.waitFor("daemon.update")).toMatchObject({ version: NEWER });
      await expect(section).toContainText("更新しています（2/2）");
      return d;
    });

    await test.step("失敗すると、そのカードに理由が出て、まとめての更新を終える", async () => {
      // alpha's trial is over.
      alphaAgain.setCapabilities({ update: { canUpdate: true, previous: DAEMON } });
      beta.setCapabilities({
        update: { canUpdate: true, failed: { version: NEWER, error: `npm で ${DAEMON_PACKAGE}@${NEWER} を入れられませんでした：npm error 404 Not Found`, at: Date.now() } },
      });
      await expect(machineRow(page, "beta")).toContainText(`${NEWER} への更新に失敗しました（たった今）。何も変えていません。`);
      await expect(machineRow(page, "beta").getByRole("img", { name: "更新できませんでした" })).toBeVisible();
      await expect(section).toContainText(`${NEWER} にできなかったものがあります`);
      await expect(section.getByRole("button", { name: "すべて更新（1）" })).toBeEnabled();
    });
  });
});

test.describe("gasho-daemon を更新できない working server", () => {
  test.use({ hubOptions: { npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, gashoVersion("hub"))] } });

  test("古い・名前が変わる前・前の更新に失敗した・オフラインの working server が、それぞれの理由を出す", async ({ page, hub }) => {
    await recordCopies(page);
    // From before updates from Gasho: it says nothing about them.
    await hub.fakeDaemon({ name: "old" });
    await hub.fakeDaemon({ name: "renamed", version: "0.21.1", capabilities: { update: { canUpdate: true } } });
    const failing = await hub.fakeDaemon({
      name: "failing",
      capabilities: {
        update: { canUpdate: true, failed: { version: NEWER, error: `npm で ${DAEMON_PACKAGE}@${NEWER} を入れられませんでした：npm error 404 Not Found`, at: Date.now() } },
      },
    });
    failing.handle("daemon.update", (msg) => commandResult(msg, { ok: false, error: "gasho-daemon は別の更新の途中です。" }));
    const offline = await hub.fakeDaemon({ name: "offline", capabilities: { update: { canUpdate: true } } });
    await offline.disconnect();
    await page.clock.install();
    await page.goto("/#/devices");

    await test.step("古い gasho-daemon は、Gasho から更新できるようにするコマンドを出し、押すとコピーする", async () => {
      const row = machineRow(page, "old");
      await expect(row).toContainText("このバージョンは Gasho から更新できません。一度このコマンドで更新すると、次から Gasho で更新できます。");
      await row.getByRole("button", { name: DAEMON_INSTALL_COMMAND }).click();
      await expect.poll(() => copied(page)).toEqual([DAEMON_INSTALL_COMMAND]);
    });

    if (NEWER.startsWith("0.")) {
      await test.step("パッケージの名前が変わる前のバージョンは、理由とコマンドを出す", async () => {
        const row = machineRow(page, "renamed");
        await expect(row).toContainText("この working server の gasho-daemon は、パッケージの名前が変わる前の版のため、Gasho からは更新できません。");
        await expect(row.getByRole("button", { name: "npx @4rtofl/gasho-daemon@latest service install" })).toBeVisible();
        expect(await updatesIn(page, row)).toEqual([]);
      });
    } else {
      await test.step("TypeScript 版（0.x）は、Rust 版（1.x）への更新と npm の案内を出さず、install.sh のコマンドを出す", async () => {
        const row = machineRow(page, "renamed");
        await expect(row).toContainText(`このバージョンは Gasho から ${NEWER} に更新できません。`);
        await expect(row.getByRole("button", { name: DAEMON_INSTALL_COMMAND })).toBeVisible();
        expect(await updatesIn(page, row)).toEqual([]);
        await expect(row).not.toContainText("npm");
      });
    }

    const failed = machineRow(page, "failing");
    await test.step("前の更新に失敗した working server は、失敗したバージョンと理由と時刻を出し、もう一度更新できる", async () => {
      await expect(failed).toContainText(`${NEWER} への更新に失敗しました（たった今）。何も変えていません。`);
      await expect(failed.getByText(`npm で ${DAEMON_PACKAGE}@${NEWER} を入れられませんでした：npm error 404 Not Found`, { exact: true })).toBeVisible();
      expect(await updatesIn(page, failed)).toEqual([`${NEWER} に更新`]);
    });

    await test.step("更新の命令が断られると、ダイアログに理由が出て、閉じない", async () => {
      await fromMenu(page, failed, `${NEWER} に更新`);
      const dialog = page.getByRole("alertdialog");
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(dialog).toContainText("gasho-daemon は別の更新の途中です。");
      await expect(dialog.getByRole("button", { name: "更新する" })).toBeEnabled();
      await dialog.getByRole("button", { name: "キャンセル" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("オフラインの working server は、最後に接続した時刻を出し、更新を出さない", async () => {
      const row = machineRow(page, "offline");
      await expect(row).toContainText("オフライン・たった今");
      expect(await updatesIn(page, row)).toEqual([]);
    });

    await test.step("時計を進めると、失敗した時刻と最後に接続した時刻が変わる", async () => {
      await moveClock(page, 10 * 60_000);
      // Rounded to the minute: 11 once the steps above have taken 30 s.
      await expect(machineRow(page, "offline")).toContainText(/オフライン・1[01] 分前/);
      await expect(failed).toContainText(/への更新に失敗しました（1[01] 分前）。/);
    });
  });
});

test.describe("Gasho から更新できる Gasho サーバー", () => {
  test.skip(!!hubServiceProblem(), hubServiceProblem());
  test.use({
    hubOptions: {
      service: { version: OLD },
      npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, NEW)],
      env: { GASHO_HUB_PROBATION_MS: "3000" },
    },
  });

  test("確認のダイアログから更新し、失敗・段階・命令を断ること・起動し直しを経て新しいバージョンで動き、前のバージョンに戻せる", async ({ page, hub }) => {
    test.slow();
    const service = hub.service;
    if (!service) throw new Error("the Gasho server does not run as a service");
    const sessionId = "1d7e4f60-8b2c-4a3e-b0f9-5c6a2e8d9b14";
    // From before updates from Gasho, until it says it can be updated: the badge is the Gasho server's alone.
    const daemon = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId, cwd: "/work/gasho", name: "e2e-session" })] });
    await page.clock.install();
    await page.goto("/");
    const row = serverRow(page);
    const section = updates(page);
    const dialog = page.getByRole("alertdialog");

    await test.step("サイドバーの「端末」に、Gasho サーバーの更新で「更新」のバッジが出る", async () => {
      const item = await devicesItem(page);
      await expect(item).toContainText("更新");
      await openDevices(page, item);
    });

    await test.step("Gasho サーバーのカードに、動いているバージョンと、更新できるバージョンが出る", async () => {
      await expect(row).toContainText(`gasho-hub ${OLD}`);
      await expect(row.getByText(`→ ${NEW}`, { exact: true })).toBeVisible();
      expect(await updatesIn(page, row)).toEqual([`${NEW} に更新`]);
    });

    await test.step("確認のダイアログに、取り込んで確かめることと、変更のリンクが出る", async () => {
      await fromMenu(page, row, `${NEW} に更新`);
      await expect(dialog.getByRole("heading")).toHaveText(`Gasho サーバーを ${NEW} に更新しますか？`);
      await expect(dialog).toContainText(
        `${NEW} を取り込み、起動できるかと、データベースを開けるか（写しで）を確かめてから切り替えて、Gasho サーバーを起動し直します。`,
      );
      await expect(dialog).toContainText("新しいバージョンがうまく起動しなかったとき（1分のうちに止まったとき）は、自動で前のバージョンに戻します。");
      await expect(dialog.getByRole("link", { name: `${OLD} からの変更を GitHub で見る` })).toHaveAttribute(
        "href",
        // The TypeScript Gasho server's releases (0.x) are 4rtofl/Gasho.Legacy's, the Go one's (1.x) Gasho.Hub's.
        `https://github.com/${runsGo("hub") ? "4rtofl/Gasho.Hub" : "4rtofl/Gasho.Legacy"}/compare/hub-v${OLD}...hub-v${NEW}`,
      );
    });

    await test.step("取り込めないと、失敗したと理由が出て、何も変えずに、もう一度更新できる", async () => {
      // npm cannot install it (the TypeScript one), or its release is not there (the Go one).
      await hub.offerHubUpdate(NEW, { missing: true });
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(dialog).toBeHidden();
      await expect(row).toContainText(`${NEW} への更新に失敗しました（たった今）。何も変えていません。`);
      await expect(row).toContainText(runsGo("hub") ? `Gasho サーバー ${NEW} のリリースがありません（` : `npm で @4rtofl/gasho-hub@${NEW} を入れられませんでした：`);
      await expect(row).toContainText(`gasho-hub ${OLD}`);
      expect(await updatesIn(page, row)).toEqual([`${NEW} に更新`]);
    });

    let held: Extract<HubToDaemon, { type: "session.input" }> | undefined;
    await test.step("（用意）working server が答えない入力を 1 件送っておく", async () => {
      daemon.handle("session.input", (msg) => {
        held = msg;
        return undefined;
      });
      await page.goto(`/#/s/${encodeURIComponent(daemon.machineId)}/${sessionId}`);
      await chatBox(page).fill("README を読んで");
      await page.getByRole("button", { name: "送信" }).click();
      await daemon.waitFor("session.input");
      await page.goto("/#/devices");
    });

    await test.step("取り込みと確かめのあと、処理中の命令が終わるのを待つ", async () => {
      await hub.offerHubUpdate(NEW, { delayMs: 2000 });
      await fromMenu(page, row, `${NEW} に更新`);
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(section).toContainText("Gasho サーバー：新しいバージョンを取り込んでいます");
      await expect(section).toContainText("Gasho サーバー：処理中の命令が終わるのを待っています", { timeout: 60_000 });
      await expect(row.getByText(/への更新に失敗しました/)).toHaveCount(0);
    });

    await test.step("処理中の命令を待つあいだ、ほかの命令は断られる", async () => {
      daemon.setCapabilities({ update: { canUpdate: true } });
      const mac = machineRow(page, "mac");
      await fromMenu(page, mac, `${NEWER} に更新`);
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(dialog).toContainText("Gasho サーバーを更新しています。起動し直したら、もう一度試してください。");
      await dialog.getByRole("button", { name: "キャンセル" }).click();
      expect(daemon.received.filter((m) => m.type === "daemon.update")).toEqual([]);
    });

    await test.step("命令が終わると切り替えて起動し直し、つながらないまま 2 分を超えると、ログを見るよう出る", async () => {
      await service.holdRestarts();
      if (!held) throw new Error("no input held");
      daemon.send(commandResult(held));
      await expect.poll(() => hub.proc.log(), { timeout: 60_000 }).toContain("gasho-hub ended (75)");
      const slow = row.getByText("起動し直してから2分以上たっても、つながりません。", { exact: false });
      await expect(section).toContainText("Gasho サーバー：切り替えて、起動し直しています");
      await expect(slow).toHaveCount(0);
      await moveClock(page, 121_000);
      await expect(slow).toBeVisible();
    });

    await test.step(`起動し直した新しいバージョンにつながると、ページは${HUB_SERVES_SCREEN ? "そのバージョンの画面に読み込み直され" : "読み込み直さずにつなぎ直し"}、試験のあと確定して、更新したと出て、前のバージョンに戻せる`, async () => {
      await mark(page);
      await service.allowRestarts();
      await expect(row).toContainText(`gasho-hub ${NEW}`, AFTER_RESTART);
      if (HUB_SERVES_SCREEN) await expect.poll(() => marked(page), AFTER_RESTART).toBe(false);
      await expect.poll(() => hub.proc.log(), AFTER_RESTART).toContain(`${NEW} started well; it is no longer on trial`);
      await expect(row.getByRole("img", { name: "更新しました" })).toBeVisible();
      await expect(section).toContainText(`${NEW} に更新しました`);
      expect(await updatesIn(page, row)).toEqual([`${OLD} に戻す`]);
      // The steps the screen showed too briefly to be seen, in the Gasho server's log, in order.
      const log = hub.proc.log();
      const order = ["installing", "checking", "waiting for the commands under way", "switched; ending so that the service starts it"].map((s) =>
        log.lastIndexOf(`update to ${NEW}: ${s}`),
      );
      expect(order.every((at, i) => at >= 0 && (i === 0 || at > (order[i - 1] ?? 0)))).toBe(true);
      if (!HUB_SERVES_SCREEN) {
        // The version on trial had gasho-web serve the screen, telling of a URL that reaches it, before it was confirmed.
        expect(log).toMatch(/gasho-web tells of http:\/\/127\.0\.0\.1:\d+, which reaches this Gasho server/);
        expect(await marked(page)).toBe(true);
      }
    });

    // The badge once updated is seen in the next test: in WebKit, with the page's clock installed, the sidebar's
    // drawer does not close on the page loaded again.
  });

  test(`更新して${HUB_SERVES_SCREEN ? "読み込み直した" : "つなぎ直した"}ページに、更新したと出る`, async ({ page, hub }) => {
    test.slow();
    await hub.offerHubUpdate(NEW);
    await page.goto("/#/devices");
    const row = serverRow(page);
    await mark(page);
    await fromMenu(page, row, `${NEW} に更新`);
    await page.getByRole("alertdialog").getByRole("button", { name: "更新する" }).click();
    await expect.poll(() => hub.proc.log(), AFTER_RESTART).toContain(`${NEW} started well; it is no longer on trial`);
    await expect.poll(() => marked(page), AFTER_RESTART).toBe(!HUB_SERVES_SCREEN);
    await expect(row).toContainText(`gasho-hub ${NEW}`);
    await expect(row.getByRole("img", { name: "更新しました" })).toBeVisible();
    await expect(updates(page)).toContainText(`${NEW} に更新しました`);
    // Updated, the Gasho server has nothing to update to: the badge is gone.
    const item = await devicesItem(page);
    await expect(item).not.toContainText("更新");
    await openDevices(page, item);
  });
});

test.describe("gasho-daemon・Gasho サーバー・Web のすべてに新しいバージョンがある Gasho", () => {
  // The Go Gasho server and gasho-web, each as its service (Linux).
  const problem = hubServiceProblem() ?? (runsGo("hub") ? webServiceProblem() : "Go の Gasho サーバーでだけ試す（TypeScript 版は画面を自分で配る）");
  test.skip(!!problem, problem);
  const [WEB_OLD, WEB_NEW] = WEB_SERVICE_VERSIONS;
  test.use({
    hubOptions: {
      service: { version: OLD },
      webService: { version: WEB_OLD },
      npm: [npmLatestAnswer(DAEMON_PACKAGE, NEWER), npmLatestAnswer(HUB_PACKAGE, NEW)],
      env: { GASHO_HUB_PROBATION_MS: "3000" },
    },
  });

  test("「すべて更新」を 1 回押すと、gasho-daemon・Gasho サーバーの順に更新し、つなぎ直したあと Web も新しいバージョンになる", async ({ page, hub }) => {
    test.slow();
    const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { update: { canUpdate: true } } });
    await page.goto("/#/devices/updates");
    const section = updates(page);
    // gasho-web answers of itself, after the page has loaded.
    await expect.poll(() => updatesIn(page, webRow(page, WEB_OLD)), { timeout: 30_000 }).toEqual([`${WEB_NEW} に更新`]);
    await mark(page);

    await test.step("数に 3 つとも入り、確認のダイアログに更新する順に出る", async () => {
      await section.getByRole("button", { name: "すべて更新（3）" }).click();
      const dialog = page.getByRole("alertdialog", { name: /^3 つを(.+ に)?更新しますか？$/ });
      await expect(dialog.getByRole("list", { name: "更新するもの" }).getByRole("listitem")).toHaveText([
        new RegExp(`^mac\\s*${DAEMON.replaceAll(".", "\\.")} → ${NEWER.replaceAll(".", "\\.")}`),
        new RegExp(`^Gasho サーバー\\s*${OLD.replaceAll(".", "\\.")} → ${NEW.replaceAll(".", "\\.")}`),
        new RegExp(`^Web\\s*${WEB_OLD.replaceAll(".", "\\.")} → ${WEB_NEW.replaceAll(".", "\\.")}`),
      ]);
      await dialog.getByRole("button", { name: "更新する" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("gasho-daemon が新しいバージョンでつながると、Gasho サーバーを更新する", async () => {
      expect(await daemon.waitFor("daemon.update")).toMatchObject({ version: NEWER });
      await daemon.startAgain({ version: NEWER, capabilities: { update: { canUpdate: true, previous: DAEMON } } });
      await expect(section).toContainText("更新しています（2/3）");
      await expect(section).toContainText("Gasho サーバー");
    });

    await test.step("Gasho サーバーが起動し直して接続が切れても、試験が済み、Web も新しいバージョンになる", async () => {
      await expect.poll(() => hub.proc.log(), AFTER_RESTART).toContain(`${NEW} started well; it is no longer on trial`);
      // The Gasho server's update installs gasho-web's latest too (its release says gashoWeb), and the page reloads to it
      // (nothing is being written): 「すべて更新」's own step for Web has nothing left to do.
      await expect.poll(() => marked(page), AFTER_RESTART).toBe(false);
      await expect(serverRow(page)).toContainText(`gasho-hub ${NEW}`, AFTER_RESTART);
      await expect(webRow(page, WEB_NEW)).toBeVisible(AFTER_RESTART);
      await expect(webRow(page, WEB_NEW)).not.toContainText(/失敗しました|戻しました|更新しませんでした|始められませんでした/);
      expect(await updatesIn(page, webRow(page, WEB_NEW))).not.toContain(`${WEB_NEW} に更新`);
    });
  });
});

test.describe("試験中の Gasho サーバー", () => {
  test.skip(!!hubServiceProblem(), hubServiceProblem());
  test.use({
    hubOptions: {
      service: { version: NEW, trialFrom: OLD },
      npm: [npmLatestAnswer(DAEMON_PACKAGE, DAEMON), npmLatestAnswer(HUB_PACKAGE, NEW)],
      // Long enough for the test to stop it before it is confirmed.
      env: { GASHO_HUB_PROBATION_MS: "600000" },
    },
  });

  test("試験中に止まると前のバージョンに自動で戻り、そのことと理由が出て、戻したバージョンはバッジに出ない", async ({ page, hub }) => {
    test.slow();
    const service = hub.service;
    if (!service) throw new Error("the Gasho server does not run as a service");
    await page.clock.install();
    await page.goto("/#/devices");
    const row = serverRow(page);
    const section = updates(page);

    await test.step("試験中は、更新したと出て、「…」に前のバージョンに戻すが出る", async () => {
      await expect(row).toContainText(`gasho-hub ${NEW}`);
      await expect(section).toContainText(`${NEW} に更新しました`);
      await expect(row.getByRole("img", { name: "更新しました" })).toBeVisible();
      expect(await updatesIn(page, row)).toEqual([`${OLD} に戻す`]);
    });

    await test.step("確定する前に止まると、前のバージョンに自動で戻り、そのことと理由が出る", async () => {
      service.crash();
      await expect(row).toContainText(`gasho-hub ${OLD}`, AFTER_RESTART);
      await expect(row).toContainText(`${NEW} が起動しなかったので、${OLD} に自動で戻しました（たった今）。`);
      await expect(row.getByText("起動したあと、確かめが済む前に止まりました。", { exact: false })).toBeVisible();
      await expect(row.getByRole("img", { name: "自動で戻しました" })).toBeVisible();
    });

    await test.step("自動で戻したバージョンは、カードでは更新できるが、サイドバーのバッジには出ない", async () => {
      expect(await updatesIn(page, row)).toEqual([`${NEW} に更新`]);
      const item = await devicesItem(page);
      await expect(item).not.toContainText("更新");
      await openDevices(page, item);
    });

    await test.step("時計を進めると、自動で戻した時刻が変わる", async () => {
      await moveClock(page, 3600_000);
      await expect(row).toContainText(`${OLD} に自動で戻しました（1 時間前）。`);
    });
  });
});

test.describe("常駐させずに動かしている Gasho サーバー", () => {
  test.skip(!!hubServiceProblem(), hubServiceProblem());
  test.use({ hubOptions: { service: { version: OLD, asService: false }, npm: [npmLatestAnswer(DAEMON_PACKAGE, DAEMON), npmLatestAnswer(HUB_PACKAGE, NEW)] } });

  test("更新できない理由と、常駐させるコマンドを出し、押すとコピーする", async ({ page }) => {
    await recordCopies(page);
    await page.goto("/#/devices");
    const row = serverRow(page);
    await expect(updates(page)).toContainText(`${NEW} が出ています`);
    await expect(row).toContainText("常駐させずに動かしているので、Gasho からは更新できません。");
    expect(await updatesIn(page, row)).toEqual([]);
    // The TypeScript one is set up as a service with npx; the Go one, with the install.sh of its releases (the fake
    // gasho.4rtofl.org/hub/ here).
    const command = runsGo("hub") ? /^curl -fsSL http:\/\/127\.0\.0\.1:\d+\/hub\/install\.sh \| sh$/ : /^npx @4rtofl\/gasho-hub@latest service install$/;
    await row.getByRole("button", { name: command }).click();
    await expect.poll(() => copied(page)).toEqual([expect.stringMatching(command)]);
    const item = await devicesItem(page);
    await expect(item).not.toContainText("更新");
    await openDevices(page, item);
  });
});
