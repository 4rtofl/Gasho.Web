// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts of revision 2 (4rtofl/Gasho.Web#442): how they are laid out, what they show, what a press does, and the
// lists and Gasho's own parts. The numbers in the names are those of the issue's 完了の条件. Those that choose, open and
// type are in plugin-tree-2-input.test.tsx, and what stays across renders in plugin-tree-2-keep.test.tsx.
import { act, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import type { PluginTree2 } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TreeView, UNKNOWN_PART } from "@/plugins/tree";
import { ICON_NAMES } from "@/plugins/tree/icon-names";
import { action, draw2, HOST, later, plugin, tick } from "./draw-tree-2";
import { connectHub, machine, session } from "./hub";
import { treeOf } from "./tree-build";
import { tree2 } from "./tree-build-2";

// xterm.js does not draw in the test DOM.
vi.mock("@/plugins/terminal-view", () => ({
  createTerminalView: () => ({ cols: 80, rows: 24, cursorPrefix: "\x1b[", write: () => {}, fit: () => undefined, focus: () => {}, onData: () => {}, dispose: () => {} }),
}));

const FIXTURES = import.meta.glob<PluginTree2>("./fixtures/parts-2/*.json", { eager: true, import: "default" });

/** Every element is `width` wide. */
let width = 1200;
beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  width = 1200;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.useFakeTimers({ now: new Date("2026-12-20T12:00:00+09:00") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
});
/** Has the one element that scrolls go no further than `end`, as in a browser. Not a spy: what is inherited is not put back. */
function scrollsTo(end: () => number): void {
  let top = 0;
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get: () => top, set: (to: number) => void (top = Math.min(to, end())) });
}

const partOf = (tag: string) => document.querySelector(`[data-part="${tag}"]`) as HTMLElement;

// ---- every part, with every field (fixtures/parts-2) ----

test.each(Object.entries(FIXTURES))("2. %s is drawn, none of it as unknown", async (file, tree) => {
  await connectHub({ machines: [machine("m1", [session("s1", { name: "作業" })])], plugins: [plugin(["session.input"])] });
  draw2(tree, { scoped: true });
  await tick(20);
  expect(document.body.textContent).not.toContain(UNKNOWN_PART);
  expect(document.body.textContent).not.toContain("描けませんでした");
  const tag = /([a-z-]+)\.json$/.exec(file)![1]!;
  if (tag === "header") expect(screen.getByRole("heading", { name: "PR #17" })).toBeTruthy();
  else expect(partOf(tag)).toBeTruthy();
});

test("2. an unknown part, unknown fields and hints leave the rest drawn", () => {
  const tree = tree2((t) => {
    const a = t.text("前");
    t.nodes.push({ part: { tag: "chart", val: { kind: "bar" } } as never });
    t.nodes[a]!.hints = [["glow", "yes"]];
    (t.nodes[a]!.part as { val: object }).val = { ...(t.nodes[a]!.part as { val: object }).val, later: { x: 1 } };
    t.column([a, 1]);
  });
  draw2(tree);
  expect(screen.getByText("前")).toBeTruthy();
  expect(screen.getByText(UNKNOWN_PART)).toBeTruthy();
});

test("2. a tree whose last node is one of the header's shows its head alone", () => {
  draw2(tree2((t) => t.button("足す", "add"), { header: { title: "一覧", actions: [0] } }));
  expect(screen.getByRole("heading", { name: "一覧" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "足す" })).toHaveLength(1);
});

// ---- 3. what lays out the others ----

const split = (narrow: "side-above" | "side-below" | "main-only" | "side-only", fill = false) =>
  tree2((t) => t.add("split", { main: t.text("本文"), side: t.text("詳細"), narrow }), { fill });

test("3. a split shows its two parts side by side where there is room, the side first when asked", () => {
  draw2(split("main-only"));
  const el = partOf("split");
  expect(el.dataset.narrow).toBeUndefined();
  expect(el.textContent).toBe("本文詳細");
  draw2(tree2((t) => t.add("split", { main: t.text("M"), side: t.text("S"), sideFirst: true, sideWidth: 200, narrow: "main-only" })));
  const first = [...document.querySelectorAll<HTMLElement>('[data-part="split"]')].at(-1)!;
  expect(first.textContent).toBe("SM");
  expect((first.firstElementChild as HTMLElement).style.width).toBe("200px");
});

test.each([
  [500, 200, undefined, true],
  [500, 200, 300, false],
  [500, 200, 301, true],
  [560, 200, undefined, false],
])("3. a split %i px wide, with a side of %i and a main part of at least %s, is narrow: %s", (place, sideWidth, mainWidth, narrow) => {
  width = place;
  draw2(tree2((t) => t.add("split", { main: t.text("M"), side: t.text("S"), sideWidth, ...(mainWidth !== undefined ? { mainWidth } : {}), narrow: "main-only" })));
  expect(partOf("split").dataset.narrow).toBe(narrow ? "main-only" : undefined);
});

test.each([
  ["side-above", "詳細本文"],
  ["side-below", "本文詳細"],
  ["main-only", "本文"],
  ["side-only", "詳細"],
] as const)("3. a split in a narrow place shows %s", (narrow, shown) => {
  width = 390;
  draw2(split(narrow, true));
  const el = partOf("split");
  expect(el.dataset.narrow).toBe(narrow);
  expect(el.textContent).toBe(shown);
  // One above the other, they scroll together: the split scrolls, its parts do not.
  if (shown.length > 2) {
    expect(el.className).toContain("overflow-y-auto");
    expect([...el.children].some((c) => c.className.includes("overflow-y-auto"))).toBe(false);
  }
});

