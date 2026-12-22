// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Profiler } from "react";
import Markdown from "react-markdown";
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { expect, onTestFinished, test, vi } from "vitest";
import { App } from "@/App";
import { Transcript } from "@/components/transcript";
import { clockTime } from "@/lib/format";
import type { PendingMessage } from "@/lib/pending";
import { getAppState, KEEP_HIDDEN_MS, loadTranscript, showTranscript, transcriptKey, useAppState, type TranscriptState } from "@/lib/store";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

// Counted, to tell which rows were drawn again: react-markdown parses a text each time it is drawn, and each row of an
// entry, a shell command or a compaction reads its time with clockTime each time it is drawn.
vi.mock("react-markdown", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-markdown")>();
  return { ...actual, default: vi.fn(actual.default) };
});
vi.mock("@/lib/format", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/format")>();
  return { ...actual, clockTime: vi.fn(actual.clockTime) };
});

let n = 0;
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[], extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  uuid: `u${++n}`,
  role,
  blocks,
  ...extra,
});
const said = (role: TranscriptEntry["role"], text: string) => entry(role, [{ type: "text", text }]);
const call = (id: string, name: string, input: object): TranscriptBlock => ({ type: "tool_use", id, name, input: JSON.stringify(input) });
const result = (toolUseId: string, content: string, isError = false): TranscriptEntry => entry("user", [{ type: "tool_result", toolUseId, content, isError }]);

const loaded = (entries: TranscriptEntry[], extra: Partial<TranscriptState> = {}): TranscriptState => ({
  entries,
  start: 0,
  total: entries.length,
  loading: false,
  ...extra,
});

/** The fold whose summary has `text`. */
function fold(text: string | RegExp): HTMLDetailsElement {
  const summary = screen.getAllByText(text).map((e) => e.closest("summary")).find(Boolean);
  if (!summary?.parentElement) throw new Error(`no fold with ${text}`);
  return summary.parentElement as HTMLDetailsElement;
}

test("a tool call is shown with its result in one fold, and calls in a row are one fold that counts them and their errors", async () => {
  const user = userEvent.setup();
  const long = "x".repeat(5000);
  render(
    <Transcript
      state={loaded([
        said("user", "テストを流して"),
        entry("assistant", [call("t1", "Bash", { command: "npm test" })]),
        result("t1", long),
        said("assistant", "ビルドもします。"),
        entry("assistant", [call("t2", "Read", { file_path: "/repo/a.ts" }), call("t3", "Bash", { command: "npm run build" })]),
        result("t2", "中身"),
        result("t3", "ビルドに失敗しました", true),
        said("assistant", "終わりました。"),
      ])}
      onLoadOlder={() => {}}
    />,
  );

  // One call alone: its input and its whole result (long ones are not cut), with how long it is.
  const single = fold("npm test");
  expect(within(single).getByText("Bash")).toBeTruthy();
  expect(within(single).getByText("結果（5,000 文字）")).toBeTruthy();
  expect(within(single).getByText(long)).toBeTruthy();
  expect(screen.getAllByText(long)).toHaveLength(1);

  // Two calls in a row: the latest is named, and the failed one is counted.
  const group = fold("ツール 2 回");
  expect(within(group).getByText("エラー 1 回")).toBeTruthy();
  expect(within(group.querySelector("summary")!).getByText("npm run build")).toBeTruthy();
  await user.click(group.querySelector("summary")!);
  expect(group.open).toBe(true);
  const failed = fold("npm run build");
  expect(within(failed).getByText("エラー（10 文字）")).toBeTruthy();
  expect(within(failed).getByText("ビルドに失敗しました")).toBeTruthy();
  expect(screen.getByText("終わりました。")).toBeTruthy();
});

