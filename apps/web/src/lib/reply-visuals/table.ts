// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A figure as a table: what 「表で見る」 shows under it. A block that fails the check is a table too, of what of it can be
// read (looseTable): its numbers are not lost.
import { cellText, sortedRows } from "./data-table.ts";
import { currencyDigits, formatters } from "./format.ts";
import type { VisualSpec } from "./spec.ts";

export interface Table {
  head: string[];
  rows: string[][];
  /** The columns of numbers (aligned to the right). */
  numeric: boolean[];
  /** A line under the table (a total and the like). */
  note?: string;
}

const plain = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });
/** The most rows of a series over time: the latest. */
const MAX_ROWS = 14;

export function toTable(spec: VisualSpec): Table {
  const fmt = formatters(spec.format).full;
  switch (spec.component) {
    case "stat-card":
      return {
        head: ["項目", "値", "前の値", "期間"],
        numeric: [false, true, true, false],
        rows: spec.stats.map((s) => {
          const f = formatters(s.format ?? spec.format).full;
          return [s.label, f(s.value), s.previous === undefined ? "" : f(s.previous), s.period ?? ""];
        }),
      };
    case "bar-chart": {
      const total = spec.variant === "stacked";
      return {
        head: ["項目", ...spec.series.map((s) => s.label), ...(total ? ["合計"] : [])],
        numeric: [false, ...spec.series.map(() => true), ...(total ? [true] : [])],
        rows: spec.data.map((d) => {
          const vals = spec.series.map((s) => Number(d[s.key] ?? 0));
          return [String(d.label), ...vals.map(fmt), ...(total ? [fmt(vals.reduce((a, b) => a + b, 0))] : [])];
        }),
      };
    }
    case "donut-chart": {
      const total = spec.data.reduce((a, d) => a + Math.max(0, d.value), 0);
      return {
        head: ["項目", "値", "割合"],
        numeric: [false, true, true],
        rows: spec.data.map((d) => [d.label, fmt(d.value), total ? `${plain.format((Math.max(0, d.value) / total) * 100)}%` : ""]),
        note: `合計 ${fmt(total)}`,
      };
    }
    case "funnel-chart": {
      const first = spec.stages[0]?.value || 0;
      return {
        head: ["段階", "数", "前の段階から", "最初から"],
        numeric: [false, true, true, true],
        rows: spec.stages.map((s, i) => {
          const prev = spec.stages[i - 1]?.value;
          return [
            s.label,
            fmt(s.value),
            i === 0 || !prev ? "" : `${plain.format((s.value / prev) * 100)}%`,
            first ? `${plain.format((s.value / first) * 100)}%` : "",
          ];
        }),
      };
    }
    case "interactive-area-chart": {
      const key = spec.defaultRange && spec.ranges[spec.defaultRange] ? spec.defaultRange : Object.keys(spec.ranges)[0];
      const pts = spec.ranges[key] ?? [];
      const others = Object.keys(spec.ranges).filter((k) => k !== key);
      const notes = [
        others.length ? `期間「${key}」を表にしています（ほかに ${others.join("・")}）` : "",
        pts.length > MAX_ROWS ? `直近の ${MAX_ROWS} 点だけ（全 ${pts.length} 点）` : "",
      ].filter(Boolean);
      return {
        head: ["日付", "値"],
        numeric: [false, true],
        rows: pts.slice(-MAX_ROWS).map((p) => [p.date, fmt(p.value)]),
        note: notes.length ? notes.join("。") : undefined,
      };
    }
    case "activity-heatmap": {
      const total = spec.days.reduce((a, d) => a + d.value, 0);
      const active = spec.days.filter((d) => d.value > 0).length;
      const top = [...spec.days].sort((a, b) => b.value - a.value).slice(0, 7);
      return {
        head: ["日付", spec.unit ?? "値"],
        numeric: [false, true],
        rows: top.map((d) => [d.date, fmt(d.value)]),
        note: `${spec.days[0]?.date ?? ""} 〜 ${spec.days[spec.days.length - 1]?.date ?? ""}：合計 ${fmt(total)}、${active} 日に活動（多い 7 日を表にしています）`,
      };
    }
    case "traffic-card": {
      const range = spec.ranges[0];
      return {
        head: ["区間", ...spec.channels.map((c) => c.label), "合計"],
        numeric: [false, ...spec.channels.map(() => true), true],
        rows: (range?.points ?? []).map((p) => {
          const vals = spec.channels.map((c) => p.values[c.id] ?? 0);
          return [p.label, ...vals.map(fmt), fmt(vals.reduce((a, b) => a + b, 0))];
        }),
        note: spec.ranges.length > 1 ? `「${range.label}」を表にしています` : undefined,
      };
    }
    case "earnings": {
      const money = formatters({ style: "currency", currency: spec.currency ?? "JPY" }).full;
      const period = spec.periods.find((p) => p.sources.length) ?? spec.periods[0];
      const total = period.sources.reduce((a, s) => a + s.amount, 0);
      return {
        head: ["出どころ", "金額", "割合", "前の期間から"],
        numeric: [false, true, true, true],
        rows: period.sources.map((s) => [
          s.label,
          money(s.amount),
          total ? `${plain.format((s.amount / total) * 100)}%` : "",
          s.change === undefined ? "" : `${s.change > 0 ? "+" : ""}${plain.format(s.change)}%`,
        ]),
        note: `${period.label}：合計 ${money(total)}${period.previous !== undefined ? `（前の期間 ${money(period.previous)}）` : ""}`,
      };
    }
    case "candlestick-chart": {
      const currency = spec.currency ?? "USD";
      const price = formatters({ style: "currency", currency, digits: currencyDigits(currency) }).full;
      const bars = spec.bars.slice(-10);
      return {
        head: ["日付", "始値", "高値", "安値", "終値", "出来高"],
        numeric: [false, true, true, true, true, true],
        rows: bars.map((b) => [b.time, price(b.open), price(b.high), price(b.low), price(b.close), b.volume === undefined ? "" : plain.format(b.volume)]),
        note: spec.bars.length > 10 ? `直近の 10 本を表にしています（全 ${spec.bars.length} 本）` : undefined,
      };
    }
    case "data-table":
      // Its cells as text, in the order of defaultSort.
      return {
        head: spec.columns.map((c) => c.label),
        numeric: spec.columns.map((c) => c.type !== "text"),
        rows: sortedRows(spec).map((r) => spec.columns.map((c) => cellText(c, r[c.key], spec.format))),
      };
  }
}

/** A table of the first list of objects found in a block that failed the check, if it has one. */
export function looseTable(value: unknown): Table | null {
  if (typeof value !== "object" || value === null) return null;
  const o = value as Record<string, unknown>;
  for (const key of ["data", "stages", "stats", "days", "bars", "rows"]) {
    const list = o[key];
    if (!Array.isArray(list) || list.length === 0 || typeof list[0] !== "object" || list[0] === null) continue;
    const cols = [...new Set(list.flatMap((r) => (typeof r === "object" && r ? Object.keys(r) : [])))].slice(0, 6);
    const rows = list.slice(0, 50).map((r) => cols.map((c) => {
      const v = (r as Record<string, unknown>)[c];
      return v === undefined || v === null ? "" : typeof v === "number" ? plain.format(v) : typeof v === "object" ? JSON.stringify(v) : String(v);
    }));
    return { head: cols, rows, numeric: cols.map((c) => list.every((r) => typeof (r as Record<string, unknown>)[c] === "number")) };
  }
  return null;
}
