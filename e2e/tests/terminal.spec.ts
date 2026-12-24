// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The terminal of a session's folder that a plugin opens (the part terminal, and end-terminal, which it asks of the screen), in
// two browsers at once, through the Gasho server's relay of terminals (4rtofl/Gasho.Hub#72, gasho-hub 1.6.0 and later).
// gasho-daemon is the fake one, with a shell of its own: one per session, which echoes what is typed to every terminal
// open on it. The test plays the plugin's component (plugin-play.ts).
import type { Browser, BrowserContext, Page } from "@playwright/test";
import type { DaemonToHub } from "@gasho/protocol";
import { type FakeDaemon, fakeSession, type GashoHub, goHubFrom } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { plugin } from "./plugin-helpers.ts";
import { play, tree2 } from "./plugin-play.ts";
import { onPhone } from "./screen.ts";

const SESSION = "6d2b9f0e-4c1a-4e7b-9a3d-2f5c8e1b7a40";
const FOLDER = "/work/app";
const OLD_DAEMON = "この working server の gasho-daemon は古いため、ターミナルを開けません。gasho-daemon を更新してください。";

/** gasho-hub relays terminals from 1.6.0. */
const relaysTerminals = () => goHubFrom("1.6.0");

/**
 * A shell as gasho-daemon keeps one: what it wrote so far (an attach gets it all with reset), and the terminals attached
 * to it, which get what it writes next. Typed keys are echoed, Enter as a new line and a prompt; "終了" ends it.
 */
function fakeShell(d: FakeDaemon) {
  let screen = "$ ";
  const attached = new Set<string>();
  const typed: string[] = [];
  const write = (data: string) => {
    // What an attach redraws: the screen and some lines above it, in one output (gasho-daemon's are up to 64 KB).
    screen = (screen + data).slice(-32 * 1024);
    for (const terminal of attached) d.send({ type: "terminal.output", terminal, data });
  };
  d.handle("terminal.open", (m): DaemonToHub[] => {
    attached.add(m.terminal);
    return [
      { type: "terminal.opened", terminal: m.terminal },
      { type: "terminal.output", terminal: m.terminal, data: screen, reset: true },
    ];
  });
  d.handle("terminal.redraw", (m) => ({ type: "terminal.output", terminal: m.terminal, data: screen, reset: true }));
  d.handle("terminal.input", (m) => {
    if (!attached.has(m.terminal)) return undefined;
    typed.push(m.data);
    write(m.data.replaceAll("\r", "\r\n$ "));
    return undefined;
  });
  d.handle("terminal.close", (m) => {
    attached.delete(m.terminal);
    return undefined;
  });
  d.handle("terminal.end", () => {
    const all = [...attached];
    attached.clear();
    // As gasho-daemon ends one: without a code.
    return all.map((terminal): DaemonToHub => ({ type: "terminal.exit", terminal }));
  });
  return { typed, attached, write };
}

function machine(hub: GashoHub, canTerminal = true): Promise<FakeDaemon> {
  return hub.fakeDaemon({
    name: "mac",
    capabilities: { canTerminal },
    sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業", worktree: { path: FOLDER, repo: FOLDER, branch: "main" } })],
  });
}

/** The plugin with the terminal of the session's folder in a panel, and "終了" in its head. */
const playTerminal = (context: BrowserContext, ...on: FakeDaemon[]) =>
  play(
    context,
    {
      "e2e-terminal": {
        contributes: { sessionPanel: [{ id: "shell", label: "シェル" }] },
        permissions: ["terminal"],
        tree: ({ machine = "", sessionId = "" }) => {
          const end = JSON.stringify({ machine, sessionId });
          return tree2((t) => [t.button("終了", end), t.add("terminal", { session: { machine, sessionId } })], { fill: true, header: { title: "シェル", actions: [0] } });
        },
        handle: ({ action }) => [{ type: "end-terminal", ...(JSON.parse(action) as { machine: string; sessionId: string }) }],
      },
    },
    on.map((d) => d.machineId),
  );

const panelUrl = (d: FakeDaemon) => `/#/s/${encodeURIComponent(d.machineId)}/${SESSION}/p/e2e-terminal/shell`;
const rows = (page: Page) => page.locator("[data-gasho-terminal] .xterm-rows");

/** Another browser, registered, with the same panel open. */
async function otherBrowser(browser: Browser, hub: GashoHub, d: FakeDaemon, page: Page) {
  const context = await browser.newContext({ baseURL: hub.screenUrl, viewport: page.viewportSize() });
  await playTerminal(context, d);
  await context.addCookies([await hub.browserCookie("e2e-other")]);
  const other = await context.newPage();
  await other.goto(panelUrl(d));
  return { page: other, close: () => context.close() };
}

/** Types into the terminal: a click gives it the keys. */
async function typeIn(page: Page, text: string) {
  await page.locator("[data-gasho-terminal]").click();
  await page.keyboard.type(text);
}

