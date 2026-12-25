// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The session screen of Claude Code (4rtofl/Gasho.Epic#312): a turn at a time, flipped with the
// ticks, ‹ ›, ←→ and the list; Esc goes back to the latest page before it stops anything; what Claude asks takes the
// place of the box, answered with keys; what was sent and waits can be taken back.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { HubToClient, PermissionRequestInfo, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { hasDrafts, promptDraft } from "@/lib/drafts";
import { clockTime } from "@/lib/format";
import { pendingOf, removePending } from "@/lib/pending";
import { transcriptKey } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

// The page's build (vite.config.ts gives it), for another one served to make the page out of date.
vi.hoisted(() => vi.stubGlobal("__GASHO_WEB_BUILD__", "own"));

// Motion reduced: the stop button of a session at work turns without end, and the test DOM rejects an animation cancelled
// as the screen goes away.
beforeEach(() => {
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // What one test sent would be the next one's newest page, and what it left in the box would hold back a reload.
  const key = transcriptKey("m1", "s1");
  for (const p of pendingOf(key)) removePending(key, p.id);
  promptDraft(key).set({ text: "", attachments: [], history: [] });
  sessionStorage.clear();
});

const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

const entries = [
  said("p1", "user", "README を読んで"),
  said("a1", "assistant", "読みました。"),
  said("p2", "user", "テストを足して"),
  said("s2", "assistant", "足します"),
  said("a2", "assistant", "テストを 3 件足しました。"),
  said("p3", "user", "PR を作って"),
  said("a3", "assistant", "作りますか？"),
];
const turns: TranscriptTurn[] = [
  { index: 0, uuid: "p1", prompt: "README を読んで", ts: "2026-12-10T01:00:00Z", endTs: "2026-12-10T01:02:00Z", title: { text: "README を読んだ", state: "done", by: "mark" } },
  { index: 2, uuid: "p2", prompt: "テストを足して", ts: "2026-12-10T01:05:00Z", endTs: "2026-12-10T01:09:00Z", title: { text: "テストを 3 件足した", state: "done", by: "haiku" } },
  { index: 5, uuid: "p3", prompt: "PR を作って", ts: "2026-12-10T01:10:00Z", endTs: "2026-12-10T01:11:00Z", title: { text: "PR を作るか確認", state: "ask", by: "mark" } },
];

async function open(extra: Partial<SessionInfo> = {}, machineExtra = {}) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", ...extra })], machineExtra)] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  await screen.findByText("3 / 3");
  return hub;
}

