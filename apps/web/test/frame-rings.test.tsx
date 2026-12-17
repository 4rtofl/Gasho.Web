// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The frames (Tailwind's ring) of the figures' cards and of the home screen's tiles, and their shadows, which are both
// a box-shadow: a box-shadow in a card's style would take the place of its frame's.
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, waitFor } from "@testing-library/react";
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

type Fixture = { name: string; json: string; ok: boolean; component: string | null; off?: string[] };
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/reply-visuals.json"), "utf8"));
// One figure of each part.
const parts = [...new Map(fixtures.filter((f) => f.ok && !f.off).map((f) => [f.component, f])).values()];

/** What has a frame and a box-shadow in its style. */
const ringsHidden = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[class*='ring-']")].filter((e) => e.style.boxShadow !== "").map((e) => e.className);

for (const f of parts) {
  test(`${f.component}: a frame is drawn with its shadow`, async () => {
    const { container } = render(
      <VisualEnv.Provider value={{ enabled: true, animate: false, streaming: false, dataTable: true }}>
        <FenceView language="gasho-ui" code={f.json} />
      </VisualEnv.Provider>,
    );
    // The part, once its code is loaded (the Suspense of reply-visual.tsx).
    await waitFor(() => expect(container.querySelector(".h-\\[180px\\].animate-pulse")).toBeNull(), { timeout: 10_000 });
    expect(container.querySelector("[class*='ring-1']")).not.toBeNull();
    expect(ringsHidden(container)).toEqual([]);
  });
}
