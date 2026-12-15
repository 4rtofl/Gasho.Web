// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The steps beside a reply's card while the agent waits to go on (4rtofl/Gasho.Epic#734):
// the card shows in place of the activity, says 「作業中 · HH:MM から」, and has the steps it wrote with set_steps beside
// it (done, now with what it waits for and what it does then, to come), at its right or as a line over it that opens
// the list; the steps carried from the turn before; and the turn as before while it works, with every step done and with
// no steps. The pages' card (PageReplyCard) does the same.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LiveTurn, type LiveTurnInfo, PageReplyCard, type ReplyCards, Transcript } from "@/components/transcript";
import type { TranscriptState } from "@/lib/store";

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
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[]): TranscriptEntry => ({ uuid: `v${++n}`, role, blocks });
const said = (role: TranscriptEntry["role"], text: string) => entry(role, [{ type: "text", text }]);
const bash = (id: string, command: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command }) });
type Status = "pending" | "in_progress" | "completed";
const setSteps = (id: string, ...steps: [string, Status][]): TranscriptEntry =>
  entry("assistant", [{ type: "tool_use", id, name: "mcp__gasho__set_steps", input: JSON.stringify({ steps: steps.map(([title, status]) => ({ title, status })) }) }]);
const call = (block: TranscriptBlock) => entry("assistant", [block]);
const result = (toolUseId: string, content = "ok", isError = false) => entry("user", [{ type: "tool_result", toolUseId, content, isError }]);
const wait = (id: string) => [call(bash(id, "gasho-daemon session wait --for 'sub PR のマージ' --then '報告する'")), result(id)];
const loaded = (entries: TranscriptEntry[]): TranscriptState => ({ entries, start: 0, total: entries.length, loading: false });
const on: ReplyCards = { model: "Opus 5.5", speaker: "Claude" };
// 18:44 in the zone the test runs in.
const at = new Date(2026, 11, 14, 18, 44).getTime();
const awaiting = { for: "sub PR のマージ", then: "報告する", at };
const live = (a?: LiveTurnInfo["awaiting"]): LiveTurnInfo => ({ machineId: "m", connected: true, sessionId: "s", awaiting: a, background: [] });
const view = (entries: TranscriptEntry[], cards: ReplyCards = on, info: LiveTurnInfo = live(awaiting), working = false) => (
  <LiveTurn.Provider value={info}>
    <Transcript state={loaded(entries)} onLoadOlder={() => {}} cards={cards} working={working} />
  </LiveTurn.Provider>
);
const aside = () => document.querySelector<HTMLElement>('[data-waiting-steps="aside"]');
const line = () => document.querySelector<HTMLElement>('[data-waiting-steps="line"]');
const card = () => screen.getByRole("article", { name: "AI の返答" });

const turn = [
  said("user", "Issue を立てて実装を任せて"),
  setSteps("s1", ["親の Issue を起票", "completed"], ["sub-issue を立てる", "completed"], ["sub PR と必須のチェック", "in_progress"], ["自動マージ", "pending"]),
  result("s1"),
  call(bash("c1", "gasho-daemon session launch")),
  result("c1"),
  said("assistant", "実装は別のセッションに任せました。"),
  ...wait("w1"),
];

test("while the agent waits with steps not done, the card shows with the steps at its right, not the activity", () => {
  render(view(turn));
  expect(screen.queryByRole("region", { name: "作業中" })).toBeNull();
  expect(card().textContent).toContain("実装は別のセッションに任せました。");
  expect(within(card()).getByRole("status").textContent).toBe("作業中 · 18:44 から");

  const steps = aside()!;
  expect(steps.closest("[data-card-with-steps]")).toBe(card().closest("[data-card-with-steps]"));
  expect(within(steps).getByRole("heading", { name: "作業工程" })).toBeTruthy();
  expect(steps.textContent).toContain("3 / 4");
  const items = Array.from(within(steps).getByRole("list", { name: "作業工程" }).querySelectorAll<HTMLElement>(":scope > li"));
  expect(items.map((li) => li.dataset.waitingStep)).toEqual(["completed", "completed", "in_progress", "pending"]);
  expect(items.map((li) => li.querySelector("[data-step-mark]")!.getAttribute("data-step-mark"))).toEqual(["completed", "completed", "in_progress", "pending"]);
  expect(items[2]!.getAttribute("aria-current")).toBe("step");
  // What it waits for and what it does then, under the step now only.
  const told = items[2]!.querySelector<HTMLElement>("[data-waiting-for]")!;
  expect(within(told).getByText("待っているもの").nextElementSibling!.textContent).toBe("sub PR のマージ");
  expect(within(told).getByText("終わったら").nextElementSibling!.textContent).toBe("報告する");
  expect(items.filter((li) => li.querySelector("[data-waiting-for]"))).toHaveLength(1);
  // The ring's pulse does not move under reduced motion; neither form has a frame of its own.
  expect(items[2]!.querySelector("[data-step-pulse]")!.className).toContain("motion-reduce:hidden");
  expect(steps.className).not.toMatch(/\bborder\b|\bbg-/);
});

