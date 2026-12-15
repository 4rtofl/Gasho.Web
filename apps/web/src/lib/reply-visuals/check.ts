// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The check of a gasho-ui block (4rtofl/Gasho.Epic#647): its JSON's shape (errors: it is not drawn) and use
// (warnings: it is drawn, but is not recommended), and the block tidied (dates in order). gasho-daemon's visual_check
// makes the same check for agents before they put a block in a reply: the two give the same verdicts and the same
// places of their errors and warnings on test/fixtures/reply-visuals.json. The screen draws a block only when it passes,
// and shows why it does not otherwise.
import {
  componentsFor,
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_JSON_BYTES,
  MAX_POINTS,
  MAX_ROWS,
  NOT_IN_REPLIES,
  VISUAL_LANG,
  type DataTableCell,
  type DataTableColumnSpec,
  type FormatSpec,
  type VisualFeatures,
  type VisualSpec,
} from "./spec.ts";

export interface Issue {
  path: string;
  message: string;
}

export interface CheckResult {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  /** The part the block names, when it names one. */
  component?: string;
  /** The block tidied, when it is ok. */
  spec?: VisualSpec;
  /** The tidied block as a fence to put in a reply, when it is ok. */
  block?: string;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (x: unknown): x is string => typeof x === "string" && DATE.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));
const at = (path: string, key: string | number) => (typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key);
/** The colours of the series: none is used twice, so a block has no more series than this. */
const MAX_SERIES = 8;
const TOO_MANY = `色を繰り返さないため ${MAX_SERIES} 個までです。小さいものは「その他」にまとめます`;
/** Names of what is bad when it goes up: without goodWhen, a warning. */
const BAD_WHEN_UP = /費用|コスト|料金|遅延|待ち|時間|失敗|エラー|解約|落ち|latency|cost|error|fail|churn/i;

class Checker {
  errors: Issue[] = [];
  warnings: Issue[] = [];
  points = 0;

  err(path: string, message: string) {
    this.errors.push({ path, message });
  }
  warn(path: string, message: string) {
    this.warnings.push({ path, message });
  }
  text(o: Obj, key: string, path: string, required = true): string | undefined {
    const v = o[key];
    if (v === undefined) {
      if (required) this.err(at(path, key), "文字列が要ります");
      return undefined;
    }
    if (!isText(v)) {
      this.err(at(path, key), "空でない文字列で書きます");
      return undefined;
    }
    return v.trim();
  }
  num(o: Obj, key: string, path: string, required = true): number | undefined {
    const v = o[key];
    if (v === undefined) {
      if (required) this.err(at(path, key), "数が要ります");
      return undefined;
    }
    if (!isNum(v)) {
      this.err(at(path, key), typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? "数を文字列で書いています（引用符を外す）" : "数で書きます");
      return undefined;
    }
    return v;
  }
  list(o: Obj, key: string, path: string, min = 1): unknown[] | undefined {
    const v = o[key];
    if (!Array.isArray(v)) {
      this.err(at(path, key), v === undefined ? "配列が要ります" : "配列で書きます");
      return undefined;
    }
    if (v.length < min) {
      this.err(at(path, key), `${min} 個以上要ります`);
      return undefined;
    }
    return v;
  }
  oneOf<T extends string>(o: Obj, key: string, path: string, values: readonly T[]): T | undefined {
    const v = o[key];
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !values.includes(v as T)) {
      this.err(at(path, key), `${values.map((x) => `"${x}"`).join("・")} のどれかです`);
      return undefined;
    }
    return v as T;
  }
  numbers(o: Obj, key: string, path: string, min = 0): number[] | undefined {
    const v = o[key];
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.some((x) => !isNum(x))) {
      this.err(at(path, key), "数の配列で書きます");
      return undefined;
    }
    if (v.length < min) {
      this.warn(at(path, key), `${min} 個未満なので、小さな線は出ません`);
    }
    this.points += v.length;
    return v as number[];
  }
  texts(o: Obj, key: string, path: string): string[] | undefined {
    const v = o[key];
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
      this.err(at(path, key), "文字列の配列で書きます");
      return undefined;
    }
    return v as string[];
  }
  format(o: Obj, path: string): FormatSpec | undefined {
    const v = o.format;
    if (v === undefined) return undefined;
    const p = at(path, "format");
    if (!isObj(v)) {
      this.err(p, "オブジェクトで書きます");
      return undefined;
    }
    const f: FormatSpec = {};
    const style = this.oneOf(v, "style", p, ["number", "percent", "currency", "duration"] as const);
    if (style) f.style = style;
    if (v.unit !== undefined) {
      if (typeof v.unit !== "string" || v.unit.length > 8) this.err(at(p, "unit"), "8 文字までの文字列で書きます");
      else f.unit = v.unit;
    }
    if (v.currency !== undefined) {
      if (typeof v.currency !== "string" || !/^[A-Z]{3}$/.test(v.currency)) this.err(at(p, "currency"), "ISO 4217 の 3 文字（JPY・USD）で書きます");
      else f.currency = v.currency;
    }
    if (v.digits !== undefined) {
      if (!Number.isInteger(v.digits) || (v.digits as number) < 0 || (v.digits as number) > 6) this.err(at(p, "digits"), "0〜6 の整数で書きます");
      else f.digits = v.digits as number;
    }
    if (v.compact !== undefined) {
      if (typeof v.compact !== "boolean") this.err(at(p, "compact"), "true か false で書きます");
      else f.compact = v.compact;
    }
    if (f.currency && f.style !== "currency") this.warn(at(p, "currency"), "style が currency でないので、通貨は使われません");
    return f;
  }
  /** Points with dates, in the order of their dates, one to a date. */
  series(o: Obj, key: string, path: string, min = 2): { date: string; value: number }[] | undefined {
    const list = this.list(o, key, path, min);
    if (!list) return undefined;
    const out: { date: string; value: number }[] = [];
    list.forEach((raw, i) => {
      const p = at(at(path, key), i);
      if (!isObj(raw)) return this.err(p, "{ \"date\", \"value\" } で書きます");
      if (!isDate(raw.date)) this.err(at(p, "date"), "YYYY-MM-DD で書きます");
      const value = this.num(raw, "value", p);
      if (isDate(raw.date) && value !== undefined) out.push({ date: raw.date, value });
    });
    this.points += out.length;
    return sortByDate(out, at(path, key), this);
  }
}

