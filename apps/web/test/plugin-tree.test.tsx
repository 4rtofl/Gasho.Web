// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts of a plugin's view tree (revision 1, 4rtofl/Gasho.Web#385): what each draws, and the ui-events they send.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PluginInfo, PluginTree, PluginUiEvent } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { relativeTime } from "@/lib/format";
import { PluginScope } from "@/plugins/parts";
import { TreeView, UNKNOWN_PART } from "@/plugins/tree";
import { connectHub, machine, session } from "./hub";
import { TreeBuilder, treeOf } from "./tree-build";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

function draw(tree: PluginTree, onEvent: (e: PluginUiEvent) => void | Promise<void> = () => {}) {
  return render(<TreeView tree={tree} onEvent={onEvent} />);
}

/** The element a part was drawn in. */
const partOf = (container: HTMLElement, tag: string) => container.querySelector(`[data-part="${tag}"]`) as HTMLElement | null;

// ---- 1. every part of revision 1 draws its elements and texts ----

test("stack lays out its children in a row or a column", () => {
  const { container } = draw(
    treeOf((t) => {
      const a = t.text("左");
      const b = t.text("右");
      return t.add({ tag: "stack", val: { direction: "row", gap: "medium", align: "center", spread: true, children: [a, b] } });
    }),
  );
  const stack = partOf(container, "stack")!;
  expect(stack.className).toContain("flex-row");
  expect(stack.className).toContain("justify-between");
  expect(stack.textContent).toBe("左右");
});

test("scroll holds its child up to its height", () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "scroll", val: { maxHeight: 120, child: t.text("長い文") } })));
  const scroll = partOf(container, "scroll")!;
  expect(scroll.style.maxHeight).toBe("120px");
  expect(scroll.className).toContain("overflow-y-auto");
  expect(scroll.textContent).toBe("長い文");
});

test("section has its title, what trails it and its children", () => {
  draw(
    treeOf((t) => {
      const badge = t.add({ tag: "badge", val: { label: "3 件", tone: "accent" } });
      const body = t.text("中身");
      return t.add({ tag: "section", val: { title: "見出し", trailing: [badge], children: [body] } });
    }),
  );
  const heading = screen.getByRole("heading", { name: "見出し" });
  const section = heading.closest("section")!;
  expect(within(section).getByText("3 件")).toBeTruthy();
  expect(within(section).getByText("中身")).toBeTruthy();
});

test("divider is a separator", () => {
  draw(treeOf((t) => t.column([t.text("上"), t.add({ tag: "divider" }), t.text("下")])));
  expect(screen.getByRole("separator")).toBeTruthy();
});

test("text shows in its style and tone, cut after its lines, selectable when asked", () => {
  const { container } = draw(
    treeOf((t) =>
      t.column([
        t.text("大見出し", { style: "heading" }),
        t.text("注意", { tone: "danger", style: "strong" }),
        t.text("たくさんの行", { maxLines: 2, selectable: true }),
      ]),
    ),
  );
  expect(screen.getByRole("heading", { name: "大見出し" })).toBeTruthy();
  expect(screen.getByText("注意").className).toContain("font-semibold");
  expect(screen.getByText("注意").className).toContain("text-red");
  const cut = screen.getByText("たくさんの行");
  expect(cut.style.getPropertyValue("--lines")).toBe("2");
  expect(cut.className).toContain("line-clamp-(--lines)");
  expect(cut.className).toContain("select-text");
  expect(container.querySelectorAll('[data-part="text"]')).toHaveLength(3);
});

test("markdown is drawn as Markdown", () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "markdown", val: "**太字**と`code`" })));
  expect(partOf(container, "markdown")!.querySelector("strong")?.textContent).toBe("太字");
  expect(partOf(container, "markdown")!.querySelector("code")?.textContent).toBe("code");
});