test("calls in a row, opened, are a timeline: each call's icon says whether it runs, ended or failed, and none runs once the work is over", async () => {
  const user = userEvent.setup();
  const entries = [
    said("user", "調べて"),
    entry("assistant", [call("a1", "Grep", { pattern: "TODO" })]),
    entry("assistant", [call("a2", "Bash", { command: "npm test" })]),
    // Written after the calls, which never got their results.
    entry("user", [{ type: "text", text: "[Request interrupted by user]" }], { interrupted: true }),
    entry("assistant", [call("b1", "Read", { file_path: "/repo/a.ts" }), call("b2", "Bash", { command: "npm run build" }), call("b3", "Bash", { command: "npm run lint" })]),
    result("b1", "中身"),
    result("b2", "ビルドに失敗しました", true),
  ];
  const { rerender } = render(<Transcript state={loaded(entries)} working onLoadOlder={() => {}} />);
  for (const group of [fold("ツール 2 回"), fold("ツール 3 回")]) await user.click(group.querySelector("summary")!);
  /** The step of the timeline that worked on `text`. */
  const step = (text: string) => screen.getAllByText(text).map((e) => e.closest("li")).find(Boolean)!;
  const stateOf = (text: string) => within(step(text).querySelector("summary")!).getByRole("img").getAttribute("aria-label");

  expect(stateOf("TODO")).toBe("結果なし");
  expect(stateOf("npm test")).toBe("結果なし");
  expect(stateOf("/repo/a.ts")).toBe("成功");
  expect(stateOf("npm run build")).toBe("エラー");
  expect(stateOf("npm run lint")).toBe("実行中");

  // Opened, a step shows its input and its result, or that there is none yet.
  await user.click(step("npm run lint").querySelector("summary")!);
  expect(within(step("npm run lint")).getByText("入力")).toBeTruthy();
  expect(within(step("npm run lint")).getByText(/"command": "npm run lint"/)).toBeTruthy();
  expect(within(step("npm run lint")).getByText("（まだありません）")).toBeTruthy();
  await user.click(step("/repo/a.ts").querySelector("summary")!);
  expect(within(step("/repo/a.ts")).getByText("結果（2 文字）")).toBeTruthy();
  expect(within(step("/repo/a.ts")).getByText("中身")).toBeTruthy();

  // The work is over: the call without its result has stopped, and the steps stay open.
  rerender(<Transcript state={loaded(entries)} onLoadOlder={() => {}} />);
  expect(stateOf("npm run lint")).toBe("結果なし");
  expect(stateOf("npm run build")).toBe("エラー");
  expect(step("/repo/a.ts").querySelector("details")!.open).toBe(true);
});

test("a call whose result has not come stays running past Claude Code's notes, and stops at Claude's reply or the person's words", async () => {
  const user = userEvent.setup();
  const notice = said("system", "バックグラウンドのタスク「npm run dev」が終わりました");
  const calls = entry("assistant", [call("c1", "Read", { file_path: "/repo/a.ts" }), call("c2", "Bash", { command: "npm test" })]);
  const draw = (entries: TranscriptEntry[]) => <Transcript state={loaded([said("user", "テストを流して"), ...entries])} working onLoadOlder={() => {}} />;
  const { rerender } = render(draw([calls, result("c1", "中身"), notice]));
  await user.click(fold("ツール 2 回").querySelector("summary")!);
  const step = (text: string) => screen.getAllByText(text).map((e) => e.closest("li")).find(Boolean)!;
  const stateOf = (text: string) => within(step(text).querySelector("summary")!).getByRole("img").getAttribute("aria-label");

  // A notice written while the call waits does not end it, nor does a command's note.
  expect(screen.getByText("バックグラウンドのタスク「npm run dev」が終わりました")).toBeTruthy();
  expect(stateOf("npm test")).toBe("実行中");
  rerender(draw([calls, result("c1", "中身"), notice, said("system", "/model を Opus に変えました")]));
  expect(stateOf("npm test")).toBe("実行中");

  // Its result comes after them.
  rerender(draw([calls, result("c1", "中身"), notice, result("c2", "通りました")]));
  expect(stateOf("npm test")).toBe("成功");

  // Without its result, Claude's next reply or the person's words end it, as before.
  rerender(draw([calls, result("c1", "中身"), notice, said("assistant", "続けます。")]));
  expect(stateOf("npm test")).toBe("結果なし");
  rerender(draw([calls, result("c1", "中身"), notice, said("user", "止めて")]));
  expect(stateOf("npm test")).toBe("結果なし");
  expect(stateOf("/repo/a.ts")).toBe("成功");
});

