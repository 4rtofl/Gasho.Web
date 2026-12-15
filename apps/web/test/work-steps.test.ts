// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The steps of an agent's work from its calls of set_steps (4rtofl/Gasho.Epic#702): which
// lists are taken, where each other call goes, and what a turn after a wait goes on with.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptEntry } from "@gasho/protocol";
import type { ToolUse } from "../src/lib/transcript-items.ts";
import { carriedInto, isSetStepsCall, planOf, refusedIn, stepsProgress, waitingSteps, workSteps, type PlanStep } from "../src/lib/work-steps.ts";

const setSteps = (id: string, steps: PlanStep[], name = "mcp__gasho__set_steps"): ToolUse => ({ type: "tool_use", id, name, input: JSON.stringify({ steps }) });
const bash = (id: string, command: string): ToolUse => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command }) });
const never = () => false;
const titles = (steps: ReturnType<typeof workSteps>) => steps?.map((s) => [s.title, s.status, s.calls.map((c) => c.id)]);

test("set_steps is told by its name, whichever agent's record it is in", () => {
  for (const name of ["mcp__gasho__set_steps", "set_steps", "gasho/set_steps", "gasho_set_steps"]) assert.equal(isSetStepsCall(setSteps("a", [], name)), true);
  for (const name of ["Bash", "reset_steps", "mcp__gasho__set_steps_old"]) assert.equal(isSetStepsCall(setSteps("a", [], name)), false);
});

test("a list is taken as gasho-daemon takes it: an empty title, two steps in progress and an input cut short change nothing", () => {
  assert.deepEqual(planOf(setSteps("a", [{ title: " 読む ", status: "completed" }, { title: "書く", status: "in_progress" }])), [
    { title: "読む", status: "completed" },
    { title: "書く", status: "in_progress" },
  ]);
  assert.equal(planOf(setSteps("a", [{ title: " ", status: "pending" }])), undefined);
  assert.equal(planOf(setSteps("a", [{ title: "a", status: "in_progress" }, { title: "b", status: "in_progress" }])), undefined);
  assert.equal(planOf(setSteps("a", [{ title: "a", status: "done" as PlanStep["status"] }])), undefined);
  const cut = setSteps("a", [{ title: "a", status: "pending" }]);
  assert.equal(planOf({ ...cut, input: cut.input.slice(0, 20) }), undefined);
  assert.equal(planOf(bash("b", "ls")), undefined);
});

test("each call goes to the step in progress when it was made, those before the first list to its first step", () => {
  const calls = [
    bash("c0", "git fetch"),
    setSteps("s1", [
      { title: "読む", status: "in_progress" },
      { title: "書く", status: "pending" },
    ]),
    bash("c1", "cat a"),
    setSteps("s2", [
      { title: "読む", status: "completed" },
      { title: "書く", status: "in_progress" },
    ]),
    bash("c2", "vim a"),
  ];
  assert.deepEqual(titles(workSteps(calls, never)), [
    ["読む", "completed", ["c0", "c1"]],
    ["書く", "in_progress", ["c2"]],
  ]);
  // No list, no steps.
  assert.equal(workSteps([bash("c0", "ls")], never), undefined);
});

test("a list gasho-daemon refused changes nothing, and a new list keeps each step's calls by its title", () => {
  const first = setSteps("s1", [
    { title: "読む", status: "in_progress" },
    { title: "書く", status: "pending" },
  ]);
  const refused = setSteps("s2", [{ title: "全部", status: "in_progress" }]);
  const renamed = setSteps("s3", [
    { title: "調べる", status: "completed" },
    { title: "読む", status: "completed" },
    { title: "書く", status: "in_progress" },
  ]);
  const calls = [first, bash("c1", "cat a"), refused, bash("c2", "cat b"), renamed, bash("c3", "vim a")];
  assert.deepEqual(titles(workSteps(calls, (c) => c.id === "s2")), [
    ["調べる", "completed", []],
    ["読む", "completed", ["c1", "c2"]],
    ["書く", "in_progress", ["c3"]],
  ]);
});

