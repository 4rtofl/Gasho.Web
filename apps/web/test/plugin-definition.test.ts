// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { apiSupported, WASM_API, wasmApiSupported } from "../src/plugins/definition.ts";

test("the screen takes a theme written for 1.0 up to 1.31, the last plugin API 1, compared as numbers", () => {
  for (const api of ["1.0", "1.6", "1.9", "1.10", "1.30", "1.31"]) assert.equal(apiSupported(api), true, api);
  for (const other of ["1.32", "1.100", "0.31"]) assert.equal(apiSupported(other), false, other);
  for (const odd of ["1", "1.31.0", "1.x", "", " 1.31"]) assert.equal(apiSupported(odd), false, odd);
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
