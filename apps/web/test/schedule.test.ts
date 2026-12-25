// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The times of a message sent later (4rtofl/Gasho.Epic#849): 15-minute slots of this device's clock, the time the picker
// starts on, from the usage limits the session's footer shows (4rtofl/Gasho.Epic#1783), and how long until a time. The
// times are made in the time zone the tests run in, as the screen makes them in the device's.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AntigravityUsageGroup, CodexLimits, PlanUsage } from "@gasho/protocol";
import { antigravityRows, codexLimitRows, limitsView } from "../src/lib/plan-usage.ts";
import { defaultSendAt, monthWeeks, nextSlot, sendAtLabel, slotsOfDay, untilLabel } from "../src/lib/schedule.ts";

const at = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const now = at(2026, 12, 17, 9, 0);
const sevenDay = { percent: 80, resetsAt: at(2026, 12, 20, 6, 5) };
/** The limits of a session of Claude Code, as its footer has them from get_usage. */
const claude = (usage: Partial<PlanUsage>) => {
  const view = limitsView({ at: now, available: true, models: [], ...usage }, undefined);
  return view && view.source !== "none" ? view.rows : [];
};

test("the next slot is the first :00, :15, :30 or :45 after the time, never the time itself", () => {
  assert.equal(nextSlot(at(2026, 12, 17, 9, 7)), at(2026, 12, 17, 9, 15));
  assert.equal(nextSlot(at(2026, 12, 17, 9, 15)), at(2026, 12, 17, 9, 30));
  assert.equal(nextSlot(at(2026, 12, 17, 9, 14, 59)), at(2026, 12, 17, 9, 15));
  assert.equal(nextSlot(at(2026, 12, 17, 23, 50)), at(2026, 12, 18, 0, 0));
});

test("the picker starts on the slot after the 5-hour reset, else the weekly one, else now", () => {
  const fiveHour = { percent: 90, resetsAt: at(2026, 12, 17, 13, 40) };
  assert.equal(defaultSendAt(claude({ fiveHour, sevenDay }), "Opus 5.5", now), at(2026, 12, 17, 13, 45));
  assert.equal(defaultSendAt(claude({ sevenDay }), "Opus 5.5", now), at(2026, 12, 20, 6, 15));
  // Claude.ai tells no time for a window nothing has been used in yet.
  assert.equal(defaultSendAt(claude({ fiveHour: { percent: 0 }, sevenDay }), "Opus 5.5", now), at(2026, 12, 20, 6, 15));
  assert.equal(defaultSendAt([], undefined, now), at(2026, 12, 17, 9, 15));
});

test("a limit reset since it was read is left out: the weekly one is next, else now", () => {
  const past = { percent: 100, resetsAt: now - 60_000 };
  assert.equal(defaultSendAt(claude({ fiveHour: past, sevenDay }), "Opus 5.5", now), at(2026, 12, 20, 6, 15));
  assert.equal(defaultSendAt(claude({ fiveHour: past, sevenDay: { percent: 100, resetsAt: now } }), "Opus 5.5", now), at(2026, 12, 17, 9, 15));
});

test("a limit used up goes before the 5-hour one, the one that starts again last of several", () => {
  const fiveHour = { percent: 20, resetsAt: at(2026, 12, 17, 13, 40) };
  const spent = { percent: 100, resetsAt: sevenDay.resetsAt };
  assert.equal(defaultSendAt(claude({ fiveHour, sevenDay: spent }), "Opus 5.5", now), at(2026, 12, 20, 6, 15));
  assert.equal(defaultSendAt(claude({ fiveHour: { ...fiveHour, percent: 100 }, sevenDay: spent }), "Opus 5.5", now), at(2026, 12, 20, 6, 15));
  // The week can start again before the 5 hours do.
  const soon = { percent: 100, resetsAt: at(2026, 12, 17, 10, 0) };
  assert.equal(defaultSendAt(claude({ fiveHour: { ...fiveHour, percent: 100 }, sevenDay: soon }), "Opus 5.5", now), at(2026, 12, 17, 13, 45));
  // Used up as the footer shows it: 99.9% is 99%.
  assert.equal(defaultSendAt(claude({ fiveHour, sevenDay: { ...spent, percent: 99.9 } }), "Opus 5.5", now), at(2026, 12, 17, 13, 45));
});