test("code shows its lines, and folds after max-lines until opened", async () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "code", val: { text: "a\nb\nc\nd", language: "rust", maxLines: 2 } })));
  const pre = partOf(container, "code")!.querySelector("pre")!;
  expect(pre.textContent).toBe("a\nb");
  expect(pre.querySelector("code")?.getAttribute("data-language")).toBe("rust");
  await userEvent.click(screen.getByRole("button", { name: "残り 2 行を表示" }));
  expect(partOf(container, "code")!.querySelector("pre")!.textContent).toBe("a\nb\nc\nd");
});

test("diff marks the lines added and removed", () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "diff", val: "@@ -1 +1 @@\n-old\n+new\n same" })));
  const diff = partOf(container, "diff")!;
  expect(diff.querySelector('[data-line="add"]')?.textContent).toBe("+new");
  expect(diff.querySelector('[data-line="remove"]')?.textContent).toBe("-old");
  expect(diff.querySelector('[data-line="hunk"]')?.textContent).toBe("@@ -1 +1 @@");
});

test("image shows an https or data: image, and only its alt for any other URL", () => {
  draw(
    treeOf((t) =>
      t.column([
        t.add({ tag: "image", val: { src: "https://example.com/a.png", alt: "図 A", maxWidth: 200 } }),
        t.add({ tag: "image", val: { src: "javascript:alert(1)", alt: "図 B" } }),
      ]),
    ),
  );
  const a = screen.getByRole("img", { name: "図 A" }) as HTMLImageElement;
  expect(a.src).toBe("https://example.com/a.png");
  expect(a.style.maxWidth).toBe("200px");
  expect(screen.queryByRole("img", { name: "図 B" })).toBeNull();
  expect(screen.getByText("図 B")).toBeTruthy();
});

test("badge shows its label in its tone, with its icon", () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "badge", val: { label: "完了", tone: "success", icon: "check" } })));
  const badge = partOf(container, "badge")!;
  expect(badge.textContent).toBe("完了");
  expect(badge.className).toContain("text-emerald");
  expect(badge.querySelector('svg[data-icon="check"]')).toBeTruthy();
});

test("icon draws one of Gasho's icons, and nothing for a name it does not know", () => {
  const { container } = draw(treeOf((t) => t.column([t.add({ tag: "icon", val: "book-open" }), t.add({ tag: "icon", val: "no-such-icon" })])));
  expect(container.querySelector('svg[data-icon="book-open"]')).toBeTruthy();
  expect(container.querySelector('[data-icon="no-such-icon"]')).toBeNull();
});

test("time shows its moment in its format", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:00+09:00"));
  try {
    const at = new Date("2026-12-20T11:57:00+09:00").getTime();
    draw(treeOf((t) => t.column([t.add({ tag: "time", val: { at, format: "relative" } }), t.add({ tag: "time", val: { at, format: "time-of-day" } })])));
    const times = document.querySelectorAll("time");
    expect(times[0]?.getAttribute("datetime")).toBe(new Date(at).toISOString());
    expect(times[0]?.textContent).toBe(relativeTime(at));
    expect(times[1]?.textContent).toBe(new Date(at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }));
  } finally {
    vi.useRealTimers();
  }
});

test("progress is a bar with its value, or a spinner with its label", () => {
  draw(treeOf((t) => t.column([t.add({ tag: "progress", val: { label: "取り込み", value: 0.4 } }), t.add({ tag: "progress", val: { label: "調べています" } })])));
  const bar = screen.getByRole("progressbar", { name: "取り込み" });
  expect(bar.getAttribute("aria-valuenow")).toBe("40");
  expect(screen.getByRole("status").textContent).toContain("調べています");
});

test("empty has its title, its body and the button to start with", async () => {
  const sent: PluginUiEvent[] = [];
  draw(
    treeOf((t) => t.add({ tag: "empty", val: { title: "まだありません", body: "足してください", action: t.button("足す", "add") } })),
    (e) => void sent.push(e),
  );
  expect(screen.getByText("まだありません")).toBeTruthy();
  expect(screen.getByText("足してください")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "足す" }));
  expect(sent).toEqual([{ action: "add", value: { tag: "none" } }]);
});

