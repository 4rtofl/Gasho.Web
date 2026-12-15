// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { wheelScrollBy } from "../src/lib/wheel-scroll.ts";

const wheel = (deltaY: number, more: { deltaX?: number; deltaMode?: number; shiftKey?: boolean } = {}) => ({
  deltaX: more.deltaX ?? 0,
  deltaY,
  deltaMode: more.deltaMode ?? 0,
  shiftKey: more.shiftKey ?? false,
});
/** A row 300 px wide with 1000 px of tabs, scrolled to `scrollLeft`. */
const row = (scrollLeft: number) => ({ scrollLeft, scrollWidth: 1000, clientWidth: 300 });

test("a wheel turned down scrolls the row right, and turned up, left", () => {
  assert.equal(wheelScrollBy(wheel(100), row(200)), 100);
  assert.equal(wheelScrollBy(wheel(-100), row(200)), -100);
});

test("a delta in lines or pages is scrolled in px", () => {
  assert.equal(wheelScrollBy(wheel(3, { deltaMode: 1 }), row(200)), 48);
  assert.equal(wheelScrollBy(wheel(-1, { deltaMode: 2 }), row(200)), -300);
});

test("a move mostly across, or with Shift, is left to the browser", () => {
  assert.equal(wheelScrollBy(wheel(10, { deltaX: 30 }), row(200)), 0);
  assert.equal(wheelScrollBy(wheel(10, { deltaX: -10 }), row(200)), 0);
  assert.equal(wheelScrollBy(wheel(100, { shiftKey: true }), row(200)), 0);
  assert.equal(wheelScrollBy(wheel(30, { deltaX: 10 }), row(200)), 30);
});

test("a row that does not overflow is left to the browser", () => {
  assert.equal(wheelScrollBy(wheel(100), { scrollLeft: 0, scrollWidth: 300, clientWidth: 300 }), 0);
  assert.equal(wheelScrollBy(wheel(100), { scrollLeft: 0, scrollWidth: 300.5, clientWidth: 300 }), 0);
});

test("at the end the wheel goes to, the row is left to the browser", () => {
  assert.equal(wheelScrollBy(wheel(100), row(700)), 0);
  assert.equal(wheelScrollBy(wheel(100), row(699.5)), 0);
  assert.equal(wheelScrollBy(wheel(-100), row(700)), -100);
  assert.equal(wheelScrollBy(wheel(-100), row(0)), 0);
  assert.equal(wheelScrollBy(wheel(100), row(0)), 100);
});

test("no delta at all scrolls nothing", () => {
  assert.equal(wheelScrollBy(wheel(0), row(200)), 0);
});
