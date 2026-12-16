// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a card of Claude's reply holds (4rtofl/Gasho.Epic#471): the page's heading and when it ended, what Claude does
// while it works (easyui's AI Agent Activity, in place of the card), and the plugins' parts at the bottom of the latest
// card (P24); in a plugin's conversation, which has no cards, the parts as before.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PluginInfo, SessionInfo, TranscriptBlock, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { LiveTurn, type LiveTurnInfo, type ReplyCards, Transcript } from "@/components/transcript";
import { clockTime } from "@/lib/format";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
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
  uuid: `r${++n}`,
  role,
  blocks,
  ...extra,
});
const said = (role: TranscriptEntry["role"], text: string, extra: Partial<TranscriptEntry> = {}) => entry(role, [{ type: "text", text }], extra);
const bash = (id: string, command: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command }) });
const skill = (id: string, name: string): TranscriptBlock => ({ type: "tool_use", id, name: "Skill", input: JSON.stringify({ skill: name }) });
const result = (toolUseId: string, content: string) => entry("user", [{ type: "tool_result", toolUseId, content, isError: false }]);
const loaded = (entries: TranscriptEntry[]): TranscriptState => ({ entries, start: 0, total: entries.length, loading: false });
const cardsValue: ReplyCards = { model: "Opus 5.5", speaker: "Claude" };
const cards = () => screen.queryAllByRole("article", { name: "AI の返答" });
const steps = (within_: HTMLElement) => Array.from(within_.querySelectorAll<HTMLElement>("[data-activity-status]"));

test("the plugins' part of the latest card goes in the latest card only; without a card for the latest turn, at the end of the conversation", () => {
  const entries = [said("user", "1 つめ"), said("assistant", "はい。"), said("user", "2 つめ"), said("assistant", "どうぞ。")];
  const end = <p>候補</p>;
  const { rerender } = render(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} cardEnd={end} end={<p>末尾</p>} />);
  expect(screen.getAllByText("候補")).toHaveLength(1);
  expect(screen.getByText("候補").closest("article")).toBe(cards()[1]);
  expect(screen.getByText("候補").closest("[data-reply-card-end]")).toBeTruthy();
  // A shell command after it: the latest turn has no card.
  const shell = [...entries, said("user", "<bash-input>ls</bash-input>"), said("user", "<bash-stdout>a</bash-stdout><bash-stderr></bash-stderr>")];
  rerender(<Transcript state={loaded(shell)} onLoadOlder={() => {}} cards={cardsValue} cardEnd={end} end={<p>末尾</p>} />);
  expect(screen.getAllByText("候補")).toHaveLength(1);
  expect(screen.getByText("候補").closest("article")).toBeNull();
  // Without the cards, there is no such place.
  rerender(<Transcript state={loaded(entries)} onLoadOlder={() => {}} cardEnd={end} end={<p>末尾</p>} />);
  expect(screen.queryByText("候補")).toBeNull();
});

// ---- the pages (4rtofl/Gasho.Epic#312) ----

const pageEntries = [
  said("user", "README を読んで", { uuid: "p1" }),
  said("assistant", "読みました。"),
  said("user", "テストを足して", { uuid: "p2" }),
  said("assistant", "足します。"),
  entry("assistant", [bash("t1", "npm test")]),
  result("t1", "ok"),
  said("assistant", "テストを 3 件足しました。"),
];
const pageTurns: TranscriptTurn[] = [
  { index: 0, uuid: "p1", prompt: "README を読んで", ts: "2026-12-10T01:00:00Z", endTs: "2026-12-10T01:02:00Z" },
  { index: 2, uuid: "p2", prompt: "テストを足して", ts: "2026-12-10T06:07:00Z", endTs: "2026-12-10T06:47:00Z", title: { text: "テストを 3 件足した", state: "done", by: "haiku" } },
];

async function openPages(extra: Partial<SessionInfo> = {}, entries = pageEntries, turns = pageTurns) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", model: "Opus 5.5", ...extra })])] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, turns });
  await screen.findByText(`${turns.length} / ${turns.length}`);
  return hub;
}

test("on a page, the card's header says when the turn ended and how long it took, and the heading is its bold title; none outside", async () => {
  const user = userEvent.setup();
  await openPages();
  const [card] = cards();
  expect(within(card!).getByText(`${clockTime("2026-12-10T06:47:00Z")} · 40 分`)).toBeTruthy();
  const heading = within(card!).getByRole("heading", { name: /テストを 3 件足した/ });
  expect(heading.className).toContain("font-semibold");
  expect(screen.getAllByRole("heading", { name: /テストを 3 件足した/ })).toHaveLength(1);
  expect(within(card!).getByText("テストを 3 件足しました。")).toBeTruthy();
  // What Claude said on the way and its calls are not counted under the page.
  expect(screen.queryByText(/途中の発言 .* 件/)).toBeNull();

  // A page with no heading made has no title line, and the prompt is not put in its place.
  await user.click(screen.getByRole("button", { name: "前のやりとり" }));
  const earlier = cards()[0]!;
  expect(within(earlier).queryByRole("heading")).toBeNull();
  expect(screen.queryByRole("heading", { name: /読みました|README を読んで/ })).toBeNull();
});

