// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A data-table block of a reply (4rtofl/Gasho.Epic#851): EasyUI's DataTable with no selection, a search box past 10
// rows, 20 rows at a time, the 4 kinds of columns, and none of it while reply-data-table is Off.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { VisualEnv } from "@/components/reply-visuals/env";
import { FenceView } from "@/components/reply-visuals/fence-view";

type Fixture = { name: string; json: string };
const fixtures: Fixture[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/reply-visuals.json"), "utf8"));
const sample = (name: string) => fixtures.find((f) => f.name === name)!.json;

// The DataTable is loaded when a figure first uses it.
const findTable = (name?: string) => screen.findByRole("table", name ? { name } : {}, { timeout: 10_000 });

const draw = (code: string, dataTable = true) =>
  render(
    <VisualEnv.Provider value={{ enabled: true, animate: false, streaming: false, dataTable }}>
      <FenceView language="gasho-ui" code={code} />
    </VisualEnv.Provider>,
  );

test("24 rows: sorted by defaultSort, 20 shown, a search box, and 「さらに 4 件を表示」", async () => {
  const { container } = draw(sample("ok:table-four-types"));
  const table = await findTable("リポジトリごとの試験");
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(20);
  // 試験の数, most first: 「Protocol」 has 299 件.
  expect(within(rows[0]).getAllByRole("cell")[1].textContent).toBe("299 件");
  expect(screen.getByRole("searchbox", { name: "行を検索" })).toBeTruthy();
  expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
  // A table already: no 「表で見る」.
  expect(screen.queryByRole("button", { name: "表で見る" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "さらに 4 件を表示" }));
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(25), { timeout: 10_000 });
  // The 4 kinds: text, a number by its format, a sparkline, a delta.
  const daemon = within(table).getAllByRole("row").find((r) => r.textContent?.startsWith("Daemon"))!;
  const cells = within(daemon).getAllByRole("cell");
  expect(cells[2].textContent).toBe("1 分");
  expect(within(cells[3]).getByRole("img").getAttribute("aria-label")).toBe("14 日の失敗：2 → 7");
  expect(cells[4].textContent).toBe("-14.0%");
});

test("the search box narrows the rows", async () => {
  draw(sample("ok:table-four-types"));
  const table = await findTable();
  fireEvent.change(screen.getByRole("searchbox", { name: "行を検索" }), { target: { value: "hub" } });
  // The rows that do not match go with motion.
  await waitFor(() => expect(within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["Hub"]), { timeout: 10_000 });
});

test("10 rows or fewer: no search box, and no 「さらに表示」", async () => {
  draw(sample("ok:table-minimal"));
  const table = await findTable("依存の版");
  expect(within(table).getAllByRole("row")).toHaveLength(4);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /さらに/ })).toBeNull();
  // An empty cell is 「—」.
  expect(within(table).getAllByRole("row")[3].textContent).toContain("—");
});

test("Off: a data-table block is one that cannot be read", () => {
  const { container } = draw(sample("ok:table-minimal"), false);
  expect(container.querySelector("[data-reply-visual]")).toBeNull();
  expect(container.querySelector("[data-reply-visual-error]")?.textContent).toContain("「data-table」という部品はありません");
});