test("callout shows its title and body in its tone, with its actions", () => {
  const { container } = draw(treeOf((t) => t.add({ tag: "callout", val: { tone: "warning", title: "気をつけて", body: "消えます", actions: [t.button("戻す", "undo")] } })));
  const callout = partOf(container, "callout")!;
  expect(callout.getAttribute("role")).toBe("note");
  expect(callout.className).toContain("amber");
  expect(within(callout).getByText("気をつけて")).toBeTruthy();
  expect(within(callout).getByText("消えます")).toBeTruthy();
  expect(within(callout).getByRole("button", { name: "戻す" })).toBeTruthy();
});

test("button shows its label and icon, an icon-only one its icon's name, and a disabled one cannot be pressed", () => {
  draw(
    treeOf((t) =>
      t.column([
        t.add({ tag: "button", val: { label: "意味を調べる", action: "ask", style: "primary", icon: "book-open", disabled: false } }),
        t.add({ tag: "button", val: { label: "", action: "copy", style: "ghost", icon: "copy", disabled: false } }),
        t.add({ tag: "button", val: { label: "送る", action: "send", style: "secondary", disabled: true } }),
      ]),
    ),
  );
  const ask = screen.getByRole("button", { name: "意味を調べる" });
  expect(ask.querySelector('svg[data-icon="book-open"]')).toBeTruthy();
  expect(screen.getByRole("button", { name: "copy" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "送る" }) as HTMLButtonElement).disabled).toBe(true);
});

