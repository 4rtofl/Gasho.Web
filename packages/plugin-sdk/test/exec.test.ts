// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// ctx.exec of a daemon part run as `node daemon.js` (src/exec.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { exec } from "../src/exec.ts";

test("a signal aborted already stops the command before it starts, as ctx.github does", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-exec-"));
  try {
    const ran = path.join(dir, "ran");
    await assert.rejects(exec("sh", ["-c", `touch '${ran}'`], {}, AbortSignal.abort()), (e: { killed?: boolean }) => e.killed === true);
    assert.equal(fs.existsSync(ran), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a command that has ended is stopped when it took too long, with what it started that keeps its output open", async () => {
  const started = Date.now();
  await assert.rejects(exec("sh", ["-c", "sleep 3 &"], { timeoutMs: 300 }), (e: { killed?: boolean }) => e.killed === true);
  assert.ok(Date.now() - started < 2000, `stopped after ${Date.now() - started} ms`);
});

test("a command that has ended is stopped when aborted, with what it started that keeps its output open", async () => {
  const abort = new AbortController();
  const started = Date.now();
  const run = exec("sh", ["-c", "sleep 3 &"], {}, abort.signal);
  setTimeout(() => abort.abort(), 300);
  await assert.rejects(run, (e: { killed?: boolean }) => e.killed === true);
  assert.ok(Date.now() - started < 2000, `stopped after ${Date.now() - started} ms`);
});

test("output over maxBuffer fails once the command has ended, from what it started", async () => {
  await assert.rejects(exec("sh", ["-c", "(sleep 0.3; head -c 2000 /dev/zero) &"], { maxBuffer: 1000 }), /output too large/);
});

test("output over maxBuffer fails, also when all of the command has ended before it is read", async () => {
  const run = exec("sh", ["-c", "(sleep 0.3; head -c 2000 /dev/zero) &"], { maxBuffer: 1000 });
  // The shell has ended (and is gone); then, with nothing read meanwhile, what it started writes and ends: there is
  // nothing left to stop once the output is read.
  await new Promise((r) => setTimeout(r, 100));
  const until = Date.now() + 1000;
  while (Date.now() < until);
  await assert.rejects(run, /output too large/);
});
