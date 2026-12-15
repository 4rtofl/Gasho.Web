// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-plugin build (bin/gasho-plugin.mjs), on a plugin of a daemon part alone (the quicker to build).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const sdk = path.resolve(import.meta.dirname, "..");
const repo = path.resolve(sdk, "../..");

/** Resolves once `out` has printed `text`. */
function printed(out: NodeJS.ReadableStream, text: string): Promise<void> {
  return new Promise((resolve) => {
    let all = "";
    out.on("data", (b: Buffer) => {
      all += b.toString();
      if (all.includes(text)) resolve();
    });
  });
}

test("--watch writes the manifest only once the plugin has built, not after a first build that failed", { timeout: 60_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-sdk-build-"));
  fs.mkdirSync(path.join(root, "src/daemon"), { recursive: true });
  fs.writeFileSync(path.join(root, "gasho-plugin.json"), JSON.stringify({ id: "hello", name: "Hello", version: "0.1.0", api: "1.0", daemon: {} }));
  fs.writeFileSync(path.join(root, "src/daemon/index.ts"), "export default { methods: { hi( } };\n");
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(root, "node_modules"));
  const child = spawn(process.execPath, [path.join(sdk, "bin/gasho-plugin.mjs"), "build", "--watch", root], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    await printed(child.stdout, "gasho-plugin: watching hello");
    assert.deepEqual(fs.readdirSync(path.join(root, "dist")), []);
    const built = printed(child.stdout, "built hello");
    fs.writeFileSync(path.join(root, "src/daemon/index.ts"), "export default { methods: { hi: () => 1 } };\n");
    await built;
    assert.deepEqual(fs.readdirSync(path.join(root, "dist")).sort(), ["daemon.js", "gasho-plugin.json"]);
  } finally {
    child.kill("SIGKILL");
    fs.rmSync(root, { recursive: true, force: true });
  }
});