test("a single model's weekly limit counts only used up, and in a session on that model", () => {
  const fiveHour = { percent: 20, resetsAt: at(2026, 12, 17, 13, 40) };
  const resetsAt = at(2026, 12, 21, 8, 0);
  const fable = (percent: number) => claude({ fiveHour, sevenDay, models: [{ name: "Fable", percent, resetsAt }] });
  assert.equal(defaultSendAt(fable(100), "Fable 5.2", now), at(2026, 12, 21, 8, 15));
  assert.equal(defaultSendAt(fable(99), "Fable 5.2", now), at(2026, 12, 17, 13, 45));
  assert.equal(defaultSendAt(fable(100), "Opus 5.5", now), at(2026, 12, 17, 13, 45));
  assert.equal(defaultSendAt(fable(100), undefined, now), at(2026, 12, 17, 13, 45));
  const sonnet = claude({ fiveHour, sevenDay, sevenDaySonnet: { percent: 100, resetsAt } });
  assert.equal(defaultSendAt(sonnet, "Sonnet 5.5 (default)", now), at(2026, 12, 21, 8, 15));
  assert.equal(defaultSendAt(sonnet, "Opus 5.5", now), at(2026, 12, 17, 13, 45));
});

test("Codex's limits are told by their length: 300 minutes is the 5-hour one, 10080 the week", () => {
  const week = { percent: 50, minutes: 10_080, resetsAt: at(2026, 12, 21, 0, 0) };
  const five = { percent: 90, minutes: 300, resetsAt: at(2026, 12, 17, 11, 20) };
  const start = (limits: Omit<CodexLimits, "at">) => defaultSendAt(codexLimitRows({ ...limits, at: now }), "gpt-6", now);
  assert.equal(start({ primary: week, secondary: five }), at(2026, 12, 17, 11, 30));
  assert.equal(start({ primary: week }), at(2026, 12, 21, 0, 15));
  // The free plan's 30 days: only used up.
  const month = { percent: 50, minutes: 43_200, resetsAt: at(2027, 1, 5, 0, 0) };
  assert.equal(start({ primary: month }), at(2026, 12, 17, 9, 15));
  assert.equal(start({ primary: { ...month, percent: 100 } }), at(2027, 1, 5, 0, 15));
});

test("Antigravity's limits are those of the model's group; which of several is not known, none", () => {
  const group = (name: string, hour: number): AntigravityUsageGroup => ({ name, models: [name], fiveHour: { percent: 100, resetsAt: at(2026, 12, 17, hour, 0) } });
  const start = (model: string, ...groups: AntigravityUsageGroup[]) => defaultSendAt(antigravityRows({ at: now, groups }, model), model, now);
  assert.equal(start("Gemini", group("Gemini", 11), group("Claude", 13)), at(2026, 12, 17, 11, 15));
  assert.equal(start("Other", group("Gemini", 11), group("Claude", 13)), at(2026, 12, 17, 9, 15));
  assert.equal(start("Other", group("Gemini", 11)), at(2026, 12, 17, 11, 15));
});

test("how long until a time: minutes cut, a unit of 0 left out, days and hours from a day on", () => {
  const until = (hours: number, minutes = 0, seconds = 0) => untilLabel(now + ((hours * 60 + minutes) * 60 + seconds) * 1000, now);
  assert.equal(until(0, 45), "45分後");
  assert.equal(until(3, 10, 8), "3時間10分後");
  assert.equal(until(3), "3時間後");
  assert.equal(until(51), "2日3時間後");
  assert.equal(until(51, 10), "2日3時間後");
  assert.equal(until(48, 30), "2日後");
  assert.equal(until(24), "1日後");
  assert.equal(until(23, 59, 59), "23時間59分後");
  assert.equal(until(0, 1), "1分後");
  assert.equal(until(0, 0, 59), "まもなく");
  assert.equal(until(-1), "まもなく");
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
