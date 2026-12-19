// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The times of a message to be sent later (4rtofl/Gasho.Epic#849, the Beta feature scheduled-messages). A time is one
// instant, ms since the epoch (UTC), as gasho-daemon keeps it; the screen shows it, and cuts it into 15-minute slots, in
// this device's time zone (Date's local time), so that a gasho-daemon in another time zone sends it when chosen here.
import type { CodexLimitWindow, SessionInfo } from "@gasho/protocol";

/** How long a slot of the picker is. */
export const SLOT_MINUTES = 15;

/** The first slot (a time on :00, :15, :30 or :45 of this device's clock) after `at`. */
export function nextSlot(at: number): number {
  const d = new Date(at);
  d.setSeconds(0, 0);
  d.setMinutes(Math.floor(d.getMinutes() / SLOT_MINUTES) * SLOT_MINUTES + SLOT_MINUTES);
  return d.getTime();
}

/** When the session's plan's usage starts again: the 5-hour limit's, else the weekly one's, if one is told. */
export function resetTime(session: SessionInfo): number | undefined {
  const claude = session.limits;
  if (claude) return claude.fiveHour?.resetsAt ?? claude.sevenDay?.resetsAt;
  const codex = session.codexLimits;
  if (!codex) return undefined;
  const windows = [codex.primary, codex.secondary].filter((w): w is CodexLimitWindow => w !== undefined);
  // Codex tells how long each window is: 300 minutes is the 5-hour one, 10080 the week.
  const byLength = (minutes: number) => windows.find((w) => w.minutes === minutes)?.resetsAt;
  return byLength(300) ?? byLength(10_080);
}

/**
 * The time the picker starts on: the slot after the session's plan's usage starts again (5 hours first, else the
 * week), or after `now` when neither is told or it has passed.
 */
export function defaultSendAt(session: SessionInfo, now: number): number {
  const reset = resetTime(session);
  return nextSlot(reset !== undefined && reset > now ? reset : now);
}

/** "12月18日 9時00分", in this device's time zone. */
export function sendAtLabel(at: number): string {
  const d = new Date(at);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}時${String(d.getMinutes()).padStart(2, "0")}分`;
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
