// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Qwen Code (qwen --acp, 4rtofl/Gasho.Epic#793), which gasho-daemon tells only while the Beta feature qwen-code is on:
// picked from the launch form, its sessions marked as its own, and its missing model said on the 端末 screen. With a
// fake gasho-daemon that says it has Qwen Code; the tests never run a real qwen.
import type { Page } from "@playwright/test";
import type { AgentInfo } from "@gasho/protocol";
import { chatBox, expect, test } from "./fixtures.ts";
import { launches, openHome, started } from "./launch-helpers.ts";

const qwen = (extra: Partial<AgentInfo> = {}): AgentInfo => ({
  status: "available",
  version: "0.30.0",
  canLaunch: true,
  operations: ["effort", "files", "skills"],
  ...extra,
});

/** The card of the working server `name` on the 端末 screen. */
const machineCard = (page: Page, name: string) => page.getByRole("main").getByRole("article", { name, exact: true });
/** The line of Qwen Code on the card of the working server `name`. */
const qwenLine = (page: Page, name: string) =>
  machineCard(page, name)
    .getByRole("list", { name: "エージェント" })
    .getByRole("listitem")
    .filter({ hasText: /^Qwen Code/ });

/**
 * Skips the test where the Gasho server does not relay Qwen Code (one older than 4rtofl/Gasho.Hub#222 leaves it out of
 * what a working server has): told by the line of Qwen Code on the card of the working server `name`.
 */
async function needsRelay(page: Page, name: string): Promise<void> {
  await page.goto("/#/devices/updates");
  await expect(machineCard(page, name).getByText(/^gasho-daemon /)).toBeVisible();
  const relayed = await qwenLine(page, name)
    .first()
    .waitFor({ timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  test.skip(!relayed, "Qwen Code を中継する gasho-hub（4rtofl/Gasho.Hub#222 から。GASHO_E2E_HUB_BIN）が要る");
}

test.describe("偽の gasho-daemon", () => {
  test("起動フォームで Qwen Code を選んで起動し、セッションに Qwen Code の印が付く", async ({ page, hub }) => {
    const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/work/a"], agents: { qwen: qwen() } } });
    daemon.handle("session.launch", (msg) => started(daemon, msg, {}, { agent: msg.agent, name: "Qwen Code の作業" }));
    await needsRelay(page, "mac");
    await openHome(page, 1);
    await page.getByRole("main").getByRole("button", { name: "新しいセッション", exact: true }).click();
    const dialog = page.getByRole("main");
    const agent = dialog.getByRole("combobox", { name: /^エージェント/ });
    await expect(agent.getByRole("option")).toHaveText(["Claude Code", "Qwen Code"]);
    await agent.selectOption("qwen");
    await dialog.getByRole("button", { name: "起動する", exact: true }).click();
    await expect(chatBox(page)).toBeVisible();
    expect(launches(daemon).map((m) => m.agent)).toEqual(["qwen"]);
    await expect(page.getByRole("main").getByRole("img", { name: "Qwen Code" }).first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("qwen-session.png") });
  });

  test("モデルの無い Qwen Code は、端末の画面と起動フォームで、設定ファイルにモデルを書くよう案内する", async ({ page, hub }) => {
    await hub.fakeDaemon({ name: "linux", capabilities: { folders: ["/work/b"], agents: { qwen: qwen({ status: "loginRequired" }) } } });
    await needsRelay(page, "linux");
    await expect(qwenLine(page, "linux")).toContainText(/^Qwen Code\s*0\.30\.0\s*ログインしていません/);
    await openHome(page, 1);
    await page.getByRole("main").getByRole("button", { name: "新しいセッション", exact: true }).click();
    const dialog = page.getByRole("main");
    await expect(dialog.getByRole("combobox", { name: /^エージェント/ }).getByRole("option", { name: "Qwen Code" })).toHaveJSProperty("disabled", true);
    await expect(dialog.getByText("linux の ~/.qwen/settings.json に、使うモデルを書くと使えます。")).toBeVisible();
  });
});