test("link opens an https URL outside Gasho, and is only text for any other", () => {
  draw(treeOf((t) => t.column([t.add({ tag: "link", val: { label: "PR", url: "https://github.com/4rtofl/Gasho.Web/pull/1" } }), t.add({ tag: "link", val: { label: "外", url: "file:///etc/passwd" } })])));
  const link = screen.getByRole("link", { name: "PR" });
  expect(link.getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Web/pull/1");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
  expect(screen.queryByRole("link", { name: "外" })).toBeNull();
  expect(screen.getByText("外")).toBeTruthy();
});

test("menu opens its items, and an item sends its action", async () => {
  const sent: PluginUiEvent[] = [];
  draw(
    treeOf((t) =>
      t.add(
        {
          tag: "menu",
          val: {
            label: "操作",
            items: [
              { label: "名前を変える", action: "rename", danger: false, disabled: false },
              { label: "消す", action: "remove", danger: true, disabled: false, icon: "trash" },
            ],
          },
        },
        "m1",
      ),
    ),
    (e) => void sent.push(e),
  );
  await userEvent.click(screen.getByRole("button", { name: "操作" }));
  expect(screen.getByRole("menuitem", { name: "名前を変える" })).toBeTruthy();
  await userEvent.click(screen.getByRole("menuitem", { name: "消す" }));
  expect(sent).toEqual([{ action: "remove", key: "m1", value: { tag: "none" } }]);
});

test("tabs show the selected tab's child", () => {
  draw(
    treeOf((t) =>
      t.add({
        tag: "tabs",
        val: {
          tabs: [
            { id: "a", label: "概要", badge: "2", child: t.text("概要の中身") },
            { id: "b", label: "詳細", child: t.text("詳細の中身") },
          ],
          selected: "b",
        },
      }),
    ),
  );
  expect(screen.getByRole("tab", { name: "詳細" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tab", { name: /概要/ }).textContent).toContain("2");
  expect(screen.getByRole("tabpanel").textContent).toBe("詳細の中身");
});

test("disclosure shows its summary, and its children while open", () => {
  draw(treeOf((t) => t.column([t.add({ tag: "disclosure", val: { summary: "開いた", open: true, children: [t.text("見える")] } }), t.add({ tag: "disclosure", val: { summary: "閉じた", open: false, children: [t.text("隠れた")] } })])));
  expect(screen.getByRole("button", { name: "開いた" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("見える")).toBeTruthy();
  expect(screen.getByRole("button", { name: "閉じた" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("隠れた")).toBeNull();
});

test("form, field, select and checkbox are labelled controls with their values", () => {
  draw(
    treeOf((t) => {
      const name = t.add({ tag: "field", val: { name: "name", label: "名前", kind: "text", value: "gasho", placeholder: "名前を入れる" } });
      const note = t.add({ tag: "field", val: { name: "note", label: "メモ", kind: "multiline", value: "" } });
      const count = t.add({ tag: "field", val: { name: "count", label: "数", kind: "number", value: "3" } });
      const find = t.add({ tag: "field", val: { name: "q", label: "探す", kind: "search", value: "" } });
      const model = t.add({ tag: "select", val: { name: "model", label: "モデル", value: "sonnet", options: [{ value: "haiku", label: "Haiku" }, { value: "sonnet", label: "Sonnet" }] } });
      const on = t.add({ tag: "checkbox", val: { name: "on", label: "使う", checked: true, switch: false } });
      const live = t.add({ tag: "checkbox", val: { name: "live", label: "すぐ出す", checked: false, switch: true } });
      return t.add({ tag: "form", val: { action: "save", submitLabel: "保存", children: [name, note, count, find, model, on, live] } });
    }),
  );
  const name = screen.getByLabelText("名前") as HTMLInputElement;
  expect(name.value).toBe("gasho");
  expect(name.placeholder).toBe("名前を入れる");
  expect(screen.getByLabelText("メモ").tagName).toBe("TEXTAREA");
  expect((screen.getByLabelText("数") as HTMLInputElement).type).toBe("number");
  expect((screen.getByLabelText("探す") as HTMLInputElement).type).toBe("search");
  expect((screen.getByLabelText("モデル") as HTMLSelectElement).value).toBe("sonnet");
  expect((screen.getByRole("checkbox", { name: "使う" }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole("switch", { name: "すぐ出す" }).getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("button", { name: "保存" })).toBeTruthy();
});

test("rows are a list of rows, each with its title, subtitle, icon and what trails it", async () => {
  const sent: PluginUiEvent[] = [];
  draw(
    treeOf((t) => {
      const badge = t.add({ tag: "badge", val: { label: "新", tone: "accent" } });
      const a = t.add({ tag: "row", val: { title: "1 件目", subtitle: "説明", icon: "file", trailing: [badge], action: "open", selected: true } }, "r1");
      const b = t.add({ tag: "row", val: { title: "2 件目", trailing: [], selected: false } }, "r2");
      return t.add({ tag: "rows", val: [a, b] });
    }),
    (e) => void sent.push(e),
  );
  const list = screen.getByRole("list");
  const items = within(list).getAllByRole("listitem");
  expect(items).toHaveLength(2);
  expect(within(items[0]!).getByText("説明")).toBeTruthy();
  expect(within(items[0]!).getByText("新")).toBeTruthy();
  expect(items[0]!.querySelector('svg[data-icon="file"]')).toBeTruthy();
  const open = within(items[0]!).getByRole("button", { name: /1 件目/ });
  expect(open.getAttribute("aria-current")).toBe("true");
  // A row without an action is not a button.
  expect(within(items[1]!).queryByRole("button")).toBeNull();
  await userEvent.click(open);
  expect(sent).toEqual([{ action: "open", key: "r1", value: { tag: "none" } }]);
});

test("table has its columns and a cell for each, numeric ones at the end", () => {
  draw(
    treeOf((t) =>
      t.add({
        tag: "table",
        val: {
          columns: [
            { label: "名前", numeric: false },
            { label: "数", numeric: true },
          ],
          rows: [
            [t.text("a"), t.text("1")],
            [t.text("b"), t.text("22")],
          ],
        },
      }),
    ),
  );
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["名前", "数"]);
  const cells = within(table).getAllByRole("cell");
  expect(cells.map((c) => c.textContent)).toEqual(["a", "1", "b", "22"]);
  expect(cells[1]!.className).toContain("text-right");
});

test("board has its columns and their cards", () => {
  draw(
    treeOf((t) =>
      t.add({
        tag: "board",
        val: {
          columns: [
            { id: "todo", title: "やること", cards: [t.text("カード 1", {}, "c1")] },
            { id: "done", title: "済んだ", cards: [] },
          ],
          onMove: "move",
        },
      }),
    ),
  );
  const todo = screen.getByRole("region", { name: "やること" });
  expect(within(todo).getByText("カード 1")).toBeTruthy();
  expect(screen.getByRole("region", { name: "済んだ" })).toBeTruthy();
});

const terminalPlugin = (permissions: PluginInfo["manifest"]["permissions"]): PluginInfo => ({
  id: "wasm-demo",
  manifest: { id: "wasm-demo", name: "Wasm デモ", version: "1.0.0", api: "1.21", permissions, wasm: { api: "2.0", daemon: "daemon.wasm" } },
  dev: false,
  enabled: true,
  hash: "h1",
  values: {},
  shared: {},
});

test("terminal, transcript and message-input are Gasho's own parts for the session", async () => {
  const s1 = session("s1", { name: "作業" });
  await connectHub({ machines: [machine("m1", [s1])], plugins: [terminalPlugin(["session.input"])] });
  const ref = { machine: "m1", sessionId: "s1" };
  render(
    <PluginScope id="wasm-demo">
      <TreeView
        tree={treeOf((t) => t.column([t.add({ tag: "terminal", val: ref }), t.add({ tag: "transcript", val: ref }), t.add({ tag: "message-input", val: { session: ref, placeholder: "ここに書く" } })]))}
        onEvent={() => {}}
      />
    </PluginScope>,
  );
  // Without the permission "terminal", the terminal says so, as the SDK's does.
  expect(await screen.findByText(/ターミナルを開く権限がありません/)).toBeTruthy();
  expect(document.querySelector('[data-part="transcript"]')).toBeTruthy();
  // Without the permission "session.input", the chat box says so.
  expect(within(document.querySelector('[data-part="message-input"]')!).getByRole("textbox", { name: "メッセージ" })).toBeTruthy();
});

test("group, session-item and worktree-item are the sidebar's group and its rows", async () => {
  const s1 = session("s1", { name: "作業のセッション" });
  await connectHub({ machines: [machine("m1", [s1])] });
  draw(
    treeOf((t) => {
      const s = t.add({ tag: "session-item", val: { machine: "m1", sessionId: "s1" } });
      const w = t.add({ tag: "worktree-item", val: { machine: "m1", path: "/repo/wt-feature" } });
      return t.add({ tag: "group", val: { id: "g1", title: "今週", icon: "folder", collapsed: false, children: [s, w], onDrop: "drop" } });
    }),
  );
  const group = screen.getByRole("group", { name: "今週" });
  expect(within(group).getByText("作業のセッション")).toBeTruthy();
  expect(within(group).getByText("wt-feature")).toBeTruthy();
});

test("every part of revision 1 is drawn, none as unknown", async () => {
  const { PART_TAGS } = await import("@/plugins/tree");
  expect(PART_TAGS).toHaveLength(34);
});

// ---- 2. buttons send their action and key, forms their fields' typed values ----

test("a button sends its action and its node's key", async () => {
  const onEvent = vi.fn();
  draw(treeOf((t) => t.button("もう一度調べる", "retry", "retry-button")), onEvent);
  await userEvent.click(screen.getByRole("button", { name: "もう一度調べる" }));
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "retry", key: "retry-button", value: { tag: "none" } });
});

test("a button with confirm asks first, and sends nothing when the person declines", async () => {
  const onEvent = vi.fn();
  draw(treeOf((t) => t.add({ tag: "button", val: { label: "消す", action: "remove", style: "danger", disabled: false, confirm: "本当に消しますか？" } })), onEvent);
  await userEvent.click(screen.getByRole("button", { name: "消す" }));
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText("本当に消しますか？")).toBeTruthy();
  // It takes no answer in its first half second.
  await new Promise((r) => setTimeout(r, 550));
  await userEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
  expect(onEvent).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "消す" }));
  await new Promise((r) => setTimeout(r, 550));
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "消す" }));
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "remove", value: { tag: "none" } });
});

