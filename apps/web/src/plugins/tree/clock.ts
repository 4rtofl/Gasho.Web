// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The times of the views, which the screen moves on by itself: one timer for all of them that move at the same pace,
// however many a tree has.
import { useEffect, useState } from "react";

class Ticker {
  private readonly listeners = new Set<(now: number) => void>();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly everyMs: number) {}

  listen(l: (now: number) => void): () => void {
    this.listeners.add(l);
    this.timer ??= setInterval(() => {
      const now = Date.now();
      for (const each of [...this.listeners]) each(now);
    }, this.everyMs);
    return () => {
      this.listeners.delete(l);
      if (this.listeners.size > 0) return;
      clearInterval(this.timer);
      this.timer = undefined;
    };
  }
}

const seconds = new Ticker(1000);
const halfMinutes = new Ticker(30_000);

/** The time now, moved on each second or each half minute. */
export function useClock(pace: "second" | "half-minute"): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    return (pace === "second" ? seconds : halfMinutes).listen(setNow);
  }, [pace]);
  return now;
}

/** "12:04", "1:02:03": a length of time, none below zero. */
export function lengthOf(ms: number): string {
  const s = Math.max(0, ms);
  const all = Math.floor(s / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const [h, m] = [Math.floor(all / 3600), Math.floor(all / 60) % 60];
  return h > 0 ? `${h}:${two(m)}:${two(all % 60)}` : `${m}:${two(all % 60)}`;
}