test("3. in a view as high as its place, what scrolls takes the height that is left", async () => {
  await connectHub({ machines: [machine("m1", [session("s1")])], plugins: [plugin([])] });
  const ref = { machine: "m1", sessionId: "s1" };
  const build = (fill: boolean) =>
    tree2(
      (t) => {
        const parts = [t.add("scroll", { child: t.text("一覧") }), t.add("terminal", { session: ref }), t.add("transcript", ref), t.add("board", { columns: [] })];
        t.column([t.text("上"), ...parts, t.add("scroll", { maxHeight: 80, child: t.text("低い") })]);
      },
      { fill },
    );
  const { again } = draw2(build(true), { scoped: true });
  for (const tag of ["stack", "scroll", "terminal", "transcript", "board"]) {
    expect(partOf(tag).className).toContain("flex-1");
    expect(partOf(tag).className).toContain("min-h-0");
  }
  expect(document.querySelectorAll<HTMLElement>('[data-part="scroll"]')[1]!.className).not.toContain("flex-1");
  again(build(false));
  for (const tag of ["stack", "scroll", "terminal", "transcript", "board"]) expect(partOf(tag).className).not.toContain("flex-1");
});

test("23. a scroll with follow-end is left at its end no more once the person went up from it, however slowly", async () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => 500);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => 100);
  scrollsTo(() => 400);
  const build = (n: number) => tree2((t) => t.add("scroll", { followEnd: true, child: t.text(`${n} 行`) }, "log"));
  const { again } = draw2(build(1));
  const el = partOf("scroll");
  expect(el.scrollTop).toBe(400);
  for (let i = 0; i < 40; i++) {
    el.scrollTop -= 1;
    fireEvent.scroll(el);
  }
  again(build(2));
  await tick(20);
  expect(el.scrollTop).toBe(360);
});

test("3. a scroll with follow-end stays at its end, unless the person scrolled away", async () => {
  let height = 500;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => 100);
  const build = (n: number) => tree2((t) => t.add("scroll", { maxHeight: 100, followEnd: true, child: t.text(`${n} 行`) }, "log"));
  const { again } = draw2(build(1));
  const el = partOf("scroll");
  expect(el.scrollTop).toBe(500);
  height = 700;
  again(build(2));
  await tick(20);
  expect(el.scrollTop).toBe(700);
  el.scrollTop = 50;
  fireEvent.scroll(el);
  height = 900;
  again(build(3));
  await tick(20);
  expect(el.scrollTop).toBe(50);
});

// 23 of 4rtofl/Gasho.Web#443.
test("23. a scroll with follow-end stays at its end when its own height changes, unless the person scrolled away", async () => {
  let [height, frame] = [500, 200];
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => frame);
  scrollsTo(() => height - frame);
  const watched = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(readonly changed: () => void) {}
      observe(el: Element) {
        watched.set(el, this.changed);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  try {
    const build = (n: number) => tree2((t) => t.add("scroll", { followEnd: true, child: t.text(`${n} 行`) }, "log"));
    const { again } = draw2(build(1));
    const el = partOf("scroll");
    expect(el.scrollTop).toBe(300);
    // The scroll event of the first time comes once the frame is lower already.
    frame = 120;
    fireEvent.scroll(el);
    watched.get(el)?.();
    expect(el.scrollTop).toBe(380);
    fireEvent.scroll(el);
    height = 700;
    again(build(2));
    await tick(20);
    expect(el.scrollTop).toBe(580);

    fireEvent.scroll(el);
    el.scrollTop = 400;
    fireEvent.scroll(el);
    frame = 80;
    fireEvent.scroll(el);
    watched.get(el)?.();
    expect(el.scrollTop).toBe(400);
  } finally {
    vi.unstubAllGlobals();
  }
});

// ---- 4. what shows something ----

test("4. a task pressed in markdown is told by its place, and shows as pressed at once", async () => {
  const { sent } = draw2(tree2((t) => t.add("markdown", { text: "- [x] 済み\n- [ ] まだ", onTask: "task" }, "body")));
  const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
  fireEvent.click(boxes[1]!);
  await tick();
  expect(sent).toEqual([{ action: "task", key: "body", value: { tag: "task", val: { index: 1, checked: true } } }]);
  expect((screen.getAllByRole("checkbox")[1] as HTMLInputElement).checked).toBe(true);
});

test("4. without on-task, the tasks of markdown cannot be pressed", () => {
  draw2(tree2((t) => t.add("markdown", { text: "- [ ] まだ" })));
  expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
});

test("4. markdown shows the images and the links it is given in place of those of the text", async () => {
  const picture = "data:image/png;base64,AAAA";
  const issue = "https://github.com/4rtofl/Gasho.Web/issues/17";
  const { sent } = draw2(
    tree2((t) =>
      t.add("markdown", {
        text: `[#17](${issue}) と [外](https://example.com/) ![貼った図](https://github.com/user-attachments/assets/1)`,
        images: [["https://github.com/user-attachments/assets/1", picture]],
        links: [[issue, action("item")]],
      }),
    ),
  );
  expect((screen.getByRole("img", { name: "貼った図" }) as HTMLImageElement).src).toBe(picture);
  expect(screen.getByRole("link", { name: "外" }).getAttribute("href")).toBe("https://example.com/");
  fireEvent.click(screen.getByRole("button", { name: "#17" }));
  await tick();
  expect(sent).toEqual([{ action: "item", value: { tag: "none" } }]);
});

