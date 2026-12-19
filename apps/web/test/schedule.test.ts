// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The times of a message sent later (4rtofl/Gasho.Epic#849): 15-minute slots of this device's clock, and the time the
// picker starts on, from the session's plan's usage limits. The times are made in the time zone the tests run in, as
// the screen makes them in the device's.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionInfo } from "@gasho/protocol";
import { defaultSendAt, monthWeeks, nextSlot, sendAtLabel, slotsOfDay } from "../src/lib/schedule.ts";

const at = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const session = (extra: Partial<SessionInfo>): SessionInfo => ({ sessionId: "s1", cwd: "/repo", status: "idle", ...extra }) as SessionInfo;

test("the next slot is the first :00, :15, :30 or :45 after the time, never the time itself", () => {
  assert.equal(nextSlot(at(2026, 12, 17, 9, 7)), at(2026, 12, 17, 9, 15));
  assert.equal(nextSlot(at(2026, 12, 17, 9, 15)), at(2026, 12, 17, 9, 30));
  assert.equal(nextSlot(at(2026, 12, 17, 9, 14, 59)), at(2026, 12, 17, 9, 15));
  assert.equal(nextSlot(at(2026, 12, 17, 23, 50)), at(2026, 12, 18, 0, 0));
});

test("the picker starts on the slot after the 5-hour reset, else the weekly one, else now", () => {
  const now = at(2026, 12, 17, 9, 0);
  const fiveHour = { percent: 100, resetsAt: at(2026, 12, 17, 13, 40) };
  const sevenDay = { percent: 80, resetsAt: at(2026, 12, 20, 6, 5) };
  assert.equal(defaultSendAt(session({ limits: { fiveHour, sevenDay, at: now } }), now), at(2026, 12, 17, 13, 45));
  assert.equal(defaultSendAt(session({ limits: { sevenDay, at: now } }), now), at(2026, 12, 20, 6, 15));
  assert.equal(defaultSendAt(session({}), now), at(2026, 12, 17, 9, 15));
  // A reset already past is no help: from now.
  assert.equal(defaultSendAt(session({ limits: { fiveHour: { percent: 0, resetsAt: now - 60_000 }, at: now } }), now), at(2026, 12, 17, 9, 15));
});

test("Codex's limits are told by their length: 300 minutes is the 5-hour one, 10080 the week", () => {
  const now = at(2026, 12, 17, 9, 0);
  const week = { percent: 50, minutes: 10_080, resetsAt: at(2026, 12, 21, 0, 0) };
  const five = { percent: 90, minutes: 300, resetsAt: at(2026, 12, 17, 11, 20) };
  assert.equal(defaultSendAt(session({ codexLimits: { primary: week, secondary: five, at: now } }), now), at(2026, 12, 17, 11, 30));
  assert.equal(defaultSendAt(session({ codexLimits: { primary: week, at: now } }), now), at(2026, 12, 21, 0, 15));
});

test("a time is said as 月・日・時・分 of this device's clock", () => {
  assert.equal(sendAtLabel(at(2026, 12, 18, 9, 0)), "12月18日 9時00分");
  assert.equal(sendAtLabel(at(2027, 1, 2, 23, 45)), "1月2日 23時45分");
});

test("a day has 96 slots from its midnight, and a month's calendar starts on Sunday", () => {
  const slots = slotsOfDay(at(2026, 12, 17, 15, 0));
  assert.equal(slots.length, 96);
  assert.equal(slots[0], at(2026, 12, 17, 0, 0));
  assert.equal(slots.at(-1), at(2026, 12, 17, 23, 45));
  // 2026-12-01 is a Tuesday.
  const weeks = monthWeeks(at(2026, 12, 17, 0, 0));
  assert.deepEqual(weeks[0]?.slice(0, 2), [null, null]);
  assert.equal(weeks[0]?.[2], at(2026, 12, 1, 0, 0));
  assert.equal(weeks.flat().filter((d) => d !== null).length, 31);
});
