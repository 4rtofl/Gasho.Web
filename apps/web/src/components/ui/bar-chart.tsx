// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Bar Chart (easyui.site/components/bar-chart): grouped or stacked bars with a tooltip, a legend that hides a
// series, and a table for screen readers. Taken with its helpers from chart-primitives (lib/chart-primitives.tsx), and
// changed for Gasho: the texts are Japanese, and the item names lean (45°, or upright when even that is too tight)
// when they do not fit side by side, so that every name is read at any width (4rtofl/Gasho.Web#231). The colours come
// from the figure (components/reply-visuals).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  CHART_COLORS,
  Dot,
  EASE_OUT,
  SPRING,
  Tooltip,
  clamp,
  cx,
  defaultFormat,
  defaultTick,
  focus,
  muted,
  niceStep,
  useDismissOutside,
  useElementWidth,
} from "@/lib/chart-primitives";

export interface BarSeries {
  key: string;
  label: string;
  color?: string;
}
export type BarDatum = { label: string } & Record<string, string | number>;

export interface BarChartProps {
  data: BarDatum[];
  series: BarSeries[];
  /** grouped: bars side by side · stacked: bars on top of each other (changing it morphs) */
  variant?: "grouped" | "stacked";
  height?: number;
  formatValue?: (n: number) => string;
  formatTick?: (n: number) => string;
  showLegend?: boolean;
  /** Entrance animation (also disabled by prefers-reduced-motion) */
  animated?: boolean;
  ariaLabel?: string;
  className?: string;
}

// Rounded-top bar. Always the same command structure, so any two bars can morph into each other
function barPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x} ${y + h}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${y + h}Z`;
}

/** About how wide a label of 11px text is: half-width characters are about 6.4px, full-width ones (日本語) 11px. */
export function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += (ch.codePointAt(0) ?? 0) < 0x2e80 ? 6.4 : 11;
  return w;
}

export interface XLabelLayout {
  /** 0 (side by side), -45 or -90 degrees. */
  angle: 0 | -45 | -90;
  /** A label on every this many items: 1 unless the items are narrower than a line of text, even upright. */
  every: number;
  /** The room below the bars. */
  bottom: number;
  /** The labels as written: a label longer than the room is cut, with "…" (the tooltip and the table have it all). */
  texts: string[];
}

const LINE = 14; // the room one line of 11px text takes across
const SIDE_GAP = 10; // between two labels side by side
const UNDER = 26; // the room for one line of labels

/**
 * How the item names under the bars are written, for items `step` px apart and at most `maxBottom` px below the bars:
 * side by side when they fit, else leaning at 45°, else upright; a label is left out only when the items are narrower
 * than a line of text.
 */
export function layoutXLabels(labels: readonly string[], step: number, maxBottom: number): XLabelLayout {
  const widths = labels.map(labelWidth);
  if (Math.max(0, ...widths) + SIDE_GAP <= step) return { angle: 0, every: 1, bottom: UNDER, texts: [...labels] };
  const angle = step * Math.SQRT1_2 >= LINE ? -45 : -90;
  const sin = angle === -45 ? Math.SQRT1_2 : 1;
  const cos = angle === -45 ? Math.SQRT1_2 : 0;
  const every = angle === -45 ? 1 : Math.max(1, Math.ceil(LINE / step));
  // The room the text may take along its line, so that the bottom stays within maxBottom.
  const room = Math.max(24, (maxBottom - 12 - 11 * cos) / sin);
  const texts = labels.map((l, i) => (widths[i] <= room ? l : cut(l, room)));
  const longest = Math.max(0, ...texts.map(labelWidth));
  return { angle, every, bottom: Math.ceil(12 + longest * sin + 11 * cos), texts };
}

function cut(label: string, room: number): string {
  let out = "";
  let w = labelWidth("…");
  for (const ch of label) {
    w += labelWidth(ch);
    if (w > room) break;
    out += ch;
  }
  return `${out}…`;
}

function LegendChip({
  color,
  label,
  on,
  onClick,
}: {
  color: string;
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12px] transition-[opacity,background-color] duration-150 [-webkit-tap-highlight-color:transparent] ${
        on ? "text-neutral-700 dark:text-neutral-300" : "text-neutral-400 line-through opacity-60"
      } [@media(hover:hover)]:hover:bg-black/[0.04] dark:[@media(hover:hover)]:hover:bg-white/[0.05] ${focus}`}
    >
      <Dot color={on ? color : "currentColor"} />
      {label}
    </button>
  );
}