test("the latest turn is shown with its answer; the ticks, ‹ › and ←→ flip the pages, and Esc goes back to the latest without stopping Claude", async () => {
  const user = userEvent.setup();
  const hub = await open({ status: "busy" });
  // The latest page was asked for with the turns.
  expect(hub.sent.find((m) => m.type === "transcript.get")).toMatchObject({ turns: true });
  expect(screen.getByText("3 / 3")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  expect(screen.getByRole("heading", { name: /テストを 3 件足した/ })).toBeTruthy();
  expect(screen.getByText("テストを 3 件足しました。")).toBeTruthy();
  // What came between is not on the page: the card holds the answer.
  expect(screen.queryByText("足します")).toBeNull();

  await user.click(screen.getByRole("button", { name: "1 件目: README を読んだ" }));
  expect(screen.getByText("1 / 3")).toBeTruthy();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("2 / 3")).toBeTruthy();
  expect(screen.getByRole("button", { name: "3 件目を作業中 · 見る" })).toBeTruthy();

  // Esc goes to the latest page, and again right after: neither stops Claude.
  await user.keyboard("{Escape}");
  expect(screen.getByText("3 / 3")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(hub.commands().some((c) => c.type === "session.interrupt")).toBe(false);
});

test("where a Stop hook kept Claude going, the page shows the answer before it whole, then that it went on, then the last answer", async () => {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  render(<App />);
  await hub.say({
    type: "transcript.page",
    machine: "m1",
    sessionId: "s1",
    entries: [
      said("p1", "user", "自動処理を作って"),
      said("a1", "assistant", "自動処理は今すぐ使えます。"),
      { uuid: "h1", role: "system", blocks: [], stopBlocked: true },
      said("s1", "assistant", "KB に保存します"),
      said("a2", "assistant", "KB に保存しました。"),
    ],
    start: 0,
    total: 5,
    turns: [{ index: 0, uuid: "p1", prompt: "自動処理を作って", ts: "2026-12-10T01:00:00Z", endTs: "2026-12-10T01:03:00Z", title: { text: "KB に保存", state: "done", by: "haiku" } }],
  });
  await screen.findByText("1 / 1");
  const before = screen.getByText("自動処理は今すぐ使えます。");
  const went = screen.getByText("Stop の hook で続けました");
  const last = screen.getByText("KB に保存しました。");
  expect(before.compareDocumentPosition(went) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(went.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText("KB に保存します")).toBeNull();
});

test("the list narrows the turns by what is typed and opens the one picked; Esc closes it first", async () => {
  const user = userEvent.setup();
  await open();
  expect(screen.getByRole("heading", { name: "PR を作るか確認" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "一覧" }));
  expect(screen.getByText("全 3 件・新しい順")).toBeTruthy();
  await user.type(screen.getByRole("textbox", { name: "指示と 1 行目から絞り込む" }), "テスト");
  expect(screen.getByText("1 件")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByText("1 件")).toBeNull();
  expect(screen.getByText("3 / 3")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "一覧" }));
  // The list's row, not the tick.
  await user.click(screen.getAllByRole("button", { name: /README を読んだ/ }).find((b) => !b.hasAttribute("aria-label"))!);
  expect(screen.getByText("1 / 3")).toBeTruthy();
  const pill = screen.getByRole("button", { name: "最新（3 件目）に戻る" });
  // It floats over the turns, so the scroll area keeps its height when it comes and goes.
  expect(pill.classList.contains("absolute")).toBe(true);
  expect(pill.classList.contains("bottom-full")).toBe(true);
  await user.click(pill);
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "最新（3 件目）に戻る" })).toBeNull();
});

test("a page whose entries could not be read says why, not that it loads, and もう一度 reads them again", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業" })])] });
  render(<App />);
  // The latest page brings the entries from the second turn on: the first one's are older.
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: entries.slice(2), start: 2, total: entries.length, turns });
  await screen.findByText("3 / 3");
  const asked = () => hub.sent.filter((m) => m.type === "transcript.get");

  await user.click(screen.getByRole("button", { name: "1 件目: README を読んだ" }));
  expect(asked()).toHaveLength(2);
  expect(asked().at(-1)).toMatchObject({ before: 2 });
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: [], start: 0, total: 0, error: "応答がありませんでした" });
  expect(screen.getByText("会話を読み込めませんでした：応答がありませんでした")).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();

  await user.click(screen.getByRole("button", { name: "もう一度" }));
  expect(asked()).toHaveLength(3);
  expect(asked().at(-1)).toMatchObject({ before: 2 });
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: entries.slice(0, 2), start: 0, total: entries.length });
  expect(screen.getByText("読みました。")).toBeTruthy();
});

