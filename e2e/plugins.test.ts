// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins written for the end-to-end tests (e2e/plugins/): of components, or of a theme alone, as a Gasho server
// takes them. None is of the plugin API 1, whose web.js and daemon.js nothing runs any more (4rtofl/Gasho.Epic#1702).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { PluginManifest } from "@gasho/protocol";

const PLUGINS = path.join(import.meta.dirname, "plugins");
/** What a component begins with: "\0asm", and the version and layer of the component model. */
const COMPONENT = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x0d, 0x00, 0x01, 0x00]);

for (const id of fs.readdirSync(PLUGINS)) {
  test(`${id} has a component or a theme, and nothing of the plugin API 1`, () => {
    const dir = path.join(PLUGINS, id);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "gasho-plugin.json"), "utf8")) as PluginManifest & { web?: unknown };
    assert.equal(manifest.id, id);
    assert.equal(manifest.web, undefined);
    assert.equal(manifest.daemon, undefined);
    const { wasm } = manifest;
    assert.ok(wasm ?? manifest.theme);
    const parts = [wasm?.hub, wasm?.daemon].filter((f) => f !== undefined);
    assert.equal(parts.length > 0, wasm !== undefined);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["gasho-plugin.json", ...parts].sort());
    for (const file of parts) assert.ok(fs.readFileSync(path.join(dir, file)).subarray(0, 8).equals(COMPONENT), file);
  });
}