function sortByDate<T extends { date: string }>(items: T[], path: string, c: Checker): T[] {
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.some((x, i) => x !== items[i])) c.warn(path, "日付の順に並べ替えました");
  const seen = new Map<string, T>();
  for (const x of sorted) seen.set(x.date, x);
  if (seen.size < sorted.length) c.warn(path, `同じ日付が ${sorted.length - seen.size} 個あったので、後のほうを残しました`);
  return [...seen.values()];
}

// ---- The parts ----------------------------------------------------------------------------------

function statCard(o: Obj, c: Checker) {
  const list = c.list(o, "stats", "");
  if (!list) return undefined;
  if (list.length > 4) c.warn("stats", `${list.length} 個あります。5 個以上は表のほうが読みやすいです`);
  const stats = list.map((raw, i) => {
    const p = at("stats", i);
    if (!isObj(raw)) return c.err(p, "オブジェクトで書きます");
    const label = c.text(raw, "label", p);
    const value = c.num(raw, "value", p);
    const trend = c.numbers(raw, "trend", p, 2);
    const trendLabels = c.texts(raw, "trendLabels", p);
    if (trend && trendLabels && trend.length !== trendLabels.length) c.warn(at(p, "trendLabels"), "trend と同じ数にします");
    const previous = c.num(raw, "previous", p, false);
    const delta = c.num(raw, "delta", p, false);
    const goodWhen = c.oneOf(raw, "goodWhen", p, ["up", "down", "neither"] as const);
    if (!goodWhen && label && BAD_WHEN_UP.test(label) && (previous !== undefined || delta !== undefined)) {
      c.warn(at(p, "goodWhen"), `「${label}」は増えると悪い指標に見えます。そうなら "goodWhen": "down" にします`);
    }
    const period = c.text(raw, "period", p, false);
    const format = c.format(raw, p);
    c.points += 1;
    return { label, value, trend, trendLabels, previous, delta, goodWhen, period, format };
  });
  return { stats };
}

