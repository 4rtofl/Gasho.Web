// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The agents' replies in cards, a turn to a card (4rtofl/Gasho.Epic#361), on the pages (4rtofl/Gasho.Epic#312): the
// card holds the agent's answer, names the agent, the model and the state, copies the turn's Markdown, and regenerates
// the latest turn by sending its message again.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TranscriptBlock, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { connectHub, machine, session } from "./hub";
import { openPages } from "./pages";

beforeEach(() => {
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

let n = 0;
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[], extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  uuid: `c${++n}`,
  role,
  blocks,
  ...extra,
});
const said = (role: TranscriptEntry["role"], text: string, extra: Partial<TranscriptEntry> = {}) => entry(role, [{ type: "text", text }], extra);
const call = (id: string, command: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command }) });
const result = (toolUseId: string, content: string, isError = false) => entry("user", [{ type: "tool_result", toolUseId, content, isError }]);

const cards = () => screen.getAllByRole("article", { name: "AI の返答" });

test("a turn's texts are in one card, with the model and its state; its tool calls are not", async () => {
  const user = userEvent.setup();
  const entries = [
    said("user", "テストを流して"),
    said("assistant", "流します。"),
    entry("assistant", [call("t1", "npm test")]),
    result("t1", "ok"),
    entry("assistant", [call("t2", "npm run build"), call("t3", "npm run lint")]),
    result("t2", "ok"),
    result("t3", "失敗しました", true),
    said("assistant", "| 結果 | 数 |\n| --- | ---: |\n| 失敗 | 1 |\n\n- [x] テスト\n- [ ] lint"),
    said("user", "直して"),
    said("assistant", "直しています"),
    said("user", "[Request interrupted by user]", { interrupted: true }),
  ];
  await openPages(entries, { sessionId: "c1" });
  // The interrupted turn says so.
  expect(within(cards()[0]!).getByRole("status").textContent).toBe("中断");

  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  const [first] = cards();
  expect(cards()).toHaveLength(1);
  expect(within(first!).getByText("Claude")).toBeTruthy();
  expect(within(first!).getByText("Opus 5.5")).toBeTruthy();
  expect(within(first!).getByRole("status").textContent).toBe("完了");
  // The table and the task list are drawn by the card.
  expect(within(first!).getByRole("table")).toBeTruthy();
  expect(within(first!).getAllByRole("checkbox")).toHaveLength(2);
  // The calls and what Claude said on the way showed in the activity while it worked: once the turn is done, only its
  // answer (4rtofl/Gasho.Epic#548).
  expect(within(first!).queryByText("npm test")).toBeNull();
  expect(within(first!).queryByText("流します。")).toBeNull();
  // The person's message is over the card, not in it.
  expect(within(first!).queryByText("テストを流して")).toBeNull();

  // An error of the API is the card's state.
  await openPages([...entries, said("user", "続けて"), said("assistant", "API Error: 529 Overloaded")], { sessionId: "c2" });
  expect(within(cards()[0]!).getByRole("status").textContent).toBe("エラー");
});

test("copy puts the turn's Markdown on the clipboard; only the latest turn, while not generated, regenerates, and no rating shows", async () => {
  const user = userEvent.setup();
  const writeText = vi.fn(async (_: string) => {});
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const entries = [
    said("user", "README を読んで"),
    said("assistant", "## 読みました\n\n- 1 つめ"),
    entry("assistant", [call("t1", "cat README.md")]),
    result("t1", "…"),
    said("assistant", "以上です。"),
    said("user", "**要約**して"),
    said("assistant", "要約です。"),
  ];
  const hub = await openPages(entries, { sessionId: "c3" });
  expect(screen.queryByRole("button", { name: /良い返答|良くない返答/ })).toBeNull();
  await user.click(within(cards()[0]!).getByRole("button", { name: "返答を作り直す" }));
  expect(hub.commands().find((c) => c.type === "session.input")).toMatchObject({ sessionId: "c3", text: "**要約**して" });

  await user.click(screen.getByRole("button", { name: "1 件目: README を読んで" }));
  const [first] = cards();
  await user.click(within(first!).getByRole("button", { name: "返答をコピー" }));
  expect(writeText).toHaveBeenCalledWith("## 読みました\n\n- 1 つめ\n\n以上です。");
  expect(within(first!).queryByRole("button", { name: "返答を作り直す" })).toBeNull();
});