test("what Claude asks takes the place of the box and is answered with keys; on an earlier page, Esc goes to the latest before it refuses", async () => {
  const user = userEvent.setup();
  const hub = await open({
    status: "waiting",
    permissionRequests: [{ id: "perm-1", toolName: "Bash", input: '{"command":"gh pr create"}', summary: "gh pr create", at: Date.now() }],
    queuedInputs: [{ id: "in-1", text: "タイトルは日本語で", next: false }],
  });
  const composer = screen.getByRole("button", { name: "指示を書く" }).closest(".rounded-\\[24px\\]") as HTMLElement;
  expect(within(composer).getByText("権限の確認")).toBeTruthy();
  expect(within(composer).getByText("拒否すると、送った指示の 1 件目が次の指示になります")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  expect(within(composer).getByText(/3 件目 · /)).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(hub.commands().some((c) => c.type === "permission.answer")).toBe(false);

  await act(() => new Promise((r) => setTimeout(r, 550)));
  await user.keyboard("1");
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", permissionId: "perm-1", decision: "allow" });
});

test("with 指示を書く, the box is back and the card stays above it, to be answered there", async () => {
  const user = userEvent.setup();
  const hub = await open({
    status: "waiting",
    permissionRequests: [{ id: "perm-2", toolName: "Bash", input: '{"command":"npm publish"}', summary: "npm publish", at: Date.now() }],
  });
  await user.click(screen.getByRole("button", { name: "指示を書く" }));
  expect(screen.getByRole("textbox", { name: "メッセージ" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "拒否" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", permissionId: "perm-2", decision: "deny" });
});

test("what was sent and waits on the working server is listed in the box and can be taken back", async () => {
  const user = userEvent.setup();
  const hub = await open(
    { status: "busy", queuedInputs: [{ id: "in-2", text: "/compact", next: true }] },
    { canCancelInput: true },
  );
  expect(screen.getByText("送った指示 1 件")).toBeTruthy();
  expect(screen.getByText("作業が終わったら送ります · 4 件目になります")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "取り消す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.cancelInput", sessionId: "s1", inputId: "in-2" });
});

const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
async function send(user: ReturnType<typeof userEvent.setup>, text: string) {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
  await user.click(screen.getByRole("button", { name: "送信" }));
}
const ticks = () => screen.getAllByRole("button", { name: /^\d+ 件目: / });
const input = (hub: Awaited<ReturnType<typeof open>>) => hub.commands().findLast((c) => c.type === "session.input");

test("an instruction sent while Claude is stopped is the newest page at once; its turn takes that page's place, with no tick more", async () => {
  const user = userEvent.setup();
  const hub = await open();
  await user.click(screen.getByRole("button", { name: "1 件目: README を読んだ" }));
  await send(user, "続けて");
  expect(input(hub)).toMatchObject({ text: "続けて" });
  expect(screen.getByText("4 / 4")).toBeTruthy();
  expect(ticks()).toHaveLength(4);
  expect(screen.getByText("続けて")).toBeTruthy();
  expect(screen.getByText("送っています…")).toBeTruthy();
  // Not listed above the box as well.
  expect(screen.queryByText(/送った指示/)).toBeNull();

  await hub.answer({ ok: true }, input(hub));
  expect(screen.getByText("作業を始めています…")).toBeTruthy();
  // The entry comes before its turn: the page stays until the turn does.
  await hub.say({ type: "transcript.append", machine: "m1", sessionId: "s1", entries: [said("p4", "user", "続けて")] });
  expect(screen.getByText("4 / 4")).toBeTruthy();
  await hub.say({ type: "transcript.turn", machine: "m1", sessionId: "s1", turn: { index: 7, uuid: "p4", prompt: "続けて", ts: new Date().toISOString() } });
  expect(screen.getByText("4 / 4")).toBeTruthy();
  expect(ticks()).toHaveLength(4);
  expect(screen.queryByText("作業を始めています…")).toBeNull();
  expect(screen.getByText(/^4 件目 · あなた/)).toBeTruthy();
});

test("an instruction not sent takes its page away and is back in the box; one that begins no turn, or sent while Claude works, adds no page", async () => {
  const user = userEvent.setup();
  const hub = await open();
  await send(user, "続けて");
  expect(screen.getByText("4 / 4")).toBeTruthy();
  await hub.answer({ ok: false, error: "セッションが見つかりません" }, input(hub));
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(ticks()).toHaveLength(3);
  expect(editor().state.doc.toString()).toBe("続けて");

  // /model alone begins the next instruction's turn (gasho-daemon), not one of its own.
  await send(user, "/model sonnet");
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.getByText("送った指示 1 件")).toBeTruthy();
  await hub.answer({ ok: true }, input(hub));
  expect(screen.queryByText("送った指示 1 件")).toBeNull();

  await hub.say({ type: "machine", machine: machine("m1", [session("s1", { name: "作業", status: "busy" })]) });
  await send(user, "PR の本文も");
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.getByText("送った指示 1 件")).toBeTruthy();
  expect(screen.getByText("送っています…")).toBeTruthy();
  // Without its result, it would stay for the tests after this one as a message that may not have come.
  await hub.answer({ ok: true }, input(hub));
});

test("a question takes Esc with its option focused: it stops without answering", async () => {
  const user = userEvent.setup();
  const hub = await open({
    status: "waiting",
    permissionRequests: [{ id: "q-1", toolName: "AskUserQuestion", input: "{}", at: Date.now(), questions: [{ question: "どちらで進めますか？", header: "進め方", options: [{ label: "A" }, { label: "B" }] }] }],
  });
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "A" })).toBe(document.activeElement);
  await act(() => new Promise((r) => setTimeout(r, 550)));
  await user.keyboard("{Escape}");
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", permissionId: "q-1", decision: "deny" });
});

