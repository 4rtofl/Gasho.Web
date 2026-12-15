// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The cells of a data-table (4rtofl/Gasho.Epic#851) as text, and its rows in order: what the figure's DataTable, its
// table under 「表で見る」 and gasho-daemon, Gasho.Mobile and Gasho.GPUI agree on. A text column's number is written as
// it is (a name, as a PR's number or a version); a number column's by its format (the block's when it has none); a
// delta is a change in % with one digit after the point at most, signed (+3.2%・-1.5%・0%); a sparkline is 「first →
// last」 by its column's format, its value when it has one point.
import { formatters } from "./format.ts";
import type { DataTableCell, DataTableColumnSpec, DataTableSpec, FormatSpec } from "./spec.ts";

const delta = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });

/** A delta: 「+3.2%」「-1.5%」「0%」 (what rounds to 0, as -0.04, is 「0%」). */
export function deltaText(n: number): string {
  const r = Math.round(n * 10) / 10;
  if (r === 0) return "0%";
  return `${r > 0 ? "+" : ""}${delta.format(r)}%`;
}

/** How a column's numbers are written: by its format, else the block's. */
export function columnFormat(col: DataTableColumnSpec, block?: FormatSpec): (n: number) => string {
  return formatters(col.format ?? block).full;
}

/** A cell as text: "" when it is empty. */
export function cellText(col: DataTableColumnSpec, v: DataTableCell | undefined, block?: FormatSpec): string {
  if (v === undefined) return "";
  switch (col.type) {
    case "text":
      return String(v);
    case "number":
      return typeof v === "number" ? columnFormat(col, block)(v) : "";
    case "delta":
      return typeof v === "number" ? deltaText(v) : "";
    case "sparkline": {
      if (!Array.isArray(v) || v.length === 0) return "";
      const f = columnFormat(col, block);
      return v.length === 1 ? f(v[0]) : `${f(v[0])} → ${f(v[v.length - 1])}`;
    }
  }
}

/** What a column sorts by: a text column's text (a number as it is written), a number's or delta's value. */
export function sortValue(col: DataTableColumnSpec, v: DataTableCell | undefined): string | number | undefined {
  if (v === undefined || Array.isArray(v)) return undefined;
  return col.type === "text" ? String(v) : typeof v === "number" ? v : undefined;
}

/** The order of two values: numbers by value, text naturally (「item 2」 before 「item 10」). */
export function compareSortValues(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "ja", { numeric: true, sensitivity: "base" });
}

/** The rows in the order of defaultSort (as they are without one): empty cells last whichever way, the rest stable. */
export function sortedRows(spec: DataTableSpec): DataTableSpec["rows"] {
  const sort = spec.defaultSort;
  const col = sort && spec.columns.find((c) => c.key === sort.key);
  if (!sort || !col || col.type === "sparkline") return spec.rows;
  const sign = sort.dir === "desc" ? -1 : 1;
  return spec.rows
    .map((row, i) => ({ row, i, v: sortValue(col, row[col.key]) }))
    .sort((p, q) => {
      if (p.v === undefined || q.v === undefined) return p.v === undefined && q.v === undefined ? p.i - q.i : p.v === undefined ? 1 : -1;
      return compareSortValues(p.v, q.v) * sign || p.i - q.i;
    })
    .map((x) => x.row);
}

/** The column that is a row's card title on a narrow screen: the first primary one, else the first. */
export const primaryColumn = (spec: DataTableSpec): DataTableColumnSpec => spec.columns.find((c) => c.primary) ?? spec.columns[0];
