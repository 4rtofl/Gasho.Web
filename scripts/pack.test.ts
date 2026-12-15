// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ROOT, SOURCE_FILE, sourceHash } from "./native.ts";
import { hubProtocolOf, installScript, pack, readInstallScript, readManifest, sha256, tarballName } from "./pack.ts";

const template = fs.readFileSync(path.join(ROOT, "scripts/install.sh"), "utf8");

test("install.sh gets the version and the SHA-256 of each tarball, and an empty one for a machine not built", () => {
  const text = installScript(template, { version: "0.1.0", hubProtocol: 1, platforms: { "linux-x64": { file: "gasho-web-linux-x64.tar.gz", sha256: "a".repeat(64), size: 1 } } });
  assert.deepEqual(readInstallScript(text), { version: "0.1.0", sha256: { "darwin-arm64": "", "linux-x64": "a".repeat(64) } });
  assert.doesNotMatch(text, /@(VERSION|SHA256_[A-Z0-9_]+)@/);
  assert.deepEqual(readInstallScript(template).version, "@VERSION@");
});

test("a release has a tarball of gasho-web and web/ for each machine built, its manifest and install.sh", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-web-pack-"));
  try {
    for (const p of ["go/go.mod", "go/cmd", "go/internal"]) fs.cpSync(path.join(ROOT, p), path.join(root, p), { recursive: true });
    const web = path.join(root, "web-dist");
    fs.mkdirSync(path.join(web, "assets"), { recursive: true });
    for (const f of ["index.html", "assets/a.js"]) fs.writeFileSync(path.join(web, f), f);
    fs.writeFileSync(path.join(web, "build.json"), JSON.stringify({ build: "b", hubProtocol: { min: 2, max: 3 } }));
    const out = path.join(root, "out");
    assert.throws(() => pack({ root, out, web }), /no gasho-web built/);
    const native = path.join(root, "native/linux-x64");
    fs.mkdirSync(native, { recursive: true });
    fs.writeFileSync(path.join(native, "gasho-web"), "#!/bin/sh\n");
    fs.writeFileSync(path.join(native, SOURCE_FILE), "another source\n");
    assert.throws(() => pack({ root, out, web }), /built from another source/);
    fs.writeFileSync(path.join(native, SOURCE_FILE), `${sourceHash(root)}\n`);
    assert.throws(() => pack({ root, out, web, required: true }), /no gasho-web built for darwin-arm64/);
    const manifest = pack({ root, out, web });
    const file = tarballName("linux-x64");
    assert.deepEqual(manifest, readManifest(out));
    assert.deepEqual(Object.keys(manifest.platforms), ["linux-x64"]);
    assert.equal(manifest.hubProtocol, 2);
    assert.equal(manifest.platforms["linux-x64"]!.sha256, sha256(path.join(out, file)));
    const listed = execFileSync("tar", ["-tzf", path.join(out, file)], { encoding: "utf8" }).split("\n").filter(Boolean).sort();
    assert.deepEqual(listed, ["gasho-web", "web/", "web/assets/", "web/assets/a.js", "web/build.json", "web/index.html"]);
    assert.equal(readInstallScript(fs.readFileSync(path.join(out, "install.sh"), "utf8")).sha256["linux-x64"], manifest.platforms["linux-x64"]!.sha256);
    fs.rmSync(path.join(web, "build.json"));
    assert.throws(() => pack({ root, out, web }), /no screen/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the protocol of gasho-hub a screen needs is its build.json's hubProtocol.min, 0 when it says none", () => {
  assert.equal(hubProtocolOf(`{"build":"b","hubProtocol":{"min":1,"max":1}}`), 1);
  assert.equal(hubProtocolOf(`{"build":"b"}`), 0);
  for (const bad of [`{"hubProtocol":{"min":1.5}}`, `{"hubProtocol":{"min":"1"}}`, `{"hubProtocol":{"min":-1}}`]) assert.throws(() => hubProtocolOf(bad), /hubProtocol/);
});