const question = (extra: Partial<PermissionRequestInfo> = {}): PermissionRequestInfo => ({
  id: "ask-1",
  toolName: "AskUserQuestion",
  input: "{}",
  at: 0,
  questions: [
    { question: "どちらで進めますか？", header: "進め方", options: [{ label: "A 案" }, { label: "B 案" }] },
    { question: "どれを足しますか？", header: "追加", multiSelect: true, options: [{ label: "テスト" }, { label: "文書" }] },
  ],
  ...extra,
});
const plan = question({ toolName: "ExitPlanMode", questions: undefined, plan: "テストを足す" });
const screenAsk = question({ toolName: "mcp__gasho__screenshot", questions: undefined, screen: { device: "d1", deviceName: "DELL-PC", level: "view" } });

/** The working server with "s1" and "s2", each waiting on what is given (nothing: it works on). */
const asked = (one?: PermissionRequestInfo, two?: PermissionRequestInfo) =>
  machine(
    "m1",
    [one, two].map((r, i) => session(`s${i + 1}`, { name: `作業 ${i + 1}`, ...(r ? { status: "waiting", permissionRequests: [r] } : { status: "busy" }) })),
    { sessionsSeq: 1 },
  );

/** Opens "s1" waiting on `r`, beside "s2" waiting on a request of the same id. */
async function openAsking(r: PermissionRequestInfo) {
  const hub = await open();
  // Without a question first: what the test before this one wrote is forgotten.
  await hub.say({ type: "machine", machine: asked() });
  await hub.say({ type: "machine", machine: asked(r, r) });
  return hub;
}

function goTo(sessionId: string) {
  act(() => {
    location.hash = `#/s/m1/${sessionId}`;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

const ownWords = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "進め方：自分の言葉で答える" });
const checkbox = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });

/** Answers both of the questions, one in words, without sending them. */
async function writeAnswer(user: ReturnType<typeof userEvent.setup>, words: string) {
  await user.type(ownWords(), words);
  await user.click(checkbox("文書"));
}

test("an answer being written is as it was left after another session was open, and is not in that session's question", async () => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");

  goTo("s2");
  expect(screen.getByText("0 / 2 問に答えました")).toBeTruthy();
  expect(ownWords().value).toBe("");
  await user.type(ownWords(), "D 案");

  goTo("s1");
  expect(screen.getByText("2 / 2 問に答えました")).toBeTruthy();
  expect(ownWords().value).toBe("C 案");
  expect(checkbox("文書").checked).toBe(true);
  await user.click(screen.getByRole("button", { name: "回答する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", sessionId: "s1", decision: "allow", answers: [{ picked: [], text: "C 案" }, { picked: [1] }] });

  goTo("s2");
  expect(ownWords().value).toBe("D 案");
});

test("with 指示を書く, the answer being written stays in the card", async () => {
  const user = userEvent.setup();
  await openAsking(question());
  await writeAnswer(user, "C 案");
  await user.click(screen.getByRole("button", { name: "指示を書く" }));
  expect(screen.getByRole("textbox", { name: "メッセージ" })).toBeTruthy();
  expect(ownWords().value).toBe("C 案");
  expect(checkbox("文書").checked).toBe(true);
});

