// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A Japanese conversion in the chat box's editor (CodeMirror): the page changes nothing (the text, its looks, the
// selection) while the input method is writing, and the looks are made again once the word is written. The test DOM
// has no input method: a composition is played as CodeMirror sees one, by its events and by the count of changes it
// keeps (what view.composing reads), as CodeMirror's own handling of a change written into the page would make it.
import { act, render, screen } from "@testing-library/react";
import { EditorSelection, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { PromptInput } from "@/components/ui/prompt-input";
import { markdownLooks, whenComposed } from "@/lib/markdown-editor";

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
});

// The test DOM sends selectionchange as the selection is set, within CodeMirror's update (a browser sends it later), and
// CodeMirror cannot read it there. A composition here changes the selection by CodeMirror's transactions alone.
beforeAll(() => {
  document.addEventListener("selectionchange", (e) => e.stopImmediatePropagation(), true);
  // The test page never has the focus of the system: the editor would never count as being typed in.
  document.hasFocus = () => true;
});

/** CodeMirror's count of the changes of the composition (InputState.composing): -1 when none. */
const input = (view: EditorView) => (view as unknown as { inputState: { composing: number } }).inputState;

/** What the editor dispatches, as it dispatches it. */
function watch(view: EditorView): TransactionSpec[][] {
  const seen: TransactionSpec[][] = [];
  const dispatch = view.dispatch.bind(view) as (...specs: TransactionSpec[]) => void;
  view.dispatch = ((...specs: TransactionSpec[]) => {
    seen.push(specs);
    dispatch(...specs);
  }) as EditorView["dispatch"];
  return seen;
}

const fire = (view: EditorView, type: "compositionstart" | "compositionend") =>
  view.contentDOM.dispatchEvent(new Event(type, { bubbles: true }));

/** The input method writes `text` over from..to, as CodeMirror applies a change it reads in the page while composing. */
function compose(view: EditorView, from: number, to: number, text: string) {
  input(view).composing++;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: EditorSelection.cursor(from + text.length),
    userEvent: "input.type.compose",
  });
}

// Animation frames run when a test says so (frame): CodeMirror reads the page and measures in them.
let frames = new Map<number, FrameRequestCallback>();
let lastFrame = 0;
beforeEach(() => {
  frames = new Map();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => (frames.set(++lastFrame, run), lastFrame));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => void frames.delete(id));
});
afterEach(() => vi.restoreAllMocks());

/** The next animation frame, and the tasks queued in it. */
const frame = () =>
  act(async () => {
    const now = [...frames];
    frames = new Map();
    for (const [, run] of now) run(performance.now());
    await new Promise((done) => setTimeout(done));
  });
/** A turn of the event loop, before the next frame. */
const tick = () => act(() => new Promise<void>((done) => setTimeout(done)));
/** After CodeMirror's next measure, when what waits for a composition runs. */
const settled = async () => {
  await tick();
  await frame();
};

async function editor(doc: string) {
  const parent = document.body.appendChild(document.createElement("div"));
  const view = new EditorView({ parent, doc, selection: EditorSelection.cursor(doc.length), extensions: [markdownLooks] });
  views.push(view);
  view.focus();
  // CodeMirror tells the plugins of the focus 10 ms later.
  await act(() => new Promise((done) => setTimeout(done, 20)));
  await settled();
  return view;
}

test("a word composed next to formatted text leaves the looks as they are until it is written, and then hides the marks", async () => {
  // Right after the code's closing mark: its marks are shown.
  const view = await editor("`コード`");
  expect(view.contentDOM.textContent).toBe("`コード`");
  const seen = watch(view);

  fire(view, "compositionstart");
  compose(view, 5, 5, "にほんご");
  compose(view, 5, 9, "日本語");
  expect(view.contentDOM.textContent).toBe("`コード`日本語");
  expect(seen).toHaveLength(2);

  fire(view, "compositionend");
  input(view).composing = -1;
  // Not at once, nor before the frame in which CodeMirror reads what iOS writes into the page as the conversion ends:
  // a transaction then would throw that away.
  await tick();
  expect(seen).toHaveLength(2);
  expect(view.contentDOM.textContent).toBe("`コード`日本語");

  await settled();
  expect(seen).toHaveLength(3);
  expect(seen[2]).toEqual([{}]);
  expect(view.state.doc.toString()).toBe("`コード`日本語");
  expect(view.contentDOM.textContent).toBe("コード日本語");
});

