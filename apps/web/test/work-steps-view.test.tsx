// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The activity while the agent works as the steps it wrote with set_steps, on easyui's Stepper (4rtofl/Gasho.Epic#702):
// the header, the steps' states and their calls opened on a press, the step now folded into a line, 「いまの様子」 while
// it waits, a turn after a wait going on with the steps before, and the activity as before without a list.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SessionInfo, TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { appendEntries, openPages } from "./pages";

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
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[]): TranscriptEntry => ({ uuid: `w${++n}`, role, blocks });
const said = (role: TranscriptEntry["role"], text: string) => entry(role, [{ type: "text", text }]);
const bash = (id: string, command: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command }) });
const read = (id: string, path: string): TranscriptBlock => ({ type: "tool_use", id, name: "Read", input: JSON.stringify({ file_path: path }) });
type Status = "pending" | "in_progress" | "completed";
const setSteps = (id: string, ...steps: [string, Status][]): TranscriptEntry =>
  entry("assistant", [{ type: "tool_use", id, name: "mcp__gasho__set_steps", input: JSON.stringify({ steps: steps.map(([title, status]) => ({ title, status })) }) }]);
const call = (block: TranscriptBlock) => entry("assistant", [block]);
const result = (toolUseId: string, content = "ok", isError = false) => entry("user", [{ type: "tool_result", toolUseId, content, isError }]);
/** The session screen on the conversation, its latest page shown; the session works unless `session` says otherwise. */
let opened = 0;
const view = (entries: TranscriptEntry[], session: Partial<SessionInfo> = { status: "busy" }) => openPages(entries, { session, sessionId: `w${++opened}` });
const stepsList = () => screen.getByRole("list", { name: "作業の工程" });
const stepItems = () => Array.from(stepsList().querySelectorAll<HTMLElement>(":scope > li"));
const stepRow = (title: string) => within(stepsList()).getByRole("button", { name: new RegExp(title) });

const working = [
  said("user", "Stepper を入れて"),
  call(bash("c0", "git fetch")),
  result("c0"),
  setSteps("s1", ["読む", "in_progress"], ["書く", "pending"], ["確かめる", "pending"]),
  result("s1"),
  call(read("c1", "src/transcript.tsx")),
  result("c1"),
  setSteps("s2", ["読む", "completed"], ["書く", "in_progress"], ["確かめる", "pending"]),
  result("s2"),
  call(bash("c2", "npm run typecheck")),
  result("c2", "error TS1109", true),
  call(bash("c3", "npm test")),
];

test("with set_steps in the turn, the activity is its steps on the Stepper: the header, done, now and to come, and no call of set_steps", async () => {
  await view(working);
  const region = screen.getByRole("region", { name: "作業の工程" });
  expect(region.textContent).toContain("3 件中 1 件完了");
  const error = within(region).getByText("エラー 1 件", { selector: "div > span" });
  // Red that reads on the light and the dark screens.
  expect(error.className).toContain("text-red-600");
  expect(error.className).toContain("dark:text-red-400");
  expect(stepItems().map((li) => li.dataset.stepState)).toEqual(["complete", "current", "upcoming"]);
  expect(stepItems()[1]!.getAttribute("aria-current")).toBe("step");
  // The line under a step done is filled; the others are not.
  expect(Array.from(stepsList().querySelectorAll<HTMLElement>("[data-step-line]")).map((l) => l.dataset.stepLine)).toEqual(["filled", "empty"]);
  // The step done says how many calls it made (those before the first list are its own).
  expect(stepItems()[0]!.textContent).toContain("ツール 2 件");
  // No old activity, no 「いまの様子」 while it works, and set_steps neither shown nor counted.
  expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
  expect(screen.queryByRole("region", { name: "いまの様子" })).toBeNull();
  expect(screen.queryByText(/set_steps/)).toBeNull();
  // A step to come does not open.
  expect(within(stepItems()[2]!).queryByRole("button")).toBeNull();
});

test("a step's calls are closed at first and open and close on a press of its row; the step now says the ring, how many and the latest while closed", async () => {
  const user = userEvent.setup();
  const hub = await view(working);
  // Closed: no list of calls.
  expect(within(stepsList()).queryByRole("list")).toBeNull();
  const now = stepItems()[1]!.querySelector<HTMLElement>("[data-step-now]")!;
  expect(now.textContent).toContain("ツール 2 件 ·");
  expect(now.textContent).toContain("Bash");
  expect(now.textContent).toContain("npm test");
  expect(within(now).getByRole("img", { name: "実行中" })).toBeTruthy();

  await user.click(stepRow("書く"));
  expect(stepRow("書く").getAttribute("aria-expanded")).toBe("true");
  const calls = within(stepsList()).getByRole("list", { name: "書くのツール" });
  const rows = Array.from(calls.querySelectorAll<HTMLElement>("[data-work-call]"));
  expect(rows.map((r) => r.dataset.workCall)).toEqual(["error", "running"]);
  // The tool and what it worked on sit on one line of letters; only the icon is in the middle.
  expect(rows[0]!.className).toContain("items-baseline");
  expect(within(rows[0]!).getByRole("img", { name: "エラー" }).className).toContain("self-center");
  expect(rows[0]!.textContent).toContain("npm run typecheck");
  // Open, the step now has no folded line.
  expect(stepItems()[1]!.querySelector("[data-step-now]")).toBeNull();

  // Done, it stays open.
  const next = [...working, result("c3"), setSteps("s3", ["読む", "completed"], ["書く", "completed"], ["確かめる", "in_progress"]), result("s3")];
  await appendEntries(hub, working, next.slice(working.length), `w${opened}`);
  expect(stepRow("書く").getAttribute("aria-expanded")).toBe("true");
  expect(stepItems()[1]!.textContent).toContain("ツール 2 件 · エラー 1 件");
  await user.click(stepRow("書く"));
  expect(stepRow("書く").getAttribute("aria-expanded")).toBe("false");
  expect(within(stepsList()).queryByRole("list", { name: "書くのツール" })).toBeNull();
  // The step now, with no call yet, has no line; one done opens too.
  expect(stepItems()[2]!.querySelector("[data-step-now]")).toBeNull();
  await user.click(stepRow("読む"));
  expect(within(stepsList()).getByRole("list", { name: "読むのツール" }).textContent).toContain("git fetch");
});

