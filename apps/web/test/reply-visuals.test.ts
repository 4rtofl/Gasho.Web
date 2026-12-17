// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkVisual, stringify, toBlock } from "../src/lib/reply-visuals/check.ts";
import { currencyDigits, formatters } from "../src/lib/reply-visuals/format.ts";
import { REPLY_DATA_TABLE, type VisualSpec } from "../src/lib/reply-visuals/spec.ts";
import { looseTable, toTable } from "../src/lib/reply-visuals/table.ts";

interface Fixture {
  name: string;
  json: string;
  ok: boolean;
  component: string | null;
  errors: { path: string; message: string }[];
  warnings: { path: string; message: string }[];
  block: string | null;
  /** The Beta features Off for it: all are On when left out. */
  off?: string[];
}

// The blocks gasho-daemon's visual_check is held to as well (4rtofl/Gasho.Daemon#201): the same verdicts, and the same
// places of their errors and warnings.
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/reply-visuals.json"), "utf8"));
const paths = (issues: { path: string }[]) => [...new Set(issues.map((i) => i.path))].sort();

test("the fixtures shared with visual_check: 62 blocks, of every kind", () => {
  assert.equal(fixtures.length, 62);
  for (const kind of ["scenario:", "example:", "err:", "warn:", "ok:"]) assert.ok(fixtures.some((f) => f.name.startsWith(kind)), kind);
});

for (const f of fixtures) {
  test(`check of ${f.name}: as visual_check, ok ${f.ok}`, () => {
    const r = checkVisual(f.json, { dataTable: !f.off?.includes(REPLY_DATA_TABLE) });
    assert.equal(r.ok, f.ok);
    assert.deepEqual(paths(r.errors), paths(f.errors));
    assert.deepEqual(paths(r.warnings), paths(f.warnings));
    assert.equal(r.component ?? null, f.component);
    if (f.ok) assert.equal(r.block, f.block);
  });
}

test("a block too large is not read; one with comments or a trailing comma says why", () => {
  const big = JSON.stringify({ component: "bar-chart", pad: "x".repeat(70_000) });
  assert.match(checkVisual(big).errors[0].message, /64 KB/);
  assert.match(checkVisual('{ "component": "bar-chart", }').errors[0].message, /最後の要素の後ろの「,」/);
  assert.match(checkVisual("[1, 2]").errors[0].message, /オブジェクト/);
});

test("a part a reply cannot use, or one that is not there, names the parts", () => {
  const live = checkVisual({ component: "live-line-chart" });
  assert.equal(live.ok, false);
  assert.match(live.errors[0].message, /interactive-area-chart/);
  const none = checkVisual({ component: "pie" });
  assert.match(none.errors[0].message, /stat-card・bar-chart/);
});

test("the tidied block: dates in order, one to a date, the leaves on a line", () => {
  const r = checkVisual({
    component: "interactive-area-chart",
    title: "所要時間",
    goodWhen: "down",
    source: "gh run list",
    ranges: { "7D": [{ date: "2026-12-03", value: 2 }, { date: "2026-12-01", value: 1 }, { date: "2026-12-03", value: 3 }] },
  });
  assert.equal(r.ok, true);
  assert.deepEqual((r.spec as Extract<VisualSpec, { component: "interactive-area-chart" }>).ranges["7D"], [
    { date: "2026-12-01", value: 1 },
    { date: "2026-12-03", value: 3 },
  ]);
  assert.equal(stringify({ a: [1, 2], b: { c: "d" } }), '{\n  "a": [1, 2],\n  "b": { "c": "d" }\n}');
  assert.equal(toBlock({ v: 1 }), '```gasho-ui\n{ "v": 1 }\n```');
});

