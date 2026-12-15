// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the plugins' scenarios share: the sidebar (in its drawer on a phone), a card of the plugins screen, and the
// state a fake gasho-daemon tells of the plugins' daemon parts.
import type { DaemonPluginStatus } from "@gasho/protocol";
import type { Locator, Page } from "@playwright/test";
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";
import { type FakeDaemon, goHubFrom, TEST_PLUGINS } from "../harness/index.ts";
import { expect } from "./fixtures.ts";
import { onPhone } from "./screen.ts";

export const plugin = (id: string) => `${TEST_PLUGINS}/${id}`;

/**
 * Whether the Gasho server keeps the headings of the sidebar's worktrees and where they were put (ServerInfo.headings):
 * the Go gasho-hub from 1.27.2 on (4rtofl/Gasho.Hub#99). With it, the menu of the list offers 「手で決めた状態」 too.
 */
export function keepsHeadings(): boolean {
  return goHubFrom("1.27.2");
}

/**
 * The sidebar's items: on a phone, in the drawer, opened anew (one still closing from the step before would be gone
 * before it is used).
 */
export async function sidebar(page: Page): Promise<Locator> {
  if (!onPhone(page)) return page.getByRole("navigation", { name: "メニュー" });
  const drawer = page.getByRole("dialog", { name: "サイドバー" });
  if ((await drawer.count()) > 0) await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await page.getByRole("button", { name: "サイドバーを開く" }).click();
  const nav = drawer.getByRole("navigation", { name: "メニュー" });
  await expect(nav).toBeVisible();
  return nav;
}

/** The session header's second row, which a phone hides until asked: shown by the toggle of the top bar. */
export async function showHeader(page: Page): Promise<void> {
  if (!onPhone(page)) return;
  const toggle = page.getByRole("banner").getByRole("button", { name: /^ヘッダーを(表示|隠す)$/ });
  if ((await toggle.getAttribute("aria-pressed")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
}

/**
 * A plugin's card on the plugins screen (4rtofl/Gasho.Epic#331), in the tab shown (入れているもの・探す・更新), by its
 * name: its tile, name, description, the first of what is to know of it, its version and its button.
 */
export function card(page: Page, name: string): Locator {
  return page.getByRole("tabpanel").getByRole("listitem").filter({ has: page.getByRole("button", { name: `${name} の詳細を開く`, exact: true }) });
}

/**
 * Shows the tab 「入れているもの」 of the plugins screen (the page is on it). On a phone, the drawer of the sidebar,
 * which stays open over another screen, is closed first.
 */
export async function showInstalled(page: Page): Promise<void> {
  const drawer = page.getByRole("dialog", { name: "サイドバー" });
  if ((await drawer.count()) > 0) await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  const tab = page.getByRole("tab", { name: /^入れているもの/ });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** An installed plugin's card, in the tab 「入れているもの」 of the plugins screen (the page is on it). */
export async function installedCard(page: Page, name: string): Promise<Locator> {
  await showInstalled(page);
  return card(page, name);
}

/**
 * Opens the detail of an installed plugin from the tab 「入れているもの」 of the plugins screen (the page is on it): a
 * dialog, or on a phone a sheet, with all that is to know of it, and its button (無効にする・有効にする・更新).
 */
export async function installedPlugin(page: Page, name: string): Promise<Locator> {
  await showInstalled(page);
  await card(page, name).getByRole("button", { name: `${name} の詳細を開く`, exact: true }).click();
  const detail = page.getByRole("dialog", { name, exact: true });
  await expect(detail).toBeVisible();
  return detail;
}

/** Closes the detail of a plugin. */
export async function closeDetail(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** What a gasho-daemon of today tells the Gasho server of its plugins' daemon parts. */
export function pluginStatus(d: FakeDaemon, plugins: DaemonPluginStatus[], api = PLUGIN_API): void {
  d.send({ type: "plugin.status", api, plugins });
}
