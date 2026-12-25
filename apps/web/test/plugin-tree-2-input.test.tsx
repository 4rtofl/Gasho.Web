// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts of revision 2 that choose, open and type (4rtofl/Gasho.Web#442, 完了の条件 7 to 10): pickers, dialogs,
// popovers, tabs, disclosures, forms and their fields, and the drafts kept on the device.
import { act, fireEvent, screen, within } from "@testing-library/react";
import type { PluginField2, PluginForm2, PluginPicker } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { draftKeys, readDraft } from "@/plugins/tree/drafts";
import { draw2, HOST, later, tick } from "./draw-tree-2";
import { option, submit, Tree2, tree2 } from "./tree-build-2";

/** Whether the device is typed on with a finger. */
let touch = false;
beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  touch = false;
  const media = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((q) => (/pointer/.test(q) ? ({ ...media(q), matches: /coarse/.test(q) === touch, addEventListener() {}, removeEventListener() {} } as MediaQueryList) : media(q)));
  vi.useFakeTimers({ now: new Date("2026-12-20T12:00:00+09:00") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await tick(20);
};

// ---- 7. picker ----

const picker = (val: Partial<PluginPicker>) => tree2((t) => t.add("picker", { label: "選ぶ", onPick: "pick", options: ["bug", "feature", "docs"].map((v) => option(v)), ...val }, "p"));
const box = () => screen.getByRole("combobox");
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);
const pickOption = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("option", { name }));
  await tick(20);
};