function barChart(o: Obj, c: Checker) {
  const variant = c.oneOf(o, "variant", "", ["grouped", "stacked"] as const);
  const seriesRaw = c.list(o, "series", "");
  const dataRaw = c.list(o, "data", "");
  if (!seriesRaw || !dataRaw) return undefined;
  const keys = new Set<string>();
  const series = seriesRaw.map((raw, i) => {
    const p = at("series", i);
    if (!isObj(raw)) return c.err(p, "{ \"key\", \"label\" } で書きます");
    const key = c.text(raw, "key", p);
    const label = c.text(raw, "label", p);
    if (key && keys.has(key)) c.err(at(p, "key"), `key「${key}」が重なっています`);
    if (key) keys.add(key);
    return { key, label };
  });
  if (series.length > MAX_SERIES) c.err("series", TOO_MANY);
  else if (series.length > 5) c.warn("series", "系列が 5 を超えると色で見分けにくくなります");
  if (dataRaw.length > 24) c.warn("data", `項目が ${dataRaw.length} 個あります。24 を超えると横軸のラベルが間引かれます`);
  let negatives = 0;
  const data = dataRaw.map((raw, i) => {
    const p = at("data", i);
    if (!isObj(raw)) return c.err(p, "オブジェクトで書きます");
    const label = c.text(raw, "label", p);
    const row: Obj = { label };
    for (const k of keys) {
      const v = raw[k];
      if (v === undefined) {
        c.warn(at(p, k), "値がないので 0 として描きます");
        continue;
      }
      if (!isNum(v)) {
        c.err(at(p, k), "数で書きます");
        continue;
      }
      if (v < 0) negatives++;
      row[k] = v;
      c.points += 1;
    }
    for (const k of Object.keys(raw)) if (k !== "label" && !keys.has(k)) c.warn(at(p, k), `series に無い key です（描きません）`);
    return row;
  });
  if (negatives) c.warn("data", `負の値が ${negatives} 個あります。棒グラフでは 0 として描かれるので、増減は文か表で伝えます`);
  return { variant, series, data };
}

function donutChart(o: Obj, c: Checker) {
  const variant = c.oneOf(o, "variant", "", ["donut", "semi"] as const);
  const centerLabel = c.text(o, "centerLabel", "", false);
  const list = c.list(o, "data", "");
  if (!list) return undefined;
  let total = 0;
  const data = list.map((raw, i) => {
    const p = at("data", i);
    if (!isObj(raw)) return c.err(p, "{ \"label\", \"value\" } で書きます");
    const label = c.text(raw, "label", p);
    const value = c.num(raw, "value", p);
    if (value !== undefined && value < 0) c.warn(at(p, "value"), "負の値は 0 として描かれます");
    total += Math.max(0, value ?? 0);
    c.points += 1;
    return { label, value };
  });
  if (list.length > MAX_SERIES) c.err("data", TOO_MANY);
  else if (list.length > 5) c.warn("data", `項目が ${list.length} 個あります。6 個以上は角度で見分けにくいので、bar-chart を勧めます`);
  if (list.length === 1 && variant !== "semi") c.warn("data", "項目が 1 つだけです。割合を見せるなら、残りも項目にします");
  if (total === 0 && c.errors.length === 0) c.err("data", "合計が 0 なので描けません");
  return { variant, centerLabel, data };
}

function funnelChart(o: Obj, c: Checker) {
  const list = c.list(o, "stages", "", 2);
  if (!list) return undefined;
  const stages = list.map((raw, i) => {
    const p = at("stages", i);
    if (!isObj(raw)) return c.err(p, "{ \"label\", \"value\" } で書きます");
    const label = c.text(raw, "label", p);
    const value = c.num(raw, "value", p);
    if (value !== undefined && value < 0) c.err(at(p, "value"), "負の値は書けません");
    c.points += 1;
    return { label, value };
  });
  stages.forEach((s, i) => {
    const prev = stages[i - 1];
    if (i > 0 && s && prev && s.value !== undefined && prev.value !== undefined && s.value > prev.value) {
      c.warn(at("stages", i), `前の段階（${prev.label}）より多いので、抜けた割合がマイナスになります。順に減る流れでなければ bar-chart を勧めます`);
    }
  });
  return { stages };
}