test("while an answer is being written, a new build shows the band instead of reloading the page; once it is sent, the page reloads", async () => {
  const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
  const user = userEvent.setup();
  const hub = await openAsking(question());
  const serve = (web: string) => hub.say({ type: "server", server: { version: "1.0.0", web, update: { canUpdate: false } } });
  const band = () => screen.queryByText(/Gasho が新しいバージョンになりました/);
  await writeAnswer(user, "C 案");
  act(() => (document.activeElement as HTMLElement).blur());
  await serve("next");
  expect(reload).not.toHaveBeenCalled();
  expect(band()).toBeTruthy();

  // Not taken: it is still to be sent.
  await user.click(screen.getByRole("button", { name: "回答する" }));
  await hub.answer({ ok: false, error: "答えられませんでした。" });
  await serve("next");
  expect(reload).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "回答する" }));
  await hub.answer({ ok: true });
  await serve("next");
  expect(reload).toHaveBeenCalledTimes(1);
});

test.each([
  { card: "a plan", request: plan, opens: "直してほしいところを伝える", field: "計画の直してほしいところ" },
  { card: "a question of a screen tool", request: screenAsk, opens: "断る", field: "Claude に伝えること" },
])("the words being written in the card of $card are kept too, and do not take the focus from the box", async ({ request, opens, field }) => {
  const user = userEvent.setup();
  await openAsking(request);
  const words = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: field });
  await user.click(screen.getByRole("button", { name: opens }));
  expect(document.activeElement).toBe(words());
  await user.type(words()!, "先にテストを書く");
  expect(hasDrafts()).toBe(true);

  goTo("s2");
  expect(words()).toBeNull();
  goTo("s1");
  expect(words()?.value).toBe("先にテストを書く");

  await user.click(screen.getByRole("button", { name: "指示を書く" }));
  expect(words()?.value).toBe("先にテストを書く");
  expect(document.activeElement).not.toBe(words());
});

/** The question as gasho-daemon shows it from the conversation once it has started again: under another id. */
const askedAgain = (extra: Partial<PermissionRequestInfo> = {}) => question({ id: "question:toolu_1", answerAsMessage: true, ...extra });
/** The working server while gasho-daemon reads the conversation of "s1" for the first time: without it. */
const withoutS1 = machine("m1", [session("s2", { name: "作業 2", status: "busy" })]);

test.each<{ how: string; says: HubToClient[] }>([
  { how: "comes back under another id", says: [{ type: "machine", machine: asked(askedAgain(), question()) }] },
  { how: "leaves with its session and comes back", says: [{ type: "machine", machine: withoutS1 }, { type: "machine", machine: asked(question(), question()) }] },
  { how: "leaves with its session and comes back under another id", says: [{ type: "machine", machine: withoutS1 }, { type: "machine", machine: asked(askedAgain(), question()) }] },
])("an answer being written is as it was left once its question $how, and is sent to it", async ({ says }) => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  for (const m of says) await hub.say(m);

  expect(screen.getByText("2 / 2 問に答えました")).toBeTruthy();
  expect(ownWords().value).toBe("C 案");
  expect(checkbox("文書").checked).toBe(true);
  expect(hasDrafts()).toBe(true);
  await user.click(screen.getByRole("button", { name: "回答する" }));
  const last = says.at(-1);
  const id = last?.type === "machine" ? last.machine.sessions[0]?.permissionRequests?.[0]?.id : undefined;
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", sessionId: "s1", permissionId: id, answers: [{ picked: [], text: "C 案" }, { picked: [1] }] });
});

test("the answer to a session that its working server does not list does not hold back a reload; once listed again, it does", async () => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  await hub.say({ type: "machine", machine: withoutS1 });
  expect(hasDrafts()).toBe(false);
  await hub.say({ type: "machine", machine: asked(question(), question()) });
  expect(hasDrafts()).toBe(true);
});