test("4. markdown makes no link of #17 or a commit, and leaves out what is dangerous in it", () => {
  draw2(tree2((t) => t.add("markdown", { text: '#17 と 842d4e6\n\n<script>alert(1)</script><img src="x" onerror="alert(1)">[悪い](javascript:alert(1))' })));
  expect(screen.queryAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("javascript"))).toEqual([]);
  expect(screen.queryByRole("link", { name: /17|842d4e6/ })).toBeNull();
  expect(partOf("markdown").querySelector("script, [onerror]")).toBeNull();
});

test("4. code with from-end shows its last lines, with the tones of its lines", () => {
  draw2(tree2((t) => t.add("code", { text: "a\nb\nc\nd", maxLines: 2, fromEnd: true, tones: [[0, "warning"], [3, "danger"]] })));
  const pre = partOf("code").querySelector("pre")!;
  expect(pre.textContent!.replace(/\n/g, "")).toBe("cd");
  expect(pre.querySelector('[data-tone="danger"]')!.textContent).toContain("d");
  expect(pre.querySelector('[data-tone="warning"]')).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "前の 2 行を表示" }));
  expect(partOf("code").querySelector('[data-tone="warning"]')!.textContent).toContain("a");
});

test("4. remaining counts down to 0:00 and elapsed counts up, without asking the plugin", async () => {
  const now = Date.now();
  const { sent } = draw2(tree2((t) => t.column([t.add("time", { at: now + 724_000, format: "remaining" }), t.add("time", { at: now - 192_000, format: "elapsed" }), t.add("time", { at: now + 1000, format: "remaining" })])));
  const shown = () => [...document.querySelectorAll("time")].map((e) => e.textContent);
  expect(shown()).toEqual(["12:04", "3:12", "0:01"]);
  await tick(5000);
  expect(shown()).toEqual(["11:59", "3:17", "0:00"]);
  expect(sent).toEqual([]);
});

test("4. images show only what is safe to load", () => {
  const sha = "a".repeat(64);
  draw2(
    tree2((t) =>
      t.column(
        [`gasho-asset:m1/${sha}`, "https://example.com/a.png", "http://example.com/a.png", "data:image/svg+xml,<svg/>", `gasho-asset:m1/../../${sha}`].map((src, i) => t.add("image", { src, alt: `図 ${i}` })),
      ),
    ),
  );
  expect(screen.getAllByRole("img").map((i) => i.getAttribute("src"))).toEqual([`/plugin-assets/m1/wasm-demo/${sha}`, "https://example.com/a.png"]);
  expect(screen.getByText("図 2").tagName).toBe("SPAN");
});

test("4. a badge has its colour, its image, its press and its ×", async () => {
  const { sent } = draw2(tree2((t) => t.row([t.add("badge", { label: "bug", color: "#d73a4a", tooltip: "不具合", press: action("show"), onRemove: "drop" }, "b"), t.add("badge", { label: "変な色", color: "red;background:url(x)" })])));
  fireEvent.click(screen.getByRole("button", { name: "bug" }));
  await tick();
  fireEvent.click(screen.getByRole("button", { name: "bug を外す" }));
  await tick();
  expect(sent.map((e) => [e.action, e.key])).toEqual([["show", "b"], ["drop", "b"]]);
  expect(partOf("badge").style.backgroundColor).not.toBe("");
  expect(document.querySelectorAll<HTMLElement>('[data-part="badge"]')[1]!.getAttribute("style")).toBeNull();
});

test("4. an empty view and a callout hold their icons, parts and buttons", () => {
  draw2(FIXTURES["./fixtures/parts-2/empty.json"]!);
  expect(screen.getByRole("button", { name: "足す" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "読み込む" })).toBeTruthy();
  draw2(FIXTURES["./fixtures/parts-2/callout.json"]!);
  const notes = screen.getAllByRole("note");
  expect(notes[0]!.querySelector('[data-icon="lock"]')).toBeTruthy();
  expect(within(notes[0]!).getByText("くわしく")).toBeTruthy();
  // Without an icon of its own, that of its tone.
  expect(notes[1]!.querySelector("svg[data-icon]")).toBeTruthy();
});

// ---- 5. what a press does ----

const link = (press: object, label = "開く") => tree2((t) => t.add("button", { label, press: press as never, style: "secondary", busy: false, disabled: false }));
const open = (tag: string, val: unknown) => ({ tag: "open", val: { tag, val } });