function areaChart(o: Obj, c: Checker) {
  const raw = o.ranges;
  if (!isObj(raw) || Object.keys(raw).length === 0) {
    c.err("ranges", "{ \"<期間>\": [{ \"date\", \"value\" }] } で書きます");
    return undefined;
  }
  const ranges: Record<string, { date: string; value: number }[]> = {};
  for (const key of Object.keys(raw)) {
    const s = c.series(raw, key, "ranges");
    if (s) ranges[key] = s;
  }
  if (Object.keys(raw).length > 4) c.warn("ranges", "期間の切替が 5 つ以上あると、ボタンが狭い画面に収まりません");
  const goodWhen = c.oneOf(o, "goodWhen", "", ["up", "down", "neither"] as const);
  if (!goodWhen && typeof o.title === "string" && BAD_WHEN_UP.test(o.title)) {
    c.warn("goodWhen", `「${o.title}」は増えると悪い量に見えます。そうなら "goodWhen": "down" にします`);
  }
  let defaultRange = c.text(o, "defaultRange", "", false);
  if (defaultRange && !(defaultRange in ranges)) {
    c.warn("defaultRange", `ranges に「${defaultRange}」が無いので、最初の期間を出します`);
    defaultRange = undefined;
  }
  return { defaultRange, goodWhen, ranges };
}

function heatmap(o: Obj, c: Checker) {
  const unit = c.text(o, "unit", "", false);
  if (!unit) c.warn("unit", "数えているもの（「コミット」「セッション」）を unit に書くと、ツールチップが読みやすくなります");
  const days = c.series(o, "days", "", 1);
  if (!days) return undefined;
  if (days.some((d) => d.value < 0)) c.err("days", "負の値は書けません");
  if (days.length > 371) c.warn("days", "直近の 53 週だけを描きます");
  if (days.length < 14) c.warn("days", "期間が 2 週間より短いと、ムラが見えません。bar-chart のほうが向きます");
  return { unit, days };
}

function trafficCard(o: Obj, c: Checker) {
  const unit = c.text(o, "unit", "", false);
  const chRaw = c.list(o, "channels", "");
  const rangesRaw = c.list(o, "ranges", "");
  if (!chRaw || !rangesRaw) return undefined;
  const ids = new Set<string>();
  const channels = chRaw.map((raw, i) => {
    const p = at("channels", i);
    if (!isObj(raw)) return c.err(p, "{ \"id\", \"label\" } で書きます");
    const id = c.text(raw, "id", p);
    const label = c.text(raw, "label", p);
    if (id) ids.add(id);
    return { id, label };
  });
  if (channels.length > MAX_SERIES) c.err("channels", TOO_MANY);
  else if (channels.length > 5) c.warn("channels", "出どころが 5 を超えると色で見分けにくくなります");
  const ranges = rangesRaw.map((raw, i) => {
    const p = at("ranges", i);
    if (!isObj(raw)) return c.err(p, "オブジェクトで書きます");
    const id = c.text(raw, "id", p);
    const label = c.text(raw, "label", p);
    const caption = c.text(raw, "caption", p, false);
    const ptsRaw = c.list(raw, "points", p);
    const points = (ptsRaw ?? []).map((pt, j) => {
      const pp = at(at(p, "points"), j);
      if (!isObj(pt) || !isObj(pt.values)) return c.err(pp, "{ \"label\", \"values\": { \"<id>\": 数 } } で書きます");
      const plabel = c.text(pt, "label", pp);
      const values: Record<string, number> = {};
      for (const id of ids) {
        const v = pt.values[id];
        if (v === undefined) c.warn(at(at(pp, "values"), id), "値がないので 0 として描きます");
        else if (!isNum(v) || v < 0) c.err(at(at(pp, "values"), id), "0 以上の数で書きます");
        else values[id] = v;
        c.points += 1;
      }
      return { label: plabel, values };
    });
    return { id, label, caption, points };
  });
  return { unit, channels, ranges };
}