const [which, more] = question().questions!;
test.each<{ how: string; next: PermissionRequestInfo }>([
  { how: "asks something else", next: askedAgain({ questions: [{ ...which!, question: "どちらを消しますか？" }, more!] }) },
  { how: "offers other options", next: askedAgain({ questions: [{ ...which!, options: [{ label: "B 案" }, { label: "A 案" }] }, more!] }) },
  { how: "can be answered in the terminal only", next: askedAgain({ unanswerable: "expired" }) },
])("an answer being written is not taken to a new question that $how", async ({ next }) => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  await hub.say({ type: "machine", machine: asked(next, question()) });
  expect(hasDrafts()).toBe(false);
  // Nor is it kept for later.
  await hub.say({ type: "machine", machine: asked(question(), question()) });
  expect(ownWords().value).toBe("");
});

// gasho-daemon lets go of the question answered, and shows it from the conversation until Claude goes on: that list comes
// before the result.
test("an answer on its way is not taken to its question shown under another id: it is once it was not taken", async () => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  await user.click(screen.getByRole("button", { name: "回答する" }));
  await hub.say({ type: "machine", machine: asked(askedAgain(), question()) });
  expect(screen.getByText("0 / 2 問に答えました")).toBeTruthy();
  expect(ownWords().value).toBe("");

  await hub.answer({ ok: false, error: "gasho-daemon との接続が切れました。" });
  await hub.say({ type: "machine", machine: asked(askedAgain(), question()) });
  expect(screen.getByText("2 / 2 問に答えました")).toBeTruthy();
  expect(ownWords().value).toBe("C 案");
});

test("an answer that was taken is not in its question shown under another id, nor in the same one asked again", async () => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  await user.click(screen.getByRole("button", { name: "回答する" }));
  await hub.say({ type: "machine", machine: asked(askedAgain(), question()) });
  await hub.answer({ ok: true });
  expect(hasDrafts()).toBe(false);
  for (const id of ["question:toolu_1", "ask-2"]) {
    await hub.say({ type: "machine", machine: asked(askedAgain({ id }), question()) });
    expect(screen.getByText("0 / 2 問に答えました")).toBeTruthy();
    expect(ownWords().value).toBe("");
  }
});

const gone: { how: string; says: HubToClient[] }[] = [
  { how: "is answered elsewhere", says: [{ type: "machine.sessions", machine: "m1", seq: 2, ids: ["s1", "s2"], sessions: asked().sessions.slice(0, 1) }] },
  { how: "can be answered in the terminal only", says: [{ type: "machine", machine: asked(question({ unanswerable: "expired" })) }] },
  { how: "is gone when its session, away for a moment, comes back", says: [{ type: "machine", machine: withoutS1 }, { type: "machine", machine: asked(undefined, question()) }] },
  { how: "goes with its working server", says: [{ type: "machine.removed", id: "m1" }] },
];
test.each(gone)("an answer being written is forgotten once its question $how, also while another session is open", async ({ says }) => {
  const user = userEvent.setup();
  const hub = await openAsking(question());
  await writeAnswer(user, "C 案");
  goTo("s2");
  // The working server is away for a moment: its questions are still there.
  await hub.say({ type: "machine", machine: { ...asked(question(), question()), connected: false } });
  expect(hasDrafts()).toBe(true);

  for (const m of says) await hub.say(m);
  expect(hasDrafts()).toBe(false);
  await hub.say({ type: "machine", machine: asked(question(), question()) });
  goTo("s1");
  expect(ownWords().value).toBe("");
  expect(screen.getByText("0 / 2 問に答えました")).toBeTruthy();
});

test("on an earlier page, Esc closes the palette opened over it and the page stays", async () => {
  const user = userEvent.setup();
  await open();
  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  await user.keyboard("{Meta>}k{/Meta}");
  expect(screen.getByRole("combobox")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByText("2 / 3")).toBeTruthy();
});

