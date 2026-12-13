// The session screen of the Beta feature session-paging (4rtofl/Gasho.Epic#312): a turn at a time, flipped with the
// ticks, ‹ ›, ←→ and the list; Esc goes back to the latest page before it stops anything; what Claude asks takes the
// place of the box, answered with keys; what was sent and waits can be taken back.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { BetaFeature, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { ATTACHMENT_THUMBNAILS, SESSION_PAGING, SKILL_TAGS } from "@/lib/beta";
import { clockTime } from "@/lib/format";
import { pendingOf, removePending } from "@/lib/pending";
import { transcriptKey } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

const paging: BetaFeature = {
  id: SESSION_PAGING,
  name: "やりとりを 1 件ずつめくるセッション画面",
  description: "",
  epic: "4rtofl/Gasho.Epic#312",
  status: "trial",
  default: true,
  requires: { web: "1.51.0", daemon: "1.51.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
};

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
  // What one test sent would be the next one's newest page.
  const key = transcriptKey("m1", "s1");
  for (const p of pendingOf(key)) removePending(key, p.id);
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
  await hub.say({ type: "beta", beta: { channel: "beta", features: [paging], concluded: [] } });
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
  // What came between is folded, counted.
  expect(screen.getByText("途中の発言 1 件とツール 0 回は出していません")).toBeTruthy();
  expect(screen.queryByText("足します")).toBeNull();
  await user.click(screen.getByRole("button", { name: "途中の発言を見る" }));
  expect(screen.getByText("足します")).toBeTruthy();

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
  await hub.say({ type: "beta", beta: { channel: "beta", features: [paging], concluded: [] } });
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
  expect(screen.getByText("途中の発言 1 件とツール 0 回は出していません")).toBeTruthy();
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

// The skills used, as tags of their names (4rtofl/Gasho.Epic#322, the Beta feature skill-tags, with session-paging).
const skillTags: BetaFeature = { ...paging, id: SKILL_TAGS, name: "使ったスキルを名前の札で出す", epic: "4rtofl/Gasho.Epic#322", requires: { web: "1.52.0" } };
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

async function openSkills(list: TranscriptEntry[], pageTurns: TranscriptTurn[], extra: Partial<SessionInfo> = {}, features = [paging, skillTags]) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", ...extra })], { canListSkills: true })] });
  await hub.say({ type: "beta", beta: { channel: "beta", features, concluded: [] } });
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

  // Among the calls, the skill's shows its name and arguments, and that it began: not its input's JSON.
  await user.click(screen.getByRole("button", { name: "途中の発言を見る" }));
  expect(screen.getAllByText("pr-draft --repo Gasho.Web").length).toBeGreaterThan(0);
  expect(screen.getByText("pr-draft を始めました")).toBeTruthy();
  expect(document.body.textContent).not.toContain('"skill"');
  expect(document.body.textContent).not.toContain("Launching skill");
});

test("while Claude works, the skill it runs is a tag with when it began, the skills used so far after it; another one takes its place", async () => {
  const hub = await openSkills(typedTurn.slice(0, 7), [{ index: 0, uuid: "k1", prompt: "/impl-review 245", ts: TYPED_AT }], { status: "busy" });
  const box = (await screen.findByText(/^作業中/)).closest("div.rounded-xl") as HTMLElement;
  expect(within(box).getByText("pr-draft")).toBeTruthy();
  expect(within(box).getByText(`を使用中 · ${clockTime(DRAFT_AT)} から`)).toBeTruthy();
  const trail = screen.getByText("使ったスキル").parentElement!;
  expect(within(trail).getAllByText(/^(impl-review|pr-draft)$/).map((e) => e.textContent)).toEqual(["impl-review", "pr-draft"]);

  await hub.say({
    type: "transcript.append",
    machine: "m1",
    sessionId: "s1",
    entries: [call("c5", "s2", "Skill", { skill: "clear-writing" }, "2026-12-10T11:02:00Z")],
  });
  expect(within(box).queryByText("pr-draft")).toBeNull();
  expect(within(box).getAllByText("clear-writing").length).toBe(2);
  expect(within(box).getByText(`を使用中 · ${clockTime("2026-12-10T11:02:00Z")} から`)).toBeTruthy();
  expect(within(screen.getByText("使ったスキル").parentElement!).getAllByText(/^(impl-review|pr-draft|clear-writing)$/).length).toBe(3);
});

test("without the Beta feature skill-tags, a typed skill shows as it is and a skill's call as its input", async () => {
  const list = [...typedTurn, said("a1", "assistant", "Draft の PR を作りました。")];
  const hub = await openSkills(list, [{ index: 0, uuid: "k1", prompt: "/impl-review 245", ts: TYPED_AT }], {}, [paging]);
  expect(hub.commands().some((c) => c.type === "session.skills")).toBe(false);
  expect(await screen.findByText("/impl-review 245")).toBeTruthy();
  expect(screen.queryByText("使ったスキル")).toBeNull();
  expect(screen.queryByText("pr-draft --repo Gasho.Web")).toBeNull();
  expect(document.body.textContent).toContain("Launching skill: pr-draft");
});

test("an image attached to an instruction is shown small on its page, read from the session (Beta feature attachment-thumbnails)", async () => {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  const thumbnails: BetaFeature = { ...paging, id: ATTACHMENT_THUMBNAILS, epic: "4rtofl/Gasho.Epic#328", requires: { web: "1.52.0" } };
  await hub.say({ type: "beta", beta: { channel: "beta", features: [paging, thumbnails], concluded: [] } });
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