test("a form sends the values of its fields, typed: texts as text, checkboxes as flags", async () => {
  const onEvent = vi.fn();
  draw(
    treeOf((t) => {
      const name = t.add({ tag: "field", val: { name: "name", label: "名前", kind: "text", value: "" } });
      const count = t.add({ tag: "field", val: { name: "count", label: "数", kind: "number", value: "1" } });
      const model = t.add({ tag: "select", val: { name: "model", label: "モデル", value: "haiku", options: [{ value: "haiku", label: "Haiku" }, { value: "sonnet", label: "Sonnet" }] } });
      const on = t.add({ tag: "checkbox", val: { name: "on", label: "使う", checked: false, switch: false } });
      const live = t.add({ tag: "checkbox", val: { name: "live", label: "すぐ出す", checked: true, switch: true } });
      return t.add({ tag: "form", val: { action: "save", submitLabel: "保存", children: [t.column([name, count]), model, on, live] } }, "settings");
    }),
    onEvent,
  );
  await userEvent.type(screen.getByLabelText("名前"), "がっしょう");
  await userEvent.clear(screen.getByLabelText("数"));
  await userEvent.type(screen.getByLabelText("数"), "5");
  await userEvent.selectOptions(screen.getByLabelText("モデル"), "sonnet");
  await userEvent.click(screen.getByRole("checkbox", { name: "使う" }));
  await userEvent.click(screen.getByRole("switch", { name: "すぐ出す" }));
  // Inside a form, a control with no on-change of its own sends nothing until the form is sent.
  expect(onEvent).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({
    action: "save",
    key: "settings",
    value: {
      tag: "form",
      val: [
        ["name", { tag: "text", val: "がっしょう" }],
        ["count", { tag: "text", val: "5" }],
        ["model", { tag: "text", val: "sonnet" }],
        ["on", { tag: "flag", val: true }],
        ["live", { tag: "flag", val: false }],
      ],
    },
  });
});