const workEntries = [said("user", "PR を作って", { uuid: "w1" }), said("assistant", "作ります。"), entry("assistant", [bash("t9", "gh pr create")])];
const workTurns: TranscriptTurn[] = [{ index: 0, uuid: "w1", prompt: "PR を作って", ts: "2026-12-10T06:07:00Z" }];

test("the latest page while Claude works is its activity, in place of the card and of the box that waited for the answer", async () => {
  await openPages({ status: "busy" }, workEntries, workTurns);
  expect(cards()).toHaveLength(0);
  const activity = screen.getByRole("region", { name: "作業中" });
  expect(within(activity).getByText("gh pr create")).toBeTruthy();
  expect(screen.queryByText("終わると、ここに回答が出ます。")).toBeNull();
  // Nothing to regenerate while it works.
  expect(screen.queryByRole("button", { name: "返答を作り直す" })).toBeNull();
});

test("while Claude waits for an answer, the page's activity says it waits", async () => {
  await openPages({ status: "waiting", permissionRequests: [{ id: "perm-1", toolName: "Bash", input: "{}", summary: "gh pr create", at: Date.now() }] }, workEntries, workTurns);
  expect(cards()).toHaveLength(0);
  const activity = screen.getByRole("region", { name: "作業中" });
  expect(within(activity.parentElement!).getByText(/確認を待っています/)).toBeTruthy();
});

test("the answer before a Stop hook kept Claude going is in the card's body, not again among the activity's steps", async () => {
  const user = userEvent.setup();
  const stopEntries = [
    said("user", "自動処理を作って", { uuid: "k1" }),
    said("assistant", "自動処理は今すぐ使えます。"),
    entry("system", [], { stopBlocked: true }),
    entry("assistant", [bash("t5", "kb place")]),
    result("t5", "ok"),
    said("assistant", "KB に保存しました。"),
  ];
  await openPages({}, stopEntries, [{ index: 0, uuid: "k1", prompt: "自動処理を作って", ts: "2026-12-10T06:07:00Z", endTs: "2026-12-10T06:09:00Z" }]);
  const [card] = cards();
  expect(within(card!).getAllByText("自動処理は今すぐ使えます。")).toHaveLength(1);
  expect(within(card!).getByText("Stop の hook で続けました")).toBeTruthy();
});

// ---- the plugins' place at the bottom of the latest card (P24) ----

const plugin: PluginInfo = {
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.29", web: { js: "web.js" }, permissions: [] },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
};

async function openWithPlugin(entries: TranscriptEntry[], turns?: TranscriptTurn[], agent?: SessionInfo["agent"]) {
  location.hash = "#/s/m1/s1";
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { name: "作業", ...(agent ? { agent } : {}) })])], plugins: [plugin] });
  render(<App />);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "s1", entries, start: 0, total: entries.length, ...(turns ? { turns } : {}) });
  await screen.findAllByText(/次の候補/);
  return hub;
}

const plainEntries = [said("user", "1 つめ"), said("assistant", "はい。"), said("user", "2 つめ"), said("assistant", "どうぞ。")];

test("with the cards, a plugin's part that uses either place shows once, at the bottom of the latest card", async () => {
  await openWithPlugin(plainEntries);
  const shown = screen.getAllByText(/次の候補/);
  expect(shown).toHaveLength(1);
  expect(shown[0]!.textContent).toBe("次の候補（カード）");
  expect(shown[0]!.closest("article")).toBe(cards().at(-1));
});

test("with the cards, when the latest turn has no card, the part shows once at the end of the conversation", async () => {
  const shell = [...plainEntries, said("user", "<bash-input>ls</bash-input>"), said("user", "<bash-stdout>a</bash-stdout><bash-stderr></bash-stderr>")];
  await openWithPlugin(shell);
  const shown = screen.getAllByText(/次の候補/);
  expect(shown).toHaveLength(1);
  expect(shown[0]!.closest("article")).toBeNull();
});

test("on the pages with the cards, the part shows once, at the bottom of the latest page's card", async () => {
  await openWithPlugin(pageEntries, pageTurns);
  const shown = screen.getAllByText(/次の候補/);
  expect(shown).toHaveLength(1);
  expect(shown[0]!.closest("[data-reply-card-end]")).toBeTruthy();
  expect(shown[0]!.closest("article")).toBe(cards()[0]);
  // An earlier page has no place: the part stays with the latest.
  await act(async () => {
    await userEvent.setup().click(screen.getByRole("button", { name: "前のやりとり" }));
  });
  expect(screen.queryByText(/次の候補/)).toBeNull();
});