test.describe("ターミナル", () => {
  test.skip(!relaysTerminals(), "端末を中継する gasho-hub（1.6.0 から。GASHO_E2E_HUB_BIN）が要る");
  test.use({ hubOptions: { plugins: [plugin("e2e-terminal")] } });

  for (const [what, files] of [["JS と CSS", /\/assets\/terminal-view-/], ["JS", /\/assets\/terminal-view-[^/]+\.js/]] as const) {
    test(`回線が切れてターミナルの ${what} を読み込めなくても、戻ってからパネルを開き直すと、見た目も揃って開く`, async ({ page, hub, context }) => {
      const d = await machine(hub);
      await playTerminal(context, d);
      fakeShell(d);
      let down = true;
      await page.route(files, (route) => (down ? route.abort("internetdisconnected") : route.continue()));
      await page.goto(panelUrl(d));
      await expect(page.getByText(/^ターミナルを読み込めませんでした：/)).toBeVisible();

      down = false;
      const show = (url: string) => page.evaluate(`location.hash = ${JSON.stringify(url.slice(1))}`);
      await show(panelUrl(d).replace(/\/p\/.*/, ""));
      await expect(page.locator("[data-gasho-terminal]")).toHaveCount(0);
      await show(panelUrl(d));
      await expect(rows(page)).toContainText("$");
      // xterm.css is there too: without it, the box that takes the keys shows.
      await expect(page.locator("[data-gasho-terminal] .xterm-helper-textarea")).toHaveCSS("opacity", "0");
    });
  }

  test("2 つのブラウザーで同じフォルダーのターミナルを開くと同じ画面が見え、どちらからも打てる。読み込み直すと画面が戻り、「終了」で両方が終わる", async ({ page, hub, browser, context }) => {
    const d = await machine(hub);
    await playTerminal(context, d);
    const shell = fakeShell(d);
    await page.goto(panelUrl(d));
    await expect(rows(page)).toContainText("$");
    const other = await otherBrowser(browser, hub, d, page);
    try {
      await expect(rows(other.page)).toContainText("$");
      await expect.poll(() => shell.attached.size).toBe(2);

      await test.step("片方で打った文字が、両方に出る", async () => {
        await typeIn(page, "echo one\r");
        await expect(rows(page)).toContainText("echo one");
        await expect(rows(other.page)).toContainText("echo one");
        await typeIn(other.page, "echo two\r");
        await expect(rows(page)).toContainText("echo two");
        await expect(rows(other.page)).toContainText("echo two");
      });

      await test.step("Ctrl+C と Esc は、パネルや画面ではなくシェルに届く", async () => {
        await page.locator("[data-gasho-terminal]").click();
        await page.keyboard.press("Control+c");
        await page.keyboard.press("Escape");
        await expect.poll(() => shell.typed.slice(-2)).toEqual(["\x03", "\x1b"]);
        await expect(page.getByRole("heading", { name: "シェル" })).toBeVisible();
      });

      if (onPhone(page)) {
        await test.step("スマホでは、キーの並びから Tab・Ctrl+C・矢印を送れる", async () => {
          const keys = page.getByRole("toolbar", { name: "ターミナルのキー" });
          await keys.getByRole("button", { name: "Tab" }).click();
          await keys.getByRole("button", { name: "上" }).click();
          await keys.getByRole("button", { name: "Ctrl" }).click();
          await page.keyboard.type("c");
          await expect.poll(() => shell.typed.slice(-3)).toEqual(["\t", "\x1b[A", "\x03"]);
        });
      } else {
        await expect(page.getByRole("toolbar", { name: "ターミナルのキー" })).toHaveCount(0);
      }

      await test.step("大量の出力（cat で大きなファイル）を描いているあいだも、ページは止まらない", async () => {
        const line = `${"x".repeat(150)}\r\n`;
        const chunk = line.repeat(Math.floor((60 * 1024) / line.length));
        // 6 MB, in outputs of 60 KB, as gasho-daemon gathers them.
        for (let i = 0; i < 100; i++) shell.write(chunk);
        shell.write("end of cat\r\n$ ");
        // The longest a task of the page waits while it draws: xterm.js draws a little each frame.
        const lag = await page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              let worst = 0;
              let last = performance.now();
              let n = 0;
              const tick = () => {
                const now = performance.now();
                worst = Math.max(worst, now - last);
                last = now;
                if (++n < 40) setTimeout(tick, 25);
                else resolve(worst);
              };
              setTimeout(tick, 25);
            }),
        );
        expect(lag).toBeLessThan(500);
        await expect(rows(page)).toContainText("end of cat", { timeout: 30_000 });
        await expect(rows(other.page)).toContainText("end of cat", { timeout: 30_000 });
      });

      await test.step("読み込み直すと、開き直して今の画面を出す", async () => {
        await page.reload();
        await expect(rows(page)).toContainText("end of cat", { timeout: 30_000 });
        await expect.poll(() => shell.attached.size).toBe(2);
      });

      await test.step("「終了」で、両方のブラウザーのターミナルが終わる", async () => {
        await page.getByRole("button", { name: "終了" }).click();
        await expect(page.getByText("シェルが終了しました。")).toBeVisible();
        await expect(other.page.getByText("シェルが終了しました。")).toBeVisible();
        await other.page.getByRole("button", { name: "開き直す" }).click();
        await expect(other.page.getByText("シェルが終了しました。")).toHaveCount(0);
        await expect.poll(() => shell.attached.size).toBe(1);
      });
    } finally {
      await other.close();
    }
  });

  test("パネルを閉じるとつなぎを外し（シェルは残す）、古い gasho-daemon では更新を促す", async ({ page, hub, context }) => {
    const d = await machine(hub);
    const old = await machine(hub, false);
    await playTerminal(context, d, old);
    const shell = fakeShell(d);
    await page.goto(panelUrl(d));
    await expect(rows(page)).toContainText("$");
    await page.goto(`/#/s/${encodeURIComponent(d.machineId)}/${SESSION}`);
    await d.waitFor("terminal.close");
    expect(shell.attached.size).toBe(0);
    expect(d.received.some((m) => m.type === "terminal.end")).toBe(false);

    await page.goto(panelUrl(old));
    await expect(page.getByText(OLD_DAEMON)).toBeVisible();
    expect(old.received.some((m) => m.type === "terminal.open")).toBe(false);
  });
});