test("while the image's preview of the file panel has the focus, ← → go to the images before and after it, not to the pages; closed, they flip the pages again (4rtofl/Gasho.Epic#758)", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/m1/s1/file/shots/b.png";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業" })])] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  await screen.findByText("3 / 3");
  const png = (path: string) => ({ path, size: 250_000, mtime: 1, image: { mime: "image/png", data: "iVBORw0KGgo=" }, writable: true });
  await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "shots/b.png", file: png("shots/b.png") });
  const dir = ["a.png", "b.png", "c.png"].map((name) => ({ name, kind: "file" as const, size: 1 }));
  await hub.say({ type: "dir", machine: "m1", sessionId: "s1", path: "shots", dir: { path: "shots", entries: dir, truncated: false } });
  const preview = screen.getByRole("group", { name: "b.png のプレビュー" });
  expect(screen.getByText("2 / 3")).toBeTruthy();

  act(() => preview.focus());
  await user.keyboard("{ArrowLeft}");
  expect(location.hash).toBe("#/s/m1/s1/file/shots/a.png");
  // The page shown is still the latest one.
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "PR を作るか確認" })).toBeTruthy();

  await user.click(within(screen.getByRole("region", { name: "a.png" })).getByRole("button", { name: "閉じる" }));
  expect(screen.queryByRole("group", { name: /のプレビュー$/ })).toBeNull();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("heading", { name: /テストを 3 件足した/ })).toBeTruthy();
});

test("while the edge of the sidebar or of the side panel has the focus, ← → move that edge, not the pages", async () => {
  const user = userEvent.setup();
  // happy-dom lays nothing out: without room beside the conversation, the panel stays at its narrowest and its edge cannot move.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  location.hash = "#/s/m1/s1/files";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業" })])] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  await screen.findByText("3 / 3");

  const sidebar = screen.getByRole("separator", { name: "サイドバーの幅" });
  act(() => sidebar.focus());
  await user.keyboard("{ArrowRight}");
  expect(sidebar.getAttribute("aria-valuenow")).toBe("256");
  await user.keyboard("{ArrowLeft}");
  expect(sidebar.getAttribute("aria-valuenow")).toBe("248");
  expect(screen.getByText("3 / 3")).toBeTruthy();

  const panel = screen.getByRole("separator", { name: "パネルの幅" });
  act(() => panel.focus());
  // Its edge is on the left: ← makes it wider.
  await user.keyboard("{ArrowLeft}");
  expect(panel.getAttribute("aria-valuenow")).toBe("418");
  await user.keyboard("{ArrowRight}");
  expect(panel.getAttribute("aria-valuenow")).toBe("410");
  expect(screen.getByText("3 / 3")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "PR を作るか確認" })).toBeTruthy();

  // Off the edge, they flip the pages again.
  act(() => panel.blur());
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText("2 / 3")).toBeTruthy();
});

// The skills used, as tags of their names (4rtofl/Gasho.Epic#322).
const SKILLS = [
  { name: "impl-review", description: "実装報告書とブランチの差分を読み直し、PR を出してよいかを判定する。" },
  { name: "pr-draft", description: "ブランチの変更から、PR 名と PR 本文の草案を作る。" },
  { name: "clear-writing", description: "人が読む文章を、初見の読み手が一度で理解できる形に書く。" },
];
const call = (uuid: string, id: string, name: string, input: object, ts?: string): TranscriptEntry => ({
  uuid,
  role: "assistant",
  ts,
  blocks: [{ type: "tool_use", id, name, input: JSON.stringify(input) }],
});
const result = (uuid: string, id: string, content: string): TranscriptEntry => ({ uuid, role: "user", blocks: [{ type: "tool_result", toolUseId: id, content, isError: false }] });
const TYPED_AT = "2026-12-10T10:31:00Z";
const DRAFT_AT = "2026-12-10T10:56:00Z";
const typedTurn = [
  { ...said("k1", "system", "/impl-review 245"), ts: TYPED_AT },
  call("c1", "b1", "Bash", { command: "git diff --stat" }),
  result("r1", "b1", "1 file changed"),
  call("c2", "s1", "Skill", { skill: "pr-draft", args: "--repo Gasho.Web" }, DRAFT_AT),
  result("r2", "s1", "Launching skill: pr-draft"),
  call("c3", "b2", "Bash", { command: "gh pr list --state merged" }),
  result("r3", "b2", "#150"),
  call("c4", "b3", "Read", { file_path: "/repo/CONTRIBUTING.md" }),
  result("r4", "b3", "..."),
];

