// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The details of the reply's figures that a function can tell (4rtofl/Gasho.Web#231): every item name of a bar chart
// is written, a heatmap counts all the days it is given whatever its width, and an area chart's ticks never repeat.
// happy-dom does not lay boxes out: where the texts land is checked in the browser.
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { VisualEnv } from "@/components/reply-visuals/env";
import { FenceView } from "@/components/reply-visuals/fence-view";
import { layoutXLabels } from "@/components/ui/bar-chart";
import { axisTicks } from "@/components/ui/interactive-area-chart";

type Fixture = { name: string; json: string; ok: boolean; component: string | null };
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/reply-visuals.json"), "utf8"));
const sample = (component: string) => fixtures.find((f) => f.ok && f.component === component && f.name.startsWith("scenario:"))!.json;

afterEach(() => vi.restoreAllMocks());

/** Makes the figures measure `width` px. */
function measure(width: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
}

const draw = (code: string) =>
  render(
    <VisualEnv.Provider value={{ enabled: true, animate: false, streaming: false, dataTable: true }}>
      <FenceView language="gasho-ui" code={code} />
    </VisualEnv.Provider>,
  );

const NAMES = ["Daemon", "Web", "Hub", "Plugins", "Mobile", "GPUI"];

test("item names side by side when they fit, leaning when they do not, upright when even that is too tight", () => {
  expect(layoutXLabels(NAMES, 200, 77)).toMatchObject({ angle: 0, every: 1, texts: NAMES });
  const lean = layoutXLabels(NAMES, 52, 77);
  expect(lean).toMatchObject({ angle: -45, every: 1, texts: NAMES });
  expect(lean.bottom).toBeLessThanOrEqual(77);
  expect(layoutXLabels(NAMES, 16, 77)).toMatchObject({ angle: -90, every: 1, texts: NAMES });
  // Narrower than a line of text, even upright: one name in two.
  expect(layoutXLabels(NAMES, 8, 77)).toMatchObject({ angle: -90, every: 2 });
});

test("a name longer than the room under the bars is cut with …", () => {
  const long = "とても長い項目の名前でグラフの下に入らない";
  const { texts, bottom } = layoutXLabels([long, "短い"], 40, 77);
  expect(texts[0].endsWith("…")).toBe(true);
  expect(long.startsWith(texts[0].slice(0, -1))).toBe(true);
  expect(texts[1]).toBe("短い");
  expect(bottom).toBeLessThanOrEqual(77);
});

for (const width of [340, 1600]) {
  test(`the sample bar chart writes all 6 item names at ${width}px`, async () => {
    measure(width);
    const { container } = draw(sample("bar-chart"));
    await screen.findByRole("img");
    const svgTexts = [...container.querySelectorAll("svg text")].map((t) => t.textContent);
    for (const name of NAMES) expect(svgTexts).toContain(name);
    const leaning = [...container.querySelectorAll("svg text")].filter((t) => NAMES.includes(t.textContent ?? "") && t.getAttribute("transform"));
    expect(leaning).toHaveLength(width < 1000 ? 6 : 0);
  });

  test(`the sample heatmap counts all 182 days at ${width}px: 573 in 6 months`, () => {
    measure(width);
    const { container } = draw(sample("activity-heatmap"));
    expect(screen.getByText("過去 6 か月で 573 コミット")).toBeTruthy();
    const days = [...container.querySelectorAll("rect[data-level]")];
    // 27 weeks, ending on the Friday of 2026-12-11.
    expect(days).toHaveLength(26 * 7 + 6);
    expect(Boolean(container.querySelector("[data-heatmap-scroll]"))).toBe(width < 1000);
  });
}

const areaRanges = (JSON.parse(sample("interactive-area-chart")) as { ranges: Record<string, { date: string }[]> }).ranges;
const datesOf = (key: string) => areaRanges[key].map((p) => Date.parse(`${p.date}T00:00:00Z`));

test("by month, the 90-day axis writes each month once, at its first day", () => {
  const dates = datesOf("90D");
  const ticks = axisTicks(dates, 1500);
  expect(ticks.map((t) => t.text)).toEqual(["9月", "10月", "11月", "12月"]);
  for (const t of ticks.slice(1)) expect(new Date(dates[t.idx]).getUTCDate()).toBe(1);
  expect(axisTicks(dates, 450).map((t) => t.text)).toEqual(["9月", "10月", "11月", "12月"]);
});

test("a year by month is thinned to fit, and the first point's month is left out when the next is near", () => {
  const end = Date.UTC(2026, 11, 11);
  const dates = Array.from({ length: 365 }, (_, i) => end - (364 - i) * 86_400_000);
  expect(axisTicks(dates, 1500).map((t) => t.text)).toEqual(["12月", "1月", "4月", "7月", "10月"]);
  // At 400px the first of January is too near the first point.
  expect(axisTicks(dates, 400).map((t) => t.text)[0]).toBe("1月");
});

test("no range writes two ticks with the same text, at any width", () => {
  const end = Date.UTC(2026, 11, 11);
  const days = (n: number) => Array.from({ length: n }, (_, i) => end - (n - 1 - i) * 86_400_000);
  for (const dates of [datesOf("7D"), datesOf("30D"), datesOf("90D"), days(8), days(10), days(61), days(365)]) {
    for (const width of [300, 450, 1500]) {
      const texts = axisTicks(dates, width).map((t) => t.text);
      expect(texts.length).toBeGreaterThan(1);
      expect(new Set(texts).size).toBe(texts.length);
    }
  }
});