test("a result whose call is on an older page is shown on its own, and a call without its result says so", () => {
  render(
    <Transcript
      state={loaded([result("old", "前のページの結果"), entry("assistant", [call("t9", "Grep", { pattern: "TODO" })])], { start: 40, total: 42, loading: true })}
      onLoadOlder={() => {}}
    />,
  );
  expect(within(fold("結果（8 文字）")).getByText("前のページの結果")).toBeTruthy();
  expect(within(fold("TODO")).getByText("（まだありません）")).toBeTruthy();
});

test("what comes after the rows it belongs to shows in them: results in their calls' folds, a shell command's output under it", () => {
  const orphan = result("t0", "前のページの結果");
  const single = entry("assistant", [call("t1", "Bash", { command: "npm test" })]);
  const between = said("assistant", "ビルドもします。");
  const group = entry("assistant", [call("t2", "Read", { file_path: "/repo/a.ts" }), call("t3", "Bash", { command: "npm run build" })]);
  const shell = said("user", "<bash-input>git status</bash-input>");
  const shown = (entries: TranscriptEntry[], start: number) => (
    <Transcript state={loaded(entries, { start, total: start + entries.length })} onLoadOlder={() => {}} />
  );
  const { rerender } = render(shown([orphan, single, between, group, shell], 40));
  expect(fold("結果（8 文字）")).toBeTruthy();
  expect(within(fold("npm test")).getByText("（まだありません）")).toBeTruthy();
  expect(within(fold("ツール 2 回")).queryByText(/エラー/)).toBeNull();
  expect(screen.getByText("git status")).toBeTruthy();
  expect(screen.queryByText("clean")).toBeNull();

  // The entries drawn stay as they were; only what came is new. A command's output is recorded right after it.
  const came = [said("user", "<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>"), result("t1", "通りました"), result("t3", "ビルドに失敗しました", true)];
  rerender(shown([orphan, single, between, group, shell, ...came], 40));
  expect(within(fold("npm test")).getByText("通りました")).toBeTruthy();
  expect(within(fold("ツール 2 回")).getByText("エラー 1 回")).toBeTruthy();
  expect(screen.getByText("clean")).toBeTruthy();

  // The page before comes with the call of the result shown on its own: the result goes into its fold.
  rerender(shown([entry("assistant", [call("t0", "Grep", { pattern: "TODO" })]), orphan, single, between, group, shell, ...came], 39));
  expect(within(fold("TODO")).getByText("前のページの結果")).toBeTruthy();
  expect(screen.getAllByText("前のページの結果")).toHaveLength(1);
});

test("on a session's screen, messages about other things draw nothing again, and the list or a new entry draws none of the rows already drawn", async () => {
  location.hash = "#/s/m1/s1";
  // An agent whose conversation is shown whole (Claude Code's is a page at a time).
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", agent: "codex" })]), machine("m2")] });
  const drawn = vi.fn();
  render(
    <Profiler id="app" onRender={drawn}>
      <App />
    </Profiler>,
  );
  const entries = Array.from({ length: 200 }, (_, i) => said(i % 2 ? "assistant" : "user", `**発言 ${i}**`));
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length });
  expect(await screen.findByText("発言 199")).toBeTruthy();
  const parsed = vi.mocked(Markdown).mock.calls.length;
  const rows = vi.mocked(clockTime).mock.calls.length;
  drawn.mockClear();

  // Another working server's memory and the hooks' events change nothing on screen: neither the session's screen nor
  // the sidebar is drawn again.
  await hub.say({ type: "machine.memory", machine: "m2", memory: { total: 16, used: 8 } });
  await hub.say({ type: "event", event: { machine: "m1", sessionId: "s1", event: "PreToolUse", at: 1, toolName: "Bash" } });
  expect(drawn).not.toHaveBeenCalled();

  // The list again, as each time the tokens of a session change: the session's screen shows it, but no row is drawn again.
  await hub.say({ type: "machine", machine: machine("m1", [session("s1", { name: "名前を変えた", agent: "codex" })]) });
  expect(screen.getAllByText("名前を変えた").length).toBeGreaterThan(0);
  expect(vi.mocked(Markdown).mock.calls.length).toBe(parsed);
  expect(vi.mocked(clockTime).mock.calls.length).toBe(rows);

  // A new entry: only its row is drawn (a message of the person's, out of the cards).
  await hub.say({ type: "transcript.append", machine: "m1", sessionId: "s1", entries: [said("user", "**追加**")] });
  expect(screen.getByText("追加")).toBeTruthy();
  expect(vi.mocked(Markdown).mock.calls.length).toBe(parsed + 1);
  expect(vi.mocked(clockTime).mock.calls.length).toBe(rows + 1);
});

