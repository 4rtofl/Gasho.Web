// Claude's replies in cards, a turn to a card (the Beta feature ai-response-cards, 4rtofl/Gasho.Epic#361), in the
// conversation and on the pages of session-paging: the card holds Claude's texts and sums up its tool calls, names the
// model and the state, copies the turn's Markdown, and regenerates the latest turn by sending its message again.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, TranscriptBlock, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { type ReplyCards, Transcript } from "@/components/transcript";
import { AI_RESPONSE_CARDS, SESSION_PAGING } from "@/lib/beta";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

// Counted, to tell which cards were drawn again.
vi.mock("@/components/ui/ai-response", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/ai-response")>();
  return { ...actual, AIResponse: vi.fn(actual.AIResponse) };
});
const { AIResponse } = await import("@/components/ui/ai-response");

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
const loaded = (entries: TranscriptEntry[]): TranscriptState => ({ entries, start: 0, total: entries.length, loading: false });

const cardsOf = (onRegenerate?: ReplyCards["onRegenerate"]): ReplyCards => ({ model: "Opus 5.5", speaker: "Claude", onRegenerate });
const cards = () => screen.getAllByRole("article", { name: "AI の返答" });

test("a turn's texts and tool calls are in one card, with the model and its state; its activity, closed, opens the steps", async () => {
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
  const cardsValue = cardsOf();
  const { rerender } = render(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} />);

  const [first, second] = cards();
  expect(cards()).toHaveLength(2);
  expect(within(first!).getByText("Claude")).toBeTruthy();
  expect(within(first!).getByText("Opus 5.5")).toBeTruthy();
  expect(within(first!).getByRole("status").textContent).toBe("完了");
  // The table and the task list are drawn by the card.
  expect(within(first!).getByRole("table")).toBeTruthy();
  expect(within(first!).getAllByRole("checkbox")).toHaveLength(2);
  // The calls and what Claude said on the way are in the activity, closed once the turn is done: it counts them, and
  // opens them on a timeline, oldest first.
  expect(within(first!).queryByText("npm test")).toBeNull();
  expect(within(first!).queryByText("流します。")).toBeNull();
  const activity = within(first!).getByRole("button", { name: /作業の流れ/ });
  expect(activity.getAttribute("aria-expanded")).toBe("false");
  expect(activity.textContent).toContain("4 件中 3 件完了");
  expect(activity.textContent).toContain("エラー 1 件");
  await user.click(activity);
  expect(within(first!).getByText("流します。")).toBeTruthy();
  expect(within(first!).getByText("npm test")).toBeTruthy();
  expect(within(first!).getByText("npm run lint")).toBeTruthy();
  // The person's messages stay outside the cards.
  expect(within(first!).queryByText("テストを流して")).toBeNull();

  // The interrupted turn says so.
  expect(within(second!).getByRole("status").textContent).toBe("中断");

  // While the session works, the latest turn is being generated, and its card shows before Claude writes.
  const more = [...entries, said("user", "続けて")];
  rerender(<Transcript state={loaded(more)} onLoadOlder={() => {}} cards={cardsValue} working />);
  expect(cards()).toHaveLength(3);
  expect(within(cards()[2]!).getByRole("status").textContent).toContain("生成中");
  rerender(<Transcript state={loaded([...more, said("assistant", "API Error: 529 Overloaded")])} onLoadOlder={() => {}} cards={cardsValue} />);
  expect(within(cards()[2]!).getByRole("status").textContent).toBe("エラー");
});

test("copy puts the turn's Markdown on the clipboard; only the latest turn, while not generated, regenerates, and no rating shows", async () => {
  const user = userEvent.setup();
  const writeText = vi.fn(async (_: string) => {});
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const onRegenerate = vi.fn(async (_: string) => undefined);
  const cardsValue = cardsOf(onRegenerate);
  const entries = [
    said("user", "README を読んで"),
    said("assistant", "## 読みました\n\n- 1 つめ"),
    entry("assistant", [call("t1", "cat README.md")]),
    result("t1", "…"),
    said("assistant", "以上です。"),
    said("user", "**要約**して"),
    said("assistant", "要約です。"),
  ];
  const { rerender } = render(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} />);
  const [first, last] = cards();

  await user.click(within(first!).getByRole("button", { name: "返答をコピー" }));
  expect(writeText).toHaveBeenCalledWith("## 読みました\n\n- 1 つめ\n\n以上です。");

  expect(within(first!).queryByRole("button", { name: "返答を作り直す" })).toBeNull();
  expect(screen.queryByRole("button", { name: /良い返答|良くない返答/ })).toBeNull();
  await user.click(within(last!).getByRole("button", { name: "返答を作り直す" }));
  expect(onRegenerate).toHaveBeenCalledWith("**要約**して");

  // Not while Claude works on it.
  rerender(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} working />);
  expect(screen.queryByRole("button", { name: "返答を作り直す" })).toBeNull();
});