test("a turn goes on with the steps of the turn before when it waited with steps not done", () => {
  const plan = setSteps("s1", [
    { title: "出す", status: "completed" },
    { title: "CI を待つ", status: "in_progress" },
    { title: "報告する", status: "pending" },
  ]);
  const wait = bash("w1", "gasho-daemon session wait --for CI --then 報告");
  const carried = carriedInto([{ calls: [plan, bash("c1", "gh pr create"), wait], refused: never }]);
  assert.deepEqual(titles(carried), [
    ["出す", "completed", []],
    ["CI を待つ", "in_progress", ["c1"]],
    ["報告する", "pending", []],
  ]);
  // The next turn's calls go to the step in progress of the carried ones.
  assert.deepEqual(titles(workSteps([bash("c2", "gh run view")], never, carried))?.[1], ["CI を待つ", "in_progress", ["c1", "c2"]]);
  // Not when it did not wait, nor when every step was done.
  assert.equal(carriedInto([{ calls: [plan, bash("c1", "gh pr create")], refused: never }]), undefined);
  const done = setSteps("s2", [{ title: "出す", status: "completed" }]);
  assert.equal(carriedInto([{ calls: [done, wait], refused: never }]), undefined);
  // A chain of waits: the turn between, with no list, carries them on.
  assert.deepEqual(titles(carriedInto([{ calls: [plan, wait], refused: never }, { calls: [bash("c3", "gh run view"), wait], refused: never }]))?.[1], [
    "CI を待つ",
    "in_progress",
    ["c3"],
  ]);
});

test("a call is refused when its result is an error", () => {
  const entries: TranscriptEntry[] = [
    { uuid: "a", role: "user", blocks: [{ type: "tool_result", toolUseId: "s1", content: "in_progress は 1 つまで", isError: true }] },
    { uuid: "b", role: "user", blocks: [{ type: "tool_result", toolUseId: "s2", content: "ok", isError: false }] },
  ];
  const refused = refusedIn(entries);
  assert.equal(refused(setSteps("s1", [])), true);
  assert.equal(refused(setSteps("s2", [])), false);
});

test("the steps beside a card while the agent waits: only with a step not done, its calls of wait left out, over those carried", () => {
  const wait = (id: string): ToolUse => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command: "gasho-daemon session wait --for CI --then 報告" }) });
  const plan = setSteps("s", [
    { title: "PR を出す", status: "completed" },
    { title: "CI を待つ", status: "in_progress" },
    { title: "報告する", status: "pending" },
  ]);
  assert.deepEqual(titles(waitingSteps([plan, bash("a", "gh pr create"), wait("w")], never)), [
    ["PR を出す", "completed", []],
    ["CI を待つ", "in_progress", ["a"]],
    ["報告する", "pending", []],
  ]);
  // Every step done, no list, or a refused one: none.
  assert.equal(waitingSteps([setSteps("s", [{ title: "PR を出す", status: "completed" }]), wait("w")], never), undefined);
  assert.equal(waitingSteps([bash("a", "ls"), wait("w")], never), undefined);
  assert.equal(waitingSteps([plan, wait("w")], (c) => c.id === "s"), undefined);
  // A turn with no list of its own goes on with those carried.
  const carried = workSteps([plan], never)!;
  assert.deepEqual(titles(waitingSteps([bash("b", "gh run view"), wait("w")], never, carried))?.[1], ["CI を待つ", "in_progress", ["b"]]);
});

test("how far the steps are: the step now of all, else the first not done, else the last", () => {
  const s = (...statuses: PlanStep["status"][]): PlanStep[] => statuses.map((status, i) => ({ title: `${i}`, status }));
  assert.deepEqual(stepsProgress(s("completed", "completed", "in_progress", "pending")), { at: 3, of: 4 });
  assert.deepEqual(stepsProgress(s("completed", "pending", "pending")), { at: 2, of: 3 });
  assert.deepEqual(stepsProgress(s("completed", "completed")), { at: 2, of: 2 });
});
