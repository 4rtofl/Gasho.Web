// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Claude's replies as cards, a turn to a card (4rtofl/Gasho.Epic#361): how the rows
// are put into turns, what a card's body and summary hold, what it copies and sends again, and its state.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import {
  activityBody,
  firstPlainLine,
  isWaitCall,
  lastSaid,
  modelLabel,
  pageSteps,
  promptText,
  replyBody,
  replyCalls,
  replyMarkdown,
  replySegments,
  replyStatus,
  replySteps,
  saidAfterCalls,
  workingBody,
  workingSteps,
} from "../src/lib/reply-turns.ts";
import { transcriptItems } from "../src/lib/transcript-items.ts";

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

const itemsOf = (entries: TranscriptEntry[]) => {
  const calls = new Set(entries.flatMap((e) => e.blocks.flatMap((b) => (b.type === "tool_use" && b.id ? [b.id] : []))));
  return transcriptItems(entries, 0, (id) => Boolean(id && calls.has(id)));
};

test("a message the person sent starts a turn, up to the next one; shell commands and compactions stay between turns", () => {
  const entries = [
    said("assistant", "前のページの続き"),
    said("user", "テストを流して"),
    entry("assistant", [call("t1")]),
    result("t1"),
    said("assistant", "流しました。"),
    said("user", "<bash-input>git status</bash-input>"),
    said("user", "<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>"),
    said("user", "PR にして"),
    said("user", "タイトルは日本語で", { queued: true }),
    said("assistant", "作りました。"),
  ];
  const segments = replySegments(itemsOf(entries));
  assert.deepEqual(
    segments.map((s) => (s.kind === "row" ? s.item.kind : `turn(${s.items.length})`)),
    // The turn whose message is on an older page; its message and turn; the shell command; a message taken in while
    // Claude worked stays in its turn.
    ["turn(1)", "entry", "turn(2)", "shell", "entry", "turn(2)"],
  );
  const second = segments[2];
  assert.equal(second?.kind === "turn" && promptText(second.prompt), "テストを流して");
  // A message with nothing after it yet has an empty turn.
  const waiting = replySegments(itemsOf([said("user", "続けて")]));
  const last = waiting.at(-1);
  assert.equal(last?.kind === "turn" ? last.items.length : -1, 0);
});

test("a card's body leaves Claude's own tool calls to its summary, which counts them all; a subagent's stay in the body", () => {
  const entries = [
    said("assistant", "見ます。"),
    entry("assistant", [call("a")]),
    result("a"),
    entry("assistant", [call("b"), call("c")]),
    entry("assistant", [{ type: "text", text: "途中です。" }, call("d")]),
    entry("assistant", [call("e")], { isSidechain: true }),
    said("assistant", "終わりました。"),
  ];
  const items = itemsOf(entries);
  assert.deepEqual(
    replyCalls(items).map((c) => c.id),
    ["a", "b", "c", "d"],
  );
  const body = replyBody(items);
  assert.deepEqual(
    body.map((i) => (i.kind === "entry" ? i.entry.blocks.map((b) => b.type).join("+") : i.kind)),
    ["text", "text+tool_use", "tool_use", "text"],
  );
});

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

const stepNames = (steps: ReturnType<typeof replySteps>) => steps.map((s) => (s.kind === "call" ? s.call.id : s.text));

test("a card's activity holds Claude's own calls and what it said before the last of them; the body keeps the answer after it", () => {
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
  const items = itemsOf(entries);
  // Oldest first; a subagent's calls and texts are not Claude's own steps.
  assert.deepEqual(stepNames(replySteps(items)), ["見ます。", "a", "b", "c", "途中です。", "d"]);
  // The body: the subagent's rows, an entry with an image (its text is a step too), the message taken in, the answer.
  assert.deepEqual(
    activityBody(items).map((i) => (i.kind === "entry" ? i.entry.blocks.map((b) => (b.type === "text" ? b.text : b.type)).join("+") : i.kind)),
    ["tool_use", "サブエージェントの文", "画像です。+image", "割り込みの追加", "終わりました。"],
  );
  // A turn with no tool call keeps all its texts in its body, and has no step.
  const plain = itemsOf([said("assistant", "はい。"), said("assistant", "以上です。")]);
  assert.deepEqual(replySteps(plain), []);
  assert.equal(activityBody(plain).length, 2);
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

test("while Claude works, its activity leaves out its waits, says what it said last, and the body keeps no step", () => {
  const entries = [
    said("user", "リリースまで進めて"),
    entry("assistant", [{ type: "text", text: "マージします。" }, call("a")]),
    result("a"),
    said("assistant", "リリースを待ちます。\n\n決めたこと：**版は 1.68.0**"),
    entry("assistant", [shell("w", "gasho-daemon session wait --for x --then y")]),
    entry("user", [{ type: "tool_result", toolUseId: "w", content: "denied", isError: true }]),
    said("assistant", "違う扱いにしたければ教えてください。"),
  ];
  const turn = replySegments(itemsOf(entries)).at(-1);
  assert.ok(turn?.kind === "turn");
  const steps = workingSteps(replySteps(turn.items, true));
  // The wait is neither shown nor counted, failed or not.
  assert.deepEqual(
    steps.map((s) => (s.kind === "call" ? `call:${s.call.id}` : s.text)),
    ["マージします。", "call:a", "リリースを待ちます。\n\n決めたこと：**版は 1.68.0**", "違う扱いにしたければ教えてください。"],
  );
  assert.equal(lastSaid(steps), "違う扱いにしたければ教えてください。");
  // What it wrote after its last call (the wait left out), whole, for 「いまの様子」 while it waits.
  assert.deepEqual(saidAfterCalls(steps), ["リリースを待ちます。\n\n決めたこと：**版は 1.68.0**", "違う扱いにしたければ教えてください。"]);
  assert.deepEqual(saidAfterCalls([]), []);
  // Its texts and calls are all steps: no row of them is left in the body.
  assert.deepEqual(workingBody(turn.items), []);
  // An image Claude made keeps its entry in the body.
  const withImage = replySegments(itemsOf([said("user", "描いて"), entry("assistant", [{ type: "text", text: "どうぞ" }, { type: "image" }])])).at(-1);
  assert.ok(withImage?.kind === "turn");
  assert.equal(workingBody(withImage.items).length, 1);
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

test("a turn that ended waiting to go on keeps in its body what it wrote before its calls of `gasho-daemon session wait`", () => {
  const wait = (id: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: JSON.stringify({ command: "gasho-daemon session wait --for CI --then 報告" }) });
  const entries = [said("assistant", "見ます。"), entry("assistant", [call("a")]), result("a"), said("assistant", "任せました。"), entry("assistant", [wait("w")]), result("w")];
  const texts = (items: ReturnType<typeof itemsOf>) => items.flatMap((i) => (i.kind === "entry" ? i.entry.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])) : []));
  // As before, the call of wait is the last call: what came before it is steps.
  assert.deepEqual(texts(activityBody(itemsOf(entries))), []);
  // Waited: the answer is what it wrote after its other calls; the call of wait is not in the body.
  const body = activityBody(itemsOf(entries), true);
  assert.deepEqual(texts(body), ["任せました。"]);
  assert.equal(body.some((i) => i.kind === "tools" || (i.kind === "entry" && i.entry.blocks.some((b) => b.type === "tool_use"))), false);
});
