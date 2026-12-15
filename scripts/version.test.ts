// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { VERSION_FILE, webVersion, withVersion, writeVersion } from "./version.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("the version is read from the Go source, and written there in its place", () => {
  assert.match(webVersion(ROOT), /^\d+\.\d+\.\d+$/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-web-version-"));
  try {
    fs.mkdirSync(path.join(root, path.dirname(VERSION_FILE)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, VERSION_FILE), path.join(root, VERSION_FILE));
    writeVersion(root, "1.2.3");
    assert.equal(webVersion(root), "1.2.3");
    const before = fs.readFileSync(path.join(ROOT, VERSION_FILE), "utf8");
    assert.equal(fs.readFileSync(path.join(root, VERSION_FILE), "utf8"), before.replace(/"[^"]*"\n$/, '"1.2.3"\n'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.throws(() => withVersion("package version\n", "1.0.0"), /var Version/);
});
