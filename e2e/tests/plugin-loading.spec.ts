// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin being developed (linked) whose new gasho-plugin.json has a problem: the Gasho server keeps the version before,
// and the plugins screen tells why until it is mended.
import fsp from "node:fs/promises";
import path from "node:path";
import type { PluginManifest } from "@gasho/protocol";
import { addPlugin, copyTestPlugin, NEEDS_COMPONENTS, takesComponents, writePlugin } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { card, showInstalled } from "./plugin-helpers.ts";

test("gasho-plugin.json に問題のある版は使わず、理由を出し、直すと消える", async ({ page, hub }) => {
  test.skip(!takesComponents(), NEEDS_COMPONENTS);
  const dir = await copyTestPlugin(hub, "e2e-daemon");
  const manifest = JSON.parse(await fsp.readFile(path.join(dir, "gasho-plugin.json"), "utf8")) as PluginManifest;
  await addPlugin(hub, dir, { link: true });
  await page.goto("/#/plugins");
  await showInstalled(page);
  const daemon = card(page, "E2E daemon");
  await expect(daemon.getByText("v1.0.0", { exact: true })).toBeVisible();

  await writePlugin(dir, { manifest: { ...manifest, version: "1.1.0", wasm: { ...manifest.wasm!, daemon: "missing.wasm" } } });
  await expect(daemon.getByText("新しい版に問題があります：daemon.wasm のファイル（missing.wasm）がありません。ビルドしましたか。")).toBeVisible({ timeout: 30_000 });
  await expect(daemon.getByText("v1.0.0", { exact: true })).toBeVisible();

  await writePlugin(dir, { manifest: { ...manifest, version: "1.2.0" } });
  await expect(daemon.getByText("v1.2.0", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(daemon.getByText(/問題があります/)).toHaveCount(0);
});
