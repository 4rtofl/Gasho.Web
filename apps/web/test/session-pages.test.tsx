// The session screen of the Beta feature session-paging (4rtofl/Gasho.Epic#312): a turn at a time, flipped with the
// ticks, ‹ ›, ←→ and the list; Esc goes back to the latest page before it stops anything; what Claude asks takes the
// place of the box, answered with keys; what was sent and waits can be taken back.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { ATTACHMENT_THUMBNAILS, SESSION_PAGING } from "@/lib/beta";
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
  expect(screen.getByRole("button", { name: "最新（3 件目）に戻る" })).toBeTruthy();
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