test("5. open is a link, marked while what it opens is open with its params", async () => {
  location.hash = "#/p/wasm-demo/list?q=wasm&tab=a";
  draw2(link(open("page", { id: "list", params: [["tab", "a"]] })), { host: { ...HOST, slot: "page" } });
  const a = screen.getByRole("link", { name: "開く" });
  expect(a.getAttribute("href")).toBe("#/p/wasm-demo/list?tab=a");
  expect(a.getAttribute("aria-current")).toBe("true");
  await act(async () => {
    location.hash = "#/p/wasm-demo/list?q=wasm&tab=b";
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(a.getAttribute("aria-current")).toBeNull();
});

test("5. a panel's link beside a page opens it, closes the one open, and takes another's place without a step", async () => {
  location.hash = "#/p/wasm-demo/list?q=x";
  const host = { ...HOST, slot: "page" };
  const { again } = draw2(link(open("panel", { id: "item", params: [["n", "1"]] }), "1 番"), { host });
  const click = async (name: string) => {
    fireEvent.click(screen.getByRole("link", { name }));
    await tick(10);
  };
  await click("1 番");
  expect(location.hash).toBe("#/p/wasm-demo/list/p/item/n=1?q=x");
  expect(screen.getByRole("link", { name: "1 番" }).getAttribute("aria-current")).toBe("true");
  const replaced = vi.spyOn(location, "replace");
  again(link(open("panel", { id: "item", params: [["n", "2"]] }), "2 番"));
  await click("2 番");
  expect(replaced).toHaveBeenCalledWith("#/p/wasm-demo/list/p/item/n=2?q=x");
  location.hash = "#/p/wasm-demo/list/p/item/n=2?q=x";
  await tick(10);
  await click("2 番");
  expect(location.hash).toBe("#/p/wasm-demo/list?q=x");
});

test.each([
  ["session-panel", { session: { machine: "m1", sessionId: "s1" }, panel: "item", params: [["n", "1"]] }, "#/s/m1/s1/p/wasm-demo/item?n=1"],
  ["worktree-view", { worktree: { machine: "m1", path: "/repo/a" }, view: "files", params: [] }, "#/w/m1/%2Frepo%2Fa/p/wasm-demo/files"],
  ["session", { machine: "m1", sessionId: "s1" }, "#/s/m1/s1"],
  ["gasho", "home", "#/"],
  ["gasho", "settings", "#/settings/p/wasm-demo"],
  ["gasho", "plugins", "#/plugins"],
  ["gasho", "something-new", "#/settings/p/wasm-demo"],
  ["url", "https://github.com/4rtofl", "https://github.com/4rtofl"],
  ["url", "http://example.com/", "http://example.com/"],
])("5. open(%s %j) goes to %s", (tag, val, href) => {
  draw2(link(open(tag, val)));
  expect(screen.getByRole("link", { name: "開く" }).getAttribute("href")).toBe(href);
});

test.each(["javascript:alert(1)", "file:///etc/passwd", "//example.com", "gasho://x", "https://user:pass@example.com/"])("5. open(url %s) is no link", (url) => {
  draw2(link(open("url", url)));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText("開く")).toBeTruthy();
});

test("5. in a session, a panel's link opens it beside the session", async () => {
  location.hash = "#/s/m1/s1";
  draw2(link(open("panel", { id: "item", params: [] })), { host: { ...HOST, machine: "m1", sessionId: "s1", slot: "conversation-end" } });
  fireEvent.click(screen.getByRole("link", { name: "開く" }));
  await tick(10);
  expect(location.hash).toBe("#/s/m1/s1/p/wasm-demo/item");
});

test("5. copy copies there and then, without the plugin", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  const { sent } = draw2(link({ tag: "copy", val: "写す文" }));
  fireEvent.click(screen.getByRole("button", { name: "開く" }));
  await tick();
  expect(writeText).toHaveBeenCalledWith("写す文");
  expect(sent).toEqual([]);
});

const confirmed = (label = "消す", act = "remove") => tree2((t) => t.button(label, act, { confirm: { text: "消しますか？", detail: "戻せません。", button: "消して閉じる" } }, "b"));

test("5. a press with confirm asks first, and takes no answer in the first half second", async () => {
  const { sent } = draw2(confirmed());
  fireEvent.click(screen.getByRole("button", { name: "消す" }));
  await tick(100);
  const dialog = screen.getByRole("alertdialog");
  expect(dialog.textContent).toContain("消しますか？");
  expect(dialog.textContent).toContain("戻せません。");
  fireEvent.click(within(dialog).getByRole("button", { name: "消して閉じる" }));
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await tick(100);
  expect(sent).toEqual([]);
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  await tick(400);
  fireEvent.click(within(dialog).getByRole("button", { name: "消して閉じる" }));
  await tick();
  expect(sent).toEqual([{ action: "remove", key: "b", value: { tag: "none" } }]);
});

test("5. a confirmation closes without an answer when its press changes or its part goes", async () => {
  const { again, sent } = draw2(confirmed());
  fireEvent.click(screen.getByRole("button", { name: "消す" }));
  await tick(600);
  again(confirmed("消す", "remove-other"));
  await tick(20);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "消す" }));
  await tick(600);
  again(tree2((t) => t.text("無くなった")));
  await tick(20);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(sent).toEqual([]);
});