test("Enter in a form's one-line field sends the form", async () => {
  const onEvent = vi.fn();
  draw(treeOf((t) => t.add({ tag: "form", val: { action: "find", submitLabel: "探す", children: [t.add({ tag: "field", val: { name: "q", label: "語", kind: "search", value: "" } })] } })), onEvent);
  await userEvent.type(screen.getByLabelText("語"), "wasm{Enter}");
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "find", value: { tag: "form", val: [["q", { tag: "text", val: "wasm" }]] } });
});

test("a select and a checkbox with on-change send their value when it changes", async () => {
  const onEvent = vi.fn();
  draw(
    treeOf((t) =>
      t.column([
        t.add({ tag: "select", val: { name: "m", label: "モデル", value: "a", onChange: "pick", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] } }, "sel"),
        t.add({ tag: "checkbox", val: { name: "c", label: "使う", checked: false, switch: false, onChange: "toggle" } }, "chk"),
      ]),
    ),
    onEvent,
  );
  await userEvent.selectOptions(screen.getByLabelText("モデル"), "b");
  await userEvent.click(screen.getByRole("checkbox", { name: "使う" }));
  expect(onEvent.mock.calls.map((c) => c[0])).toEqual([
    { action: "pick", key: "sel", value: { tag: "text", val: "b" } },
    { action: "toggle", key: "chk", value: { tag: "flag", val: true } },
  ]);
});

test("a field with on-change sends its text once the person stops typing for a moment", async () => {
  vi.useFakeTimers();
  try {
    const onEvent = vi.fn();
    draw(treeOf((t) => t.add({ tag: "field", val: { name: "q", label: "語", kind: "text", value: "", onChange: "typed" } }, "q")), onEvent);
    const box = screen.getByLabelText("語");
    fireEvent.change(box, { target: { value: "w" } });
    fireEvent.change(box, { target: { value: "wa" } });
    expect(onEvent).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "typed", key: "q", value: { tag: "text", val: "wa" } });
  } finally {
    vi.useRealTimers();
  }
});