test("while the agent waits, what it wrote is folded under its first line in 「いまの様子」, and stays open for the turn", async () => {
  const user = userEvent.setup();
  const live = (awaiting?: LiveTurnInfo["awaiting"]): LiveTurnInfo => ({ machineId: "m", connected: true, sessionId: "s", awaiting, background: [] });
  const waiting = { for: "Web のリリース", then: "/cur で報告", at: 1 };
  const wait = (id: string) => entry("assistant", [bash(id, "gasho-daemon session wait --for 'Web のリリース' --then '/cur で報告'")]);
  const turn = [
    said("user", "リリースまで進めて"),
    entry("assistant", [bash("m1", "gh pr merge --auto")]),
    result("m1", "ok"),
    said("assistant", "## **リリース**を待ちます\n\n- 版は 1.68.0\n- 違う扱いにしたければ教えてください。"),
    wait("w1"),
    result("w1", "ok"),
  ];
  const view = (entries: TranscriptEntry[], info: LiveTurnInfo, working = false) => (
    <LiveTurn.Provider value={info}>
      <Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} working={working} />
    </LiveTurn.Provider>
  );
  const { rerender } = render(view(turn, live(waiting)));
  const note = screen.getByRole("region", { name: "いまの様子" });
  // What it waits for and what it does then are not folded.
  expect(note.textContent).toContain("Web のリリース");
  expect(note.textContent).toContain("/cur で報告");
  const fold = within(note).getByRole("button", { name: "リリースを待ちます" });
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(within(note).queryByText("版は 1.68.0")).toBeNull();

  await user.click(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  expect(within(note).getByText("版は 1.68.0")).toBeTruthy();
  expect(note.querySelector("[data-answer]")?.textContent).toContain("違う扱いにしたければ教えてください。");

  // It goes on, then waits again in the same turn: still open.
  const more = [...turn, entry("assistant", [bash("c1", "gh run watch")]), result("c1", "ok"), said("assistant", "CI が通りました。リリースを待ちます。"), wait("w2")];
  rerender(view(more, live(undefined), true));
  rerender(view(more, live(waiting)));
  const again = within(screen.getByRole("region", { name: "いまの様子" })).getByRole("button", { name: "CI が通りました。リリースを待ちます。" });
  expect(again.getAttribute("aria-expanded")).toBe("true");
  await user.click(again);
  expect(again.getAttribute("aria-expanded")).toBe("false");
});

test("while the agent works, the activity's header only says how it goes, and 「ほか N 件の作業」 puts the steps before over the latest two, then 「たたむ」 takes them away", async () => {
  const user = userEvent.setup();
  const live: LiveTurnInfo = { machineId: "m", connected: true, sessionId: "s", background: [] };
  const turn = (count: number) => {
    const entries = [said("user", "テストを流して")];
    for (let i = 0; i < count; i++) entries.push(entry("assistant", [bash(`p${i}`, `step ${i}`)]), result(`p${i}`, "ok"));
    return entries;
  };
  const view = (entries: TranscriptEntry[]) => (
    <LiveTurn.Provider value={live}>
      <Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cardsValue} working />
    </LiveTurn.Provider>
  );
  const { rerender } = render(view(turn(5)));
  const activity = screen.getByRole("region", { name: "Activity" });
  const shown = () => steps(activity).map((s) => s.textContent?.match(/step \d/)?.[0]);

  // The header is no button and has no ▸; pressing it changes nothing.
  const header = within(activity).getByText("Activity");
  expect(within(activity).queryByRole("button", { name: /Activity/ })).toBeNull();
  expect(header.parentElement?.querySelector("svg")).toBeNull();
  await user.click(header);
  expect(shown()).toEqual(["step 3", "step 4"]);

  const latest = steps(activity);
  await user.click(within(activity).getByRole("button", { name: "ほか 3 件の作業" }));
  const fold = within(activity).getByRole("button", { name: "たたむ" });
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  expect(shown()).toEqual(["step 0", "step 1", "step 2", "step 3", "step 4"]);
  // The latest two are the same rows, still last; the line stays over the steps.
  const [, , , ...last] = steps(activity);
  expect(last).toHaveLength(2);
  last.forEach((s, i) => expect(s).toBe(latest[i]));
  expect(fold.compareDocumentPosition(steps(activity)[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  await user.click(fold);
  expect(shown()).toEqual(["step 3", "step 4"]);
  expect(within(activity).getByRole("button", { name: "ほか 3 件の作業" }).getAttribute("aria-expanded")).toBe("false");

  // Two steps or fewer: neither line.
  rerender(view(turn(2)));
  const few = screen.getByRole("region", { name: "Activity" });
  expect(steps(few).map((s) => s.textContent?.match(/step \d/)?.[0])).toEqual(["step 0", "step 1"]);
  expect(within(few).queryByRole("button", { name: /ほか|たたむ/ })).toBeNull();
});