function earnings(o: Obj, c: Checker) {
  const currency = typeof o.currency === "string" && /^[A-Z]{3}$/.test(o.currency) ? o.currency : undefined;
  if (o.currency !== undefined && !currency) c.err("currency", "ISO 4217 の 3 文字（JPY・USD）で書きます");
  const goodWhen = c.oneOf(o, "goodWhen", "", ["up", "down"] as const);
  if (!goodWhen && typeof o.title === "string" && BAD_WHEN_UP.test(o.title)) {
    c.warn("goodWhen", `「${o.title}」は増えると悪い金額に見えます。そうなら "goodWhen": "down" にします`);
  }
  const list = c.list(o, "periods", "");
  if (!list) return undefined;
  const periods = list.map((raw, i) => {
    const p = at("periods", i);
    if (!isObj(raw)) return c.err(p, "オブジェクトで書きます");
    const id = c.text(raw, "id", p);
    const label = c.text(raw, "label", p);
    const comparison = c.text(raw, "comparison", p, false);
    const previous = c.num(raw, "previous", p, false);
    const trend = c.numbers(raw, "trend", p, 2);
    if (!trend) c.err(at(p, "trend"), "推移の数の配列が要ります");
    const trendLabels = c.texts(raw, "trendLabels", p);
    if (trend && trendLabels && trend.length !== trendLabels.length) c.warn(at(p, "trendLabels"), "trend と同じ数にします");
    const srcRaw = c.list(raw, "sources", p);
    if (srcRaw && srcRaw.length > MAX_SERIES) c.err(at(p, "sources"), TOO_MANY);
    const sources = (srcRaw ?? []).map((s, j) => {
      const sp = at(at(p, "sources"), j);
      if (!isObj(s)) return c.err(sp, "{ \"id\", \"label\", \"amount\" } で書きます");
      const amount = c.num(s, "amount", sp);
      if (amount !== undefined && amount < 0) c.err(at(sp, "amount"), "0 以上で書きます");
      c.points += 1;
      return { id: c.text(s, "id", sp), label: c.text(s, "label", sp), amount, change: c.num(s, "change", sp, false) };
    });
    return { id, label, comparison, previous, trend, trendLabels, sources };
  });
  return { currency, goodWhen, periods };
}

function candlestick(o: Obj, c: Checker) {
  const symbol = c.text(o, "symbol", "");
  const name = c.text(o, "name", "", false);
  const exchange = c.text(o, "exchange", "", false);
  const currency = typeof o.currency === "string" && /^[A-Z]{3}$/.test(o.currency) ? o.currency : undefined;
  if (o.currency !== undefined && !currency) c.err("currency", "ISO 4217 の 3 文字（JPY・USD）で書きます");
  const list = c.list(o, "bars", "", 2);
  if (!list) return undefined;
  let broken = 0;
  const bars = list.flatMap((raw, i) => {
    const p = at("bars", i);
    if (!isObj(raw)) {
      c.err(p, "オブジェクトで書きます");
      return [];
    }
    if (!isDate(raw.time)) c.err(at(p, "time"), "YYYY-MM-DD で書きます");
    const open = c.num(raw, "open", p);
    const high = c.num(raw, "high", p);
    const low = c.num(raw, "low", p);
    const close = c.num(raw, "close", p);
    const volume = c.num(raw, "volume", p, false);
    if ([open, high, low, close].some((x) => x === undefined) || !isDate(raw.time)) return [];
    if (high! < Math.max(open!, close!) || low! > Math.min(open!, close!)) {
      if (broken++ < 3) c.err(p, "高値が始値・終値より低いか、安値が始値・終値より高くなっています");
    }
    c.points += 1;
    return [{ date: raw.time as string, open: open!, high: high!, low: low!, close: close!, volume }];
  });
  if (broken > 3) c.err("bars", `ほかにも ${broken - 3} 本、値の食い違う足があります`);
  const sorted = sortByDate(bars, "bars", c).map(({ date, ...rest }) => ({ time: date, ...rest }));
  return { symbol, name, exchange, currency, bars: sorted };
}

const COLUMN_TYPES = ["text", "number", "sparkline", "delta"] as const;

