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
