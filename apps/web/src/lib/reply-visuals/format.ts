// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The functions that write a figure's numbers, made from its `format` (spec.ts): an agent cannot send functions in
// JSON, so the screen makes them from what the block declares.
import type { FormatSpec } from "./spec.ts";

const LOCALE = "ja-JP";

export interface Formatters {
  /** In headings, tooltips and tables. */
  full: (n: number) => string;
  /** On an axis: short. */
  tick: (n: number) => string;
}

/** 「8 分 20 秒」「1 時間 5 分」. */
function duration(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m} 分 ${r} 秒` : `${m} 分`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h} 時間 ${mm} 分` : `${h} 時間`;
}

/** An axis's 「8:20」 (minutes:seconds; hours:minutes:seconds past an hour): read right even between round minutes. */
function durationTick(sec: number): string {
  const s = Math.round(sec);
  const ss = String(s % 60).padStart(2, "0");
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}:${ss}`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${ss}`;
}

/**
 * The digits a currency is written with by default: those of its minor unit (none for the yen, so 「￥1,280」, not
 * 「￥1,280.00」).
 */
export function currencyDigits(currency: string): number {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function formatters(f: FormatSpec = {}): Formatters {
  const compact = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 });
  switch (f.style) {
    case "percent": {
      const nf = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: f.digits ?? 1 });
      return { full: (n) => `${nf.format(n)}%`, tick: (n) => `${nf.format(n)}%` };
    }
    case "currency": {
      const currency = f.currency ?? "JPY";
      const digits = f.digits ?? currencyDigits(currency);
      const nf = new Intl.NumberFormat(LOCALE, { style: "currency", currency, minimumFractionDigits: Math.min(digits, currencyDigits(currency)), maximumFractionDigits: digits });
      const cf = new Intl.NumberFormat(LOCALE, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
      return { full: (n) => (f.compact ? cf : nf).format(n), tick: (n) => cf.format(n) };
    }
    case "duration":
      return { full: duration, tick: durationTick };
    default: {
      const nf = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: f.digits ?? 1 });
      const unit = f.unit ? ` ${f.unit}` : "";
      return { full: (n) => `${(f.compact ? compact : nf).format(n)}${unit}`, tick: (n) => compact.format(n) };
    }
  }
}