test("5. a busy button shows it and takes no press; a disabled one says why; a toggle says whether it is on", () => {
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/button.json"]!);
  const busy = screen.getByRole("button", { name: "動いています" });
  expect(busy.querySelector('[data-icon="loader-circle"]')).toBeTruthy();
  expect(busy.querySelector('[data-icon="play"]')).toBeNull();
  fireEvent.click(busy);
  const off = screen.getByRole("button", { name: "押せない" });
  expect(off.title).toBe("権限がありません");
  expect(off.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(off);
  expect(sent).toEqual([]);
  expect(screen.getByRole("button", { name: "お気に入り" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: /送る/ }).textContent).toContain("3");
});

// ---- 6. keys that press buttons ----

const keyed = (holdMs = 0, more: object = {}) => tree2((t) => t.column([t.button("候補 1", "one", { shortcut: { key: "1", holdMs }, ...more }), t.add("field", { name: "q", label: "語" })]));
const key = (k: string, more: object = {}, on: Element = document.body) => fireEvent.keyDown(on, { key: k, ...more });

test("6. a shortcut presses its button with one key", async () => {
  const { sent } = draw2(keyed());
  key("1");
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["one"]);
});

test("6. a shortcut does nothing while typing, converting, with ⌘ Ctrl Alt, disabled, busy, or with two of the key", async () => {
  const { sent, again } = draw2(keyed());
  key("1", {}, screen.getByLabelText("語"));
  key("1", { isComposing: true });
  key("1", { keyCode: 229 });
  key("1", { metaKey: true });
  key("1", { ctrlKey: true });
  key("1", { altKey: true });
  again(keyed(0, { disabled: true }));
  key("1");
  again(keyed(0, { busy: true }));
  key("1");
  again(tree2((t) => t.column([t.button("甲", "a", { shortcut: { key: "1", holdMs: 0 } }), t.button("乙", "b", { shortcut: { key: "1", holdMs: 0 } })])));
  key("1");
  await tick();
  expect(sent).toEqual([]);
});

test("6. while a dialog is open, only the shortcuts in it work", async () => {
  const { sent } = draw2(
    tree2((t) =>
      t.column([
        t.button("後ろ", "behind", { shortcut: { key: "b", holdMs: 0 } }),
        t.add("dialog", { title: "聞く", children: [], actions: [t.button("はい", "yes", { shortcut: { key: "y", holdMs: 0 } })] }, "d"),
      ]),
    ),
  );
  await tick(600);
  key("b");
  key("y");
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["yes"]);
});

test("6. with hold-ms the key has to be held, which the button shows", async () => {
  const { sent } = draw2(keyed(500));
  key("1");
  await tick(300);
  expect(document.querySelector("[data-holding]")).toBeTruthy();
  expect(sent).toEqual([]);
  key("1", { repeat: true });
  await tick(250);
  expect(sent.map((e) => e.action)).toEqual(["one"]);
  expect(document.querySelector("[data-holding]")).toBeNull();
});

test.each([
  ["the key is let go", () => fireEvent.keyUp(document.body, { key: "1" })],
  ["another key is pressed", () => key("2")],
  ["a field is entered", () => act(() => screen.getByLabelText("語").focus())],
  ["the window is left", () => fireEvent.blur(window)],
])("6. holding ends when %s", async (_, end) => {
  const { sent } = draw2(keyed(500));
  key("1");
  await tick(300);
  end();
  await tick(600);
  expect(sent).toEqual([]);
});

test("6. holding ends when the button's label or press changes, or it goes", async () => {
  for (const next of [
    tree2((t) => t.column([t.button("候補 2", "one", { shortcut: { key: "1", holdMs: 500 } })])),
    tree2((t) => t.column([t.button("候補 1", "two", { shortcut: { key: "1", holdMs: 500 } })])),
    tree2((t) => t.text("無い")),
  ]) {
    const { sent, again, unmount } = draw2(keyed(500));
    key("1");
    await tick(300);
    again(next);
    await tick(600);
    expect(sent).toEqual([]);
    unmount();
  }
});

// ---- 7. a menu, and the cards and rows that open one ----

test("7. a menu shows its headings, texts, dividers, marks and why an item is disabled", async () => {
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/menu.json"]!);
  fireEvent.keyDown(screen.getByRole("button", { name: "操作" }), { key: "Enter" });
  await tick(20);
  const menu = screen.getByRole("menu");
  expect(within(menu).getByText("並べ方")).toBeTruthy();
  expect(within(menu).getByText("マージには、レビューが 1 件要ります。")).toBeTruthy();
  expect(within(menu).getByRole("separator")).toBeTruthy();
  expect(within(menu).getByRole("menuitemcheckbox", { name: "新しい順" }).getAttribute("aria-checked")).toBe("true");
  const merge = within(menu).getByRole("menuitem", { name: /マージ/ });
  expect(merge.getAttribute("aria-disabled")).toBe("true");
  expect(merge.textContent).toContain("レビューが足りません");
  fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "古い順" }));
  await tick();
  expect(sent).toEqual([{ action: "oldest", key: "menu", value: { tag: "none" } }]);
});

test("7. a menu's item with confirm asks once the menu closed", async () => {
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/menu.json"]!);
  fireEvent.keyDown(screen.getByRole("button", { name: "操作" }), { key: "Enter" });
  await tick(20);
  fireEvent.click(screen.getByRole("menuitem", { name: "閉じる" }));
  await tick(600);
  expect(sent).toEqual([]);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "閉じる" }));
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["close"]);
});