test("files sent from Gasho are shown as chips by their names, and the text around them as Markdown, with raw HTML as typed", () => {
  render(
    <Transcript
      state={loaded([said("user", "これを見て\n@/home/me/.cache/gasho/attachments/abc/20261118T010203-1-report.pdf\n**よろしく**\n<Foo> を使う")])}
      onLoadOlder={() => {}}
    />,
  );
  expect(screen.getByText("report.pdf").closest("[title]")?.getAttribute("title")).toBe("/home/me/.cache/gasho/attachments/abc/20261118T010203-1-report.pdf");
  expect(screen.getByText("これを見て")).toBeTruthy();
  expect(screen.getByText("よろしく").tagName).toBe("STRONG");
  expect(screen.getByText("<Foo> を使う")).toBeTruthy();
});

test("an attached image is a small picture that opens as its chip did, and a chip when it cannot be read or offline (4rtofl/Gasho.Epic#328)", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  const dir = "/home/u/.local/share/gasho/attachments/s1";
  const entries = [said("user", `見て\n@${dir}/20261208T090000-1-a.png\n@${dir}/20261208T090000-2-b.jpg\n@${dir}/20261208T090000-3-notes.pdf`)];
  const view = (online: boolean) => <Transcript state={loaded(entries)} onLoadOlder={() => {}} source={{ machine: "m1", sessionId: "s1", online }} />;
  const { rerender } = render(view(true));
  const a = screen.getByRole("img", { name: "a.png" });
  expect(a.getAttribute("src")).toMatch(new RegExp(`/media/m1/s1\\?path=${encodeURIComponent(`${dir}/20261208T090000-1-a.png`)}$`));
  expect(screen.getByRole("img", { name: "b.jpg" })).toBeTruthy();
  expect(screen.getByText("notes.pdf").closest("button")).toBeNull();

  await user.click(screen.getByRole("button", { name: "a.png" }));
  const dialog = screen.getByRole("dialog", { name: "a.png" });
  expect(within(dialog).getByRole("img", { name: "a.png" }).getAttribute("src")).toBe(a.getAttribute("src"));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  // An image that is gone: its chip, which still opens it.
  fireEvent.error(screen.getByRole("img", { name: "b.jpg" }));
  expect(screen.queryByRole("img", { name: "b.jpg" })).toBeNull();
  expect(screen.getByRole("button", { name: "b.jpg" }).textContent).toBe("b.jpg");

  rerender(view(false));
  expect(screen.queryByRole("img", { name: "a.png" })).toBeNull();
  expect(screen.getByText("a.png").closest("button")).toBeNull();
});

test("what Claude told a subagent is shown as the subagent's, not as what the person said", () => {
  render(
    <Transcript
      state={loaded([said("user", "テストを足して"), entry("user", [{ type: "text", text: "a.ts を読んで要約して" }], { isSidechain: true })])}
      onLoadOlder={() => {}}
    />,
  );
  // The person's own message is in a bubble.
  expect(screen.getByText("テストを足して").closest(".rounded-2xl")).toBeTruthy();
  const told = screen.getByText("a.ts を読んで要約して");
  expect(told.closest(".rounded-2xl")).toBeNull();
  expect(within(told.closest(".space-y-2")! as HTMLElement).getByText("サブエージェント")).toBeTruthy();
});

