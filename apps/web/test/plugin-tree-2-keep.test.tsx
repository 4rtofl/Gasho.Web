// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the screen keeps of a view of revision 2 across renders (4rtofl/Gasho.Web#442, 完了の条件 13), and that a large
// tree drawn again draws only what changed.
import { fireEvent, render, screen } from "@testing-library/react";
import type { PluginTree2 } from "@gasho/protocol";
import { Profiler } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TreeView } from "@/plugins/tree";
import { draw2, HOST, tick } from "./draw-tree-2";
import { tree2 } from "./tree-build-2";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

/** A page with what is kept in it, after `before` other parts. */
const page = (before: number, { value = "", more = {} as Partial<PluginTree2>, rootKey = undefined as string | undefined, without = false } = {}) =>
  tree2((t) => {
    const news = Array.from({ length: before }, (_, i) => t.add("field", { name: `n${i}`, label: `新しい ${i}` }));
    if (without) return void t.column([...news, t.text("無い")], rootKey);
    const kept = [
      t.add("field", { name: "q", label: "語", value }, "q"),
      t.add("disclosure", { summary: "くわしく", children: [t.text("中身")] }, "more"),
      t.add("tabs", { tabs: [{ id: "a", label: "甲", child: t.text("甲の中") }, { id: "b", label: "乙", child: t.text("乙の中") }], selected: "a" }, "tabs"),
      t.add("scroll", { maxHeight: 50, child: t.text("長い") }, "list"),
      t.add("checkbox", { name: "on", label: "使う" }, "on"),
    ];
    t.column([...news, ...kept], rootKey);
  }, more);

const touchAll = () => {
  fireEvent.change(field("語"), { target: { value: "途中" } });
  fireEvent.click(screen.getByRole("button", { name: "くわしく" }));
  fireEvent.click(screen.getByRole("tab", { name: "乙" }));
  fireEvent.click(screen.getByRole("checkbox"));
  const list = document.querySelector('[data-part="scroll"]')!;
  list.scrollTop = 30;
  fireEvent.scroll(list);
};
const looks = () => ({
  text: field("語").value,
  checked: (screen.getByRole("checkbox") as HTMLInputElement).checked,
  open: screen.queryByText("中身") !== null,
  tab: screen.getByRole("tabpanel").textContent,
  scroll: document.querySelector('[data-part="scroll"]')!.scrollTop,
});

test("13. nodes with a key keep what they hold, and their elements, when nodes come before them", () => {
  const { again } = draw2(page(0));
  touchAll();
  const el = field("語");
  el.focus();
  again(page(3));
  expect(looks()).toEqual({ text: "途中", checked: true, open: true, tab: "乙の中", scroll: 30 });
  expect(field("語")).toBe(el);
  expect(document.activeElement).toBe(el);
});

test("13. only a value that differs from the last render's takes the place of what was typed", () => {
  const { again } = draw2(page(0, { value: "元" }));
  fireEvent.change(field("語"), { target: { value: "途中" } });
  again(page(1, { value: "元" }));
  expect(field("語").value).toBe("途中");
  again(page(1, { value: "次" }));
  expect(field("語").value).toBe("次");
  // Back to the first value: what was typed over it long ago does not come back.
  again(page(1, { value: "元" }));
  expect(field("語").value).toBe("元");
});

test("13. a node left out loses what was typed and checked, and comes back open, at its tab and scrolled as it was", () => {
  const { again } = draw2(page(0));
  touchAll();
  again(page(0, { without: true }));
  again(page(0));
  expect(looks()).toEqual({ text: "", checked: false, open: true, tab: "乙の中", scroll: 30 });
});

test("13. two siblings' children may have the same key", () => {
  draw2(tree2((t) => t.column(["a", "b"].map((k) => t.add("card", { children: [t.add("field", { name: "x", label: `欄 ${k}` }, "same")] }, k)))));
  fireEvent.change(field("欄 a"), { target: { value: "甲だけ" } });
  expect(field("欄 b").value).toBe("");
});

test("13. where the place itself scrolls is kept with the key of the root", async () => {
  const place = document.body.appendChild(document.createElement("div"));
  place.style.overflowY = "auto";
  const view = (key: string) => <TreeView tree={page(0, { rootKey: key })} revision={2} host={{ ...HOST, slot: "page" }} onEvent={() => {}} />;
  const { rerender } = render(view("list"), { container: place });
  place.scrollTop = 400;
  fireEvent.scroll(place);
  rerender(view("item"));
  expect(place.scrollTop).toBe(0);
  place.scrollTop = 50;
  fireEvent.scroll(place);
  rerender(view("list"));
  expect(place.scrollTop).toBe(400);
  rerender(view("item"));
  expect(place.scrollTop).toBe(50);
  await tick();
  place.remove();
});

test("13. a part of a session's screen does not scroll the conversation it is in", () => {
  const place = document.body.appendChild(document.createElement("div"));
  place.style.overflowY = "auto";
  const view = (key: string) => <TreeView tree={page(0, { rootKey: key })} revision={2} host={{ ...HOST, slot: "conversation-end" }} onEvent={() => {}} />;
  const { rerender } = render(view("a"), { container: place });
  place.scrollTop = 400;
  rerender(view("b"));
  expect(place.scrollTop).toBe(400);
  place.remove();
});

test("a tree of 10,000 nodes is drawn again with only what changed", () => {
  const build = (changed: number) =>
    tree2((t) => t.add("rows", Array.from({ length: 2000 }, (_, i) => t.add("row", { title: `行 ${i}${i === changed ? "（変わった）" : ""}`, meta: [t.text(`${i}`), t.add("badge", { label: "a" })], trailing: [t.button("印", "m")] }, `r${i}`))));
  const seen: Element[] = [];
  const { again } = draw2(build(-1));
  const rows = [...document.querySelectorAll('[data-part="row"]')];
  expect(rows).toHaveLength(2000);
  // The rows whose elements React touched: only those that changed.
  const watch = new MutationObserver((records) => seen.push(...records.map((r) => (r.target.nodeType === 3 ? r.target.parentElement! : (r.target as Element)))));
  watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  again(build(1234));
  for (const r of watch.takeRecords()) seen.push(r.target.nodeType === 3 ? r.target.parentElement! : (r.target as Element));
  watch.disconnect();
  expect(new Set(seen.map((e) => e.closest('[data-part="row"]')))).toEqual(new Set([rows[1234]]));
  expect(screen.getByText("行 1234（変わった）")).toBeTruthy();
});

test("a tree that says the same again draws nothing", () => {
  let draws = 0;
  const build = () => page(2);
  const view = () => (
    <Profiler id="tree" onRender={(_, __, actual) => void (actual > 0 && draws++)}>
      <TreeView tree={build()} revision={2} host={HOST} onEvent={() => {}} />
    </Profiler>
  );
  const { rerender } = render(view());
  const before = document.body.innerHTML;
  rerender(view());
  expect(document.body.innerHTML).toBe(before);
  expect(draws).toBeGreaterThan(0);
});