test("a conversion that iOS ends and begins again between its parts is left alone until its last part is written", async () => {
  const view = await editor("**太字**");
  const seen = watch(view);

  fire(view, "compositionstart");
  compose(view, 6, 6, "にほんごを");
  fire(view, "compositionend");
  input(view).composing = -1;
  // The next part begins before the page has done anything: no word changed yet (view.composing is false).
  fire(view, "compositionstart");
  expect(view.composing).toBe(false);
  expect(view.compositionStarted).toBe(true);
  await settled();
  expect(seen).toHaveLength(1);

  // A change of the selection read meanwhile (the input method marks the part it converts) keeps the looks too.
  view.dispatch({ selection: EditorSelection.cursor(9) });
  expect(view.contentDOM.textContent).toBe("**太字**にほんごを");
  compose(view, 6, 10, "日本語");
  fire(view, "compositionend");
  input(view).composing = -1;
  await settled();
  expect(seen).toHaveLength(4);
  expect(view.contentDOM.textContent).toBe("太字日本語を");
});

test("what is asked of the editor while a word is composed waits for it to be written, in the order asked", async () => {
  const view = await editor("");
  const ran: string[] = [];
  whenComposed(view, () => ran.push("now"));
  expect(ran).toEqual(["now"]);

  fire(view, "compositionstart");
  whenComposed(view, () => ran.push("a"));
  whenComposed(view, () => ran.push("b"));
  await settled();
  expect(ran).toEqual(["now"]);
  // Asked after the composition, while the earlier ones still wait: after them.
  fire(view, "compositionend");
  input(view).composing = -1;
  whenComposed(view, () => ran.push("c"));
  expect(ran).toEqual(["now"]);
  await settled();
  expect(ran).toEqual(["now", "a", "b", "c"]);
});

test("a composition that CodeMirror ends without a compositionend: what waits runs after the next change", async () => {
  const view = await editor("");
  const ran: string[] = [];
  fire(view, "compositionstart");
  whenComposed(view, () => ran.push("a"));
  await settled();
  expect(ran).toEqual([]);
  input(view).composing = -1;
  await settled();
  expect(ran).toEqual([]);
  view.dispatch({ changes: { from: 0, insert: "a" } });
  await settled();
  expect(ran).toEqual(["a"]);
});

test("the chat box neither writes its text back nor changes the editor's attributes while a word is composed", async () => {
  const { container, rerender } = render(<PromptInput onSend={() => {}} placeholder="一" />);
  const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;
  const seen = watch(view);
  const placeholder = () => container.querySelector(".cm-placeholder")?.textContent;
  expect(placeholder()).toBe("一");

  view.focus();
  fire(view, "compositionstart");
  // The text typed goes to the box's store, and the box is drawn again: the store has the editor's text.
  act(() => compose(view, 0, 0, "/にほん"));
  act(() => compose(view, 0, 4, "/日本"));
  // A change of the box's props meanwhile (the list of "/" commands changes the attributes in the same way).
  rerender(<PromptInput onSend={() => {}} placeholder="二" />);
  await settled();
  expect(seen).toHaveLength(2);
  expect(view.state.doc.toString()).toBe("/日本");

  fire(view, "compositionend");
  input(view).composing = -1;
  await settled();
  expect(seen.length).toBeGreaterThan(2);
  expect(seen.slice(2).every((specs) => specs.every((s) => !s.changes && !s.selection))).toBe(true);
  expect(view.state.doc.toString()).toBe("/日本");
  act(() => view.dispatch({ changes: { from: 0, to: 3 } }));
  expect(placeholder()).toBe("二");
});

test("a ':' and a name being composed offer no emoji, and the Enter that ends the conversion puts none in", async () => {
  const sent: string[] = [];
  const { container } = render(<PromptInput onSend={(p) => void sent.push(p.text)} enterToSend />);
  const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;
  view.focus();
  await act(() => new Promise((done) => setTimeout(done, 20)));
  const emoji = () => screen.queryByRole("listbox", { name: "絵文字" });

  fire(view, "compositionstart");
  act(() => compose(view, 0, 0, ":ta"));
  act(() => compose(view, 0, 3, ":tad"));
  await settled();
  // Time for the list of emoji to be read.
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(emoji()).toBeNull();
  // The Enter that ends the conversion: Chrome's while composing, and Safari's after it (keyCode 229).
  const enter = (init: KeyboardEventInit) =>
    act(() => void view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
  enter({ isComposing: true });
  fire(view, "compositionend");
  input(view).composing = -1;
  enter({ keyCode: 229 });
  expect(view.state.doc.toString()).toBe(":tad");
  expect(sent).toEqual([]);

  // Once the word is written, the name is read as if typed.
  await settled();
  expect(await screen.findByRole("listbox", { name: "絵文字" })).toBeTruthy();
  expect(view.state.doc.toString()).toBe(":tad");
});