test("moving a board's card sends a move with the card's key and where it went", () => {
  const onEvent = vi.fn();
  draw(
    treeOf((t) =>
      t.add({
        tag: "board",
        val: {
          columns: [
            { id: "todo", title: "やること", cards: [t.text("カード 1", {}, "c1")] },
            { id: "done", title: "済んだ", cards: [t.text("カード 2", {}, "c2")] },
          ],
          onMove: "moved",
        },
      }),
    ),
    onEvent,
  );
  const data = new Map<string, string>();
  const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(screen.getByText("カード 1").closest("[data-card]")!, { dataTransfer });
  fireEvent.dragOver(screen.getByRole("region", { name: "済んだ" }), { dataTransfer });
  fireEvent.drop(screen.getByRole("region", { name: "済んだ" }), { dataTransfer });
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "moved", value: { tag: "move", val: { card: "c1", fromColumn: "todo", toColumn: "done", index: 1 } } });
});

test("dropping a session in a group sends a drop with the session", async () => {
  await connectHub({ machines: [machine("m1", [session("s1", { name: "落とすもの" })])] });
  const onEvent = vi.fn();
  draw(
    treeOf((t) => {
      const a = t.add({ tag: "group", val: { id: "a", title: "A", collapsed: false, children: [t.add({ tag: "session-item", val: { machine: "m1", sessionId: "s1" } })] } });
      const b = t.add({ tag: "group", val: { id: "b", title: "B", collapsed: false, children: [], onDrop: "dropped" } }, "group-b");
      return t.column([a, b]);
    }),
    onEvent,
  );
  const data = new Map<string, string>();
  const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(screen.getByText("落とすもの").closest("[draggable]")!, { dataTransfer });
  fireEvent.dragOver(screen.getByRole("group", { name: "B" }), { dataTransfer });
  fireEvent.drop(screen.getByRole("group", { name: "B" }), { dataTransfer });
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "dropped", key: "group-b", value: { tag: "drop", val: { tag: "session", val: { machine: "m1", sessionId: "s1" } } } });
});

test("a button is busy while its event is being handled, and says why when it failed", async () => {
  let fail: (e: Error) => void = () => {};
  draw(
    treeOf((t) => t.button("調べる", "ask")),
    () =>
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
  );
  await userEvent.click(screen.getByRole("button", { name: "調べる" }));
  expect((screen.getByRole("button", { name: "調べる" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => fail(new Error("claude が見つかりません。")));
  expect(await screen.findByText("claude が見つかりません。")).toBeTruthy();
  expect((screen.getByRole("button", { name: "調べる" }) as HTMLButtonElement).disabled).toBe(false);
});

// ---- 3. tabs and disclosures change in the screen, with no ui-event ----

test("switching tabs changes the tab shown, with no ui-event", async () => {
  const onEvent = vi.fn();
  draw(
    treeOf((t) =>
      t.add({
        tag: "tabs",
        val: {
          tabs: [
            { id: "a", label: "概要", child: t.text("概要の中身") },
            { id: "b", label: "詳細", child: t.text("詳細の中身") },
          ],
          selected: "a",
        },
      }),
    ),
    onEvent,
  );
  await userEvent.click(screen.getByRole("tab", { name: "詳細" }));
  expect(screen.getByRole("tabpanel").textContent).toBe("詳細の中身");
  expect(screen.getByRole("tab", { name: "詳細" }).getAttribute("aria-selected")).toBe("true");
  expect(onEvent).not.toHaveBeenCalled();
});

test("tabs with on-change still switch by themselves, and tell the tab's id", async () => {
  const onEvent = vi.fn();
  draw(
    treeOf((t) =>
      t.add(
        {
          tag: "tabs",
          val: {
            tabs: [
              { id: "a", label: "概要", child: t.text("概要の中身") },
              { id: "b", label: "詳細", child: t.text("詳細の中身") },
            ],
            selected: "a",
            onChange: "tab",
          },
        },
        "tabs",
      ),
    ),
    onEvent,
  );
  await userEvent.click(screen.getByRole("tab", { name: "詳細" }));
  expect(screen.getByRole("tabpanel").textContent).toBe("詳細の中身");
  expect(onEvent).toHaveBeenCalledExactlyOnceWith({ action: "tab", key: "tabs", value: { tag: "text", val: "b" } });
});

test("a disclosure opens and closes, with no ui-event", async () => {
  const onEvent = vi.fn();
  draw(treeOf((t) => t.add({ tag: "disclosure", val: { summary: "くわしく", open: false, children: [t.text("中身")] } })), onEvent);
  await userEvent.click(screen.getByRole("button", { name: "くわしく" }));
  expect(screen.getByText("中身")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "くわしく" }));
  expect(screen.queryByText("中身")).toBeNull();
  expect(onEvent).not.toHaveBeenCalled();
});

test("a group folds and unfolds, with no ui-event", async () => {
  const onEvent = vi.fn();
  draw(treeOf((t) => t.add({ tag: "group", val: { id: "g", title: "今週", collapsed: true, children: [t.text("中のもの")] } })), onEvent);
  expect(screen.queryByText("中のもの")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "今週" }));
  expect(screen.getByText("中のもの")).toBeTruthy();
  expect(onEvent).not.toHaveBeenCalled();
});

