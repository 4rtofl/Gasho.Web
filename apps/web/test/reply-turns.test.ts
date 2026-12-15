// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The agents' replies as cards, a turn to a card (4rtofl/Gasho.Epic#361): what a card's activity holds, what it copies
// and sends again, and its state.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { firstPlainLine, isWaitCall, lastSaid, modelLabel, pageSteps, promptText, replyMarkdown, replyStatus, saidAfterCalls, workingSteps } from "../src/lib/reply-turns.ts";

let n = 0;
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[], extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  uuid: `u${++n}`,
  role,
  blocks,
  ...extra,
});
const said = (role: TranscriptEntry["role"], text: string, extra: Partial<TranscriptEntry> = {}) => entry(role, [{ type: "text", text }], extra);
const call = (id: string, name = "Bash"): TranscriptBlock => ({ type: "tool_use", id, name, input: "{}" });
const result = (id: string) => entry("user", [{ type: "tool_result", toolUseId: id, content: "ok", isError: false }]);

test("a card copies Claude's own texts as Markdown, and its state follows the work, an interruption and an error of the API", () => {
  const entries = [
    said("assistant", "## 結果\n\n- 1"),
    said("assistant", "サブエージェントの文", { isSidechain: true }),
    entry("assistant", [call("x")]),
    said("assistant", "終わり"),
  ];
  assert.equal(replyMarkdown(entries), "## 結果\n\n- 1\n\n終わり");
  assert.equal(replyStatus(entries, false), "complete");
  assert.equal(replyStatus(entries, true), "generating");
  assert.equal(replyStatus([...entries, said("user", "[Request interrupted by user]", { interrupted: true })], false), "cancelled");
  assert.equal(replyStatus([...entries, said("assistant", "API Error: 529 Overloaded")], false), "error");
});

test("the model is named as Claude Code names it, without (default)", () => {
  assert.equal(modelLabel("Opus 5.5"), "Opus 5.5");
  assert.equal(modelLabel("Sonnet 5.5 (default)"), "Sonnet 5.5");
  assert.equal(modelLabel(undefined), undefined);
  assert.equal(promptText(entry("user", [{ type: "image" } as TranscriptBlock])), undefined);
});

const stepNames = (steps: ReturnType<typeof pageSteps>) => steps.map((s) => (s.kind === "call" ? s.call.id : s.text));

test("a card's activity holds Claude's own calls and what it said before the last of them, not the answer after it", () => {
  const entries = [
    said("assistant", "見ます。"),
    entry("assistant", [call("a")]),
    result("a"),
    entry("assistant", [call("b"), call("c")]),
    entry("assistant", [{ type: "text", text: "途中です。" }, call("d", "Skill")]),
    entry("assistant", [call("e")], { isSidechain: true }),
    said("assistant", "サブエージェントの文", { isSidechain: true }),
    entry("assistant", [{ type: "text", text: "画像です。" }, { type: "image" }]),
    said("user", "割り込みの追加", { queued: true }),
    said("assistant", "終わりました。"),
  ];
  // Oldest first; a subagent's calls and texts are not Claude's own steps.
  assert.deepEqual(stepNames(pageSteps(entries)), ["見ます。", "a", "b", "c", "途中です。", "d"]);
  // A turn with no tool call has no step.
  assert.deepEqual(pageSteps([said("assistant", "はい。"), said("assistant", "以上です。")]), []);
});

test("a page's steps are its entries' own calls and texts; while Claude works, the texts after the last call too", () => {
  const entries = [said("assistant", "調べます。"), entry("assistant", [call("a")]), result("a"), said("assistant", "答えです。")];
  assert.deepEqual(stepNames(pageSteps(entries)), ["調べます。", "a"]);
  assert.deepEqual(stepNames(pageSteps(entries, true)), ["調べます。", "a", "答えです。"]);
});

const shell = (id: string, command: unknown, name = "Bash"): TranscriptBlock => ({ type: "tool_use", id, name, input: JSON.stringify({ command }) });

test("a call of gasho-daemon session wait is told by its command, after cd or a path too, and by no other call", () => {
  const wait = "gasho-daemon session wait --for 'Web のリリース' --then '/cur で報告'";
  const is = (b: TranscriptBlock) => b.type === "tool_use" && isWaitCall(b);
  assert.equal(is(shell("a", wait)), true);
  assert.equal(is(shell("b", `cd /work && ${wait}`)), true);
  assert.equal(is(shell("c", `~/.local/bin/${wait}`)), true);
  // Codex's commands may come as a list of words, and an input that is not JSON as the command itself.
  assert.equal(is(shell("d", ["bash", "-lc", wait], "commandExecution")), true);
  assert.equal(is({ type: "tool_use", id: "e", name: "shell", input: wait }), true);
  assert.equal(is(shell("f", "gasho-daemon session list")), false);
  assert.equal(is(shell("g", "echo my-gasho-daemon session wait")), false);
  assert.equal(is({ type: "tool_use", id: "h", name: "Grep", input: JSON.stringify({ pattern: wait }) }), false);
});

test("while Claude works, its activity leaves out its waits, and says what it said last", () => {
  const entries = [
    said("user", "リリースまで進めて"),
    entry("assistant", [{ type: "text", text: "マージします。" }, call("a")]),
    result("a"),
    said("assistant", "リリースを待ちます。\n\n決めたこと：**版は 1.68.0**"),
    entry("assistant", [shell("w", "gasho-daemon session wait --for x --then y")]),
    entry("user", [{ type: "tool_result", toolUseId: "w", content: "denied", isError: true }]),
    said("assistant", "違う扱いにしたければ教えてください。"),
  ];
  const steps = workingSteps(pageSteps(entries, true));
  // The wait is neither shown nor counted, failed or not.
  assert.deepEqual(
    steps.map((s) => (s.kind === "call" ? `call:${s.call.id}` : s.text)),
    ["マージします。", "call:a", "リリースを待ちます。\n\n決めたこと：**版は 1.68.0**", "違う扱いにしたければ教えてください。"],
  );
  assert.equal(lastSaid(steps), "違う扱いにしたければ教えてください。");
  // What it wrote after its last call (the wait left out), whole, for 「いまの様子」 while it waits.
  assert.deepEqual(saidAfterCalls(steps), ["リリースを待ちます。\n\n決めたこと：**版は 1.68.0**", "違う扱いにしたければ教えてください。"]);
  assert.deepEqual(saidAfterCalls([]), []);
});

test("the heading of what the agent wrote while it waits is its first line that says something, as words", () => {
  assert.equal(firstPlainLine("リリースを待ちます。\n\n決めたこと：**版は 1.68.0**"), "リリースを待ちます。");
  assert.equal(firstPlainLine("\n\n  ## **確認**したこと  \n- a"), "確認したこと");
  assert.equal(firstPlainLine("- [x] `npm test` が通る"), "npm test が通る");
  assert.equal(firstPlainLine("1. [PR #12](https://github.com/o/r/pull/12) を _見て_ ~~いない~~"), "PR #12 を 見て いない");
  assert.equal(firstPlainLine("> 引用の *文*"), "引用の 文");
  // Fences and rules are skipped; a word with underscores keeps them.
  assert.equal(firstPlainLine("```sh\nsnake_case_name\n```"), "snake_case_name");
  assert.equal(firstPlainLine("---\n* * *\n本文"), "本文");
  assert.equal(firstPlainLine(" \n```\n```"), "");
});
