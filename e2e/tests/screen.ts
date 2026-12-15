// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the scenarios of the whole screen share: where the connection is told (the sidebar's footer on a computer, the
// top bar on a phone), and the drawer that holds the sidebar on a phone.
import type { Page, WebSocketRoute } from "@playwright/test";
import { expect } from "./fixtures.ts";

export interface PageConnection {
  /** How many connections the page has made to the Gasho server. */
  readonly made: number;
  /** Closes the page's connection, as a network that lost it; the Gasho server keeps running, and the page connects again. */
  drop(): Promise<void>;
}

/** The page's connection to the Gasho server: /ws/client, with what it asks for (?operations=latest). */
export const CLIENT_SOCKET = /\/ws\/client(\?|$)/;

/** Passes the page's connection to the Gasho server (/ws/client) through the test, to drop it. Set before the page opens. */
export async function routeConnection(page: Page): Promise<PageConnection> {
  const open: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  let made = 0;
  await page.routeWebSocket(CLIENT_SOCKET, (ws) => {
    made++;
    open.push({ page: ws, server: ws.connectToServer() });
  });
  return {
    get made() {
      return made;
    },
    async drop() {
      for (const c of open.splice(0)) {
        await c.server.close().catch(() => undefined);
        // Not 4401, with which the Gasho server tells a browser it is no longer registered.
        await c.page.close({ code: 4000, reason: "dropped by the test" }).catch(() => undefined);
      }
    },
  };
}

/** Below md (apps/web/src/lib/media.ts), the sidebar is a drawer and the top bar shows. */
export const onPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1280) < 768;

/** On a phone, opens the drawer that holds the sidebar; on a computer, the sidebar is there already. */
export async function openSidebar(page: Page): Promise<void> {
  if (onPhone(page)) await page.getByRole("button", { name: "サイドバーを開く" }).click();
}

/** On a phone, closes the drawer (it is a dialog: an open one keeps the page from reloading itself for a new build). */
export async function closeSidebar(page: Page): Promise<void> {
  if (!onPhone(page)) return;
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "サイドバー" })).toBeHidden();
}

/**
 * The connection as a session's screen tells it, in its footer: 接続中 · <this browser's name>, or 再接続中…. On a phone
 * the footer has only its dot: the top bar tells of a connection that is down, and the footer's details tell both.
 */
export async function expectConnection(page: Page, connected: boolean, deviceName: string, timeout?: number): Promise<void> {
  const footer = page.getByTestId("session-footer");
  if (!onPhone(page)) {
    await expect(footer.getByText(`${connected ? "接続中" : "再接続中…"} · ${deviceName}`, { exact: true })).toBeVisible({ timeout });
    return;
  }
  const topBar = page.getByRole("banner").getByText("再接続中…", { exact: true });
  if (!connected) {
    await expect(topBar).toBeVisible({ timeout });
    return;
  }
  await expect(topBar).toBeHidden({ timeout });
  await footer.getByRole("button", { name: /^接続中。/ }).click();
  await expect(page.getByRole("dialog", { name: "使用量" }).getByText(`接続中 · ${deviceName}`, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "使用量" })).toBeHidden();
}

/**
 * The width of the sidebar on a computer, rounded: 248 open (by default), 56 folded into its icons. Its foot has no
 * 「サイドバーを畳む」 button (4rtofl/Gasho.Epic#161): ⌘B / Ctrl+B and ⌘K's palette fold it.
 */
export const sidebarWidth = async (page: Page): Promise<number> =>
  Math.round((await page.getByRole("navigation", { name: "メニュー" }).locator("xpath=../..").boundingBox())?.width ?? 0);