function dataTable(o: Obj, c: Checker) {
  const colsRaw = c.list(o, "columns", "");
  const rowsRaw = c.list(o, "rows", "");
  if (!colsRaw || !rowsRaw) return undefined;
  if (colsRaw.length > MAX_COLUMNS) c.err("columns", `列は ${MAX_COLUMNS} つまでです`);
  const keys = new Set<string>();
  const columns = colsRaw.map((raw, i): DataTableColumnSpec | undefined => {
    const p = at("columns", i);
    if (!isObj(raw)) {
      c.err(p, "{ \"key\", \"label\", \"type\" } で書きます");
      return undefined;
    }
    const key = c.text(raw, "key", p);
    const label = c.text(raw, "label", p);
    if (key && keys.has(key)) c.err(at(p, "key"), `key「${key}」が重なっています`);
    if (key) keys.add(key);
    const type = typeof raw.type === "string" && (COLUMN_TYPES as readonly string[]).includes(raw.type) ? (raw.type as DataTableColumnSpec["type"]) : undefined;
    if (!type) c.err(at(p, "type"), `${COLUMN_TYPES.map((x) => `"${x}"`).join("・")} のどれかです`);
    let primary: boolean | undefined;
    if (raw.primary !== undefined) {
      if (typeof raw.primary !== "boolean") c.err(at(p, "primary"), "true か false で書きます");
      else primary = raw.primary;
    }
    // A format or goodWhen in a column that does not use it is checked all the same: a warning only when it is right.
    const before = c.errors.length;
    let format = c.format(raw, p);
    if (format && c.errors.length === before && type && type !== "number" && type !== "sparkline") {
      c.warn(at(p, "format"), "number・sparkline の列でないので、format は使われません");
      format = undefined;
    }
    let goodWhen = c.oneOf(raw, "goodWhen", p, ["up", "down", "neither"] as const);
    if (goodWhen && type && type !== "delta") {
      c.warn(at(p, "goodWhen"), "delta の列でないので、goodWhen は使われません");
      goodWhen = undefined;
    }
    if (type === "delta" && raw.goodWhen === undefined && label && BAD_WHEN_UP.test(label)) {
      c.warn(at(p, "goodWhen"), `「${label}」は増えると悪い指標に見えます。そうなら "goodWhen": "down" にします`);
    }
    if (!key || !label || !type) return undefined;
    return { key, label, type, primary, format, goodWhen };
  });
  if (rowsRaw.length > MAX_ROWS) c.err("rows", `行は ${MAX_ROWS} までです`);
  const cells = rowsRaw.length * colsRaw.length;
  if (cells > MAX_CELLS) c.err("rows", `セルが ${cells} 個あります。${MAX_CELLS} 個までにします`);
  const known = columns.filter((x): x is DataTableColumnSpec => x !== undefined);
  const rows = rowsRaw.map((raw, i) => {
    const p = at("rows", i);
    if (!isObj(raw)) {
      c.err(p, "オブジェクトで書きます");
      return undefined;
    }
    const row: Record<string, DataTableCell> = {};
    for (const col of known) {
      const v = raw[col.key];
      if (v === undefined || v === null) continue;
      const cp = at(p, col.key);
      switch (col.type) {
        case "text":
          if (typeof v === "string" || isNum(v)) row[col.key] = v;
          else c.err(cp, "文字列か数で書きます");
          break;
        case "number":
        case "delta": {
          const n = c.num(raw, col.key, p);
          if (n !== undefined) row[col.key] = n;
          break;
        }
        case "sparkline":
          if (!Array.isArray(v) || v.some((x) => !isNum(x))) c.err(cp, "数の配列で書きます");
          else {
            if (v.length < 2) c.warn(cp, "2 個未満なので、小さな線は出ません");
            row[col.key] = v as number[];
          }
          break;
      }
    }
    for (const k of Object.keys(raw)) if (!keys.has(k)) c.warn(at(p, k), "columns に無い key です（出しません）");
    return row;
  });
  let defaultSort: { key: string; dir: "asc" | "desc" } | undefined;
  if (o.defaultSort !== undefined) {
    const raw = o.defaultSort;
    if (!isObj(raw)) c.err("defaultSort", "{ \"key\", \"dir\" } で書きます");
    else {
      const key = c.text(raw, "key", "defaultSort");
      const dir = c.oneOf(raw, "dir", "defaultSort", ["asc", "desc"] as const) ?? "asc";
      const col = key ? known.find((x) => x.key === key) : undefined;
      if (key && !keys.has(key)) c.warn("defaultSort.key", `columns に「${key}」が無いので、並べ替えずに出します`);
      else if (col?.type === "sparkline") c.warn("defaultSort.key", "sparkline の列では並べ替えられません");
      else if (key && col) defaultSort = { key, dir };
    }
  }
  return { columns, rows, defaultSort };
}

const CHECKS: Record<string, (o: Obj, c: Checker) => Obj | undefined> = {
  "stat-card": statCard,
  "bar-chart": barChart,
  "donut-chart": donutChart,
  "funnel-chart": funnelChart,
  "interactive-area-chart": areaChart,
  "activity-heatmap": heatmap,
  "traffic-card": trafficCard,
  earnings,
  "candlestick-chart": candlestick,
  "data-table": dataTable,
};

/**
 * Checks a gasho-ui block: its text, or the JSON read from it. `features`: the Beta features of the parts that are On
 * (none when left out): data-table is not a part while reply-data-table is Off.
 */
