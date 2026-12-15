// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The turns of the pages of a conversation (4rtofl/Gasho.Epic#312): how those told one by one join the list, which
// entries a page has, and what it shows of them; the skills used in a turn (4rtofl/Gasho.Epic#322).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { answerText, findSkill, pageParts, skillCall, skillIndex, skillUses, turnEntries, withoutMarkLine, withTurn } from "../src/lib/turns.ts";

const turn = (index: number, uuid: string, extra: Partial<TranscriptTurn> = {}): TranscriptTurn => ({ index, uuid, prompt: uuid, ...extra });

test("a turn told on its own replaces the one of the same instruction or the same first entry, in the order of the conversation", () => {
  const turns = [turn(0, "a"), turn(5, "b")];
  // Its end and title came.
  assert.deepEqual(withTurn(turns, turn(5, "b", { endTs: "t", title: { text: "版を上げた", state: "done", by: "mark" } })), [
    turn(0, "a"),
    turn(5, "b", { endTs: "t", title: { text: "版を上げた", state: "done", by: "mark" } }),
  ]);
  // A new one goes after.
  assert.deepEqual(
    withTurn(turns, turn(9, "c")).map((t) => t.uuid),
    ["a", "b", "c"],
  );
  // /model before the instruction: the turn starts at the note, and the instruction's own entry takes its place.
  assert.deepEqual(
    withTurn([...turns, turn(9, "note")], turn(9, "c")).map((t) => t.uuid),
    ["a", "b", "c"],
  );
});

test("a page has the entries of its turn, and none while the start of its turn is not loaded", () => {
  const turns = [turn(0, "a"), turn(3, "b"), turn(6, "c")];
  const entries = Array.from({ length: 8 }, (_, i) => ({ uuid: `e${i}`, role: "user", blocks: [] }) as TranscriptEntry);
  assert.deepEqual(
    turnEntries(turns, 1, entries, 0)?.map((e) => e.uuid),
    ["e3", "e4", "e5"],
  );
  // The latest turn has every entry after its start.
  assert.deepEqual(
    turnEntries(turns, 2, entries.slice(2), 2)?.map((e) => e.uuid),
    ["e6", "e7"],
  );
  assert.equal(turnEntries(turns, 0, entries.slice(2), 2), undefined);
});

test("a page shows the instruction, what was added during the work and Claude's last text, and counts the rest", () => {
  const text = (uuid: string, role: TranscriptEntry["role"], t: string, extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
    uuid,
    role,
    blocks: [{ type: "text", text: t }],
    ...extra,
  });
  const call = (uuid: string, command: string): TranscriptEntry => ({
    uuid,
    role: "assistant",
    blocks: [{ type: "tool_use", id: uuid, name: "Bash", input: JSON.stringify({ command }) }],
  });
  const entries = [
    text("p", "user", "テストを足して"),
    text("s1", "assistant", "読みます"),
    call("c1", "npm test"),
    text("q", "user", "ついでに lint も", { queued: true }),
    text("sub", "assistant", "サブエージェントの発言", { isSidechain: true }),
    call("c2", "npm run lint"),
    text("a", "assistant", "✅ 完了: 足しました"),
    { uuid: "r", role: "user", blocks: [{ type: "tool_result", toolUseId: "c2", content: "ok" }] } as TranscriptEntry,
  ];
  const parts = pageParts(entries, "p");
  assert.equal(parts.prompt?.uuid, "p");
  assert.deepEqual(
    parts.added.map((e) => e.uuid),
    ["q"],
  );
  assert.equal(parts.answer?.uuid, "a");
  assert.deepEqual(
    parts.steps.map((e) => e.uuid),
    ["s1", "c1", "sub", "c2", "r"],
  );
  // The subagent's text is not Claude's own.
  assert.equal(parts.said, 1);
  assert.equal(parts.tools, 2);
  assert.equal(parts.lastTool?.id, "c2");

  // A shell command's page has no instruction of its own: its entries show as they are.
  assert.equal(pageParts([text("b", "user", "<bash-input>ls</bash-input>")], "b").prompt, undefined);
});