test("a pill over the conversation shows the message sent that the answer read is to, while its bubble is out of view, and its list scrolls to a message sent", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <Transcript
      state={loaded([
        said("user", "最初の依頼"),
        said("assistant", "返答 1"),
        said("user", "二つめの依頼\n@/home/me/.cache/gasho/attachments/abc/20261118T010203-1-shot.png"),
        said("assistant", "返答 2"),
      ])}
      onLoadOlder={() => {}}
    />,
  );
  // The conversation's box is 600px tall at the top of the screen, and its rows are 300px tall, one under the other.
  const box = container.firstElementChild as HTMLElement;
  let scrolled = 0;
  Object.defineProperty(box, "scrollTop", { configurable: true, get: () => scrolled, set: (y: number) => (scrolled = y) });
  Object.defineProperty(box, "clientHeight", { configurable: true, value: 600 });
  Object.defineProperty(box, "scrollHeight", { configurable: true, value: 1200 });
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const row = Array.from(box.querySelectorAll("[data-row]")).indexOf(this);
    return row < 0 ? DOMRect.fromRect({ width: 400, height: 600 }) : DOMRect.fromRect({ y: row * 300 - scrolled, width: 400, height: 300 });
  });
  onTestFinished(() => rect.mockRestore());
  const scrollTo = vi.spyOn(box, "scrollTo").mockImplementation(() => {});
  const scroll = async (y: number) => {
    scrolled = y;
    await act(async () => {
      fireEvent.scroll(box);
      await new Promise((done) => requestAnimationFrame(done));
    });
  };
  const pill = () => screen.queryByRole("button", { name: /^送った文：/ })?.getAttribute("aria-label");

  // The first message's bubble is in view: no pill.
  await scroll(0);
  expect(pill()).toBeUndefined();
  // Its answer read, the bubble above the box: the pill shows it.
  await scroll(400);
  expect(pill()).toBe("送った文：最初の依頼");
  // The next message's bubble in view: no pill. Its answer read: the pill shows it, with the file sent by its name.
  await scroll(700);
  expect(pill()).toBeUndefined();
  await scroll(1000);
  expect(pill()).toBe("送った文：二つめの依頼 shot.png");
  // Back to the first answer.
  await scroll(400);
  expect(pill()).toBe("送った文：最初の依頼");

  // The list: the messages sent, newest first, the one whose answer is read marked. Picking one scrolls to its bubble.
  await user.click(screen.getByRole("button", { name: "送った文：最初の依頼" }));
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["二つめの依頼 shot.png", "最初の依頼"]);
  expect(screen.getByRole("menuitem", { current: true }).textContent).toBe("最初の依頼");
  // Its row starts 600px down the conversation: it is put 16px below the top of the box.
  await user.click(screen.getByRole("menuitem", { name: "二つめの依頼 shot.png" }));
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 600 - 16 }));
  expect(screen.queryByRole("menu")).toBeNull();
});

test("older pages are asked for one at a time while near the top, and when one fails it says why and can be asked again", async () => {
  const user = userEvent.setup();
  const onLoadOlder = vi.fn();
  const entries = [said("user", "こんにちは"), said("assistant", "はい")];
  const { rerender } = render(<Transcript state={loaded(entries, { start: 80, total: 82 })} onLoadOlder={onLoadOlder} />);
  expect(onLoadOlder).toHaveBeenCalledTimes(1);

  rerender(<Transcript state={loaded(entries, { start: 80, total: 82, loading: true })} onLoadOlder={onLoadOlder} />);
  expect(screen.getByText("前の会話を読み込んでいます…")).toBeTruthy();
  expect(onLoadOlder).toHaveBeenCalledTimes(1);

  rerender(<Transcript state={loaded(entries, { start: 80, total: 82, error: "working server がオフラインです" })} onLoadOlder={onLoadOlder} />);
  expect(screen.getByText("会話を読み込めませんでした：working server がオフラインです")).toBeTruthy();
  expect(onLoadOlder).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "もう一度" }));
  expect(onLoadOlder).toHaveBeenCalledTimes(2);
});

test("when the latest page fails to load, it says why and can be asked for again", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  const user = userEvent.setup();
  const source = { machine: "m1", sessionId: "s1", online: true };
  render(<Transcript state={loaded([], { error: "時間切れです" })} onLoadOlder={() => {}} source={source} />);
  expect(screen.getByText("会話を読み込めませんでした：時間切れです")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "もう一度" }));
  expect(hub.sent.filter((m) => m.type === "transcript.get")).toEqual([{ type: "transcript.get", machine: "m1", sessionId: "s1", before: undefined, limit: expect.any(Number), turns: true }]);
});

