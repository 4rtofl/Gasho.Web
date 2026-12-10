// The plugins screen (views/plugins.tsx): what is installed and what GashoPlugins offers.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { PluginInfo } from "@gasho/protocol";
import { SETTINGS_SIDEBAR } from "@/lib/beta";
import { PluginsView } from "@/views/plugins";
import { connectHub } from "./hub";

test("the catalog cannot be read again while the page is not connected to the Gasho server, as nothing would ask for it", async () => {
  const hub = await connectHub();
  render(<PluginsView />);
  await hub.say({ type: "plugin.catalog", catalog: { repo: "4rtofl/GashoPlugins", checkedAt: 1, plugins: [] } });
  const reload = screen.getByRole<HTMLButtonElement>("button", { name: "再読み込み" });
  expect(reload.disabled).toBe(false);
  hub.drop();
  expect(reload.disabled).toBe(true);
});

test("before the Gasho server's first snapshot, the screen says it is loading the plugins, as a plugin's part does", async () => {
  render(<PluginsView />);
  const installed = screen.getByRole("region", { name: "入れたもの" });
  expect(installed.textContent).toContain("読み込み中…");
  expect(installed.textContent).not.toContain("まだプラグインは入っていません。");
  await connectHub();
  expect(installed.textContent).toContain("まだプラグインは入っていません。");
});

test("the card of a plugin Gasho took in asks for it to be removed", async () => {
  const plugin = (id: string, name: string): PluginInfo => ({
    id,
    manifest: { id, name, version: "1.0.1", api: "1.8", web: { js: "web.js" } },
    dev: false,
    enabled: true,
    values: {},
    shared: {},
  });
  await connectHub({ plugins: [plugin("better-worktree-list", "Better WorktreeList"), plugin("notes", "メモ"), plugin("pondering", "Pondering")] });
  render(<PluginsView />);
  const cards = screen.getByRole("region", { name: "入れたもの" }).querySelectorAll("li");
  const noted = (name: string) => [...cards].find((c) => c.textContent?.includes(name))?.textContent?.includes("Gasho の本体に取り込みました。外してください。");
  expect(cards).toHaveLength(3);
  expect(noted("Better WorktreeList")).toBe(true);
  expect(noted("Pondering")).toBe(true);
  expect(noted("メモ")).toBe(false);
});

test("with the Beta feature settings-sidebar, a plugin's 「設定」 opens its settings in its card, and closes them", async () => {
  const user = userEvent.setup();
  location.hash = "#/plugins";
  const notes: PluginInfo = {
    id: "notes",
    manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.8", settings: { shown: { label: "表示する", scope: "server", type: "boolean", default: false } } },
    dev: false,
    enabled: true,
    values: { shown: true },
    shared: {},
  };
  const feature = { id: SETTINGS_SIDEBAR, name: "設定", description: "", epic: "4rtofl/Gasho.Epic#320", status: "trial" as const, default: true, requires: {}, on: true, chosen: false, enabled: true, missing: [] };
  const hub = await connectHub({ plugins: [notes], beta: { channel: "beta", features: [feature], concluded: [] } });
  render(<PluginsView />);
  const open = screen.getByRole("button", { name: "設定" });
  expect(open.getAttribute("aria-expanded")).toBe("false");

  await user.click(open);
  expect(location.hash).toBe("#/plugins/p/notes");
  const settings = screen.getByRole("region", { name: "メモ の設定" });
  await user.click(within(settings).getByRole("checkbox", { name: "表示する" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "plugin.setting", plugin: "notes", key: "shown", value: false });

  await user.click(open);
  expect(location.hash).toBe("#/plugins");
  expect(screen.queryByRole("region", { name: "メモ の設定" })).toBeNull();
});
