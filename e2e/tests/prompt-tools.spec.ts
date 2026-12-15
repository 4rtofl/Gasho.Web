// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The button of tools beside the effort level in a session's chat box (the Beta feature prompt-tools,
// 4rtofl/Gasho.Epic#780): ultracode and fast mode as switches of its menu, switched when the next message is sent.
// Fast mode shows only where the working server says it switches it: with a gasho-hub that relays "fast"
// (4rtofl/Gasho.Hub#202), which the test tells from what the page is told.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { BetaFeature, InputFeature } from "@gasho/protocol";
import { commandResult } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET } from "./screen.ts";
import { openSession, SESSION_ID } from "./session-helpers.ts";

const FEATURES: InputFeature[] = ["model", "effort", "ultracode", "fast", "files"];

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, that prompt-tools is
 * enabled or not. What it gives: whether gasho-hub told the page of a working server that switches fast mode.
 */
async function promptTools(context: BrowserContext, enabled: boolean): Promise<() => boolean> {
  const feature: BetaFeature = {
    id: "prompt-tools",
    name: "入力欄のツールのボタン（Ultracode と Fast）",
    description: "",
    epic: "4rtofl/Gasho.Epic#780",
    status: "trial",
    default: false,
    requires: {},
    on: enabled,
    chosen: true,
    enabled,
    missing: [],
  };
  let relaysFast = false;
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; machines?: { features?: string[] }[]; machine?: { features?: string[] } };
      if ([...(m.machines ?? []), ...(m.machine ? [m.machine] : [])].some((x) => x.features?.includes("fast"))) relaysFast = true;
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
  return () => relaysFast;
}

const sendButton = (page: Page) => page.getByRole("button", { name: "送信", exact: true });
const tools = (page: Page) => page.getByRole("button", { name: /^ツール/ });
const item = (page: Page, name: "Ultracode" | "Fast") => page.getByRole("menuitemcheckbox", { name: new RegExp(name) });
const dot = (button: Locator) => button.locator(".bg-amber-400");

test("Beta 機能 prompt-tools が On なら、Effort の右のツールのボタンで Ultracode を切り替え、Effort のメニューには Ultracode が無い", async ({ page, hub, context }) => {
  await promptTools(context, true);
  const daemon = await openSession(page, hub, { session: { model: "Opus 5.5", effort: "medium", ultracode: false } });
  await expect(chatBox(page)).toBeVisible();

  const effort = page.getByRole("button", { name: "Effort：Medium" });
  await effort.click();
  await expect(page.getByRole("menu", { name: "Effort" })).toBeVisible();
  await expect(page.getByRole("menuitemcheckbox")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Right of the effort level.
  const [e, t] = await Promise.all([effort.boundingBox(), tools(page).boundingBox()]);
  expect(t!.x).toBeGreaterThan(e!.x + e!.width - 1);
  await expect(dot(tools(page))).toHaveCount(0);
  await tools(page).click();
  await expect(page.getByRole("menu", { name: "ツール" })).toBeVisible();
  await item(page, "Ultracode").click();
  // Stays open.
  await expect(item(page, "Ultracode")).toHaveAttribute("aria-checked", "true");
  await expect(item(page, "Ultracode")).toContainText("送るときに切り替えます");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "ツール：Ultracode オン（送るときに切り替えます）" })).toBeVisible();
  await expect(dot(tools(page))).toBeVisible();

  await chatBox(page).fill("複数のエージェントで");
  await sendButton(page).click();
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: "複数のエージェントで", ultracode: true });

  daemon.updateSession(SESSION_ID, { ultracode: true });
  await expect(page.getByRole("button", { name: "ツール：Ultracode オン" })).toBeVisible();
  await expect(dot(tools(page))).toHaveCount(0);
  await tools(page).click();
  await expect(item(page, "Ultracode")).toContainText("いまオン");
});

test("Fast をオンにして送ると fast が付き、いまオンになる。切り替えられなければ Fast の選択だけが消え、Sonnet では出さない", async ({ page, hub, context }) => {
  const relaysFast = await promptTools(context, true);
  const daemon = await openSession(page, hub, {
    session: { model: "Opus 5.5", effort: "high", ultracode: false },
    daemon: {
      capabilities: {
        features: FEATURES,
        models: [
          { id: "default", name: "Opus 5.5" },
          { id: "opus", name: "Opus 5.5" },
          { id: "sonnet", name: "Sonnet 5.5" },
        ],
        modelsAt: Date.now(),
      },
    },
  });
  await expect(chatBox(page)).toBeVisible();
  await tools(page).click();
  await expect(item(page, "Ultracode")).toBeVisible();
  if (!relaysFast()) {
    // A gasho-hub that does not know fast mode leaves it out: the switch is not there.
    await expect(item(page, "Fast")).toHaveCount(0);
    test.skip(true, "features の fast を画面に伝える gasho-hub（4rtofl/Gasho.Hub#202）が要る");
  }

  await test.step("Fast をオンにして送ると fast: true が付き、セッションが Fast になると「いまオン」とボタンのアイコンが出る", async () => {
    await item(page, "Fast").click();
    await expect(item(page, "Fast")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "ツール：Fast オン（送るときに切り替えます）" })).toBeVisible();
    await chatBox(page).fill("速く続けて");
    await sendButton(page).click();
    expect(await daemon.waitFor("session.input")).toMatchObject({ text: "速く続けて", fast: true });
    daemon.updateSession(SESSION_ID, { fast: true });
    await expect(page.getByRole("button", { name: "ツール：Fast オン" })).toBeVisible();
    await expect(tools(page).locator(".lucide-zap")).toBeVisible();
    await tools(page).click();
    await expect(item(page, "Fast")).toContainText("いまオン");
    await page.keyboard.press("Escape");
  });

  await test.step("unapplied に fast が来ると、Fast の選択だけが消え、Ultracode の選択は残る", async () => {
    daemon.handle("session.input", (msg) => commandResult(msg, { ok: true, unapplied: ["fast"], warning: "Fast を切り替えられませんでした" }));
    await tools(page).click();
    await item(page, "Fast").click();
    await item(page, "Ultracode").click();
    await page.keyboard.press("Escape");
    await chatBox(page).fill("もう一度");
    await sendButton(page).click();
    expect(await daemon.waitFor("session.input", (m) => m.text === "もう一度")).toMatchObject({ fast: false, ultracode: true });
    await expect(page.getByText("Fast を切り替えられませんでした")).toBeVisible();
    await expect(page.getByRole("button", { name: "ツール：Ultracode・Fast オン（送るときに切り替えます）" })).toBeVisible();
  });

  await test.step("Sonnet を選ぶと Fast のスイッチが消える", async () => {
    await page.getByRole("button", { name: /^モデル：/ }).click();
    await page.getByRole("listbox", { name: "モデル" }).getByRole("option", { name: /^Sonnet/ }).click();
    await tools(page).click();
    await expect(item(page, "Ultracode")).toBeVisible();
    await expect(item(page, "Fast")).toHaveCount(0);
  });
});

test("Beta 機能 prompt-tools が Off なら、ツールのボタンは無く、Ultracode は Effort のメニューにある", async ({ page, hub, context }) => {
  await promptTools(context, false);
  await openSession(page, hub, { session: { model: "Opus 5.5", effort: "medium", ultracode: false }, daemon: { capabilities: { features: FEATURES } } });
  await expect(chatBox(page)).toBeVisible();
  await expect(tools(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Effort：Medium" }).click();
  await expect(item(page, "Ultracode")).toBeVisible();
  await expect(item(page, "Fast")).toHaveCount(0);
});