test("the start of a conversation asks for nothing older", () => {
  const onLoadOlder = vi.fn();
  render(<Transcript state={loaded([said("user", "最初の発言")])} onLoadOlder={onLoadOlder} />);
  expect(onLoadOlder).not.toHaveBeenCalled();
});

test("messages sent from here come after the conversation, with how far they have got", () => {
  const pending: PendingMessage[] = [
    { id: "p1", text: "次はこれ", files: ["memo.txt"], after: 1, at: 0, state: "queued" },
    { id: "p2", text: "!git status", files: [], after: 1, at: 0, state: "sent" },
  ];
  render(<Transcript state={loaded([said("assistant", "作業中です")])} pending={pending} onLoadOlder={() => {}} />);
  const text = screen.getByText("次はこれ");
  expect(screen.getByText("作業中です").compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText("memo.txt")).toBeTruthy();
  expect(screen.getByText("送信待ち（作業が終わったら送ります）")).toBeTruthy();
  // A shell command is shown as one, running until the conversation records it.
  expect(screen.getByLabelText("シェルのコマンド")).toBeTruthy();
  expect(screen.getByText("git status")).toBeTruthy();
  expect(screen.getByText("実行中…")).toBeTruthy();
});

test("a message with files typed while the session works waits for the current step, like one without", () => {
  const pending: PendingMessage[] = [
    { id: "p1", text: "この画像を見て", files: ["shot.png"], after: 1, at: 0, state: "sent", whileWorking: true },
    { id: "p2", text: "", files: ["memo.pdf"], after: 1, at: 0, state: "sent", whileWorking: true },
  ];
  render(<Transcript state={loaded([said("assistant", "作業中です")])} pending={pending} onLoadOlder={() => {}} />);
  expect(screen.getByText("この画像を見て")).toBeTruthy();
  expect(screen.getByText("shot.png")).toBeTruthy();
  expect(screen.getByText("memo.pdf")).toBeTruthy();
  expect(screen.getAllByText("送信待ち（今の手順が終わったら届きます）")).toHaveLength(2);
  expect(screen.queryByText("送信待ち（作業が終わったら送ります）")).toBeNull();
});

test("an empty conversation says so, unless a message was just sent to it", () => {
  const { rerender } = render(<Transcript state={loaded([])} onLoadOlder={() => {}} />);
  expect(screen.getByText("まだ会話がありません")).toBeTruthy();
  rerender(<Transcript state={loaded([])} pending={[{ id: "p1", text: "始めて", files: [], after: 0, at: 0, state: "sending" }]} onLoadOlder={() => {}} />);
  expect(screen.queryByText("まだ会話がありません")).toBeNull();
  expect(screen.getByText("送信中…")).toBeTruthy();
});

test("an entry without its blocks says so in its row, as it comes in a page or after, and the other rows are drawn", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  function Live() {
    const state = useAppState().transcripts[transcriptKey("m1", "s1")];
    return <Transcript state={state} onLoadOlder={() => {}} />;
  }
  render(<Live />);
  const noBlocks = { uuid: "x1", role: "assistant" } as TranscriptEntry;
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: [said("user", "はじめ"), noBlocks, said("assistant", "つぎ")], start: 0, total: 3 });
  expect(screen.getAllByText("この行を表示できません")).toHaveLength(1);
  expect(screen.getByText("はじめ")).toBeTruthy();
  expect(screen.getByText("つぎ")).toBeTruthy();

  const blocksNotAList = { uuid: "x2", role: "user", blocks: "壊れた" } as unknown as TranscriptEntry;
  await hub.say({ type: "transcript.append", machine: "m1", sessionId: "s1", entries: [blocksNotAList, said("assistant", "おわり")] });
  expect(screen.getAllByText("この行を表示できません")).toHaveLength(2);
  expect(screen.getByText("おわり")).toBeTruthy();
});

