// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A data-table block of a reply (4rtofl/Gasho.Epic#851) as EasyUI's DataTable: sorted by a column's heading (not a
// sparkline's), searched when it has more than 10 rows, shown 20 rows at a time, and cards on a narrow screen. No row
// is selected nor pressed: nothing in a reply would be done with them. A sparkline is drawn in the first colour of
// the figures, a delta as a pill green or red as its goodWhen says. It grows with its rows, in place of scrolling in
// the reply's own scroll.
import { useMemo } from "react";
import { DataTable, DeltaPill, Sparkline, type DataTableColumn } from "@/components/ui/data-table";
import { cellText, columnFormat, primaryColumn, sortValue } from "@/lib/reply-visuals/data-table.ts";
import type { DataTableCell, DataTableColumnSpec, DataTableSpec, FormatSpec } from "@/lib/reply-visuals/spec.ts";
import { useSeries } from "./env";

/** The rows shown at first, and more each time. */
const PAGE = 20;
/** The rows past which a search box is shown. */
const SEARCH_FROM = 10;

/** A row as DataTable takes it: its place in the block as its id (a column may be keyed "id"). */
type Row = { id: number; cells: Record<string, DataTableCell> };

const EMPTY = <span className="text-neutral-400">—</span>;

function column(col: DataTableColumnSpec, primary: DataTableColumnSpec, block: FormatSpec | undefined, color: string, animate: boolean): DataTableColumn<Row> {
  const base = {
    key: col.key,
    header: col.label,
    primary: col === primary,
    accessor: (r: Row) => sortValue(col, r.cells[col.key]),
  };
  switch (col.type) {
    case "text":
      return { ...base, cell: (r) => (r.cells[col.key] === undefined ? EMPTY : <span className="break-words">{cellText(col, r.cells[col.key], block)}</span>) };
    case "number":
      return {
        ...base,
        align: "right",
        cell: (r) => (r.cells[col.key] === undefined ? EMPTY : <span className="whitespace-nowrap tabular-nums">{cellText(col, r.cells[col.key], block)}</span>),
      };
    case "delta":
      return {
        ...base,
        align: "right",
        width: "104px",
        cell: (r) => {
          const v = r.cells[col.key];
          return typeof v === "number" ? <DeltaPill value={v} goodWhen={col.goodWhen ?? "up"} /> : EMPTY;
        },
      };
    case "sparkline":
      return {
        ...base,
        sortable: false,
        // On a card, beside another cell: a line as wide as the card says no more.
        width: "128px",
        cell: (r) => {
          const v = r.cells[col.key];
          if (!Array.isArray(v) || v.length === 0) return EMPTY;
          // One point is its value: no line.
          if (v.length < 2) return <span className="tabular-nums">{columnFormat(col, block)(v[0])}</span>;
          return <Sparkline data={v} width={104} color={color} animated={animate} ariaLabel={`${col.label}：${cellText(col, v, block)}`} />;
        },
      };
  }
}

export function DataTableFigure({ spec, animate }: { spec: DataTableSpec; animate: boolean }) {
  const series = useSeries();
  const primary = primaryColumn(spec);
  const columns = useMemo(
    () => spec.columns.map((c) => column(c, primary, spec.format, series[0], animate)),
    [spec.columns, primary, spec.format, series, animate],
  );
  const rows = useMemo(() => spec.rows.map((cells, id): Row => ({ id, cells })), [spec.rows]);
  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowLabel={(r) => cellText(primary, r.cells[primary.key], spec.format) || `${r.id + 1} 行目`}
      selectable={false}
      searchable={rows.length > SEARCH_FROM}
      // A short table has no toolbar: its rows are counted at a glance.
      showCount={rows.length > SEARCH_FROM}
      searchPlaceholder="行を検索…"
      defaultSort={spec.defaultSort ?? null}
      pageSize={PAGE}
      maxHeight={Number.POSITIVE_INFINITY}
      density="compact"
      ariaLabel={spec.title ?? "表"}
    />
  );
}
