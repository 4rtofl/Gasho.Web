// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import type { WebUpdateInfo } from "@gasho/protocol";
import { readWebUpdate, startWebUpdate, webChangesUrl, webGoBackTo, webNewerPublished, webUpdateAllTo, webUpdateTo } from "../src/lib/web-update.ts";

const info = (extra: Partial<WebUpdateInfo> = {}): WebUpdateInfo => ({ version: "0.1.0", canUpdate: true, latest: { version: "0.2.0", hubProtocol: 1 }, ...extra });

test("gasho-web is offered the latest release, unless it needs a newer gasho-hub or an update runs", () => {
  assert.equal(webUpdateTo(info()), "0.2.0");
  assert.equal(webUpdateTo(info({ latest: { version: "0.1.0" } })), undefined);
  assert.equal(webUpdateTo(info({ latest: undefined })), undefined);
  assert.equal(webUpdateTo(info({ canUpdate: false })), undefined);
  assert.equal(webUpdateTo(info({ blocked: "Gasho サーバーを先に上げてください。" })), undefined);
  assert.equal(webUpdateTo(info({ progress: { version: "0.2.0", step: "install", at: 0 } })), undefined);
  // On trial, another version can still be chosen.
  assert.equal(webUpdateTo(info({ progress: { version: "0.1.0", step: "trial", at: 0 } })), "0.2.0");
  assert.equal(webNewerPublished(info({ canUpdate: false })), true);
  assert.equal(webNewerPublished(info({ latest: { version: "0.0.9" } })), false);
});

test("「すべて更新」 counts gasho-web's latest, one that needs a newer gasho-hub only when it updates the Gasho server first", () => {
  assert.equal(webUpdateAllTo(info(), false), "0.2.0");
  const blocked = info({ blocked: "Gasho サーバーを先に上げてください。" });
  assert.equal(webUpdateAllTo(blocked, false), undefined);
  assert.equal(webUpdateAllTo(blocked, true), "0.2.0");
  // Not one it went back from by itself, nor while an update runs, nor when Gasho cannot update it.
  assert.equal(webUpdateAllTo(info({ rolledBack: { from: "0.2.0", to: "0.1.0", at: 0 } }), true), undefined);
  assert.equal(webUpdateAllTo(info({ progress: { version: "0.2.0", step: "check", at: 0 } }), true), undefined);
  assert.equal(webUpdateAllTo(info({ canUpdate: false, blocked: "x" }), true), undefined);
  assert.equal(webUpdateAllTo(info({ latest: { version: "0.1.0" } }), true), undefined);
  assert.equal(webUpdateAllTo(undefined, true), undefined);
});

test("「前の版に戻す」 offers the version it came from, not the one 「更新」 offers already", () => {
  assert.equal(webGoBackTo(info({ version: "0.2.0", previous: "0.1.0", latest: { version: "0.2.0" } })), "0.1.0");
  // Went back by itself from 0.2.0: 「更新」 offers it again, and no 「戻す」 to it.
  assert.equal(webGoBackTo(info({ version: "0.1.0", previous: "0.2.0" })), undefined);
  assert.equal(webGoBackTo(info({ version: "0.2.0", previous: "0.1.0", progress: { version: "0.3.0", step: "check", at: 0 } })), undefined);
  assert.equal(webGoBackTo(info({ version: "0.2.0", previous: "0.1.0", canUpdate: false })), undefined);
  assert.equal(webChangesUrl("0.1.0", "0.2.0"), "https://github.com/4rtofl/Gasho.Web/compare/web-v0.1.0...web-v0.2.0");
});

const answer = (status: number, body: unknown) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("GET /web/update: gasho-web's state, none where gasho-hub serves the page, or why it could not be read", async () => {
  assert.deepEqual(await readWebUpdate(answer(200, info())), { kind: "info", info: info() });
  // gasho-hub serves the page: 404, or the page itself for any path.
  assert.deepEqual(await readWebUpdate(answer(404, { error: "not found" })), { kind: "none" });
  assert.deepEqual(await readWebUpdate(answer(200, "<!doctype html>")), { kind: "none" });
  assert.deepEqual(await readWebUpdate(answer(401, { error: "this browser is not registered" })), { kind: "error", error: "this browser is not registered" });
  assert.deepEqual(await readWebUpdate(answer(502, "")), { kind: "error", error: "Web（gasho-web）の状態を読めませんでした（502）。" });
  assert.deepEqual(await readWebUpdate(async () => Promise.reject(new TypeError("fetch failed"))), { kind: "error", error: "Web（gasho-web）につながりません。" });
});

test("POST /web/update sends the version as JSON and answers as a command does", async () => {
  let sent: RequestInit | undefined;
  const r = await startWebUpdate("0.2.0", async (_url, init) => {
    sent = init;
    return Response.json({ ok: true });
  });
  assert.deepEqual(r, { ok: true });
  assert.equal(sent?.method, "POST");
  assert.equal(sent?.body, JSON.stringify({ version: "0.2.0" }));
  assert.deepEqual(sent?.headers, { "content-type": "application/json" });
  assert.deepEqual(await startWebUpdate("0.3.0", answer(200, { ok: false, error: "Gasho サーバーを先に上げてください。" })), { ok: false, error: "Gasho サーバーを先に上げてください。" });
  assert.deepEqual(await startWebUpdate("0.3.0", answer(403, { error: "forbidden" })), { ok: false, error: "forbidden" });
  assert.equal((await startWebUpdate("0.3.0", async () => Promise.reject(new TypeError("x")))).ok, false);
});