test("the steps at the right stick under the pill at the top, no taller than the room over the chat box, and scroll in their list; the line does not stick", () => {
  render(view(turn));
  const steps = aside()!;
  expect(steps.className).toMatch(/(^|\s)sticky(\s|$)/);
  expect(steps.className).toContain("top-[calc(20px*var(--chat-scale,1)_-_10px)]");
  expect(steps.className).toMatch(/max-h-\[calc\(var\(--transcript-height,100dvh\)_-_var\(--transcript-footer-height,0px\)/);
  // The heading stays; the list scrolls.
  const scroll = steps.querySelector<HTMLElement>("[data-waiting-steps-scroll]")!;
  expect(within(scroll).getByRole("list", { name: "作業工程" })).toBeTruthy();
  expect(scroll.contains(within(steps).getByRole("heading", { name: "作業工程" }))).toBe(false);
  expect(scroll.className).toContain("overflow-y-auto");
  expect(line()!.className).not.toMatch(/\bsticky\b/);
});

test("where the box is narrow, a line over the card says the step now and opens the list on a press", async () => {
  render(view(turn));
  const row = line()!;
  expect(row.compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const button = within(row).getByRole("button", { name: /作業工程 3 \/ 4/ });
  expect(button.textContent).toContain("sub PR と必須のチェック");
  expect(Array.from(row.querySelectorAll<HTMLElement>("[data-step-bar]")).map((b) => b.dataset.stepBar)).toEqual(["completed", "completed", "in_progress", "pending"]);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(within(row).queryByRole("list")).toBeNull();

  await userEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  const list = within(row).getByRole("list", { name: "作業工程" });
  expect(button.getAttribute("aria-controls")).toBe(list.id);
  expect(list.textContent).toContain("sub PR のマージ");

  await userEvent.click(button);
  expect(within(row).queryByRole("list")).toBeNull();
});

test("a turn after a wait that waits again shows the steps carried from the turn before", () => {
  const next = [...turn, said("user", "CI が終わりました"), call(bash("c2", "gh pr view")), result("c2"), said("assistant", "まだマージ待ちです。"), ...wait("w2")];
  render(view(next));
  const card = () => screen.getAllByRole("article", { name: "AI の返答" }).at(-1)!;
  expect(card().textContent).toContain("まだマージ待ちです。");
  expect(aside()!.textContent).toContain("3 / 4");
  expect(aside()!.querySelector('[aria-current="step"]')!.textContent).toContain("sub PR と必須のチェック");
});

test("while the agent works, with every step done and without steps, the turn shows as before", () => {
  // At its work: the activity with the steps, no card.
  const { rerender } = render(view(turn.slice(0, 5), on, live(), true));
  expect(screen.getByRole("region", { name: "作業中" })).toBeTruthy();
  expect(screen.queryByRole("article", { name: "AI の返答" })).toBeNull();
  expect(aside()).toBeNull();

  // Every step done: the activity while it waits, as before.
  const done = [...turn.slice(0, -2), setSteps("s2", ["親の Issue を起票", "completed"], ["自動マージ", "completed"]), result("s2"), ...wait("w2")];
  rerender(view(done));
  expect(screen.getByRole("region", { name: "作業中" })).toBeTruthy();
  expect(aside()).toBeNull();

  // No set_steps: the activity while it waits.
  const plain = [said("user", "待って"), call(bash("c1", "ls")), result("c1"), ...wait("w1")];
  rerender(view(plain));
  expect(screen.getByRole("region", { name: "作業中" })).toBeTruthy();
  expect(aside()).toBeNull();

  // Not waiting: the card, 「完了」, with no steps beside it.
  rerender(view(turn, on, live()));
  expect(within(card()).getByRole("status").textContent).toBe("完了");
  expect(aside()).toBeNull();
});

test("the pages' card shows the steps beside it the same, those of the pages before carried", () => {
  const before = [said("user", "任せて"), setSteps("s1", ["起票", "completed"], ["マージを待つ", "in_progress"], ["報告", "pending"]), result("s1"), ...wait("w1")];
  const page = [said("user", "どう？"), call(bash("c1", "gh pr view")), result("c1"), said("assistant", "まだです。"), ...wait("w2")];
  render(
    <LiveTurn.Provider value={live(awaiting)}>
      <PageReplyCard cards={on} entries={page} status="complete" latest before={[before]} timestamp="18:50 · 6 分">
        <p>まだです。</p>
      </PageReplyCard>
    </LiveTurn.Provider>,
  );
  expect(within(card()).getByRole("status").textContent).toBe("作業中 · 18:44 から");
  expect(aside()!.textContent).toContain("2 / 3");
  expect(aside()!.querySelector('[aria-current="step"]')!.textContent).toContain("マージを待つ");
});
