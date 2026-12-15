// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A gasho-ui block of an agent's reply as a figure (4rtofl/Gasho.Epic#647): its title
// and caption, the part it names (EasyUI's, loaded when a figure first uses it), where its numbers come from, and
// 「表で見る」 and 「JSON をコピー」 under it. A block still being written shows as one being made; one that cannot be read
// says why, with a table of what of it can be read, and the rest of the reply is drawn as ever. A part that throws while
// drawing leaves its table in its place.
import { lazy, Suspense, useMemo, useState } from "react";
import { Check, Copy, LoaderCircle, Table2, TriangleAlert } from "lucide-react";
import { ErrorBoundary } from "@/components/error-boundary";
import { CodeBlock } from "@/components/ui/ai-response";
import { ActivityHeatmap } from "@/components/ui/activity-heatmap";
import { StatCard, TILE, TILE_SHADOW } from "@/components/ui/stat-card";
import { checkVisual, stringify, type Issue } from "@/lib/reply-visuals/check.ts";
import { currencyDigits, formatters } from "@/lib/reply-visuals/format.ts";
import { COMPONENT_NAMES, componentsFor, type VisualComponent, type VisualSpec } from "@/lib/reply-visuals/spec.ts";
import { looseTable, toTable, type Table } from "@/lib/reply-visuals/table.ts";
import { cn, copyToClipboard } from "@/lib/utils";
import { useSeries } from "./env";

// The parts are loaded when a figure first uses one: the candlesticks' lightweight-charts is large. Stat Card and
// Activity Heatmap are the home screen's, loaded already.
const BarChart = lazy(() => import("@/components/ui/bar-chart").then((m) => ({ default: m.BarChart })));
const DonutChart = lazy(() => import("@/components/ui/donut-chart").then((m) => ({ default: m.DonutChart })));
const FunnelChart = lazy(() => import("@/components/ui/funnel-chart").then((m) => ({ default: m.FunnelChart })));
const AreaChart = lazy(() => import("@/components/ui/interactive-area-chart").then((m) => ({ default: m.InteractiveAreaChart })));
const TrafficCard = lazy(() => import("@/components/ui/traffic-card").then((m) => ({ default: m.TrafficCard })));
const Earnings = lazy(() => import("@/components/ui/earnings").then((m) => ({ default: m.Earnings })));
const Candlestick = lazy(() => import("@/components/ui/candlestick-chart").then((m) => ({ default: m.CandlestickChart })));
const DataTableFigure = lazy(() => import("./data-table-figure").then((m) => ({ default: m.DataTableFigure })));

/**
 * `surface`: the part has no surface of its own, and goes on one as the home screen's tiles. `selfTitled`: the part
 * shows the title itself. `noTable`: the part is a table already, and has no 「表で見る」.
 */
const LAYOUT: Record<VisualComponent, { surface: boolean; selfTitled: boolean; noTable?: boolean }> = {
  "stat-card": { surface: false, selfTitled: false },
  "bar-chart": { surface: true, selfTitled: false },
  "donut-chart": { surface: true, selfTitled: false },
  "funnel-chart": { surface: true, selfTitled: false },
  "interactive-area-chart": { surface: true, selfTitled: true },
  "activity-heatmap": { surface: true, selfTitled: false },
  "traffic-card": { surface: false, selfTitled: true },
  earnings: { surface: false, selfTitled: true },
  "candlestick-chart": { surface: false, selfTitled: false },
  "data-table": { surface: false, selfTitled: false, noTable: true },
};

const ACTION =
  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * A gasho-ui block. `pending`: the reply is still being written and the block may not be whole: until it can be read,
 * it shows as one being made. `animate`: the figure comes in with motion. `dataTable`: data-table is a part (the Beta
 * feature reply-data-table); else its block cannot be read.
 */
export function ReplyVisual({ code, pending, animate, dataTable = false }: { code: string; pending: boolean; animate: boolean; dataTable?: boolean }) {
  const result = useMemo(() => checkVisual(code, { dataTable }), [code, dataTable]);
  if (!result.ok || !result.spec) {
    if (pending) return <VisualSkeleton code={code} dataTable={dataTable} />;
    return <VisualError code={code} errors={result.errors} component={result.component} />;
  }
  return <VisualFrame spec={result.spec} animate={animate} />;
}

/* ---------------------------------------------------------------- The figure */