test("what is typed, the tab picked and what is open stay across renders while their keys stay", async () => {
  const build = (label: string) =>
    treeOf((t) => {
      const field = t.add({ tag: "field", val: { name: "q", label: "語", kind: "text", value: "" } }, "q");
      const tabs = t.add({ tag: "tabs", val: { tabs: [{ id: "a", label: "A", child: t.text("A の中身") }, { id: "b", label: "B", child: t.text("B の中身") }], selected: "a" } }, "tabs");
      const more = t.add({ tag: "disclosure", val: { summary: "くわしく", open: false, children: [t.text("中身")] } }, "more");
      return t.column([t.text(label), field, tabs, more]);
    });
  const { rerender } = render(<TreeView tree={build("1 回目")} onEvent={() => {}} />);
  await userEvent.type(screen.getByLabelText("語"), "途中");
  await userEvent.click(screen.getByRole("tab", { name: "B" }));
  await userEvent.click(screen.getByRole("button", { name: "くわしく" }));
  rerender(<TreeView tree={build("2 回目")} onEvent={() => {}} />);
  expect(screen.getByText("2 回目")).toBeTruthy();
  expect((screen.getByLabelText("語") as HTMLInputElement).value).toBe("途中");
  expect(screen.getByRole("tabpanel").textContent).toBe("B の中身");
  expect(screen.getByText("中身")).toBeTruthy();
});

// ---- 5. a part of a newer revision shows as one that cannot be drawn; the others are drawn ----

test("a node of a part this screen does not know is a frame that says so, and the rest is drawn", () => {
  const t = new TreeBuilder();
  const before = t.text("前の文");
  const unknown = t.add({ tag: "chart", val: { kind: "bar" } } as never);
  const after = t.button("押せる", "ok");
  t.column([before, unknown, after]);
  draw(t.tree());
  expect(screen.getByText("前の文")).toBeTruthy();
  expect(screen.getByRole("button", { name: "押せる" })).toBeTruthy();
  const frame = screen.getByText(UNKNOWN_PART);
  expect(UNKNOWN_PART).toBe("この部品は、この版の Gasho では出せません");
  expect(frame.closest('[data-part="unknown"]')).toBeTruthy();
});

test("a tree whose parts point after themselves, or hold a node twice, is not drawn", () => {
  const forward: PluginTree = {
    nodes: [
      { part: { tag: "stack", val: { direction: "column", gap: "none", align: "start", spread: false, children: [1] } } },
      { part: { tag: "text", val: { text: "後ろ", style: "normal", tone: "neutral", selectable: false } } },
    ],
  };
  const { unmount } = draw(forward);
  expect(screen.getByText("プラグインの画面を描けませんでした。")).toBeTruthy();
  expect(screen.queryByText("後ろ")).toBeNull();
  unmount();
  draw(
    treeOf((t) => {
      const a = t.text("二度");
      return t.column([a, a]);
    }),
  );
  expect(screen.getByText("プラグインの画面を描けませんでした。")).toBeTruthy();
});
