// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";
import { apiSupported, WASM_API, wasmApiSupported } from "../src/plugins/definition.ts";

test("the screen runs plugins written for its API's major and a minor up to its own, compared as numbers", () => {
  const [major = 0, minor = 0] = PLUGIN_API.split(".").map(Number);
  assert.equal(apiSupported(PLUGIN_API), true);
  assert.equal(apiSupported(`${major}.0`), true);
  assert.equal(apiSupported(`${major}.${Math.max(0, minor - 1)}`), true);
  // 1.9 is older than 1.10, though "9" comes after "10" as text.
  assert.equal(apiSupported(`${major}.9`), minor >= 9);
  assert.equal(apiSupported(`${major}.${minor + 1}`), false);
  assert.equal(apiSupported(`${major - 1}.${minor}`), false);
  for (const odd of [`${major}`, `${major}.${minor}.0`, `${major}.x`, "", ` ${PLUGIN_API}`]) assert.equal(apiSupported(odd), false, odd);
});

test("a plugin of components alone is written for their API, 2.x up to the screen's own", () => {
  const [major = 0, minor = 0] = WASM_API.split(".").map(Number);
  assert.equal(major, 2);
  for (const api of ["2.0", `2.${minor}`]) assert.equal(apiSupported(api), true, api);
  // Compared as numbers: 2.10 is after 2.2.
  for (const later of [`2.${minor + 1}`, `2.${minor}0`, "3.0"]) assert.equal(apiSupported(later), false, later);
  for (const odd of ["2", "2.2.0", "2.x", " 2.2", "12.2"]) assert.equal(apiSupported(odd), false, odd);
  // The components of a plugin written for 1.x too are drawn also when they are newer: what is not known shows so.
  assert.equal(wasmApiSupported(`2.${minor + 1}`), true);
});
