// Claude's replies as cards, a turn to a card (the Beta feature ai-response-cards, 4rtofl/Gasho.Epic#361): how the rows
// are put into turns, what a card's body and summary hold, what it copies and sends again, and its state.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { modelLabel, promptText, replyBody, replyCalls, replyMarkdown, replySegments, replyStatus } from "../src/lib/reply-turns.ts";
import { transcriptItems } from "../src/lib/transcript-items.ts";

let n = 0;
const entry = (role: TranscriptEntry["role"], blocks: TranscriptBlock[], extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  uuid: `u${++n}`,
  role,
  blocks,
  ...extra,
});
const said = (role: TranscriptEntry["role"], text: string, extra: Partial<TranscriptEntry> = {}) => entry(role, [{ type: "text", text }], extra);
const call = (id: string): TranscriptBlock => ({ type: "tool_use", id, name: "Bash", input: "{}" });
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