function VisualFrame({ spec, animate }: { spec: VisualSpec; animate: boolean }) {
  const [showTable, setShowTable] = useState(false);
  const [copied, setCopied] = useState(false);
  const layout = LAYOUT[spec.component];
  const table = useMemo(() => toTable(spec), [spec]);
  const header = !layout.selfTitled && (spec.title || spec.caption) && (
    <div className={cn("min-w-0", layout.surface ? "mb-4" : "mb-2 px-1")}>
      {spec.title && <p className="text-[13.5px] font-medium leading-snug text-foreground">{spec.title}</p>}
      {spec.caption && <p className="mt-0.5 text-xs text-muted-foreground">{spec.caption}</p>}
    </div>
  );
  const body = (
    // A part that throws while drawing leaves its table in its place.
    <ErrorBoundary fallback={() => <TableView table={table} />}>
      <Suspense fallback={<div className="h-[180px] animate-pulse rounded-lg bg-surface-hover" />}>
        <Body spec={spec} animate={animate} />
      </Suspense>
    </ErrorBoundary>
  );
  const copy = async () => {
    if (await copyToClipboard(stringify(spec))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <figure data-reply-visual={spec.component} className="relative my-4 min-w-0" aria-label={spec.title ?? COMPONENT_NAMES[spec.component]}>
      {layout.surface ? (
        <div className={cn(TILE, "p-4 sm:p-5")} style={{ boxShadow: TILE_SHADOW }}>
          {header}
          {body}
        </div>
      ) : (
        <>
          {header}
          {body}
        </>
      )}
      <figcaption className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11.5px] text-muted-foreground">
        {layout.selfTitled && spec.caption && <span>{spec.caption}</span>}
        {spec.source && (
          <span className="min-w-0 break-all">
            出どころ：<span className="font-mono text-[11px]">{spec.source}</span>
          </span>
        )}
        <span className="ml-auto flex items-center">
          {!layout.noTable && (
            <button type="button" className={ACTION} aria-expanded={showTable} onClick={() => setShowTable((v) => !v)}>
              <Table2 className="h-3.5 w-3.5" aria-hidden />
              {showTable ? "表を閉じる" : "表で見る"}
            </button>
          )}
          <button type="button" className={ACTION} onClick={copy} aria-label={copied ? "JSON をコピーしました" : "図の JSON をコピー"}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {copied ? "コピーしました" : "JSON をコピー"}
          </button>
        </span>
      </figcaption>
      {showTable && <TableView table={table} className="mt-2" />}
    </figure>
  );
}

/** Candlestick ranges, by bars of trading days: those shorter than the data, and all of it. */
const CANDLE_FRAMES = [
  { label: "1M", bars: 22 },
  { label: "3M", bars: 66 },
  { label: "6M", bars: 132 },
];

function Body({ spec, animate }: { spec: VisualSpec; animate: boolean }) {
  const series = useSeries();
  const f = formatters(spec.format);
  switch (spec.component) {
    case "stat-card":
      return (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))]">
          {spec.stats.map((s, i) => (
            <StatCard
              key={`${s.label}-${i}`}
              label={s.label}
              value={s.value}
              trend={s.trend}
              trendLabels={s.trendLabels}
              previous={s.previous}
              delta={s.delta}
              deltaLabel={s.previous !== undefined || s.delta !== undefined ? "前の期間と比べて" : undefined}
              goodWhen={s.goodWhen}
              period={s.period}
              format={formatters(s.format ?? spec.format).full}
              color={series[0]}
              animated={animate}
            />
          ))}
        </div>
      );
    case "bar-chart":
      return (
        <BarChart
          data={spec.data}
          series={spec.series.map((s, i) => ({ ...s, color: series[i] }))}
          variant={spec.variant}
          height={220}
          formatValue={f.full}
          formatTick={f.tick}
          showLegend={spec.series.length > 1}
          animated={animate}
          ariaLabel={spec.title}
        />
      );
    case "donut-chart":
      return (
        <DonutChart
          data={spec.data.map((d, i) => ({ ...d, color: series[i] }))}
          variant={spec.variant}
          centerLabel={spec.centerLabel}
          formatValue={f.full}
          size={200}
          animated={animate}
          ariaLabel={spec.title}
        />
      );
    case "funnel-chart":
      // One series, so one colour (EasyUI's is a gradient of two).
      return <FunnelChart stages={spec.stages.map((s) => ({ ...s, color: series[0] }))} formatValue={f.full} animated={animate} ariaLabel={spec.title} />;
    case "interactive-area-chart": {
      const data = Object.fromEntries(Object.entries(spec.ranges).map(([k, pts]) => [k, pts.map((p) => ({ date: Date.parse(`${p.date}T00:00:00Z`), value: p.value }))]));
      return (
        <AreaChart
          data={data}
          defaultRange={spec.defaultRange}
          goodWhen={spec.goodWhen}
          title={spec.title}
          height={220}
          format={f.full}
          formatTick={f.tick}
          animated={animate}
        />
      );
    }
    case "activity-heatmap": {
      const first = Date.parse(`${spec.days[0].date}T00:00:00Z`);
      const last = spec.days[spec.days.length - 1].date;
      const weeks = Math.min(53, Math.max(4, Math.ceil((Date.parse(`${last}T00:00:00Z`) - first) / (7 * 86_400_000)) + 1));
      return <ActivityHeatmap data={spec.days} endDate={last} weeks={weeks} unit={spec.unit ?? "件"} format={f.full} animated={animate} />;
    }
    case "traffic-card":
      return (
        <TrafficCard
          ranges={spec.ranges}
          channels={spec.channels.map((c, i) => ({ ...c, color: series[i] }))}
          title={spec.title}
          unit={spec.unit}
          format={f.full}
          height={200}
          animated={animate}
        />
      );
    case "earnings":
      return (
        <Earnings
          periods={spec.periods.map((p) => ({ ...p, sources: p.sources.map((s, i) => ({ ...s, color: series[i] })) }))}
          title={spec.title}
          currency={spec.currency ?? "JPY"}
          locale="ja-JP"
          goodWhen={spec.goodWhen}
          accent={series[0]}
          animated={animate}
        />
      );
    case "candlestick-chart": {
      const n = spec.bars.length;
      const frames = CANDLE_FRAMES.filter((t) => t.bars < n);
      const timeframes = frames.length ? [...frames, { label: "全期間", bars: Number.POSITIVE_INFINITY }] : [];
      const currency = spec.currency ?? "USD";
      return (
        <Candlestick
          data={spec.bars}
          symbol={spec.symbol}
          name={spec.name}
          exchange={spec.exchange}
          currency={currency}
          pricePrecision={currencyDigits(currency)}
          locale="ja-JP"
          height={280}
          theme="auto"
          timeframes={timeframes}
          defaultTimeframe={timeframes.length ? "全期間" : undefined}
          ariaLabel={spec.title}
        />
      );
    }
    case "data-table":
      return <DataTableFigure spec={spec} animate={animate} />;
  }
}

