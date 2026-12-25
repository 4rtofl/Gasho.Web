// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The times of a message to be sent later (4rtofl/Gasho.Epic#849). A time is one
// instant, ms since the epoch (UTC), as gasho-daemon keeps it; the screen shows it, and cuts it into 15-minute slots, in
// this device's time zone (Date's local time), so that a gasho-daemon in another time zone sends it when chosen here.
import { shownPercent, type LimitRow } from "./plan-usage.ts";

/** How long a slot of the picker is. */
export const SLOT_MINUTES = 15;

/** The first slot (a time on :00, :15, :30 or :45 of this device's clock) after `at`. */
export function nextSlot(at: number): number {
  const d = new Date(at);
  d.setSeconds(0, 0);
  d.setMinutes(Math.floor(d.getMinutes() / SLOT_MINUTES) * SLOT_MINUTES + SLOT_MINUTES);
  return d.getTime();
}

/** The model a limit is of alone, as Claude.ai names it ("Fable"); undefined for one of all models. */
const limitModel = (row: LimitRow): string | undefined => (row.kind === "seven-day-sonnet" ? "Sonnet" : row.model);

/**
 * When the session can go on, by its limits (`rows`): when the last of those used up starts again, else the 5-hour one,
 * else the weekly one, if one is told. A single model's limit counts only used up, and when `model` (the session's, as
 * Claude Code names it) is that model.
 */
function resetTime(rows: readonly LimitRow[], model: string | undefined, now: number): number | undefined {
  const told = rows.flatMap((row) => {
    const percent = shownPercent(row.window, now);
    const { resetsAt } = row.window;
    // Not one reset since it was read; nor one named with its group of Antigravity's models: which group is the session's
    // is not known then.
    return percent === undefined || resetsAt === undefined || row.group !== undefined ? [] : [{ row, percent, resetsAt }];
  });
  const usedUp = told.filter(({ row, percent }) => {
    const only = limitModel(row);
    return percent === 100 && (only === undefined || model?.toLowerCase().includes(only.toLowerCase()));
  });
  if (usedUp.length > 0) return Math.max(...usedUp.map((l) => l.resetsAt));
  const fiveHour = told.find(({ row }) => row.kind === "five-hour");
  const week = told.find(({ row }) => row.kind === "seven-day" || row.span === "週");
  return (fiveHour ?? week)?.resetsAt;
}

/**
 * The time the picker starts on: the slot after the session's usage starts again (resetTime), by the limits its footer
 * shows (`rows`, sessionLimits), or after `now` when none is told.
 */
export function defaultSendAt(rows: readonly LimitRow[], model: string | undefined, now: number): number {
  return nextSlot(resetTime(rows, model, now) ?? now);
}

/** "12月18日 9時00分", in this device's time zone. */
export function sendAtLabel(at: number): string {
  const d = new Date(at);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}時${String(d.getMinutes()).padStart(2, "0")}分`;
}

/** How long until `at`: "3時間10分後", "2日3時間後" from a day on, "まもなく" within a minute (and once it has passed). */
export function untilLabel(at: number, now: number): string {
  const minutes = Math.floor((at - now) / 60_000);
  if (minutes < 1) return "まもなく";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const units = days > 0 ? [[days, "日"], [hours, "時間"]] : [[hours, "時間"], [minutes % 60, "分"]];
  return `${units.map(([n, unit]) => (n ? `${n}${unit}` : "")).join("")}後`;
}

/** The slots of the day of `day` (its local midnight onwards), as their times. */
export function slotsOfDay(day: number): number[] {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const slots: number[] = [];
  for (let d = new Date(start); d.getDate() === start.getDate(); d.setMinutes(d.getMinutes() + SLOT_MINUTES)) {
    slots.push(d.getTime());
  }
  return slots;
}

/** `at` moved to the day of `day`, at the same hour and minute (the first slot of that day the clock has, past DST). */
export function onDay(at: number, day: number): number {
  const from = new Date(at);
  const to = new Date(day);
  to.setHours(from.getHours(), from.getMinutes(), 0, 0);
  return to.getTime();
}

/** The days of the month of `month` as a calendar's weeks, Sunday first: null outside the month. */
export function monthWeeks(month: number): (number | null)[][] {
  const first = new Date(month);
  first.setDate(1);
  first.setHours(0, 0, 0, 0);
  const days: (number | null)[] = Array.from({ length: first.getDay() }, () => null);
  for (const d = new Date(first); d.getMonth() === first.getMonth(); d.setDate(d.getDate() + 1)) days.push(d.getTime());
  while (days.length % 7 !== 0) days.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

/** Whether `a` and `b` are on the same day of this device's calendar. */
export function sameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}
