// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What flips the session screen's pages by touch, and what does not (4rtofl/Gasho.Epic#1527): one finger sideways on
// the conversation does; on an image opened large, on code or a table that scrolls sideways, or with two fingers, the
// page stays. And a tick whose turn goes away under the pointer leaves the screen as it is.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { pendingOf, removePending } from "@/lib/pending";
import { transcriptKey } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

// Motion reduced, as in session-pages.test.tsx. And the one rule of the page's CSS the swipe reads: the test DOM has
// none of Tailwind's.
beforeEach(() => {
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
  const css = document.createElement("style");
  css.textContent = ".overflow-x-auto { overflow-x: auto; }";
  document.head.append(css);
  return () => css.remove();
});
afterEach(() => {
  vi.unstubAllGlobals();
  const key = transcriptKey("m1", "s1");
  for (const p of pendingOf(key)) removePending(key, p.id);
});

const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

/** Opens a session of two turns on its latest page, 2 / 2: `prompt`, answered with `answer`. */
async function open(prompt: string, ...answer: TranscriptEntry[]) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業" })])] });
  render(<App />);
  const entries = [said("p1", "user", "README を読んで"), said("a1", "assistant", "読みました。"), said("p2", "user", prompt), ...answer];
  const turns: TranscriptTurn[] = [
    { index: 0, uuid: "p1", prompt: "README を読んで", ts: "2026-12-10T01:00:00Z", endTs: "2026-12-10T01:02:00Z", title: { text: "README を読んだ", state: "done", by: "mark" } },
    { index: 2, uuid: "p2", prompt, ts: "2026-12-10T01:05:00Z", endTs: "2026-12-10T01:09:00Z", title: { text: "見た", state: "done", by: "mark" } },
  ];
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  await screen.findByText("2 / 2");
  return hub;
}

const finger = (identifier: number, target: Element, clientX: number) => ({ identifier, target, clientX, clientY: 300 });

/** One finger on `el`, `dx` sideways, and off. */
function swipe(el: Element, dx: number) {
  const [from, to] = [finger(0, el, 200), finger(0, el, 200 + dx)];
  fireEvent.touchStart(el, { touches: [from], changedTouches: [from] });
  fireEvent.touchMove(el, { touches: [to], changedTouches: [to] });
  fireEvent.touchEnd(el, { touches: [], changedTouches: [to] });
}

/** The test DOM lays nothing out: how wide an element's content is, in its 300px. */
function contentWidth(el: Element, width: number) {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: 300 });
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: width });
}

test("a finger sideways on an attached image opened large moves the image, not the page: it stays open", async () => {
  const user = userEvent.setup();
  await open("これを見て\n@/home/u/.local/share/gasho/attachments/s1/20261210T010000-1-shot.png", said("a2", "assistant", "見ました。"));
  await user.click(screen.getByRole("img", { name: "shot.png" }));
  swipe(within(screen.getByRole("dialog", { name: "shot.png" })).getByRole("img", { name: "shot.png", hidden: true }), 160);
  expect(screen.getByText("2 / 2")).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "shot.png" })).toBeTruthy();
});

test("a finger sideways on an image the agent sent, opened large, leaves the page and the image as they are", async () => {
  const user = userEvent.setup();
  const sent: TranscriptEntry = {
    uuid: "c2",
    role: "assistant",
    blocks: [{ type: "tool_use", id: "t1", name: "SendUserFile", input: "{}", sent: { files: [{ path: "/repo/screen.png", kind: "image" }] } }],
  };
  await open("画面を見せて", sent, said("a2", "assistant", "送りました。"));
  await user.click(screen.getByRole("img", { name: "screen.png" }));
  swipe(within(screen.getByRole("dialog", { name: "screen.png" })).getByRole("img", { name: "screen.png" }), 160);
  expect(screen.getByText("2 / 2")).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "screen.png" })).toBeTruthy();
});

const CODE = "```ts\nconst answer = 42;\n```";