test("the pages of Codex's session show its answer in a card with its model, and regenerating sends the message to the same session", async () => {
  const user = userEvent.setup();
  const entries = [said("user", "テストを足して"), said("assistant", "足しました。")];
  const hub = await openPages(entries, { sessionId: "c4", session: { agent: "codex", model: "Sonnet 5.5 (default)" } });
  const [card] = cards();
  expect(within(card!).getByText("足しました。")).toBeTruthy();
  expect(within(card!).getAllByText("Codex").length).toBeGreaterThan(0);
  expect(within(card!).getByText("Sonnet 5.5")).toBeTruthy();
  await user.click(within(card!).getByRole("button", { name: "返答を作り直す" }));
  expect(hub.commands().find((c) => c.type === "session.input")).toMatchObject({ sessionId: "c4", text: "テストを足して" });
});

test("on the pages, the answer is in a card that says the page's state; the latest page regenerates", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Opus 5.5" })])] });
  render(<App />);
  const entries = [
    said("user", "README を読んで", { uuid: "p1" }),
    said("assistant", "読みました。"),
    said("user", "PR を作って", { uuid: "p2" }),
    entry("assistant", [call("t1", "gh pr create")]),
    result("t1", "https://github.com/o/r/pull/1"),
    said("assistant", "作りますか？"),
  ];
  const turns: TranscriptTurn[] = [
    { index: 0, uuid: "p1", prompt: "README を読んで", title: { text: "README を読んだ", state: "done", by: "mark" } },
    { index: 2, uuid: "p2", prompt: "PR を作って", title: { text: "PR を作るか確認", state: "ask", by: "mark" } },
  ];
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  const card = await screen.findByRole("article", { name: "AI の返答" });
  expect(within(card).getByText("作りますか？")).toBeTruthy();
  expect(within(card).getByText("Opus 5.5")).toBeTruthy();
  // The page's state is in the card's header, not twice.
  expect(within(card).getByRole("status").textContent).toBe("確認");
  expect(screen.getAllByText("確認")).toHaveLength(1);
  await user.click(within(card).getByRole("button", { name: "返答を作り直す" }));
  expect(hub.commands().find((c) => c.type === "session.input")).toMatchObject({ sessionId: "s1", text: "PR を作って" });
  // The message sent again begins a turn: its page is the newest at once.
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.getByText("送っています…")).toBeTruthy();

  // An earlier page does not regenerate.
  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  const earlier = await screen.findByRole("article", { name: "AI の返答" });
  expect(within(earlier).getByText("作りますか？")).toBeTruthy();
  expect(within(earlier).queryByRole("button", { name: "返答を作り直す" })).toBeNull();
});

// Claude Code's SendUserFile, as gasho-daemon gives it: the call with the files it sent (`sent`), and its result.
const sendFile = (id: string, path: string, caption?: string): TranscriptBlock => ({
  type: "tool_use",
  id,
  name: "SendUserFile",
  input: JSON.stringify({ files: [path], caption, status: "normal", display: "render" }),
  sent: { files: [{ path, kind: "image" }], ...(caption ? { caption } : {}) },
});

test("the files Claude sent in a turn are in its card on the pages, before and after the answer", async () => {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Opus 5.5" })])] });
  render(<App />);
  const entries = [
    said("user", "スクリーンショットを送って", { uuid: "p1" }),
    entry("assistant", [call("t1", "screenshot")]),
    result("t1", "ok"),
    entry("assistant", [sendFile("f1", "/tmp/shot.png", "画面です")]),
    result("f1", "sent"),
    said("assistant", "送りました。"),
    entry("assistant", [sendFile("f2", "/tmp/after.png")]),
    result("f2", "sent"),
  ];
  const turns: TranscriptTurn[] = [{ index: 0, uuid: "p1", prompt: "スクリーンショットを送って", title: { text: "送った", state: "done", by: "mark" } }];
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  const card = await screen.findByRole("article", { name: "AI の返答" });
  const sent = within(card).getAllByRole("group", { name: "Claude が送ったファイル" });
  expect(sent).toHaveLength(2);
  const [before, after] = sent.map((g) => within(g).getByRole("img"));
  expect(before!.getAttribute("src")).toContain(`path=${encodeURIComponent("/tmp/shot.png")}`);
  expect(after!.getAttribute("src")).toContain(`path=${encodeURIComponent("/tmp/after.png")}`);
  expect(within(card).getByText("画面です")).toBeTruthy();
  // In the order Claude sent them, around its answer.
  const answer = within(card).getByText("送りました。");
  expect(sent[0]!.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(answer.compareDocumentPosition(sent[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