/* ---------------------------------------------------------------- The table */

export function TableView({ table, className }: { table: Table; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-border", className)}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="bg-surface">
              {table.head.map((h, i) => (
                <th
                  key={i}
                  scope="col"
                  className={cn("whitespace-nowrap border-b border-border px-3 py-1.5 font-medium text-muted-foreground", table.numeric[i] ? "text-right" : "text-left")}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} className="border-b border-border/60 last:border-0">
                {r.map((c, j) => (
                  <td key={j} className={cn("px-3 py-1.5", table.numeric[j] ? "whitespace-nowrap text-right tabular-nums" : "text-left")}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.note && <p className="border-t border-border px-3 py-1.5 text-[11.5px] text-muted-foreground">{table.note}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Being made, and unreadable */

function VisualSkeleton({ code, dataTable }: { code: string; dataTable: boolean }) {
  const id = /"component"\s*:\s*"([a-z-]+)"/.exec(code)?.[1];
  const name = id && (componentsFor({ dataTable }) as string[]).includes(id) ? COMPONENT_NAMES[id as VisualComponent] : undefined;
  return (
    <div className={cn(TILE, "my-4 p-4")} role="status" aria-busy="true" aria-label="図を用意しています">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
        図を用意しています…{name ? `（${name}）` : ""}
      </p>
      <div className="mt-3 h-[150px] animate-pulse rounded-lg bg-surface-hover motion-reduce:animate-none" />
    </div>
  );
}

/** The errors shown at most; the rest are counted. */
const ERRORS_SHOWN = 3;

function VisualError({ code, errors, component }: { code: string; errors: Issue[]; component?: string }) {
  const loose = useMemo(() => {
    try {
      return looseTable(JSON.parse(code));
    } catch {
      return null;
    }
  }, [code]);
  return (
    <div data-reply-visual-error="" className="relative my-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3.5 text-[12.5px]" role="note">
      <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
        図を描けませんでした{component ? `（${component}）` : ""}
      </p>
      <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
        {errors.slice(0, ERRORS_SHOWN).map((e, i) => (
          <li key={i}>
            {e.path && <code className="mr-1 rounded bg-surface-raised px-1 py-0.5 font-mono text-[11px] text-foreground/80">{e.path}</code>}
            {e.message}
          </li>
        ))}
        {errors.length > ERRORS_SHOWN && <li>ほかに {errors.length - ERRORS_SHOWN} 件</li>}
      </ul>
      {loose && <TableView table={loose} className="mt-2.5 bg-background" />}
      <details className="mt-2 text-muted-foreground">
        <summary className="cursor-pointer select-none text-[11.5px] hover:text-foreground">元のブロックを見る</summary>
        <CodeBlock language="gasho-ui" code={code} className="mb-0 mt-2" />
      </details>
    </div>
  );
}