test("numbers as format declares them", () => {
  assert.equal(formatters().full(1234.56), "1,234.6");
  assert.equal(formatters({ unit: "件" }).full(1200), "1,200 件");
  assert.equal(formatters({ compact: true }).full(12_800_000), "1280万");
  assert.equal(formatters().tick(12_800_000), "1280万");
  assert.equal(formatters({ style: "percent" }).full(12.345), "12.3%");
  assert.equal(formatters({ style: "percent", digits: 0 }).tick(12.5), "13%");
  // The yen has no minor unit: no 「.00」.
  assert.equal(formatters({ style: "currency" }).full(1280), "￥1,280");
  assert.equal(formatters({ style: "currency", currency: "USD" }).full(12.5), "$12.50");
  assert.equal(formatters({ style: "currency", currency: "USD", digits: 0 }).full(12.5), "$13");
  assert.equal(formatters({ style: "currency", currency: "USD", digits: 1 }).full(12.25), "$12.3");
  assert.equal(formatters({ style: "currency", compact: true }).full(12_800_000), "￥1280万");
  assert.equal(currencyDigits("JPY"), 0);
  assert.equal(currencyDigits("USD"), 2);
  const d = formatters({ style: "duration" });
  assert.equal(d.full(42), "42 秒");
  assert.equal(d.full(500), "8 分 20 秒");
  assert.equal(d.full(600), "10 分");
  assert.equal(d.full(3900), "1 時間 5 分");
  assert.equal(d.full(7200), "2 時間");
  assert.equal(d.tick(300), "5:00");
  assert.equal(d.tick(400), "6:40");
  assert.equal(d.tick(3725), "1:02:05");
});

test("each part as a table", () => {
  const table = (spec: unknown) => {
    const r = checkVisual(spec);
    assert.ok(r.ok && r.spec, JSON.stringify(r.errors));
    return toTable(r.spec);
  };
  const stat = table({ component: "stat-card", stats: [{ label: "PR", value: 23, previous: 17, period: "今週", format: { unit: "本" } }] });
  assert.deepEqual(stat.rows, [["PR", "23 本", "17 本", "今週"]]);

  const bar = table({ component: "bar-chart", variant: "stacked", series: [{ key: "a", label: "A" }, { key: "b", label: "B" }], data: [{ label: "x", a: 1, b: 2 }] });
  assert.deepEqual(bar.head, ["項目", "A", "B", "合計"]);
  assert.deepEqual(bar.rows, [["x", "1", "2", "3"]]);

  const donut = table({ component: "donut-chart", data: [{ label: "a", value: 1 }, { label: "b", value: 2 }] });
  // Shares with one digit after the point.
  assert.deepEqual(donut.rows, [["a", "1", "33.3%"], ["b", "2", "66.7%"]]);
  assert.equal(donut.note, "合計 3");

  const funnel = table({ component: "funnel-chart", stages: [{ label: "Issue", value: 40 }, { label: "PR", value: 30 }, { label: "マージ", value: 24 }] });
  assert.deepEqual(funnel.rows[2], ["マージ", "24", "80%", "60%"]);

  const days = Array.from({ length: 20 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, value: i }));
  const area = table({ component: "interactive-area-chart", ranges: { "30D": days, "7D": days.slice(-7) } });
  // The latest 14 rows, and what is left out.
  assert.equal(area.rows.length, 14);
  assert.deepEqual(area.rows.at(-1), ["2026-11-20", "19"]);
  assert.equal(area.note, "期間「30D」を表にしています（ほかに 7D）。直近の 14 点だけ（全 20 点）");

  const heat = table({ component: "activity-heatmap", unit: "コミット", days });
  assert.equal(heat.head[1], "コミット");
  assert.equal(heat.rows.length, 7);
  assert.match(heat.note ?? "", /合計 190、19 日に活動/);

  const traffic = table({
    component: "traffic-card",
    channels: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    ranges: [{ id: "w", label: "週", points: [{ label: "月", values: { a: 1, b: 2 } }] }, { id: "m", label: "月", points: [{ label: "1", values: { a: 1, b: 1 } }] }],
  });
  assert.deepEqual(traffic.rows, [["月", "1", "2", "3"]]);
  assert.equal(traffic.note, "「週」を表にしています");

  const earnings = table({
    component: "earnings",
    periods: [{ id: "m", label: "今月", previous: 1000, trend: [1, 2], sources: [{ id: "a", label: "A", amount: 1500, change: 12.5 }, { id: "b", label: "B", amount: 500 }] }],
  });
  assert.deepEqual(earnings.rows, [["A", "￥1,500", "75%", "+12.5%"], ["B", "￥500", "25%", ""]]);
  assert.equal(earnings.note, "今月：合計 ￥2,000（前の期間 ￥1,000）");

  const bars = Array.from({ length: 12 }, (_, i) => ({ time: `2026-11-${String(i + 1).padStart(2, "0")}`, open: 10, high: 12, low: 9, close: 11, volume: 1000 }));
  const candle = table({ component: "candlestick-chart", symbol: "X", currency: "JPY", bars });
  assert.equal(candle.rows.length, 10);
  assert.deepEqual(candle.rows[0], ["2026-11-03", "￥10", "￥12", "￥9", "￥11", "1,000"]);
  assert.equal(candle.note, "直近の 10 本を表にしています（全 12 本）");
});