test("the ring shows only while a call runs", async () => {
  await view([...working, result("c3")]);
  const now = stepItems()[1]!.querySelector<HTMLElement>("[data-step-now]")!;
  expect(now.textContent).toContain("npm test");
  expect(within(now).queryByRole("img", { name: "実行中" })).toBeNull();
});

test("while the agent waits with every step done, 「いまの様子」 shows over the Stepper", async () => {
  // With a step not done, the card shows with the steps beside it (waiting-steps.test.tsx).
  const waiting = [
    ...working,
    result("c3"),
    setSteps("s3", ["読む", "completed"], ["書く", "completed"], ["確かめる", "completed"]),
    result("s3"),
    call(bash("w1", "gasho-daemon session wait --for 'CI' --then '報告'")),
    result("w1"),
  ];
  await view(waiting, { awaiting: { for: "CI", then: "報告", at: 1 } });
  const note = screen.getByRole("region", { name: "いまの様子" });
  expect(note.textContent).toContain("CI");
  expect(note.compareDocumentPosition(screen.getByRole("region", { name: "作業の工程" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText(/gasho-daemon session wait/)).toBeNull();
});

test("a turn after a wait goes on with the steps of the turn before until it sets its own", async () => {
  const before = [
    said("user", "出して"),
    setSteps("s1", ["PR を出す", "completed"], ["CI を待つ", "in_progress"], ["報告する", "pending"]),
    result("s1"),
    call(bash("c1", "gh run watch")),
    result("c1"),
    call(bash("w1", "gasho-daemon session wait --for CI --then 報告")),
    result("w1"),
  ];
  const after = [...before, said("user", "CI が終わりました"), call(bash("c2", "gh run view"))];
  await view(after);
  expect(screen.getByRole("region", { name: "作業の工程" }).textContent).toContain("3 件中 1 件完了");
  expect(stepItems()[1]!.querySelector("[data-step-now]")!.textContent).toContain("ツール 2 件 ·");

  // Not when the turn before had every step done.
  const done = [
    said("user", "出して"),
    setSteps("s1", ["PR を出す", "completed"]),
    result("s1"),
    call(bash("w1", "gasho-daemon session wait --for CI --then 報告")),
    result("w1"),
    said("user", "次"),
    call(bash("c2", "ls")),
  ];
  await view(done);
  expect(screen.queryByRole("region", { name: "作業の工程" })).toBeNull();
  expect(screen.getByRole("region", { name: "Activity" })).toBeTruthy();
});

test("the calls carried from the page before keep their states, and its errors are counted", async () => {
  const user = userEvent.setup();
  const before = [
    said("user", "出して"),
    setSteps("s1", ["PR を出す", "in_progress"], ["CI を待つ", "pending"]),
    result("s1"),
    call(bash("c1", "gh pr create")),
    result("c1", "no commits", true),
    call(bash("c2", "gh pr create --draft")),
    result("c2"),
    setSteps("s2", ["PR を出す", "completed"], ["CI を待つ", "in_progress"]),
    result("s2"),
    call(bash("w1", "gasho-daemon session wait --for CI --then 報告")),
    result("w1"),
  ];
  await view([...before, said("user", "CI が終わりました"), call(bash("c3", "gh run view"))]);
  const region = screen.getByRole("region", { name: "作業の工程" });
  expect(within(region).getByText("エラー 1 件", { selector: "div > span" })).toBeTruthy();
  expect(stepItems()[0]!.textContent).toContain("ツール 2 件 · エラー 1 件");
  await user.click(stepRow("PR を出す"));
  const calls = within(stepsList()).getByRole("list", { name: "PR を出すのツール" });
  expect(Array.from(calls.querySelectorAll<HTMLElement>("[data-work-call]")).map((r) => r.dataset.workCall)).toEqual(["error", "success"]);
  // The call of the page shown runs.
  await user.click(stepRow("CI を待つ"));
  const now = within(stepsList()).getByRole("list", { name: "CI を待つのツール" });
  expect(Array.from(now.querySelectorAll<HTMLElement>("[data-work-call]")).map((r) => r.dataset.workCall)).toEqual(["running"]);
});

test("a turn with no set_steps shows the activity as before", async () => {
  const plain = [said("user", "テスト"), call(bash("c1", "npm test"))];
  await view(plain);
  expect(screen.getByRole("region", { name: "Activity" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "作業の工程" })).toBeNull();
});