test.each(["card", "row"] as const)("7. a %s with a menu opens it wherever it is pressed, by a tap and not a swipe, and its own buttons do their own", async (tag) => {
  const { sent } = draw2(
    tree2((t) => {
      const menu = t.add("menu", { label: "操作", entries: [{ tag: "item", val: { label: "開く", press: action("open"), danger: false, disabled: false } }] }, "m");
      const own = t.button("印", "mark", {}, "own");
      t.add(tag, tag === "card" ? { menu, children: [t.text("題"), own] } : ({ menu, title: "題", trailing: [own] } as never));
    }),
  );
  expect(screen.queryByRole("button", { name: "操作" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "印" }));
  await tick(20);
  expect(sent.map((e) => e.action)).toEqual(["mark"]);
  expect(screen.queryByRole("menu")).toBeNull();
  const area = screen.getAllByRole("button").find((b) => b.getAttribute("aria-haspopup") === "menu")!;
  fireEvent.pointerDown(area, { pointerType: "touch", button: 0 });
  fireEvent.pointerCancel(area);
  await tick(20);
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(area);
  await tick(20);
  fireEvent.click(screen.getByRole("menuitem", { name: "開く" }));
  await tick();
  expect(sent.map((e) => [e.action, e.key])).toEqual([["mark", "own"], ["open", "m"]]);
});

// ---- 11. lists ----

test("11. a row shows its meta, its children, its whole title and its tooltip", async () => {
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/rows.json"]!);
  const row = screen.getByText("とても長い題の PR").closest<HTMLElement>('[data-part="row"]')!;
  expect(screen.getByText("とても長い題の PR").className).not.toContain("truncate");
  expect(screen.getByText("メニューの行").className).toContain("truncate");
  expect(within(row).getByText("bug")).toBeTruthy();
  expect(within(row).getByText("ログ")).toBeTruthy();
  const press = within(row).getByRole("button", { name: /とても長い題の PR/ });
  expect(press.title).toBe("題の全文");
  fireEvent.click(press);
  await tick();
  expect(sent).toEqual([{ action: "open", key: "r1", value: { tag: "none" } }]);
});

const LIT = /(^|:)bg-surface-(raised|hover)$/;
const lit = (e: Element) => [...e.classList].filter((c) => LIT.test(c));

test("25. the colour of a selected row, of one whose place is open and of one pointed at is on all of the row", async () => {
  draw2(FIXTURES["./fixtures/parts-2/rows.json"]!);
  for (const title of ["とても長い題の PR", "メニューの行"]) {
    const row = screen.getByText(title).closest<HTMLElement>('[data-part="row"]')!;
    expect(lit(row).length).toBeGreaterThan(0);
    expect(row.className).toContain("rounded-lg");
    const press = row.querySelector("[data-overlay]")!;
    for (let e = press; e !== row; e = e.parentElement!) expect(lit(e)).toEqual([]);
  }
});

const board = (onMove?: string) =>
  tree2((t) => {
    const card = (k: string) => t.add("card", { children: [t.text(k)] }, k);
    const todo = [card("a"), card("b"), card("c")];
    const done = [t.text("d", "d")];
    t.add("board", { columns: [{ id: "todo", title: "やること", trailing: [], cards: todo }, { id: "done", title: "済んだ", trailing: [], cards: done }], ...(onMove ? { onMove } : {}) }, "board");
  });

const cardOf = (k: string) => document.querySelector(`[data-card="${k}"]`) as HTMLElement;
function drag(from: string, over: Element, clientY: number) {
  const data = new Map<string, string>();
  const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(cardOf(from), { dataTransfer });
  // The test DOM's drag events do not say where they are.
  for (const event of [createEvent.dragOver(over, { dataTransfer }), createEvent.drop(over, { dataTransfer })]) {
    Object.defineProperty(event, "clientY", { value: clientY });
    fireEvent(over, event);
  }
}

test("11. a card is dropped where it is let go, before or after the one it is over", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }));
  const { sent } = draw2(board("move"));
  drag("d", cardOf("b"), 10);
  await tick();
  drag("a", cardOf("b"), 90);
  await tick();
  expect(sent.map((e) => e.value)).toEqual([
    { tag: "move", val: { card: "d", fromColumn: "done", toColumn: "todo", index: 1 } },
    { tag: "move", val: { card: "a", fromColumn: "todo", toColumn: "todo", index: 1 } },
  ]);
  // Let go where it was: nothing is told.
  drag("b", cardOf("a"), 90);
  await tick();
  expect(sent).toHaveLength(2);
});

test("11. a card moves with Alt and the arrow keys", async () => {
  const { sent } = draw2(board("move"));
  fireEvent.keyDown(cardOf("b"), { key: "ArrowUp", altKey: true });
  await tick();
  fireEvent.keyDown(cardOf("b"), { key: "ArrowRight", altKey: true });
  await tick();
  expect(sent.map((e) => e.value)).toEqual([
    { tag: "move", val: { card: "b", fromColumn: "todo", toColumn: "todo", index: 0 } },
    { tag: "move", val: { card: "b", fromColumn: "todo", toColumn: "done", index: 1 } },
  ]);
});

