// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { forkName, MAX_SESSION_NAME, nameProblem } from "../src/lib/session-names.ts";

// What gasho-daemon answers (sessionName and forkName of managed.ts in 4rtofl/Gasho.Legacy, as of gasho-daemon 0.41.0):
// the dialog must take the names it takes, and suggest the fork's name it would give.
test("the dialog takes the names gasho-daemon takes, and suggests the fork's name it would give", () => {
  // The name, and whether gasho-daemon takes it.
  const names: [string, boolean][] = [
    ["調査", true],
    [`  ${"x".repeat(MAX_SESSION_NAME)} `, true],
    ["", false],
    ["   ", false],
    ["x".repeat(MAX_SESSION_NAME + 1), false],
    ["二行\n目", false],
    ["tab\tx", false],
    ["🙏 合掌", true],
  ];
  for (const [name, taken] of names) assert.equal(nameProblem(name) === undefined, taken, JSON.stringify(name));
  // The session forked, and the name gasho-daemon gives its fork.
  const forks: [string, string][] = [
    ["Bobert-gasho", "Bobert-gasho のフォーク"],
    ["あ".repeat(80), `${"あ".repeat(54)} のフォーク`],
    ["x".repeat(54) + "   y", `${"x".repeat(54)} のフォーク`],
  ];
  for (const [source, fork] of forks) {
    assert.equal(forkName(source), fork);
    assert.equal(nameProblem(forkName(source)), undefined);
  }
});
