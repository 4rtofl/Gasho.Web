// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where a figure's hidden parts are placed (4rtofl/Gasho.Web#229): the frame of a figure, and of a block that cannot
// be read, is a placed box, so what is absolutely placed in it (the sr-only tables and lines) stays in it, whatever
// screen it is in; and no table is sr-only itself, since a table cannot be smaller than its cells and is not 1px.
// happy-dom does not lay boxes out: this checks the classes, and the browser the sizes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { VisualEnv } from "@/components/reply-visuals/env";
import { FenceView } from "@/components/reply-visuals/fence-view";

type Fixture = { name: string; json: string; ok: boolean; component: string | null; off?: string[] };
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/reply-visuals.json"), "utf8"));
const drawn = fixtures.filter((f) => f.ok && !f.off);

const draw = (code: string) =>
  render(
    <VisualEnv.Provider value={{ enabled: true, animate: false, streaming: false, dataTable: true }}>
      <FenceView language="gasho-ui" code={code} />
    </VisualEnv.Provider>,
  );

test("the fixtures draw all 10 parts", () => {
  expect(new Set(drawn.map((f) => f.component)).size).toBe(10);
});

for (const f of drawn) {
  test(`${f.name}: the figure is a placed box, and no table is sr-only`, () => {
    const { container } = draw(f.json);
    const figure = container.querySelector<HTMLElement>("[data-reply-visual]");
    expect(figure?.dataset.replyVisual).toBe(f.component);
    expect(figure?.classList.contains("relative")).toBe(true);
    expect(container.querySelectorAll("table.sr-only")).toHaveLength(0);
  });
}

test("a block that cannot be read is a placed box", () => {
  const { container } = draw("{ x");
  expect(container.querySelector("[data-reply-visual-error]")?.classList.contains("relative")).toBe(true);
});
