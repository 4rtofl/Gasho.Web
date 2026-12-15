// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The lists above the chat box: the emoji of a ":" and a name typed after a space (4rtofl/Gasho.Epic#241), and the "/"
// commands, which draw their rows the same way.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { beforeAll, expect, test } from "vitest";
import { PromptInput, type PromptSubmit } from "@/components/ui/prompt-input";

beforeAll(() => {
  // The test DOM sends selectionchange as the selection is set, within CodeMirror's update (a browser sends it later),
  // and CodeMirror cannot read it there.
  document.addEventListener("selectionchange", (e) => e.stopImmediatePropagation(), true);
  // The test page never has the focus of the system: the editor would never count as being typed in.
  document.hasFocus = () => true;
});

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
const text = () => editor().state.doc.toString();

async function box(props: Partial<Parameters<typeof PromptInput>[0]> = {}): Promise<PromptSubmit[]> {
  const sent: PromptSubmit[] = [];
  render(<PromptInput onSend={(p) => void sent.push(p)} enterToSend {...props} />);
  editor().focus();
  // CodeMirror tells of the focus 10 ms later.
  await act(() => new Promise((done) => setTimeout(done, 20)));
  return sent;
}

/** `typed` written at the cursor, as keys write it, or the whole text with the cursor at its "|". */
function type(typed: string): void {
  const view = editor();
  act(() => {
    if (typed.includes("|")) {
      const caret = typed.indexOf("|");
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: typed.replace("|", "") }, selection: { anchor: caret } });
    } else {
      const at = view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: typed }, selection: { anchor: at + typed.length }, userEvent: "input.type" });
    }
  });
}

/** A key pressed in the box. */
function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => void editor().contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })));
}

const emojiList = () => screen.queryByRole("listbox", { name: "絵文字" });
const options = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>("[role=option]"));
const rows = (list: HTMLElement) => options(list).map((o) => o.textContent);
/** Once the list has gone (it fades out). */
const closed = () => waitFor(() => expect(emojiList()).toBeNull());

test("a ':' and a name in the middle of a sentence offer its emoji, and Enter puts the emoji in place of what was typed", async () => {
  const sent = await box();
  type("できた | ね");
  type(":tad");
  const list = await screen.findByRole("listbox", { name: "絵文字" });
  expect(rows(list)).toEqual(["🎉:tada:"]);
  expect(list.querySelector("[aria-selected=true]")?.textContent).toBe("🎉:tada:");

  press("Enter");
  expect(text()).toBe("できた 🎉 ね");
  expect(editor().state.selection.main.head).toBe("できた 🎉".length);
  await closed();
  expect(sent).toEqual([]);

  // With no list, Enter sends as before.
  press("Enter");
  expect(sent.map((p) => p.text)).toEqual(["できた 🎉 ね"]);
});

test("a ':' after something other than a space, or with one character after it, offers nothing, and Enter sends", async () => {
  const sent = await box();
  for (const typed of ["12:30", "https://example.com", "見て:tad", "これ :t"]) {
    type(`${typed}|`);
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(emojiList()).toBeNull();
  }
  press("Enter");
  expect(sent.map((p) => p.text)).toEqual(["これ :t"]);
});

test("↑↓ choose a row, Tab puts it, a press on a row puts it, and Esc closes the list until more is typed", async () => {
  const sent = await box();
  type(":smi");
  const list = await screen.findByRole("listbox", { name: "絵文字" });
  expect(rows(list).slice(0, 3)).toEqual(["😄:smile:", "😏:smirk:", "😃:smiley:"]);
  press("ArrowDown");
  press("ArrowDown");
  press("ArrowUp");
  press("Tab");
  expect(text()).toBe("😏");
  await closed();

  type(" :tad");
  fireEvent.click(options(await screen.findByRole("listbox", { name: "絵文字" }))[0]);
  expect(text()).toBe("😏 🎉");
  await closed();

  type(" :+1");
  await screen.findByRole("listbox", { name: "絵文字" });
  press("Escape");
  await closed();
  // Esc closed the list, and the Enter after it sends.
  press("Enter");
  expect(sent.map((p) => p.text)).toEqual(["😏 🎉 :+1"]);
});

test("a cursor moved back to a list closed by Esc, or into a ':' name, offers nothing, and Enter sends", async () => {
  const sent = await box();
  type("see :ok");
  await screen.findByRole("listbox", { name: "絵文字" });
  press("Escape");
  await closed();
  act(() => editor().dispatch({ selection: { anchor: 2 } }));
  act(() => editor().dispatch({ selection: { anchor: "see :ok".length } }));
  expect(emojiList()).toBeNull();
  press("Enter");

  type("OK :thumbsup: thanks|");
  act(() => editor().dispatch({ selection: { anchor: "OK :thu".length } }));
  expect(emojiList()).toBeNull();
  press("Enter");
  expect(sent.map((p) => p.text)).toEqual(["see :ok", "OK :thumbsup: thanks"]);
});

test("the '/' list still offers the commands, and Tab puts the first", async () => {
  const sent = await box({ commands: [{ name: "impl-review", description: "レビューする" }, { name: "issue-implement" }] });
  type("/impl");
  const list = await screen.findByRole("listbox", { name: "スキル" });
  expect(rows(list)).toEqual(["/impl-reviewレビューする", "/issue-implement"]);
  expect(emojiList()).toBeNull();
  press("Tab");
  expect(text()).toBe("/impl-review ");
  expect(sent).toEqual([]);
});