export function BarChart({
  data,
  series,
  variant = "grouped",
  height = 260,
  formatValue = defaultFormat,
  formatTick = defaultTick,
  showLegend = true,
  animated = true,
  ariaLabel,
  className = "",
}: BarChartProps) {
  const reduce = useReducedMotion();
  const anim = animated && !reduce;
  const [rootRef, width] = useElementWidth<HTMLDivElement>(640);
  const [hidden, setHidden] = useState<string[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [entered, setEntered] = useState(!anim);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anim) return;
    const t = setTimeout(() => setEntered(true), 1200);
    return () => clearTimeout(t);
  }, [anim]);
  useDismissOutside(wrapRef, active !== null, useCallback(() => setActive(null), []));

  const colors = series.map((s, i) => s.color ?? CHART_COLORS[i % CHART_COLORS.length]);
  const visible = series.map((s, i) => ({ ...s, color: colors[i], i })).filter((s) => !hidden.includes(s.key));
  const stacked = variant === "stacked";
  const n = data.length;
  const val = (d: BarDatum, k: string) => {
    const v = d[k];
    return typeof v === "number" && isFinite(v) ? Math.max(0, v) : 0;
  };
  const maxV = Math.max(
    1e-9,
    ...data.map((d) =>
      stacked ? visible.reduce((s, x) => s + val(d, x.key), 0) : Math.max(0, ...visible.map((x) => val(d, x.key))),
    ),
  );
  const step = niceStep(maxV / 4);
  const yMax = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const tickText = ticks.map(formatTick);

  const M = { top: 8, right: 6, bottom: UNDER, left: Math.ceil(Math.max(...tickText.map((s) => s.length)) * 6.4) + 10 };
  const xl = layoutXLabels(
    data.map((d) => d.label),
    Math.max(10, width - M.left - M.right) / Math.max(1, n),
    Math.round(height * 0.35),
  );
  M.bottom = xl.bottom;
  if (xl.angle === -45) {
    // A leaning label reaches left of its bar: the first ones must not leave the chart.
    const reach = Math.max(0, ...xl.texts.map((t, i) => labelWidth(t) * Math.SQRT1_2 - ((width - M.left - M.right) / n) * (i + 0.5)));
    M.left = Math.max(M.left, Math.ceil(reach) + 2);
  }
  const iw = Math.max(10, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const base = M.top + ih;
  const y = (v: number) => base - (v / yMax) * ih;
  const stepX = iw / Math.max(1, n);
  const k = Math.max(1, visible.length);
  const gapIn = 3;
  const barW = stacked ? clamp(stepX * 0.62, 4, 46) : clamp((stepX * 0.74 - gapIn * (k - 1)) / k, 3, 34);
  const groupW = stacked ? barW : barW * k + gapIn * (k - 1);

  // Geometry of every bar (hidden series collapse onto their group's centre)
  const groupTop = (i: number) => {
    const d = data[i];
    return y(stacked ? visible.reduce((s, x) => s + val(d, x.key), 0) : Math.max(0, ...visible.map((x) => val(d, x.key))));
  };
  const bars = data.map((d, i) => {
    const centre = M.left + stepX * i + stepX / 2;
    let cum = 0;
    const topSeries = [...visible].reverse().find((x) => val(d, x.key) > 0);
    return series.map((s, si) => {
      const vi = visible.findIndex((x) => x.key === s.key);
      const v = val(d, s.key);
      if (vi < 0) return { s, si, d: barPath(centre, base, 0, 0, 0), opacity: 0 };
      if (stacked) {
        const y1 = y(cum + v);
        const y0 = y(cum);
        const h = Math.max(0, y0 - y1 - (cum > 0 && v > 0 ? 1.5 : 0));
        cum += v;
        return { s, si, d: barPath(centre - barW / 2, y1, barW, h, topSeries?.key === s.key ? Math.min(6, barW / 2) : 0), opacity: 1 };
      }
      const bx = centre - groupW / 2 + vi * (barW + gapIn);
      const h = (v / yMax) * ih;
      return { s, si, d: barPath(bx, base - h, barW, h, Math.min(6, barW / 2)), opacity: 1 };
    });
  });

  const move = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(clamp(Math.floor((e.clientX - box.left) / stepX), 0, n - 1));
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowRight") setActive((a) => clamp((a ?? -1) + 1, 0, n - 1));
    else if (e.key === "ArrowLeft") setActive((a) => clamp((a ?? n) - 1, 0, n - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(n - 1);
    else if (e.key === "Escape") setActive(null);
    else return;
    e.preventDefault();
  };
  const toggle = (key: string) =>
    setHidden((h) => (h.includes(key) ? h.filter((x) => x !== key) : visible.length > 1 ? [...h, key] : h));

  if (!n) return <p className={`py-10 text-center text-[13px] ${muted}`}>データがありません</p>;

  const tr = (i: number, si: number) =>
    reduce ? { duration: 0 } : entered ? SPRING : { duration: 0.8, ease: EASE_OUT, delay: i * 0.04 + si * 0.025 };

  return (
    <div ref={rootRef} className={cx("w-full", className)}>
      <div ref={wrapRef} className="relative" style={{ height }}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel ?? `${series.map((s) => s.label).join("・")}の棒グラフ（${n} 項目）`}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          className="block touch-pan-y overflow-visible rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/60 dark:focus-visible:ring-white/30"
        >
          {/* grid + y labels */}
          {ticks.map((_, t) => {
            const gy = base - (t / 4) * ih;
            return (
              <g key={t}>
                <line x1={M.left} x2={width - M.right} y1={gy} y2={gy} className={t === 0 ? "stroke-black/15 dark:stroke-white/15" : "stroke-black/[0.06] dark:stroke-white/[0.07]"} />
                <motion.text
                  key={tickText[t]}
                  x={M.left - 8}
                  y={gy}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-neutral-500 text-[11px] tabular-nums"
                  initial={anim ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.25 }}
                >
                  {tickText[t]}
                </motion.text>
              </g>
            );
          })}

          {/* hover band */}
          <motion.rect
            y={M.top}
            height={ih}
            width={stepX}
            rx={8}
            className="fill-black/[0.04] dark:fill-white/[0.05]"
            initial={false}
            animate={{ x: M.left + stepX * (active ?? 0), opacity: active === null ? 0 : 1 }}
            transition={reduce ? { duration: 0 } : { x: { type: "spring", duration: 0.3, bounce: 0.1 }, opacity: { duration: 0.15 } }}
          />

          {/* bars */}
          {bars.map((group, i) => (
            <g key={i} style={{ opacity: active === null || active === i ? 1 : 0.38, transition: "opacity .2s" }}>
              {group.map(({ s, si, d, opacity }) => (
                <motion.path
                  key={s.key}
                  fill={colors[si]}
                  initial={anim ? { d: barPath(M.left + stepX * i + stepX / 2 - barW / 2, base, barW, 0, 0), opacity: 0 } : false}
                  animate={{ d, opacity }}
                  transition={tr(i, si)}
                />
              ))}
            </g>
          ))}

          {/* x labels */}
          {data.map((d, i) => {
            if (i % xl.every !== 0) return null;
            const lx = M.left + stepX * i + stepX / 2;
            const ly = base + 12;
            return (
              <text
                key={i}
                x={xl.angle === 0 ? lx : lx + 3}
                y={xl.angle === 0 ? height - 8 : ly}
                textAnchor={xl.angle === 0 ? "middle" : "end"}
                dominantBaseline={xl.angle === -90 ? "middle" : undefined}
                transform={xl.angle === 0 ? undefined : `rotate(${xl.angle} ${xl.angle === -90 ? lx : lx + 3} ${ly})`}
                className={cx("text-[11px]", active === i ? "fill-neutral-900 dark:fill-neutral-100" : "fill-neutral-500")}
              >
                {xl.texts[i]}
              </text>
            );
          })}

          {/* pointer surface */}
          <rect
            x={M.left}
            y={M.top}
            width={iw}
            height={ih}
            fill="transparent"
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          />
        </svg>

        <Tooltip pos={active === null ? null : { x: M.left + stepX * (active + 0.5), y: groupTop(active) }} boundsWidth={width}>
          {active !== null && (
            <>
              <p className="mb-1.5 font-medium text-neutral-900 dark:text-neutral-100">{data[active].label}</p>
              <ul className="space-y-1">
                {visible.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-neutral-500">
                      <Dot color={s.color} />
                      {s.label}
                    </span>
                    <span className="tabular-nums text-neutral-900 dark:text-neutral-100">{formatValue(val(data[active], s.key))}</span>
                  </li>
                ))}
              </ul>
              {stacked && visible.length > 1 && (
                <p className="mt-1.5 flex justify-between gap-4 border-t border-black/[0.06] pt-1.5 dark:border-white/[0.08]">
                  <span className="text-neutral-500">合計</span>
                  <span className="tabular-nums text-neutral-900 dark:text-neutral-100">
                    {formatValue(visible.reduce((s, x) => s + val(data[active], x.key), 0))}
                  </span>
                </p>
              )}
            </>
          )}
        </Tooltip>
      </div>

      {showLegend && series.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-x-1 gap-y-0.5" role="group" aria-label="系列">
          {series.map((s, i) => (
            <LegendChip key={s.key} color={colors[i]} label={s.label} on={!hidden.includes(s.key)} onClick={() => toggle(s.key)} />
          ))}
        </div>
      )}

      <div className="sr-only">
        <table>
          <caption>{ariaLabel ?? "グラフのデータ"}</caption>
          <thead>
            <tr>
              <th scope="col">項目</th>
              {series.map((s) => (
                <th key={s.key} scope="col">{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={i}>
                <th scope="row">{d.label}</th>
                {series.map((s) => (
                  <td key={s.key}>{formatValue(val(d, s.key))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
