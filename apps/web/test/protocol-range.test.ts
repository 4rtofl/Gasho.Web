// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { healthProtocol, protocolMismatch } from "../src/lib/protocol-range.ts";

test("a gasho-hub that tells no protocol (1.0.2 and before, the TypeScript one) speaks protocol 1", () => {
  assert.equal(healthProtocol({ ok: true, version: "1.1.0", protocol: 2 }), 2);
  assert.equal(healthProtocol({ ok: true, version: "1.0.2" }), 1);
  assert.equal(healthProtocol({ ok: true, protocol: "2" }), 1);
  assert.equal(healthProtocol({ ok: true, protocol: 1.5 }), 1);
  assert.equal(healthProtocol(undefined), 1);
});

test("gasho-hub below the screen's range is too old; above it, the screen is", () => {
  const range = { min: 2, max: 3 };
  assert.equal(protocolMismatch(1, range), "hub");
  assert.equal(protocolMismatch(2, range), undefined);
  assert.equal(protocolMismatch(3, range), undefined);
  assert.equal(protocolMismatch(4, range), "web");
  // This build and the gasho-hub that tells none go together.
  assert.equal(protocolMismatch(healthProtocol({ ok: true })), undefined);
});
