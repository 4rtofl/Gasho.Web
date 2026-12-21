// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「Ctrl+Enter で送信する」 of the settings' 「一般」 (4rtofl/Gasho.Epic#1035): on, Enter adds a line in the chat box and
// Ctrl+Enter (⌘+Enter) sends, kept in this browser across a reload; off, the box is as it was.
import type { Page } from "@playwright/test";
import { chatBox, expect, test } from "./fixtures.ts";
import { openSession, sessionPath } from "./session-helpers.ts";

const toggle = (page: Page) => page.getByRole("switch", { name: "Ctrl+Enter で送信する" });

test("「一般」の「Ctrl+Enter で送信する」をオンにすると Enter で改行・Ctrl+Enter で送信し、開き直しても残る。オフに戻すと今までどおり", async ({
  page,
  hub,
  isMobile,
}) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);

  await page.goto("/#/settings/general");
  await expect(page.getByRole("heading", { level: 1, name: "一般" })).toBeVisible();
  await expect(toggle(page)).not.toBeChecked();
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  await page.reload();
  await expect(toggle(page)).toBeChecked();

  await page.goto(sessionPath(daemon));
  await box.click();
  await page.keyboard.type("1 行目");
  await page.keyboard.press("Enter");
  await page.keyboard.type("2 行目");
  await expect(box).toHaveEditorText("1 行目\n2 行目");
  await page.keyboard.press("ControlOrMeta+Enter");
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: "1 行目\n2 行目" });
  await expect(box).toHaveEditorText("");

  await page.goto("/#/settings/general");
  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  await page.goto(sessionPath(daemon));
  await box.click();
  await page.keyboard.type("3 行目");
  await page.keyboard.press("Enter");
  // As before: Enter sends on a computer, and adds a line on a touch device.
  if (isMobile) {
    await expect(box).toHaveEditorText("3 行目\n");
    await page.keyboard.press("ControlOrMeta+Enter");
  }
  await daemon.waitFor("session.input", (m) => m.text === "3 行目");
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(2);
});
