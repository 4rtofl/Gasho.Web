// The plugins screen (views/plugins.tsx): what is installed and what GashoPlugins offers.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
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