export function checkVisual(input: string | unknown, features: VisualFeatures = {}): CheckResult {
  const c = new Checker();
  const components = componentsFor(features);
  let value: unknown = input;
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).length > MAX_JSON_BYTES) {
      c.err("", `JSON が ${MAX_JSON_BYTES / 1024} KB を超えています。点を減らすか、まとめます`);
      return { ok: false, errors: c.errors, warnings: c.warnings };
    }
    try {
      value = JSON.parse(input);
    } catch (e) {
      const hint = /,\s*[}\]]/.test(input) ? "（最後の要素の後ろの「,」を消します）" : /\/\/|\/\*/.test(input) ? "（JSON にコメントは書けません）" : "";
      const why = (e instanceof Error ? e.message : String(e)).split(/, "|\n/)[0];
      c.err("", hint ? `JSON として読めません${hint}` : `JSON として読めません：${why}`);
      return { ok: false, errors: c.errors, warnings: c.warnings };
    }
  }
  if (!isObj(value)) {
    c.err("", "JSON のオブジェクト（{ … }）で書きます");
    return { ok: false, errors: c.errors, warnings: c.warnings };
  }
  const component = typeof value.component === "string" ? value.component : undefined;
  if (!component) {
    c.err("component", `部品の名前が要ります（${components.join("・")}）`);
    return { ok: false, errors: c.errors, warnings: c.warnings };
  }
  if (NOT_IN_REPLIES[component]) {
    c.err("component", `${component}：${NOT_IN_REPLIES[component]}`);
    return { ok: false, errors: c.errors, warnings: c.warnings, component };
  }
  if (!(components as string[]).includes(component)) {
    c.err("component", `「${component}」という部品はありません（${components.join("・")}）`);
    return { ok: false, errors: c.errors, warnings: c.warnings, component };
  }
  if (value.v !== undefined && value.v !== 1) c.err("v", "形の版は 1 です");
  const title = c.text(value, "title", "", false);
  const caption = c.text(value, "caption", "", false);
  const source = c.text(value, "source", "", false);
  const format = c.format(value, "");
  if (!title && component !== "candlestick-chart" && component !== "stat-card") c.warn("title", "題（title）を付けると、何の図かが文を読まなくてもわかります");
  if (!source) c.warn("source", "数の出どころ（source）を書くと、読む人が確かめられます");
  const body = CHECKS[component](value, c);
  // A data-table counts its cells (columns × rows) in place of points.
  if (c.points > MAX_POINTS) c.err("", `点が ${c.points} 個あります。${MAX_POINTS} 個までにします`);
  const known = new Set(["v", "component", "title", "caption", "source", "format", ...Object.keys(body ?? {})]);
  // Without the part's own fields (its shape could not be read), which fields are unused is not known.
  if (body) for (const k of Object.keys(value)) if (!known.has(k)) c.warn(k, "この部品では使わない項目です（無視します）");
  if (c.errors.length > 0 || !body) return { ok: false, errors: c.errors, warnings: c.warnings, component };
  const spec = prune({ v: 1, component, title, caption, source, format, ...body }) as unknown as VisualSpec;
  return { ok: true, errors: [], warnings: c.warnings, component, spec, block: toBlock(spec) };
}

/** Without the fields that are undefined. */
function prune(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(prune);
  if (isObj(x)) {
    const out: Obj = {};
    for (const [k, v] of Object.entries(x)) if (v !== undefined) out[k] = prune(v);
    return out;
  }
  return x;
}

/** JSON with what holds no object nor array on one line: short, and easy to read. */
export function stringify(value: unknown, indent = ""): string {
  const leaf = (v: unknown) => !isObj(v) && !Array.isArray(v);
  if (Array.isArray(value)) {
    if (value.every(leaf)) return `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
    const inner = indent + "  ";
    return `[\n${value.map((v) => inner + stringify(v, inner)).join(",\n")}\n${indent}]`;
  }
  if (isObj(value)) {
    const entries = Object.entries(value);
    if (entries.every(([, v]) => leaf(v))) return `{ ${entries.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")} }`;
    const inner = indent + "  ";
    return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${stringify(v, inner)}`).join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

export function toBlock(spec: unknown): string {
  return "```" + VISUAL_LANG + "\n" + stringify(spec) + "\n```";
}