test("11. a card moved with the keys has the focus where it went, and takes it no more after", async () => {
  const at = (todo: string[], done: string[], more = "") =>
    tree2((t) => {
      const card = (k: string) => t.add("card", { press: action("open"), children: [t.text(k + more)] }, k);
      const columns = [{ id: "todo", title: "やること", trailing: [], cards: todo.map(card) }, { id: "done", title: "済んだ", trailing: [], cards: done.map(card) }];
      t.add("board", { columns, onMove: "move" }, "board");
    });
  const { again } = draw2(at(["a", "b"], ["d"]));
  const held = () => document.activeElement?.closest("[data-card]")?.getAttribute("data-card");
  const focus = (k: string) => (cardOf(k).matches("[tabindex]") ? cardOf(k) : cardOf(k).querySelector<HTMLElement>("a, button")!).focus();
  focus("b");
  fireEvent.keyDown(document.activeElement!, { key: "ArrowRight", altKey: true });
  await tick();
  again(at(["a"], ["d", "b"]));
  expect(held()).toBe("b");

  // Moved in its column, it never lost the focus.
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp", altKey: true });
  await tick();
  again(at(["a"], ["b", "d"]));
  expect(held()).toBe("b");
  (document.activeElement as HTMLElement).blur();
  again(at(["a"], ["b", "d"], "！"));
  expect(held()).toBeUndefined();
});

test("11. without on-move the cards stay", () => {
  draw2(board());
  expect(cardOf("a").getAttribute("draggable")).not.toBe("true");
});

test("11. a column's width is set with its edge and the arrow keys, kept on the device, and put back", async () => {
  const { unmount } = draw2(board());
  const edge = () => screen.getByRole("separator", { name: "「やること」の幅" });
  const column = () => screen.getByRole("region", { name: "やること" });
  const start = Number(edge().getAttribute("aria-valuenow"));
  fireEvent.keyDown(edge(), { key: "ArrowRight" });
  const wider = Number(edge().getAttribute("aria-valuenow"));
  expect(wider).toBeGreaterThan(start);
  fireEvent.pointerDown(edge(), { button: 0, clientX: 100, pointerId: 1 });
  fireEvent.pointerMove(edge(), { clientX: 160, pointerId: 1 });
  fireEvent.pointerUp(edge(), { clientX: 160, pointerId: 1 });
  expect(Number(edge().getAttribute("aria-valuenow"))).toBe(wider + 60);
  unmount();
  draw2(board());
  expect(column().style.width).toBe(`${wider + 60}px`);
  fireEvent.doubleClick(edge());
  expect(Number(edge().getAttribute("aria-valuenow"))).toBe(start);
});

// ---- 12. Gasho's own ----

test("12. message-input takes the focus, and tells when a message was sent, not when it could not be", async () => {
  const s = session("s1", { name: "作業", managed: true, status: "idle" });
  const hub = await connectHub({ machines: [machine("m1", [s])], plugins: [plugin(["session.input"])] });
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/message-input.json"]!, { scoped: true });
  await tick(50);
  const box = within(partOf("message-input")).getByRole("textbox");
  const editor = EditorView.findFromDOM(box)!;
  expect(document.activeElement).toBe(box);
  // The test DOM tells of a changed selection at once, in the middle of the editor's own update.
  act(() => box.blur());
  const say = async (text: string) => {
    act(() => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } }));
    fireEvent.click(screen.getByRole("button", { name: "送信" }));
    await tick();
    expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", sessionId: "s1", text });
  };
  await say("続けて");
  expect(sent).toEqual([]);
  await hub.answer({ ok: false, error: "セッションは終了しました。" });
  await tick();
  expect(sent).toEqual([]);
  await say("続けて");
  await hub.answer({ ok: true });
  await tick();
  expect(sent).toEqual([{ action: "sent", key: "input", value: { tag: "none" } }]);
});

test("12. messages sent while on-sent is on its way are told after it, all at once", async () => {
  const s = session("s1", { name: "作業", managed: true, status: "idle" });
  const hub = await connectHub({ machines: [machine("m1", [s])], plugins: [plugin(["session.input"])] });
  const first = later();
  const { sent, answer } = draw2(FIXTURES["./fixtures/parts-2/message-input.json"]!, { scoped: true, handle: first.handle });
  await tick(50);
  const box = within(partOf("message-input")).getByRole("textbox");
  const editor = EditorView.findFromDOM(box)!;
  act(() => box.blur());
  const say = async (text: string) => {
    act(() => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } }));
    fireEvent.click(screen.getByRole("button", { name: "送信" }));
    await tick();
    await hub.answer({ ok: true });
    await tick();
  };
  await say("一");
  expect(sent).toHaveLength(1);
  await say("二");
  await say("三");
  expect(sent).toHaveLength(1);
  answer(undefined);
  await first.fail("だめでした。");
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["sent", "sent"]);
  await say("四");
  expect(sent).toHaveLength(3);
});

test("12. a terminal tells when its shell ended, and not when its connection did", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1")], { canTerminal: true })], plugins: [plugin()] });
  const { sent } = draw2(FIXTURES["./fixtures/parts-2/terminal.json"]!, { scoped: true });
  for (let i = 0; i < 20 && !hub.sent.some((m) => m.type === "terminal.open"); i++) await tick(10);
  const opens = () => hub.sent.filter((m) => m.type === "terminal.open");
  await hub.say({ type: "terminal.opened", requestId: opens()[0]!.requestId, machine: "m1", terminal: "T1" });
  await hub.say({ type: "terminal.exit", terminal: "T1", error: "つながりが切れました。" });
  await tick();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "開き直す" }));
  await tick();
  await hub.say({ type: "terminal.opened", requestId: opens()[1]!.requestId, machine: "m1", terminal: "T2" });
  await hub.say({ type: "terminal.exit", terminal: "T2", code: 0 });
  await tick();
  expect(sent).toEqual([{ action: "exit", key: "terminal", value: { tag: "none" } }]);
});