test("7. a picker of one closes once one is picked, and sends its value", async () => {
  const { sent } = draw2(picker({}));
  await press("選ぶ");
  await pickOption("docs");
  expect(sent).toEqual([{ action: "pick", key: "p", value: { tag: "text", val: "docs" } }]);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("7. what is typed narrows the options by label and hint, and Enter picks the first", async () => {
  const { sent } = draw2(picker({ options: [option("bug", { hint: "不具合" }), option("docs"), option("feature")] }));
  await press("選ぶ");
  type(box(), "不具合");
  expect(options()).toHaveLength(1);
  type(box(), "FEA");
  expect(options()).toEqual(["feature"]);
  fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
  await tick();
  expect(sent).toEqual([]);
  fireEvent.keyDown(box(), { key: "Enter" });
  await tick();
  expect(sent.map((e) => e.value)).toEqual([{ tag: "text", val: "feature" }]);
});

test("7. a picker of several sends what is checked once it closes, only when that changed", async () => {
  const several = picker({ multiple: true, options: [option("bug", { checked: true }), option("feature"), option("docs")] });
  const { sent } = draw2(several);
  await press("選ぶ");
  expect(screen.queryByRole("button", { name: "反映する" })).toBeNull();
  await pickOption("docs");
  expect(screen.getByRole("listbox")).toBeTruthy();
  expect(sent).toEqual([]);
  expect(screen.getByRole("button", { name: "やめる" })).toBeTruthy();
  fireEvent.keyDown(box(), { key: "Escape" });
  await tick(20);
  expect(sent).toEqual([{ action: "pick", key: "p", value: { tag: "texts", val: ["bug", "docs"] } }]);
});

test("7. closed as it was, or with やめる, a picker of several sends nothing", async () => {
  const { sent } = draw2(picker({ multiple: true }));
  await press("選ぶ");
  await pickOption("docs");
  await pickOption("docs");
  fireEvent.keyDown(box(), { key: "Escape" });
  await tick(20);
  await press("選ぶ");
  await pickOption("bug");
  await press("やめる");
  expect(screen.queryByRole("listbox")).toBeNull();
  await press("選ぶ");
  await pickOption("bug");
  await press("反映する");
  expect(sent.map((e) => e.value)).toEqual([{ tag: "texts", val: ["bug"] }]);
});

test("7. a press outside a picker of several sends what is checked", async () => {
  const { sent } = draw2(picker({ multiple: true }));
  await press("選ぶ");
  await pickOption("bug");
  await tick(50);
  fireEvent.pointerDown(document.body, { button: 0 });
  fireEvent.click(document.body);
  await tick(20);
  expect(sent.map((e) => e.value)).toEqual([{ tag: "texts", val: ["bug"] }]);
});

test("7. on-search is told once the typing stops, what was checked stays through it, and Enter waits for its answer", async () => {
  const answer = later();
  const { sent, again } = draw2(picker({ multiple: true, onSearch: "search" }), { handle: (e) => (e.action === "search" ? answer.handle(e) : undefined) });
  await press("選ぶ");
  await pickOption("bug");
  type(box(), "r");
  type(box(), "rust");
  await tick(400);
  expect(sent).toEqual([{ action: "search", key: "p", value: { tag: "text", val: "rust" } }]);
  // Not told yet: Enter picks none.
  fireEvent.keyDown(box(), { key: "Enter" });
  await answer.ok();
  again(picker({ multiple: true, onSearch: "search", options: [option("rust-1")], busy: true }));
  fireEvent.keyDown(box(), { key: "Enter" });
  again(picker({ multiple: true, onSearch: "search", options: [option("rust-1")] }));
  fireEvent.keyDown(box(), { key: "Enter" });
  fireEvent.keyDown(box(), { key: "Escape" });
  await tick(20);
  expect(sent.at(-1)).toEqual({ action: "pick", key: "p", value: { tag: "texts", val: ["bug", "rust-1"] } });
});

test("7. what was typed last and not told yet is forgotten once the picker closes", async () => {
  const { sent } = draw2(picker({ onSearch: "search" }));
  await press("選ぶ");
  type(box(), "rust");
  await tick(100);
  fireEvent.keyDown(box(), { key: "Escape" });
  await tick(1000);
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(sent).toEqual([]);
});

test("7. a search that failed is no answer: Enter does not pick one of the options from before", async () => {
  const answer = later();
  const { sent } = draw2(picker({ onSearch: "search" }), { handle: answer.handle });
  await press("選ぶ");
  type(box(), "rust");
  await tick(400);
  await answer.fail("読めませんでした。");
  fireEvent.keyDown(box(), { key: "Enter" });
  await tick(20);
  expect(sent.map((e) => e.action)).toEqual(["search"]);
  expect(screen.getByRole("listbox")).toBeTruthy();
});

test("7. on-open is told, the options read then count as they are checked, and busy, more and error are said", async () => {
  const { sent, again } = draw2(picker({ multiple: true, options: [], onOpen: "open" }));
  await press("選ぶ");
  expect(sent).toEqual([{ action: "open", key: "p", value: { tag: "none" } }]);
  again(picker({ multiple: true, options: [], onOpen: "open", busy: true }));
  expect(screen.getByRole("status").textContent).toContain("読んでいます");
  again(picker({ multiple: true, options: [option("bug", { checked: true }), option("docs")], onOpen: "open", more: true, error: "一部を読めませんでした。" }));
  expect(screen.getByRole("option", { name: "bug" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText(/名前の続きを/)).toBeTruthy();
  expect(screen.getByText("一部を読めませんでした。")).toBeTruthy();
  fireEvent.keyDown(box(), { key: "Escape" });
  await tick(20);
  expect(sent).toHaveLength(1);
});

test("7. on-create offers to make what no option is called, after what else was checked", async () => {
  const { sent } = draw2(picker({ multiple: true, onCreate: "create" }));
  await press("選ぶ");
  type(box(), "Bug");
  expect(screen.queryByRole("option", { name: /作る/ })).toBeNull();
  await pickOption("bug");
  type(box(), "新しい");
  await pickOption("「新しい」を作る");
  await tick();
  expect(sent).toEqual([
    { action: "pick", key: "p", value: { tag: "texts", val: ["bug"] } },
    { action: "create", key: "p", value: { tag: "text", val: "新しい" } },
  ]);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("7. a disabled option is not picked, and the options show under their groups", async () => {
  const { sent } = draw2(picker({ options: [option("a", { group: "甲", disabled: true }), option("b", { group: "甲" }), option("c", { group: "乙" })] }));
  await press("選ぶ");
  await pickOption("a");
  expect(sent).toEqual([]);
  expect(within(screen.getByRole("listbox")).getByRole("group", { name: "甲" })).toBeTruthy();
  fireEvent.keyDown(box(), { key: "Enter" });
  await tick();
  expect(sent.map((e) => e.value)).toEqual([{ tag: "text", val: "b" }]);
});

// ---- 8. dialog, popover, tabs, disclosure ----

const dialog = (title: string, onClose?: string, key = title) =>
  tree2((t) => t.column([t.text("後ろ"), t.add("dialog", { title, children: [t.text("中身")], actions: [t.button("やめる", "cancel"), t.button("作る", "create", { style: "primary" })], ...(onClose ? { onClose } : {}) }, key)]));

test("8. a dialog is open while it is in the tree, and starts with no press, no key and no focus on its primary button", async () => {
  const { sent, again } = draw2(dialog("聞く", "close"));
  await tick(100);
  expect(screen.getByRole("dialog", { name: "聞く" })).toBeTruthy();
  expect(document.activeElement?.textContent).not.toBe("作る");
  fireEvent.click(screen.getByRole("button", { name: "作る" }));
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await tick(100);
  expect(sent).toEqual([]);
  await tick(400);
  fireEvent.click(screen.getByRole("button", { name: "作る" }));
  await tick();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["create", "close"]);
  // The plugin says when it goes.
  expect(screen.getByRole("dialog")).toBeTruthy();
  again(tree2((t) => t.text("後ろ")));
  await tick(20);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("8. without on-close, only a dialog's buttons close it", async () => {
  const { sent } = draw2(dialog("聞く"));
  await tick(600);
  expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await tick();
  expect(sent).toEqual([]);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("8. a dialog that takes the place of another takes no press in its first half second", async () => {
  const { sent, again } = draw2(dialog("一つめ"));
  await tick(600);
  again(dialog("二つめ"));
  await tick(100);
  fireEvent.click(screen.getByRole("button", { name: "作る" }));
  await tick(500);
  expect(sent).toEqual([]);
  // The same one, drawn again, goes on taking presses.
  again(dialog("二つめ（続き）", undefined, "二つめ"));
  fireEvent.click(screen.getByRole("button", { name: "作る" }));
  await tick();
  expect(sent.map((e) => e.action)).toEqual(["create"]);
});

test("8. of several dialogs in a view the last shows; those of other views come one after the other", async () => {
  const first = draw2(tree2((t) => t.column([t.add("dialog", { title: "甲" }, "a"), t.add("dialog", { title: "乙" }, "b")])));
  draw2(dialog("丙"));
  await tick(20);
  expect(screen.getAllByRole("dialog").map((d) => d.getAttribute("aria-label") ?? within(d).getByRole("heading").textContent)).toEqual(["乙"]);
  first.again(tree2((t) => t.text("済んだ")));
  await tick(20);
  expect(screen.getByRole("dialog", { name: "丙" })).toBeTruthy();
});

const popover = (more: object = {}) =>
  tree2((t) => {
    const check = t.add("checkbox", { name: "c", label: "印", onChange: "check" });
    const form = t.add("form", { submits: [submit("送る", "send")], children: [t.add("field", { name: "q", label: "語" })] });
    t.add("popover", { label: "くわしく", onOpen: "open", children: [t.button("決める", "ok"), check, form], ...more }, "pop");
  });

test.each([
  ["a press", () => press("決める")],
  ["a form", () => press("送る")],
])("8. a popover closes once %s in it was done", async (_, act) => {
  const { sent } = draw2(popover());
  await press("くわしく");
  expect(sent[0]).toEqual({ action: "open", key: "pop", value: { tag: "none" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "印" }));
  await tick(20);
  expect(screen.getByRole("dialog", { name: "くわしく" })).toBeTruthy();
  await act();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("8. a popover stays when what is in it failed, and with stay-open", async () => {
  const drawn = draw2(popover(), {
    handle: (e) => {
      if (e.action === "ok") throw new Error("できませんでした。");
    },
  });
  await press("くわしく");
  await press("決める");
  expect(within(screen.getByRole("dialog")).getByText("できませんでした。")).toBeTruthy();
  drawn.unmount();
  draw2(popover({ stayOpen: true }));
  await press("くわしく");
  await press("決める");
  expect(screen.getByRole("dialog")).toBeTruthy();
});

const threeTabs = (selected: string) =>
  tree2((t) => t.add("tabs", { tabs: ["a", "b", "c"].map((id) => ({ id, label: `札 ${id}` })), selected, onChange: "tab" }, "t"));
const tabShown = () => screen.getByRole("tab", { selected: true }).textContent;
const pickTab = (id: string) => fireEvent.click(screen.getByRole("tab", { name: `札 ${id}` }));
const valuesOf = (sent: { value: unknown }[]) => sent.map((e) => (e.value as { val: unknown }).val);

test("8. a tab picked while another is told shows at once, and the last one is told after it", async () => {
  const answer = later();
  const { sent } = draw2(threeTabs("a"), { handle: answer.handle });
  pickTab("b");
  pickTab("a");
  pickTab("c");
  expect(tabShown()).toBe("札 c");
  expect(valuesOf(sent)).toEqual(["b"]);
  await answer.ok();
  expect(valuesOf(sent)).toEqual(["b", "c"]);
  // Back at the one that is told: there is nothing more to tell.
  pickTab("b");
  pickTab("c");
  await answer.ok();
  expect(valuesOf(sent)).toEqual(["b", "c"]);
  expect(tabShown()).toBe("札 c");
});

test("8. the last tab is told also when the one before failed, or the view went", async () => {
  const answer = later();
  const { sent, unmount } = draw2(threeTabs("a"), { handle: answer.handle });
  pickTab("b");
  pickTab("c");
  await answer.fail("だめでした。");
  expect(valuesOf(sent)).toEqual(["b", "c"]);
  pickTab("a");
  unmount();
  await answer.ok();
  expect(valuesOf(sent)).toEqual(["b", "c", "a"]);
});

test("8. a tab that on-change told may come back as the selected one without taking the one picked since; another takes its place", async () => {
  const { again } = draw2(threeTabs("a"));
  pickTab("b");
  await tick();
  pickTab("c");
  await tick();
  again(threeTabs("b"));
  expect(tabShown()).toBe("札 c");
  again(threeTabs("c"));
  expect(tabShown()).toBe("札 c");
  again(threeTabs("a"));
  expect(tabShown()).toBe("札 a");
});

test("8. a disclosure closed while its opening is told stays closed, and that is told after it", async () => {
  const answer = later();
  const log = (open: boolean) => tree2((t) => t.add("disclosure", { summary: "ログ", open, children: [t.text("中身")], onToggle: "toggle" }, "d"));
  const { sent, again } = draw2(log(false), { handle: answer.handle });
  const toggle = () => fireEvent.click(screen.getByRole("button", { name: "ログ" }));
  toggle();
  toggle();
  expect(valuesOf(sent)).toEqual([true]);
  again(log(true));
  expect(screen.queryByText("中身")).toBeNull();
  await answer.ok();
  expect(valuesOf(sent)).toEqual([true, false]);
  again(log(false));
  expect(screen.queryByText("中身")).toBeNull();
  await answer.ok();
  // Not the person's doing any more: as the plugin says.
  again(log(true));
  expect(screen.getByText("中身")).toBeTruthy();
});

test("8. a tab without its part yet tells on-change and shows it when it comes", async () => {
  const tabs = (child: boolean) => tree2((t) => t.add("tabs", { tabs: [{ id: "a", label: "甲", child: t.text("甲の中") }, { id: "b", label: "乙", ...(child ? { child: t.text("乙の中") } : {}) }], selected: "a", onChange: "tab" }, "t"));
  const { sent, again } = draw2(tabs(false));
  fireEvent.keyDown(screen.getByRole("tab", { name: "甲" }), { key: "ArrowRight" });
  await tick();
  expect(sent).toEqual([{ action: "tab", key: "t", value: { tag: "text", val: "b" } }]);
  expect(screen.getByRole("tab", { name: "乙" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel").textContent).not.toContain("甲の中");
  again(tabs(true));
  expect(screen.getByRole("tabpanel").textContent).toBe("乙の中");
});

test("8. a disclosure shows what trails it also when closed, and tells whether it is open", async () => {
  const { sent } = draw2(tree2((t) => t.add("disclosure", { summary: "ログ", trailing: [t.button("写す", "copy")], children: [t.text("中身")], onToggle: "toggle" }, "d")));
  await press("写す");
  expect(screen.queryByText("中身")).toBeNull();
  await press("ログ");
  expect(screen.getByText("中身")).toBeTruthy();
  await press("ログ");
  expect(sent.map((e) => [e.action, e.value])).toEqual([
    ["copy", { tag: "none" }],
    ["toggle", { tag: "flag", val: true }],
    ["toggle", { tag: "flag", val: false }],
  ]);
});

test("8. a disclosure has a small round picture before its words, which goes when it cannot be loaded", () => {
  const { again } = draw2(tree2((t) => t.add("disclosure", { summary: "4rna", image: "https://example.com/a.png", children: [t.text("中身")] }, "d")));
  const button = screen.getByRole("button", { name: "4rna" });
  const picture = button.querySelector("img")!;
  expect(picture.getAttribute("src")).toBe("https://example.com/a.png");
  expect(picture.className).toContain("rounded-full");
  fireEvent.error(picture);
  expect(button.querySelector("img")).toBeNull();
  again(tree2((t) => t.add("disclosure", { summary: "4rna", image: "javascript:alert(1)", children: [t.text("中身")] }, "d")));
  expect(button.querySelector("img")).toBeNull();
});

// 21 of 4rtofl/Gasho.Web#443.
test("21. the button of a menu, a picker and a popover with a label has a mark that it opens something; one of an icon alone has none", () => {
  const kinds = { menu: { entries: [] }, picker: { onPick: "pick", options: [] }, popover: { children: [] } };
  const marked = (label: string) => {
    const { unmount } = draw2(tree2((t) => t.row(Object.entries(kinds).map(([tag, val]) => t.add(tag as "menu", { ...val, label, icon: "star", tooltip: `${tag} を開く` } as object)))));
    const marks = Object.keys(kinds).map((tag) => {
      const button = document.querySelector(`[data-part="${tag}"] button`)!;
      const last = button.lastElementChild!;
      return last.getAttribute("data-opens") !== null && last.getAttribute("aria-hidden") === "true";
    });
    unmount();
    return marks;
  };
  expect(marked("レビューする")).toEqual([true, true, true]);
  expect(marked("")).toEqual([false, false, false]);
});

// ---- 9. forms and fields ----

type FieldVal = Partial<PluginField2>;
const form = (val: Partial<PluginForm2>, fields: FieldVal[] = [{ name: "q", label: "語" }]) =>
  tree2((t) => t.add("form", { submits: [submit("送る", "send")], ...val, children: fields.map((f) => t.add("field", f, f.name)) }, "f"));

test("9. the buttons of a form of one field stay the form's own, and do not go to a field of a popover beside them", async () => {
  const { sent } = draw2(
    tree2((t) => {
      const inside = t.add("field", { name: "more", label: "細かい条件" }, "more");
      const popover = t.add("popover", { label: "条件", children: [inside] }, "pop");
      t.add("form", { submits: [submit("探す", "find")], trailing: [popover], children: [t.add("field", { name: "q", label: "語" }, "q")] }, "f");
    }),
  );
  type(field("語"), "猫");
  await press("条件");
  expect(field("細かい条件")).toBeTruthy();
  expect(screen.getAllByText("探す")).toHaveLength(1);
  await press("条件");
  await press("探す");
  expect(sent.at(-1)).toMatchObject({ action: "find", key: "f", value: { tag: "form", val: [["q", { tag: "text", val: "猫" }], ["more", { tag: "text", val: "" }]] } });
});

test("9. a form sends all its values with the action of the button pressed", async () => {
  const { sent } = draw2(
    tree2((t: Tree2) => {
      const c = [t.add("field", { name: "q", label: "語", value: "はじめ" }), t.add("select", { name: "m", label: "モデル", options: [{ value: "a", label: "A", disabled: false }, { value: "b", label: "B", disabled: false }], value: "a" }), t.add("checkbox", { name: "on", label: "使う" })];
      const cancel = t.button("やめる", "cancel");
      t.add("form", { children: [t.row(c)], submits: [submit("送る", "send"), submit("下書きにする", "draft", { style: "secondary" }), submit("消す", "remove", { confirm: { text: "消しますか？" } })], trailing: [cancel] }, "f");
    }),
  );
  type(field("語"), "打った");
  fireEvent.change(screen.getByLabelText("モデル"), { target: { value: "b" } });
  await press("下書きにする");
  expect(sent).toEqual([{ action: "draft", key: "f", value: { tag: "form", val: [["q", { tag: "text", val: "打った" }], ["m", { tag: "text", val: "b" }], ["on", { tag: "flag", val: false }]] } }]);
  await press("消す");
  expect(sent).toHaveLength(1);
  await tick(600);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "消す" }));
  await tick();
  expect(sent.at(-1)!.action).toBe("remove");
});

const enter = (on: Element, more: object = {}) => fireEvent.keyDown(on, { key: "Enter", ...more });

test("9. submit-on says which keys send a form, and never while a word is converted", async () => {
  const fields: FieldVal[] = [{ name: "q", label: "語" }, { name: "body", label: "本文", kind: "multiline" }];
  const count = async (submitOn: PluginForm2["submitOn"], act: () => void) => {
    const { sent, unmount } = draw2(form({ submitOn }, fields));
    act();
    await tick();
    unmount();
    return sent.length;
  };
  expect(await count("button", () => enter(field("語")))).toBe(0);
  expect(await count("button", () => enter(field("本文"), { metaKey: true }))).toBe(0);
  expect(await count("enter", () => enter(field("語")))).toBe(1);
  expect(await count("enter", () => enter(field("本文")))).toBe(1);
  expect(await count("enter", () => enter(field("本文"), { shiftKey: true }))).toBe(0);
  expect(await count("enter", () => enter(field("本文"), { isComposing: true }))).toBe(0);
  expect(await count("enter", () => enter(field("語"), { keyCode: 229 }))).toBe(0);
  expect(await count("mod-enter", () => enter(field("本文")))).toBe(0);
  expect(await count("mod-enter", () => enter(field("語")))).toBe(0);
  expect(await count("mod-enter", () => enter(field("本文"), { metaKey: true }))).toBe(1);
  expect(await count("mod-enter", () => enter(field("語"), { ctrlKey: true }))).toBe(1);
  expect(await count("mod-enter", () => enter(field("本文"), { ctrlKey: true, isComposing: true }))).toBe(0);
  touch = true;
  expect(await count("enter", () => enter(field("本文")))).toBe(0);
  expect(await count("enter", () => enter(field("語")))).toBe(1);
});

test("9. while a form is sent its fields can be typed in, and reset takes only what was sent", async () => {
  const answer = later();
  const { sent } = draw2(form({ reset: true, submitOn: "enter" }, [{ name: "q", label: "語" }, { name: "r", label: "別", value: "元" }]), { handle: answer.handle });
  type(field("語"), "一つめ");
  type(field("別"), "変えた");
  enter(field("語"));
  await tick();
  expect((screen.getByRole("button", { name: "送る" }) as HTMLButtonElement).disabled).toBe(true);
  expect(field("語").disabled).toBe(false);
  type(field("語"), "一つめ二つめ");
  enter(field("語"));
  await tick();
  expect(sent).toHaveLength(1);
  await answer.ok();
  expect(field("語").value).toBe("二つめ");
  expect(field("別").value).toBe("元");
});

test("9. a word being converted when the answer comes is left alone, and what was sent goes once it is converted", async () => {
  const answer = later();
  const { sent } = draw2(form({ reset: true, submitOn: "enter" }, [{ name: "q", label: "語", keepDraft: true, onEdit: "edit" }]), { handle: (e) => (e.action === "edit" ? undefined : answer.handle(e)) });
  type(field("語"), "一つめ");
  enter(field("語"));
  await tick();
  fireEvent.compositionStart(field("語"));
  type(field("語"), "一つめに");
  await answer.ok();
  expect(field("語").value).toBe("一つめに");
  type(field("語"), "一つめに番");
  expect(field("語").value).toBe("一つめに番");
  fireEvent.compositionEnd(field("語"));
  await tick();
  expect(field("語").value).toBe("に番");
  expect(readDraft(HOST, "q")).toBe("に番");
  expect(sent.filter((e) => e.action === "edit").at(-1)?.value).toEqual({ tag: "flag", val: true });
});

test("9. a conversion given up after the answer leaves nothing of what was sent", async () => {
  const answer = later();
  const { sent } = draw2(form({ reset: true, submitOn: "enter" }, [{ name: "q", label: "語", keepDraft: true, onEdit: "edit" }]), { handle: (e) => (e.action === "edit" ? undefined : answer.handle(e)) });
  type(field("語"), "一つめ");
  enter(field("語"));
  await tick();
  fireEvent.compositionStart(field("語"));
  type(field("語"), "一つめに");
  await answer.ok();
  type(field("語"), "一つめ");
  fireEvent.compositionEnd(field("語"));
  await tick();
  expect(field("語").value).toBe("");
  expect(readDraft(HOST, "q")).toBeUndefined();
  expect(sent.filter((e) => e.action === "edit").at(-1)?.value).toEqual({ tag: "flag", val: false });
});

test("9. a form that failed keeps what was typed and says why", async () => {
  const answer = later();
  draw2(form({ reset: true }), { handle: answer.handle });
  type(field("語"), "消さないで");
  await press("送る");
  await answer.fail("送れませんでした。");
  expect(field("語").value).toBe("消さないで");
  expect(screen.getByRole("alert").textContent).toBe("送れませんでした。");
});

test("9. a number outside its range is not sent, and the field says why", async () => {
  const { sent } = draw2(form({}, [{ name: "n", label: "数", kind: "number", value: "3", min: 1, max: 5 }]));
  type(field("数"), "9");
  await press("送る");
  expect(sent).toEqual([]);
  expect(screen.getByText("1 から 5 までの数にしてください。")).toBeTruthy();
  expect(field("数").getAttribute("aria-invalid")).toBe("true");
  type(field("数"), "1.5");
  await press("送る");
  expect(sent).toHaveLength(1);
});

test("9. a field shows its hint or what is wrong, is read by its placeholder without a label, and takes no more than its length", () => {
  draw2(
    tree2((t) =>
      t.column([
        t.add("field", { name: "a", label: "題", hint: "短く", maxLength: 3 }),
        t.add("field", { name: "b", label: "", placeholder: "本文を書く", error: "空です", hint: "出ない" }),
        t.add("field", { name: "c", label: "止めた", disabled: true }),
        t.add("field", { name: "d", label: "期限", kind: "date", value: "2026-12-24" }),
      ]),
    ),
  );
  expect(document.getElementById(field("題").getAttribute("aria-describedby")!)!.textContent).toBe("短く");
  type(field("題"), "12345");
  expect(field("題").value).toBe("123");
  const b = screen.getByRole("textbox", { name: "本文を書く" });
  expect(document.getElementById(b.getAttribute("aria-describedby")!)!.textContent).toBe("空です");
  expect(screen.queryByText("出ない")).toBeNull();
  expect(field("止めた").disabled).toBe(true);
  expect(field("期限").type).toBe("date");
});

const changing = (value = "", more: FieldVal = {}) => tree2((t) => t.add("field", { name: "q", label: "語", value, onChange: "typed", ...more }, "q"));

test("9. on-change is told when the typing stops, when the field is left and when the view goes", async () => {
  const { sent, unmount } = draw2(changing());
  type(field("語"), "a");
  await tick(600);
  type(field("語"), "ab");
  fireEvent.blur(field("語"));
  await tick();
  type(field("語"), "abc");
  unmount();
  expect(sent.map((e) => e.value)).toEqual(["a", "ab", "abc"].map((val) => ({ tag: "text", val })));
  await tick(1000);
  expect(sent).toHaveLength(3);
});

test("9. a text that on-change sent may come back as the value without taking what was typed since", async () => {
  const { again } = draw2(changing());
  type(field("語"), "wa");
  await tick(600);
  type(field("語"), "wasm");
  again(changing("wa"));
  expect(field("語").value).toBe("wasm");
  // Another value than the last render's does take its place.
  again(changing("plugin"));
  expect(field("語").value).toBe("plugin");
});

test("9. what is typed while on-change is on its way is told after it, only the last", async () => {
  const answer = later();
  const { sent } = draw2(changing(), { handle: answer.handle });
  type(field("語"), "a");
  await tick(600);
  type(field("語"), "ab");
  await tick(600);
  type(field("語"), "abc");
  await tick(600);
  expect(sent).toHaveLength(1);
  await answer.ok();
  await tick();
  expect(sent.map((e) => e.value)).toEqual([{ tag: "text", val: "a" }, { tag: "text", val: "abc" }]);
});

test("9. a value from the plugin waits until the word is converted", async () => {
  const { again } = draw2(changing());
  const el = field("語");
  fireEvent.compositionStart(el);
  type(el, "にほ");
  again(changing("プラグイン"));
  expect(field("語").value).toBe("にほ");
  fireEvent.compositionEnd(el);
  await tick();
  expect(field("語").value).toBe("プラグイン");
});

test("9. on-edit is told when writing starts and when the field is emptied, and again after it was sent", async () => {
  const { sent } = draw2(form({ reset: true }, [{ name: "q", label: "語", onEdit: "edit" }]));
  const edits = () => sent.filter((e) => e.action === "edit").map((e) => (e.value as { val: boolean }).val);
  type(field("語"), "a");
  type(field("語"), "ab");
  await tick();
  expect(edits()).toEqual([true]);
  type(field("語"), "");
  await tick();
  type(field("語"), "c");
  await tick();
  expect(edits()).toEqual([true, false, true]);
  await press("送る");
  type(field("語"), "d");
  await tick();
  expect(edits()).toEqual([true, false, true, true]);
});

test("9. a multiline field is as high as its text", () => {
  draw2(form({}, [{ name: "body", label: "本文", kind: "multiline" }]));
  const el = field("本文") as unknown as HTMLTextAreaElement;
  expect(el.style.getPropertyValue("field-sizing") || el.style.height || el.dataset.grows).toBeTruthy();
});

test("9. autofocus is ready to type in when it appears, and takes no focus from another field being typed in", async () => {
  const { again } = draw2(tree2((t) => t.column([t.text("前")])));
  again(tree2((t) => t.column([t.text("前"), t.add("field", { name: "q", label: "語", autofocus: true }, "q")])));
  await tick(20);
  expect(document.activeElement).toBe(field("語"));
  const other = document.body.appendChild(document.createElement("textarea"));
  act(() => other.focus());
  again(tree2((t) => t.column([t.text("前"), t.add("field", { name: "r", label: "別", autofocus: true }, "r")])));
  await tick(20);
  expect(document.activeElement).toBe(other);
  other.remove();
});

// ---- 10. drafts ----

const draftForm = (value = "", key = "body") => tree2((t) => t.add("form", { submits: [submit("送る", "send")], reset: true, children: [t.add("field", { name: "body", label: "本文", value, keepDraft: true }, key)] }));

test("10. a draft stays on the device across views, for the plugin, the view, what it is of and the key", async () => {
  const s1 = { ...HOST, machine: "m1", sessionId: "s1" };
  const one = draw2(draftForm(), { host: s1 });
  type(field("本文"), "書きかけ");
  one.unmount();
  expect(draftKeys(s1)).toEqual(["body"]);
  const two = draw2(draftForm(), { host: { ...s1 } });
  expect(field("本文").value).toBe("書きかけ");
  two.unmount();
  for (const [host, key] of [[{ ...s1, sessionId: "s2" }, "body"], [{ ...s1, view: "other" }, "body"], [{ ...s1, plugin: "other" }, "body"], [s1, "body-2"]] as const) {
    const other = draw2(draftForm("", key), { host });
    expect(field("本文").value).toBe("");
    other.unmount();
  }
});

test("10. a draft goes once it was sent, also when the view was gone by the answer", async () => {
  const answer = later();
  const { unmount } = draw2(draftForm(), { handle: answer.handle });
  type(field("本文"), "送る文");
  await press("送る");
  expect(draftKeys(HOST)).toEqual(["body"]);
  unmount();
  await answer.ok();
  expect(draftKeys(HOST)).toEqual([]);
});

test("10. a draft that was not sent, or was written on after, stays", async () => {
  const answer = later();
  const { unmount } = draw2(draftForm(), { handle: answer.handle });
  type(field("本文"), "送る文");
  await press("送る");
  await answer.fail("だめでした。");
  expect(draftKeys(HOST)).toEqual(["body"]);
  await press("送る");
  type(field("本文"), "送る文と続き");
  await answer.ok();
  unmount();
  draw2(draftForm());
  expect(field("本文").value).toBe("と続き");
});

test("10. a draft shows in place of the value until the plugin gives another, and is told newest first", async () => {
  const { again, unmount } = draw2(draftForm("元"));
  type(field("本文"), "下書き");
  unmount();
  const second = draw2(draftForm("元"));
  expect(field("本文").value).toBe("下書き");
  second.again(draftForm("別の文"));
  expect(field("本文").value).toBe("別の文");
  expect(draftKeys(HOST)).toEqual([]);
  second.unmount();
  for (const k of ["a", "b", "c"]) {
    const d = draw2(draftForm("", k));
    type(field("本文"), k);
    d.unmount();
    await tick(10);
  }
  expect(draftKeys(HOST)).toEqual(["c", "b", "a"]);
  expect(again).toBeTruthy();
});

test("10. an emptied draft is none", () => {
  draw2(draftForm());
  type(field("本文"), "a");
  type(field("本文"), "");
  expect(draftKeys(HOST)).toEqual([]);
});

// ---- 14. failures of what is chosen ----

test("14. a select, a checkbox and a picker go back when they failed, and say why", async () => {
  draw2(
    tree2((t) =>
      t.column([
        t.add("select", { name: "m", label: "モデル", options: [{ value: "a", label: "A", disabled: false }, { value: "b", label: "B", disabled: false }], value: "a", onChange: "model" }, "m"),
        t.add("checkbox", { name: "on", label: "使う", onChange: "on" }, "on"),
        t.add("picker", { label: "選ぶ", options: [option("a", { checked: true }), option("b")], onPick: "pick" }, "p"),
      ]),
    ),
    {
      handle: (e) => {
        throw new Error(`${e.action} はだめでした。`);
      },
    },
  );
  fireEvent.change(screen.getByLabelText("モデル"), { target: { value: "b" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "使う" }));
  await press("選ぶ");
  await pickOption("b");
  await tick();
  expect((screen.getByLabelText("モデル") as HTMLSelectElement).value).toBe("a");
  expect((screen.getByRole("checkbox", { name: "使う" }) as HTMLInputElement).checked).toBe(false);
  expect(screen.getAllByRole("alert").map((a) => [a.closest("[data-part]")!.getAttribute("data-part"), a.textContent])).toEqual([
    ["select", "model はだめでした。"],
    ["checkbox", "on はだめでした。"],
    ["picker", "pick はだめでした。"],
  ]);
  await press(/選ぶ/);
  expect(screen.getByRole("option", { name: "a" }).getAttribute("aria-selected")).toBe("true");
});

test("14. a checkbox on its way takes no second press", async () => {
  const answer = later();
  const { sent } = draw2(tree2((t) => t.add("checkbox", { name: "on", label: "使う", onChange: "on" })), { handle: answer.handle });
  const el = screen.getByRole("checkbox") as HTMLInputElement;
  fireEvent.click(el);
  fireEvent.click(el);
  await tick();
  expect(sent).toHaveLength(1);
  expect(el.checked).toBe(true);
  await answer.ok();
  expect(el.checked).toBe(true);
});

