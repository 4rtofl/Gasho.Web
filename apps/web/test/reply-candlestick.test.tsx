// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The heading of a candlestick chart in a reply (4rtofl/Gasho.Epic#1073): the symbol, and the name and the exchange only
// where the block has them, not those of EasyUI's sample.
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { VisualEnv } from "@/components/reply-visuals/env";
import { FenceView } from "@/components/reply-visuals/fence-view";

// happy-dom has no canvas to draw a chart on: the candlestick chart says so in its card.
vi.mock("lightweight-charts", async (actual) => ({
  ...(await actual<typeof import("lightweight-charts")>()),
  createChart: () => {
    throw new Error("canvas が無い");
  },
}));

const BLOCK = {
  component: "candlestick-chart",
  source: "見本",
  symbol: "SMPL",
  currency: "JPY",
  bars: [
    { time: "2026-12-16", open: 2800, high: 2850, low: 2790, close: 2840 },
    { time: "2026-12-17", open: 2840, high: 2860, low: 2810, close: 2820 },
  ],
};

test.each([
  ["the symbol alone", {}, ["SMPL"]],
  ["with a name", { name: "見本の銘柄" }, ["SMPL", "見本の銘柄"]],
  ["with an exchange", { exchange: "見本市場" }, ["SMPL", "見本市場"]],
  ["with both", { name: "見本の銘柄", exchange: "見本市場" }, ["SMPL", "見本市場", "見本の銘柄"]],
])("%s", async (_, extra, texts) => {
  render(
    <VisualEnv.Provider value={{ enabled: true, animate: false, streaming: false, dataTable: true }}>
      <FenceView language="gasho-ui" code={JSON.stringify({ ...BLOCK, ...extra })} />
    </VisualEnv.Provider>,
  );
  const symbol = await screen.findByRole("heading", { name: "SMPL" }, { timeout: 10_000 });
  const heading = symbol.parentElement!.parentElement!;
  expect([...heading.querySelectorAll("h3, span, p")].map((e) => e.textContent)).toEqual(texts);
});
