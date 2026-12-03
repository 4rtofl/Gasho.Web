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
