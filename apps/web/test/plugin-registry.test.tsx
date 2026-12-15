// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Loading the plugins' web parts (src/plugins/registry.ts), as the Gasho server announces their versions.
import { render, screen } from "@testing-library/react";
import type { PluginInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { usePluginRegistry } from "@/plugins/registry";
import { connectHub } from "./hub";

const info = (hash: string, web: PluginInfo["web"]): PluginInfo => ({
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.10", web: { js: "web.js" } },
  dev: false,
  enabled: true,
  hash,
  web,
  values: {},
  shared: {},
});

/** The version loaded, and what the plugins screen would say of the plugin. */
function Shown() {
  const { parts, errors } = usePluginRegistry();
  return <p>{`版 ${parts.map((p) => p.version).join(",")}・${errors.notes ?? "エラーなし"}`}</p>;
}

test("an older version that fails to load once a newer one has loaded says nothing: the newer one runs", async () => {
  const hub = await connectHub({ plugins: [] });
  let failCss = () => {};
  // The older version's web.css is answered only once the newer version (without one) has loaded.
  vi.stubGlobal("fetch", () => new Promise((resolve) => (failCss = () => resolve({ ok: false }))));
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<Shown />);
  await hub.say({ type: "plugins", plugins: [info("h1", { js: "/test/sample-plugin.ts", css: "/h1/web.css" })] });
  await hub.say({ type: "plugins", plugins: [info("h2", { js: "/test/sample-plugin.ts" })] });
  expect(await screen.findByText("版 h2・エラーなし")).toBeTruthy();
  failCss();
  await vi.waitFor(() => expect(said).toHaveBeenCalled());
  expect(screen.getByText("版 h2・エラーなし")).toBeTruthy();
});

test("a plugin Gasho took in is not loaded: what it showed shows once, Gasho's own", async () => {
  const hub = await connectHub({ plugins: [] });
  const fetched = vi.fn(() => Promise.resolve({ ok: false }));
  vi.stubGlobal("fetch", fetched);
  render(<Shown />);
  const taken = { ...info("h1", { js: "/test/sample-plugin.ts", css: "/h1/web.css" }), id: "better-worktree-list" };
  await hub.say({ type: "plugins", plugins: [taken, info("h2", { js: "/test/sample-plugin.ts" })] });
  // The other plugin loads; the one taken in is not even fetched.
  expect(await screen.findByText("版 h2・エラーなし")).toBeTruthy();
  expect(fetched).not.toHaveBeenCalled();
});
