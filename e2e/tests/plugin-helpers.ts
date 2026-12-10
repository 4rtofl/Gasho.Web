// What the plugins' scenarios share: the sidebar (in its drawer on a phone), a card of the plugins screen, and the
// state a fake gasho-daemon tells of the plugins' daemon parts.
import type { DaemonPluginStatus } from "@gasho/protocol";
import type { Locator, Page } from "@playwright/test";
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";
import { type FakeDaemon, gashoVersion, runsGo, TEST_PLUGINS } from "../harness/index.ts";
import { expect } from "./fixtures.ts";
import { onPhone } from "./screen.ts";

export const plugin = (id: string) => `${TEST_PLUGINS}/${id}`;

/**
 * Whether the Gasho server keeps the headings of the sidebar's worktrees and where they were put (ServerInfo.headings):
 * the Go gasho-hub from 1.27.2 on (4rtofl/Gasho.Hub#99). With it, the menu of the list offers 「手で決めた状態」 too.
 */
export function keepsHeadings(): boolean {
  const [major = 0, minor = 0, patch = 0] = gashoVersion("hub").split(".").map(Number);
  return runsGo("hub") && (major > 1 || (major === 1 && (minor > 27 || (minor === 27 && patch >= 2))));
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
 * A plugin's card in a list of the plugins screen (入れたもの, GashoPlugins にあるもの), by the name its first line starts
 * with (a note of another card may name it too).
 */
export function card(list: Locator, name: string): Locator {
  const first = list.page().locator("p:first-child", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
  return list.getByRole("listitem").filter({ has: first });
}

/** What a gasho-daemon of today tells the Gasho server of its plugins' daemon parts. */
export function pluginStatus(d: FakeDaemon, plugins: DaemonPluginStatus[], api = PLUGIN_API): void {
  d.send({ type: "plugin.status", api, plugins });
}