test("a message received is drawn into the latest card only: the earlier cards are not drawn again", () => {
  const cardsValue = cardsOf();
  const entries: TranscriptEntry[] = [];
  for (let i = 0; i < 200; i++) entries.push(said("user", `指示 ${i}`), said("assistant", `返答 ${i}`), entry("assistant", [call(`t${i}`, "ls")]), result(`t${i}`, "ok"));
  // With the plugins' place at the bottom of the latest card, and the activity of every card (4rtofl/Gasho.Epic#471).
  const end = <p>候補</p>;
  const { rerender } = render(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} cardEnd={end} working />);
  expect(cards()).toHaveLength(200);
  vi.mocked(AIResponse).mockClear();
  act(() => {
    rerender(<Transcript state={loaded([...entries, said("assistant", "続き")])} onLoadOlder={() => {}} cards={cardsValue} cardEnd={end} working />);
  });
  expect(vi.mocked(AIResponse).mock.calls.length).toBe(1);
  expect(within(cards()[199]!).getByText("続き")).toBeTruthy();
});

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#361",
  status: "trial",
  default: true,
  requires: { web: "1.51.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
});

test("the session screen shows the cards only with the Beta feature, and regenerating sends the message to the same session", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Sonnet 5.5 (default)" })])] });
  render(<App />);
  const entries = [said("user", "テストを足して"), said("assistant", "足しました。")];
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length });
  await screen.findByText("足しました。");
  expect(screen.queryByRole("article", { name: "AI の返答" })).toBeNull();

  await hub.say({ type: "beta", beta: { channel: "beta", features: [feature(AI_RESPONSE_CARDS)], concluded: [] } });
  const card = await screen.findByRole("article", { name: "AI の返答" });
  expect(within(card).getByText("Sonnet 5.5")).toBeTruthy();
  await user.click(within(card).getByRole("button", { name: "返答を作り直す" }));
  expect(hub.commands().find((c) => c.type === "session.input")).toMatchObject({ sessionId: "s1", text: "テストを足して" });
});

test("on the pages of session-paging, the answer is in a card that says the page's state; the latest page regenerates", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Opus 5.5" })])] });
  await hub.say({ type: "beta", beta: { channel: "beta", features: [feature(SESSION_PAGING), feature(AI_RESPONSE_CARDS)], concluded: [] } });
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
  expect(within(card).getByRole("button", { name: /作業の流れ/ }).textContent).toContain("1 件中 1 件完了");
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

test("the files Claude sent in a turn are in its card on the pages of session-paging, before and after the answer", async () => {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Opus 5.5" })])] });
  await hub.say({ type: "beta", beta: { channel: "beta", features: [feature(SESSION_PAGING), feature(AI_RESPONSE_CARDS)], concluded: [] } });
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
  // Not among the tool calls of its activity.
  expect(within(card).getByRole("button", { name: /作業の流れ/ }).textContent).toContain("1 件中 1 件完了");
});

test("the files Claude sent in a turn are in its card in the conversation", async () => {
  const entries = [
    said("user", "スクリーンショットを送って"),
    entry("assistant", [sendFile("f1", "/tmp/shot.png")]),
    result("f1", "sent"),
    said("assistant", "送りました。"),
  ];
  render(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsOf()} source={{ machine: "m1", sessionId: "s1", online: true }} />);
  const [card] = cards();
  const img = within(card!).getByRole("img");
  expect(img.getAttribute("src")).toContain(`path=${encodeURIComponent("/tmp/shot.png")}`);
});
