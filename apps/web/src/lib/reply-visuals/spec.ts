// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Figures in Claude's replies (4rtofl/Gasho.Epic#647): the shape of a ```gasho-ui block
// an agent puts in the Markdown of its reply. It holds JSON with no functions: how numbers are written is declared in
// `format` (in place of EasyUI's formatValue and the like), and the screen picks the colours. gasho-daemon's
// visual_check checks the same shape (check.ts; both are held to test/fixtures/reply-visuals.json).

/** The language of the fence that holds a figure. */
export const VISUAL_LANG = "gasho-ui";

/** The most a block's JSON may weigh: a larger one is not drawn. */
export const MAX_JSON_BYTES = 64 * 1024;
/** The most points a block may hold. */
export const MAX_POINTS = 2000;
/** The most columns, rows and cells (columns × rows) of a data-table. */
export const MAX_COLUMNS = 8;
export const MAX_ROWS = 500;
export const MAX_CELLS = 2000;

/** The Beta feature of data-table (4rtofl/Gasho.Epic#851): Off, it is not a part a block can name. */
export const REPLY_DATA_TABLE = "reply-data-table";

/** How numbers are written. Without `style`, a plain number (with `unit` after it). */
export interface FormatSpec {
  style?: "number" | "percent" | "currency" | "duration";
  /** What comes after the number (「件」「回」「ms」). */
  unit?: string;
  /** The currency of style currency (ISO 4217; JPY when left out). */
  currency?: string;
  /** The most digits after the point. */
  digits?: number;
  /** Short, as 「1,280 万」. */
  compact?: boolean;
}

/** Whether a number going up is good: its delta is green or red (費用 and 所要時間 are "down"). */
export type GoodWhen = "up" | "down" | "neither";

interface Base {
  /** The version of the shape; 1 when left out. */
  v?: 1;
  title?: string;
  /** What comes under the title (the period and the like). */
  caption?: string;
  /** Where the numbers come from (a command, a file, a URL), under the figure. */
  source?: string;
  format?: FormatSpec;
}

export interface StatItem {
  label: string;
  value: number;
  trend?: number[];
  trendLabels?: string[];
  previous?: number;
  delta?: number;
  goodWhen?: GoodWhen;
  period?: string;
  format?: FormatSpec;
}

export interface StatCardSpec extends Base {
  component: "stat-card";
  stats: StatItem[];
}

export interface BarChartSpec extends Base {
  component: "bar-chart";
  variant?: "grouped" | "stacked";
  series: { key: string; label: string }[];
  data: ({ label: string } & Record<string, string | number>)[];
}

export interface DonutChartSpec extends Base {
  component: "donut-chart";
  variant?: "donut" | "semi";
  centerLabel?: string;
  data: { label: string; value: number }[];
}

export interface FunnelChartSpec extends Base {
  component: "funnel-chart";
  stages: { label: string; value: number }[];
}

export interface AreaChartSpec extends Base {
  component: "interactive-area-chart";
  defaultRange?: string;
  goodWhen?: GoodWhen;
  ranges: Record<string, { date: string; value: number }[]>;
}

export interface HeatmapSpec extends Base {
  component: "activity-heatmap";
  /** What is counted (「コミット」「トークン」). */
  unit?: string;
  days: { date: string; value: number }[];
}

export interface TrafficCardSpec extends Base {
  component: "traffic-card";
  unit?: string;
  channels: { id: string; label: string }[];
  ranges: { id: string; label: string; caption?: string; points: { label: string; values: Record<string, number> }[] }[];
}

export interface EarningsSpec extends Base {
  component: "earnings";
  currency?: string;
  goodWhen?: "up" | "down";
  periods: {
    id: string;
    label: string;
    comparison?: string;
    previous?: number;
    trend: number[];
    trendLabels?: string[];
    sources: { id: string; label: string; amount: number; change?: number }[];
  }[];
}

export interface CandlestickSpec extends Base {
  component: "candlestick-chart";
  symbol: string;
  name?: string;
  exchange?: string;
  currency?: string;
  bars: { time: string; open: number; high: number; low: number; close: number; volume?: number }[];
}

/** What a column of a data-table holds: text, a number (written as `format` says), a series of numbers, a change in %. */
export type DataTableColumnType = "text" | "number" | "sparkline" | "delta";

export interface DataTableColumnSpec {
  key: string;
  label: string;
  type: DataTableColumnType;
  /** The card's title on a narrow screen: the first column when none is. */
  primary?: boolean;
  /** How the numbers of a number or sparkline column are written: the block's `format` when left out. */
  format?: FormatSpec;
  /** Which way of a delta column is good: "up" when left out. */
  goodWhen?: GoodWhen;
}

/** A cell: a text column's string or number, a number or delta column's number, a sparkline column's numbers. */
export type DataTableCell = string | number | number[];

export interface DataTableSpec extends Base {
  component: "data-table";
  columns: DataTableColumnSpec[];
  /** The rows, by the columns' keys; a cell left out is empty. */
  rows: Record<string, DataTableCell>[];
  defaultSort?: { key: string; dir: "asc" | "desc" };
}

export type VisualSpec =
  | StatCardSpec
  | BarChartSpec
  | DonutChartSpec
  | FunnelChartSpec
  | AreaChartSpec
  | HeatmapSpec
  | TrafficCardSpec
  | EarningsSpec
  | CandlestickSpec
  | DataTableSpec;

export type VisualComponent = VisualSpec["component"];

/** EasyUI's parts that replies cannot use, and why. */
export const NOT_IN_REPLIES: Readonly<Record<string, string>> = {
  "live-line-chart": "値を流し続けるデータ源が要るので、返答では使えません（段階 3 で別に設計）。過去のデータなら interactive-area-chart を使います。",
  "pull-to-refresh": "引っ張って取り直す操作の部品で、データを見せる部品ではありません。",
};

/** The parts a block can name, by their names on EasyUI. */
export const COMPONENT_NAMES: Readonly<Record<VisualComponent, string>> = {
  "stat-card": "Stat Card",
  "bar-chart": "Bar Chart",
  "donut-chart": "Donut Chart",
  "interactive-area-chart": "Interactive Area Chart",
  "funnel-chart": "Funnel Chart",
  "activity-heatmap": "Activity Heatmap",
  "traffic-card": "Traffic Card",
  earnings: "Earnings",
  "candlestick-chart": "Candlestick Chart",
  "data-table": "Data Table",
};

/** Which of the Beta features of the parts are On (all Off when left out). */
export interface VisualFeatures {
  /** data-table (REPLY_DATA_TABLE). */
  dataTable?: boolean;
}

/** The parts a block can name, with these features. */
export const componentsFor = (features: VisualFeatures = {}): VisualComponent[] =>
  (Object.keys(COMPONENT_NAMES) as VisualComponent[]).filter((c) => c !== "data-table" || features.dataTable === true);

/** All the parts, whatever is On. */
export const COMPONENTS = Object.keys(COMPONENT_NAMES) as VisualComponent[];

export const isComponent = (id: string): id is VisualComponent => Object.hasOwn(COMPONENT_NAMES, id);