test("where a Stop hook kept Claude going, the page shows Claude's answer before it too; stops with nothing said between are one", () => {
  const text = (uuid: string, role: TranscriptEntry["role"], t: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text: t }] });
  const stop = (uuid: string): TranscriptEntry => ({ uuid, role: "system", blocks: [], stopBlocked: true });
  const call: TranscriptEntry = { uuid: "c1", role: "assistant", blocks: [{ type: "tool_use", id: "c1", name: "Bash", input: "{}" }] };
  const parts = pageParts(
    [
      text("p", "user", "自動処理を作って"),
      text("s1", "assistant", "作ります"),
      text("a1", "assistant", "✅ 完了: 自動処理は今すぐ使えます"),
      stop("h1"),
      stop("h2"),
      text("s2", "assistant", "KB に保存します"),
      call,
      text("a2", "assistant", "KB に保存しました"),
    ],
    "p",
  );
  assert.deepEqual(
    parts.stops.map((s) => s.answer?.uuid),
    ["a1"],
  );
  assert.equal(parts.answer?.uuid, "a2");
  assert.deepEqual(
    parts.steps.map((e) => e.uuid),
    ["s1", "h1", "h2", "s2", "c1"],
  );
  assert.equal(parts.said, 2);

  // Stopped again with nothing said after: no answer after the last stop.
  const again = pageParts([text("p", "user", "直して"), text("a1", "assistant", "直しました"), stop("h1"), call, stop("h2")], "p");
  assert.deepEqual(
    again.stops.map((s) => s.answer?.uuid),
    ["a1"],
  );
  assert.equal(again.answer, undefined);
});

test("what was answered from Gasho is said in words, the device it was answered on left out", () => {
  assert.equal(answerText("[allow] Bash gh pr create (by MacBook)"), "Bash gh pr create を許可");
  assert.equal(answerText("[always] Edit a.ts"), "Edit a.ts を今後も許可");
  assert.equal(answerText("[deny] Bash rm -rf / — やめて"), "Bash rm -rf / — やめて を拒否");
  assert.equal(answerText("[approve] 計画"), "計画を承認");
  assert.equal(answerText("session.input"), undefined);
});

test("the line of the mark a heading was taken from is left out of the answer, and nothing else", () => {
  assert.equal(withoutMarkLine("✅ 完了: README を読みました\n\nこのフォルダーは試すためのものです。"), "このフォルダーは試すためのものです。");
  assert.equal(withoutMarkLine("**❓ 確認: PR を作りますか**\n本文"), "本文");
  assert.equal(withoutMarkLine("本文の ✅ は残す"), "本文の ✅ は残す");
});

test("a skill used is one listed: a plugin's by its name alone when only one ends so, a call cut short by its name; the calls after it are its own", () => {
  const skills = skillIndex([{ name: "pr-draft" }, { name: "gasho:launch-gasho-session" }, { name: "a:same" }, { name: "b:same" }]);
  assert.equal(findSkill(skills, "launch-gasho-session")?.name, "gasho:launch-gasho-session");
  assert.equal(findSkill(skills, "same"), undefined);
  assert.equal(findSkill(skills, "model"), undefined);
  // An input longer than gasho-daemon's limit is cut.
  assert.deepEqual(skillCall('{"skill":"pr-draft","args":"--repo Gasho.W'), { skill: "pr-draft", args: "" });

  const use = (uuid: string, skill: string, isSidechain = false): TranscriptEntry => ({
    uuid,
    role: "assistant",
    isSidechain,
    blocks: [{ type: "tool_use", name: "Skill", input: JSON.stringify({ skill }) }],
  });
  const tool: TranscriptEntry = { uuid: "t", role: "assistant", blocks: [{ type: "tool_use", name: "Bash", input: "{}" }] };
  const uses = skillUses(
    [
      { uuid: "m", role: "system", blocks: [{ type: "text", text: "/model opus" }] },
      tool,
      use("u1", "launch-gasho-session"),
      tool,
      // Not listed, and a subagent's: calls of the skill before.
      use("u2", "unknown"),
      use("u3", "pr-draft", true),
      use("u4", "pr-draft"),
    ],
    skills,
  );
  assert.deepEqual(
    uses.map((u) => [u.skill.name, u.by, u.tools]),
    [
      ["gasho:launch-gasho-session", "claude", 3],
      ["pr-draft", "claude", 0],
    ],
  );
});