test("a finger sideways on code or a table wider than the page scrolls it: the page stays", async () => {
  await open("書いて", said("a2", "assistant", `${CODE}\n\n| 名前 | 値 |\n| --- | --- |\n| 幅 | 1200 |`));
  const code = screen.getByText("const answer = 42;");
  contentWidth(code.closest("pre")!, 900);
  swipe(code, 160);
  expect(screen.getByText("2 / 2")).toBeTruthy();

  const cell = screen.getByRole("cell", { name: "1200" });
  contentWidth(cell.closest("table")!.parentElement!, 900);
  swipe(cell, 160);
  expect(screen.getByText("2 / 2")).toBeTruthy();
});

test("two fingers on the conversation, lifted one after the other, leave the page; so do one on it and one on the chat box", async () => {
  await open("見て", said("a2", "assistant", "見ました。"));
  const text = screen.getByText("見ました。");
  const [a, b] = [finger(0, text, 100), finger(1, text, 260)];
  fireEvent.touchStart(text, { touches: [a], changedTouches: [a] });
  fireEvent.touchStart(text, { touches: [a, b], changedTouches: [b] });
  fireEvent.touchEnd(text, { touches: [a], changedTouches: [b] });
  fireEvent.touchEnd(text, { touches: [], changedTouches: [a] });
  expect(screen.getByText("2 / 2")).toBeTruthy();

  // The one on the chat box is not told to the conversation, but by the moves of the one on it.
  const box = screen.getByRole("textbox", { name: "メッセージ" });
  const other = finger(1, box, 260);
  const moved = finger(0, text, 260);
  fireEvent.touchStart(text, { touches: [a], changedTouches: [a] });
  fireEvent.touchStart(box, { touches: [a, other], changedTouches: [other] });
  fireEvent.touchMove(text, { touches: [moved, other], changedTouches: [moved] });
  fireEvent.touchEnd(box, { touches: [moved], changedTouches: [other] });
  fireEvent.touchEnd(text, { touches: [], changedTouches: [moved] });
  expect(screen.getByText("2 / 2")).toBeTruthy();
});

test("one finger sideways on the text, or on code no wider than the page, flips to the page before and after", async () => {
  await open("書いて", said("a2", "assistant", `書きました。\n\n${CODE}`));
  swipe(screen.getByText("書きました。"), 160);
  expect(screen.getByText("1 / 2")).toBeTruthy();
  swipe(screen.getByText("読みました。"), -160);
  expect(screen.getByText("2 / 2")).toBeTruthy();

  const code = screen.getByText("const answer = 42;");
  contentWidth(code.closest("pre")!, 300);
  swipe(code, 160);
  expect(screen.getByText("1 / 2")).toBeTruthy();
});

test.each([
  ["could not be sent", { ok: false, error: "セッションが見つかりません" }],
  ["waits on the working server", { ok: true, queued: true }],
])("with the pointer on the tick of an instruction that %s, its page goes away and the screen stays; the next one's tick, with the pointer elsewhere, tells nothing", async (_, result) => {
  const user = userEvent.setup();
  const hub = await open("見て", said("a2", "assistant", "見ました。"));
  const editor = EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
  const send = async () => {
    // What could not be sent is back in the box, also for the next test.
    act(() => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "続けて" } }));
    await user.click(screen.getByRole("button", { name: "送信" }));
  };
  await send();
  await user.hover(screen.getByRole("button", { name: /^3 件目: / }));
  expect(screen.getByText("あなた: 続けて")).toBeTruthy();

  await hub.answer(result, hub.commands().findLast((c) => c.type === "session.input"));
  expect(screen.queryByText(/この画面を表示できません/)).toBeNull();
  expect(screen.getByText("2 / 2")).toBeTruthy();
  expect(screen.queryByText("あなた: 続けて")).toBeNull();

  // The browser tells the ticks nothing of a pointer that leaves one already gone.
  await send();
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.queryByText("あなた: 続けて")).toBeNull();
});