test("a block that fails the check, as a table of what can be read", () => {
  const t = looseTable({ component: "funnel-chart", stages: [{ label: "a", value: -1 }, { label: "b", value: "x" }] });
  assert.deepEqual(t?.head, ["label", "value"]);
  assert.deepEqual(t?.rows, [["a", "-1"], ["b", "x"]]);
  assert.deepEqual(t?.numeric, [false, false]);
  assert.equal(looseTable({ component: "bar-chart" }), null);
  assert.equal(looseTable("x"), null);
});

test("a data-table as a table: its cells as text, in the order of defaultSort, empty cells last", () => {
  const r = checkVisual(
    {
      component: "data-table",
      format: { unit: "件" },
      columns: [
        { key: "name", label: "名前", type: "text" },
        { key: "n", label: "数", type: "number" },
        { key: "yen", label: "売上", type: "number", format: { style: "currency" } },
        { key: "trend", label: "推移", type: "sparkline", format: { unit: "回" } },
        { key: "change", label: "増減", type: "delta" },
      ],
      rows: [
        { name: "item 10", n: 1200, yen: 1280, trend: [3, 5, 4], change: 3.24 },
        { name: 2, trend: [7], change: -0.04 },
        { name: "item 2", n: 5, change: -1.5 },
      ],
      defaultSort: { key: "n", dir: "desc" },
    },
    { dataTable: true },
  );
  assert.ok(r.ok && r.spec, JSON.stringify(r.errors));
  const t = toTable(r.spec);
  assert.deepEqual(t.head, ["名前", "数", "売上", "推移", "増減"]);
  assert.deepEqual(t.numeric, [false, true, true, true, true]);
  assert.deepEqual(t.rows, [
    ["item 10", "1,200 件", "￥1,280", "3 回 → 4 回", "+3.2%"],
    ["item 2", "5 件", "", "", "-1.5%"],
    // A text column's number as it is; one point of a sparkline as its value; what rounds to 0 as 0%.
    ["2", "", "", "7 回", "0%"],
  ]);
  const byName = checkVisual({ ...JSON.parse(stringify(r.spec)), defaultSort: { key: "name" } }, { dataTable: true });
  assert.deepEqual(toTable(byName.spec!).rows.map((x) => x[0]), ["2", "item 2", "item 10"]);
});

test("data-table is a part only while reply-data-table is On", () => {
  const block = { component: "data-table", columns: [{ key: "a", label: "A", type: "text" }], rows: [{ a: "x" }] };
  assert.equal(checkVisual(block, { dataTable: true }).ok, true);
  const off = checkVisual(block);
  assert.equal(off.ok, false);
  assert.doesNotMatch(off.errors[0].message, /・data-table/);
  assert.match(checkVisual({ component: "pie" }, { dataTable: true }).errors[0].message, /candlestick-chart・data-table）$/);
});