async function openSkills(list: TranscriptEntry[], pageTurns: TranscriptTurn[], extra: Partial<SessionInfo> = {}) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", ...extra })], { canListSkills: true })] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries: list, start: 0, total: list.length, turns: pageTurns });
  const asked = hub.commands().find((c) => c.type === "session.skills");
  if (asked) await hub.answer({ ok: true, skills: SKILLS }, asked);
  return hub;
}

test("a typed skill is the page's instruction as its tag and arguments; the skills used are tags under the answer, and one pressed tells how it was used", async () => {
  const user = userEvent.setup();
  const list = [
    ...typedTurn,
    said("a1", "assistant", "Draft の PR を作りました。"),
    { ...said("m1", "system", "/model opus"), ts: "2026-12-10T11:00:00Z" },
    said("m2", "system", "Set model to Opus"),
  ];
  const pageTurns: TranscriptTurn[] = [
    { index: 0, uuid: "k1", prompt: "/impl-review 245", ts: TYPED_AT, endTs: "2026-12-10T11:00:00Z", title: { text: "判定は可、Draft の PR を作成", state: "done", by: "haiku" } },
    { index: 10, uuid: "m1", prompt: "/model opus", ts: "2026-12-10T11:00:00Z" },
  ];
  await openSkills(list, pageTurns);
  // A command not among the skills shows as it is.
  expect(await screen.findByText("/model opus")).toBeTruthy();
  expect(screen.queryByText("使ったスキル")).toBeNull();

  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  expect(screen.getByText("245")).toBeTruthy();
  expect(screen.getByText(SKILLS[0]!.description)).toBeTruthy();
  expect(screen.queryByText("/impl-review 245")).toBeNull();
  expect(screen.getByRole("heading", { name: /判定は可/ })).toBeTruthy();

  const tag = (name: string) => screen.getByRole("button", { name });
  expect(screen.getByText("使ったスキル")).toBeTruthy();
  await user.click(tag("pr-draft"));
  expect(tag("pr-draft").getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText(SKILLS[1]!.description)).toBeTruthy();
  expect(screen.getByText(`${clockTime(DRAFT_AT)} · Claude が使った`)).toBeTruthy();
  expect(screen.getByText("--repo Gasho.Web")).toBeTruthy();
  // The calls after it began, until the end of the turn; not the skill's own call.
  expect(screen.getByText(/この間のツール 2 回/)).toBeTruthy();
  await user.click(tag("impl-review"));
  expect(screen.getByText(`${clockTime(TYPED_AT)} · あなたが打った`)).toBeTruthy();
  expect(screen.getByText(/この間のツール 1 回/)).toBeTruthy();
  expect(document.body.textContent).not.toContain('"skill"');
  expect(document.body.textContent).not.toContain("Launching skill");
});

test("an image attached to an instruction is shown small on its page, read from the session (4rtofl/Gasho.Epic#328)", async () => {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  render(<App />);
  const file = "/home/u/.local/share/gasho/attachments/s1/20261210T010000-1-shot.png";
  const prompt = `これを見て\n@${file}`;
  await hub.say({
    type: "transcript.page",
    machine: "m1",
    sessionId: "s1",
    entries: [said("p1", "user", prompt), said("a1", "assistant", "見ました。")],
    start: 0,
    total: 2,
    turns: [{ index: 0, uuid: "p1", prompt, ts: "2026-12-10T01:00:00Z", endTs: "2026-12-10T01:01:00Z", title: { text: "画像を見た", state: "done", by: "mark" } }],
  });
  await screen.findByText("1 / 1");
  expect(screen.getByRole("img", { name: "shot.png" }).getAttribute("src")).toMatch(new RegExp(`/media/m1/s1\\?path=${encodeURIComponent(file)}$`));
});