// ---- 15. icons ----

test("15. every icon of the list is drawn, and one that is not known is left out", () => {
  draw2(tree2((t) => t.row([...ICON_NAMES, "no-such-icon"].map((name) => t.add("icon", { name })))));
  const drawn = new Set([...document.querySelectorAll("[data-icon]")].map((e) => e.getAttribute("data-icon")));
  expect(ICON_NAMES.filter((n) => !drawn.has(n))).toEqual([]);
  expect(drawn.has("no-such-icon")).toBe(false);
});

test("15. a button with only an icon that is not known shows its tooltip in words", () => {
  draw2(tree2((t) => t.row([t.button("", "a", { icon: "no-such-icon", tooltip: "星を付ける" }), t.button("", "b", { icon: "star", tooltip: "お気に入り" })])));
  expect(screen.getByRole("button", { name: "星を付ける" }).textContent).toBe("星を付ける");
  expect(screen.getByRole("button", { name: "お気に入り" }).textContent).toBe("");
});

test("17. the icon dot is a filled circle half as large as the icon, and as it was in revision 1", () => {
  const filled = (dot: Element) => {
    const [, , size] = dot.getAttribute("viewBox")!.split(" ").map(Number);
    const circle = dot.querySelector("circle")!;
    return circle.getAttribute("fill") === "currentColor" && (circle.getAttribute("stroke") ?? dot.getAttribute("stroke") ?? "none") === "none" && Number(circle.getAttribute("r")) === size! / 4;
  };
  const dots = () => [...document.querySelectorAll('[data-icon="dot"]')];
  const icon = { name: "dot", tone: "success" as const, label: "動いている" };
  const first = draw2(tree2((t) => t.row([t.add("icon", icon), t.button("続ける", "go", { icon: "dot" })])));
  expect(dots().map(filled)).toEqual([true, true]);
  expect(screen.getByRole("img", { name: "動いている" }).querySelector("svg")!.getAttribute("class")).toContain("size-4");
  first.unmount();

  render(<TreeView tree={treeOf((t) => t.add({ tag: "button", val: { label: "続ける", action: "go", style: "secondary", icon: "dot", disabled: false } }))} onEvent={() => {}} />);
  expect(dots().map(filled)).toEqual([false]);
});

// ---- 14. what failed ----

test("14. what is on its way is not sent twice, and why it failed shows beside the part", async () => {
  const answer = later();
  const { sent } = draw2(
    tree2((t) => t.add("row", { title: "開く行", press: action("open") }, "r")),
    { handle: answer.handle },
  );
  const row = screen.getByRole("button", { name: "開く行" });
  fireEvent.click(row);
  fireEvent.click(row);
  await tick();
  expect(sent).toHaveLength(1);
  await answer.fail("開けませんでした。");
  expect(within(partOf("row")).getByRole("alert").textContent).toBe("開けませんでした。");
});

test("12. a column says the number the plugin gives, else that of its cards, and is as wide as it says until the person changes it", () => {
  const board = (width?: number) =>
    tree2((t) => {
      const cards = [t.add("card", { children: [t.text("甲")] }, "a")];
      const column = { id: "todo", title: "やること", trailing: [], cards };
      t.add("board", { columns: [{ ...column, count: 12, ...(width !== undefined ? { width } : {}) }, { ...column, id: "none", title: "済んだ", cards: [], width: 5000 }] }, "sized");
    });
  const { again } = draw2(board(300));
  const [todo, done] = [screen.getByRole("region", { name: "やること" }), screen.getByRole("region", { name: "済んだ" })];
  const edge = screen.getByRole("separator", { name: "「やること」の幅" });
  expect(within(todo).getByRole("heading").textContent).toBe("やること12");
  expect(within(done).getByRole("heading").textContent).toBe("済んだ0");
  expect(todo.style.width).toBe("300px");
  expect(edge.getAttribute("aria-valuenow")).toBe("300");
  // No wider than the person can make it.
  expect(done.style.width).toBe("720px");

  fireEvent.keyDown(edge, { key: "ArrowRight" });
  expect(todo.style.width).toBe("316px");
  again(board(400));
  expect(todo.style.width).toBe("316px");
  fireEvent.doubleClick(edge);
  expect(todo.style.width).toBe("400px");
  again(board());
  expect(todo.style.width).toBe("");
  expect(edge.getAttribute("aria-valuenow")).toBe("256");
});

// ---- 28. (4rtofl/Gasho.Web#443) what a group's heading tells ----

test("28. a group in a view shows its subtitle after the title and its tooltip, and no 「＋」", async () => {
  await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", cwd: "/w/s1" })], { canLaunch: true })], plugins: [plugin()] });
  draw2(tree2((t) => t.add("group", { id: "a", title: "リポ", subtitle: "Mac の上", tooltip: "/w/repo の作業", launch: { machine: "m1", path: "/w/s1" } })), { scoped: true });
  await tick(20);
  const group = screen.getByRole("group", { name: "リポ" });
  const heading = within(group).getByRole("button");
  expect(heading.textContent).toBe("リポMac の上");
  expect(heading.title).toBe("/w/repo の作業");
});