test("a row that throws while drawing says so in its place, and the other rows are drawn", () => {
  // React reports the error the row's boundary caught.
  vi.spyOn(console, "error").mockImplementation(() => {});
  // A result whose content is not text: its fold cannot count its characters.
  const notText = entry("user", [{ type: "tool_result", toolUseId: "gone", content: 5 as unknown as string, isError: false }]);
  render(<Transcript state={loaded([said("user", "まえ"), notText, said("assistant", "あと")])} onLoadOlder={() => {}} />);
  expect(screen.getAllByText("この行を表示できません")).toHaveLength(1);
  expect(screen.getByText("まえ")).toBeTruthy();
  expect(screen.getByText("あと")).toBeTruthy();
});

test("the page tells the Gasho server which conversations it shows, forgets one a minute after it is no longer shown, and reloads only those shown when it connects again", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1"), session("s2")])] });
  const watched = (sent: { type: string }[] = hub.sent) => sent.filter((m) => m.type === "transcript.watch").at(-1);
  const open = async (sessionId: string) => {
    const end = showTranscript("m1", sessionId);
    loadTranscript("m1", sessionId);
    await hub.say({ type: "transcript.page", machine: "m1", sessionId, entries: [said("assistant", sessionId)], start: 0, total: 1 });
    return end;
  };
  const loaded = () => Object.keys(getAppState().transcripts);
  const [s1, s2] = [transcriptKey("m1", "s1"), transcriptKey("m1", "s2")];

  const endS1 = await open("s1");
  // Said before the page is asked for: what is added after it was read reaches this page.
  expect(hub.sent.map((m) => m.type).slice(-2)).toEqual(["transcript.watch", "transcript.get"]);
  expect(watched()).toEqual({ type: "transcript.watch", sessions: [{ machine: "m1", sessionId: "s1" }] });
  const endS2 = await open("s2");
  expect(watched()).toEqual({ type: "transcript.watch", sessions: [{ machine: "m1", sessionId: "s1" }, { machine: "m1", sessionId: "s2" }] });

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    act(() => {
      endS1();
      endS2();
    });
    expect(watched()).toEqual({ type: "transcript.watch", sessions: [] });
    // s2 is shown again before its minute is over: kept.
    const againS2 = showTranscript("m1", "s2");
    act(() => vi.advanceTimersByTime(KEEP_HIDDEN_MS - 1));
    expect(loaded()).toEqual([s1, s2]);
    act(() => vi.advanceTimersByTime(1));
    expect(loaded()).toEqual([s2]);

    vi.useRealTimers();
    // s1 is read again and closed: kept for its minute, but not read again on the new connection.
    await open("s1").then((end) => act(() => end()));
    expect(loaded()).toEqual([s2, s1]);
    hub.drop();
    const sent = await hub.reopen();
    expect(watched(sent)).toEqual({ type: "transcript.watch", sessions: [{ machine: "m1", sessionId: "s2" }] });
    expect(sent.filter((m) => m.type === "transcript.get")).toEqual([{ type: "transcript.get", machine: "m1", sessionId: "s2", before: undefined, limit: expect.any(Number), turns: true }]);
    expect(sent.findIndex((m) => m.type === "transcript.watch")).toBeLessThan(sent.findIndex((m) => m.type === "transcript.get"));
    againS2();
  } finally {
    vi.useRealTimers();
  }
});

test("a conversation whose page was on its way when the connection dropped is read again when it is opened again, also when another one was shown as the page connected", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1"), session("s2")])] });
  const { rerender } = render(<SessionView machine="m1" sessionId="s1" />);
  const asked = (sent: { type: string }[], sessionId: string) => sent.filter((m) => m.type === "transcript.get" && "sessionId" in m && m.sessionId === sessionId);
  expect(asked(hub.sent, "s1")).toHaveLength(1);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  rerender(<SessionView machine="m1" sessionId="s2" />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s2", entries: [said("assistant", "二つめの会話")], start: 0, total: 1 });

  hub.drop();
  const sent = await hub.reopen();
  // The one shown is read again, once; the other when it is opened.
  expect(asked(sent, "s2")).toHaveLength(1);
  expect(asked(sent, "s1")).toHaveLength(0);
  rerender(<SessionView machine="m1" sessionId="s1" />);
  expect(asked(sent, "s1")).toHaveLength(1);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: [said("assistant", "一つめの会話")], start: 0, total: 1 });
  expect(await screen.findByText("一つめの会話")).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();
});
