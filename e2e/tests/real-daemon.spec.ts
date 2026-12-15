// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The same way with gasho-daemon (the published package, harness/gasho.ts) in place of the fake one: it starts the fake
// claude in a terminal of its own, types the instruction into its prompt box, and sends the conversation the fake
// writes to its transcript.
import fs from "node:fs";
import type { Page } from "@playwright/test";
import { claudePluginDir } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";

/**
 * The new session's chat box: chatBox's 「Agent への指示を入力…」 while the conversation shows as one, 「続けて指示する」 in
 * its pages, which the screen shows when the Gasho server gives its turns (the Go gasho-hub after 9f2ff4d of
 * 4rtofl/Gasho.Hub).
 */
const newChatBox = (page: Page) => chatBox(page).or(page.locator('[aria-placeholder="続けて指示する"]'));

/** The Claude Code plugin of the gasho-daemon the tests run (harness/gasho.ts). */
const claudePlugin = claudePluginDir;

test("本物の daemon: 画面から起動したセッションに送った指示が claude に届き、返事が画面に出る", async ({ page, hub }) => {
  // gasho-daemon reads the terminal's screen and `claude agents` every second or so.
  test.slow();
  await hub.startDaemon({ name: "real", folders: ["work/gasho"] });
  await hub.claude.set({ replies: [{ text: "README を読んで", reply: "README を読みました。" }] });

  await page.goto("/");
  await expect(page.getByText(/gasho-daemon \d/)).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "新しいセッション" }).click();
  await page.getByRole("button", { name: "起動する", exact: true }).click();

  await newChatBox(page).fill("README を読んで");
  await page.getByRole("button", { name: "送信" }).click();
  await expect(page.getByText("README を読みました。")).toBeVisible({ timeout: 60_000 });
  const launched = (await hub.claude.calls()).filter((c) => c.args[0]?.startsWith("--remote-control="));
  expect(launched).toHaveLength(1);
  expect(launched[0]?.cwd).toBe(`${hub.home}/work/gasho`);
});

test("本物の daemon: 起動したセッションは gasho のプラグインと worktree の hook つきで動き、「/」に gasho のスキルが出る", async ({ page, hub }) => {
  test.slow();
  await hub.startDaemon({ name: "real", folders: ["work/gasho"] });

  await page.goto("/");
  await expect(page.getByText(/gasho-daemon \d/)).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "新しいセッション" }).click();
  await page.getByRole("button", { name: "起動する", exact: true }).click();

  const input = newChatBox(page);
  await expect(input).toBeVisible({ timeout: 60_000 });
  const launched = (await hub.claude.calls()).filter((c) => c.args[0]?.startsWith("--remote-control="));
  expect(launched).toHaveLength(1);
  const args = launched[0]?.args ?? [];
  expect(fs.realpathSync(args[args.indexOf("--plugin-dir") + 1] ?? "")).toBe(claudePlugin());
  expect(args[args.indexOf("--append-system-prompt") + 1]).toContain("gasho-daemon session launch");
  const settings = JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}");
  expect(settings.hooks.PreToolUse[0].matcher).toBe("Agent|Task|EnterWorktree");
  expect(settings.statusLine.command).toContain("statusline-relay");

  await input.fill("/gasho:");
  const menu = page.getByRole("listbox", { name: "スキル" });
  await expect(menu.getByRole("option", { name: /gasho:launch-gasho-session/ })).toBeVisible({ timeout: 30_000 });
  await expect(menu.getByRole("option", { name: /gasho:remove-gasho-worktree/ })).toBeVisible();
  await expect(menu.getByRole("option", { name: /gasho:verify-in-chrome/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("gasho-skills.png") });
});

test("本物の daemon: session launch で起動したセッションにも、設定の既定のモデルと Effort が使われる", async ({ page, hub }) => {
  test.slow();
  const daemon = await hub.startDaemon({ name: "real", folders: ["work/gasho"] });

  await page.goto("/#/settings/claude");
  const opus = page.getByRole("radiogroup", { name: "Claude Code の既定のモデル" }).getByRole("radio", { name: /^Opus/ });
  await opus.click();
  await expect(opus).toBeChecked();
  const max = page.getByRole("radiogroup", { name: "Claude Code の既定の Effort" }).getByRole("radio", { name: "Max" });
  await max.click();
  await expect(max).toBeChecked();

  await daemon.session("launch", "--cwd", `${hub.home}/work/gasho`, "--name", "cli");
  const launched = (await hub.claude.calls()).filter((c) => c.args[0]?.startsWith("--remote-control="));
  expect(launched).toHaveLength(1);
  const args = launched[0]?.args ?? [];
  expect(args[args.indexOf("--model") + 1]).toBe("opus");
  expect(args[args.indexOf("--effort") + 1]).toBe("max");
});
