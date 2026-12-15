// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The stand-in for gasho-hub of the checks of the update (fake-hub.ts): node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import { answer } from "./fake-hub.ts";

test("only the browser with the cookie is registered, and the protocol is said unless it is none", () => {
  const o = { cookie: "good", protocol: 2 };
  assert.equal(answer(o, "GET", "/api/me", "a=b; gasho_device=good").status, 200);
  for (const c of [undefined, "", "gasho_device=bad", "gasho_device=goodx"]) assert.equal(answer(o, "GET", "/api/me", c).status, 401, c);
  assert.deepEqual(answer(o, "GET", "/api/health", undefined).body, { ok: true, version: "0.0.0", protocol: 2 });
  assert.deepEqual(answer({ cookie: "good", protocol: undefined }, "GET", "/api/health?x", undefined).body, { ok: true, version: "0.0.0" });
  assert.equal(answer(o, "POST", "/api/me", "gasho_device=good").status, 405);
  assert.equal(answer(o, "GET", "/api/other", undefined).status, 404);
});
