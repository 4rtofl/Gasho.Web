// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The local stand-in for gasho.4rtofl.org/web/ (serve-releases.ts) and the version next-release.ts builds:
// node --test scripts/
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { nextVersion } from "./next-release.ts";
import { withVersion } from "./version.ts";
import { route, serve } from "./serve-releases.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serve-releases-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const v of ["0.1.1", "0.1.2"]) {
  fs.mkdirSync(path.join(dir, v));
  fs.writeFileSync(path.join(dir, v, "manifest.json"), `{"version":"${v}"}\n`);
  fs.writeFileSync(path.join(dir, v, "install.sh"), `VERSION="${v}"\n`);
  fs.writeFileSync(path.join(dir, v, "gasho-web-linux-x64.tar.gz"), `tarball ${v}`);
}

test("each path is answered as gasho.4rtofl.org/web/ answers it, the tarballs through two redirects", () => {
  const o = { dir };
  assert.deepEqual(route(o, "/web/0.1.1/manifest.json"), { file: path.join(dir, "0.1.1", "manifest.json") });
  assert.deepEqual(route(o, "/web/0.1.2/install.sh"), { file: path.join(dir, "0.1.2", "install.sh") });
  assert.deepEqual(route(o, "/web/0.1.1/gasho-web-linux-x64.tar.gz"), { redirect: "/github/0.1.1/gasho-web-linux-x64.tar.gz" });
  assert.deepEqual(route(o, "/github/0.1.1/gasho-web-linux-x64.tar.gz"), { redirect: "/assets/0.1.1/gasho-web-linux-x64.tar.gz" });
  assert.deepEqual(route(o, "/assets/0.1.1/gasho-web-linux-x64.tar.gz"), { file: path.join(dir, "0.1.1", "gasho-web-linux-x64.tar.gz") });
  // Pre-releases only: no latest.
  assert.deepEqual(route(o, "/web/latest.json"), { status: 404 });
  assert.deepEqual(route(o, "/web/install.sh"), { status: 404 });
  const latest = { dir, latest: "0.1.2" };
  assert.deepEqual(route(latest, "/web/latest.json"), { file: path.join(dir, "0.1.2", "manifest.json") });
  // gasho-web is retired: the install.sh without a version installs nothing (infra/install), so it is not served here.
  assert.deepEqual(route(latest, "/web/install.sh"), { status: 404 });
  for (const missing of ["/web/0.1.3/manifest.json", "/web/0.1.1/nothing", "/web/0.1.1/../../etc/passwd", "/web/..%2f/x", "/", "/web/0.1.1"]) {
    assert.deepEqual(route(o, missing), { status: 404 }, missing);
  }
});

test("it serves over HTTP, and the redirects lead to the bytes", async () => {
  const server = await serve({ dir, latest: "0.1.2" }, 0, "127.0.0.1");
  try {
    const at = server.address();
    assert.ok(at && typeof at === "object");
    const base = `http://127.0.0.1:${at.port}/web`;
    const tarball = await fetch(`${base}/0.1.2/gasho-web-linux-x64.tar.gz`);
    assert.equal(tarball.status, 200);
    assert.equal(tarball.redirected, true);
    assert.equal(await tarball.text(), "tarball 0.1.2");
    assert.deepEqual(await (await fetch(`${base}/latest.json`)).json(), { version: "0.1.2" });
    assert.equal((await fetch(`${base}/0.1.9/manifest.json`)).status, 404);
  } finally {
    server.close();
  }
});

test("next-release.ts builds the version after this one unless told another", () => {
  assert.equal(nextVersion("0.1.1"), "0.1.2");
  assert.equal(nextVersion("0.9.9"), "0.9.10");
  const go = 'x\nvar Version = "0.1.1"\ny\n';
  assert.equal(withVersion(go, "0.1.2"), 'x\nvar Version = "0.1.2"\ny\n');
  assert.throws(() => withVersion("nothing", "0.1.2"), /is not in go\/internal\/version\/version.go/);
});
