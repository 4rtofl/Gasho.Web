// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { TranscriptEntry } from "@gasho/protocol";
import {
  addPending,
  notRecordedYet,
  pendingOf,
  pendingShown,
  recorded,
  recordedAsSent,
  savedName,
  SENT_GRACE_MS,
  sessionWorking,
  settlePending,
  type PendingMessage,
  type SentAs,
} from "../src/lib/pending.ts";

const message = (text: string, extra: Partial<PendingMessage> = {}): PendingMessage => ({
  id: "p1",
  text,
  files: [],
  after: 2,
  state: "sending",
  at: 1_000,
  ...extra,
});
const entry = (role: TranscriptEntry["role"], text: string, extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  uuid: `${role}-${text}`,
  role,
  blocks: [{ type: "text", text }],
  ...extra,
});

test("a message is recorded once an entry after the ones the conversation had when it was sent holds it", () => {
  const p = message("テストを直して\nCI も通して");
  const before = [entry("user", "テストを直して\nCI も通して"), entry("assistant", "直しました")];
  // The same text sent earlier does not count.
  assert.equal(recorded(p, before, 0), false);
  // /model switched the model first: its notes come before the message.
  const after = [...before, entry("system", "/model"), entry("system", "Set model to Opus 5.5 for this session only")];
  assert.equal(recorded(p, after, 0), false);
  // Claude Code may lay out the spaces and line breaks differently.
  assert.equal(recorded(p, [...after, entry("user", "テストを直して CI も通して")], 0), true);
  // An older page loaded since puts entries before the ones loaded then: entries[0] is now entry 8 of the
  // conversation, and the message was sent when it had 12.
  const sent = message("テストを直して\nCI も通して", { after: 12 });
  const loaded = [entry("user", "前の話"), entry("assistant", "前の返事"), ...after, entry("user", "テストを直して\nCI も通して")];
  assert.equal(recorded(sent, loaded, 8), true);
  assert.equal(recorded(sent, loaded.slice(0, 6), 8), false);
});

test("tool results, a subagent's messages and Claude's replies do not count as the message", () => {
  const p = message("ls を見て", { after: 0 });
  assert.equal(recorded(p, [entry("assistant", "ls を見て")], 0), false);
  assert.equal(recorded(p, [entry("user", "ls を見て", { isSidechain: true })], 0), false);
  const result: TranscriptEntry = { uuid: "r", role: "user", blocks: [{ type: "tool_result", toolUseId: "t", content: "ls を見て", isError: false }] };
  assert.equal(recorded(p, [result], 0), false);
});

test("files sent alone, shell commands and slash commands are recognized as Claude Code records them", () => {
  const files = message("", { after: 0, files: ["a.png"] });
  assert.equal(recorded(files, [entry("user", "@/home/u/.local/share/gasho/attachments/s1/20261113T100000-1-a.png")], 0), true);
  assert.equal(recorded(files, [entry("user", "別の話")], 0), false);
  // A text with files: the text, then the files' paths.
  const both = message("この画像を見て", { after: 0, files: ["a.png"] });
  assert.equal(recorded(both, [entry("user", "この画像を見て\n\n@/x/gasho/attachments/s1/1-a.png")], 0), true);
  const shell = message("!git status", { after: 0 });
  assert.equal(recorded(shell, [entry("user", "<bash-input>git status</bash-input>")], 0), true);
  const slash = message("/effort ultracode on", { after: 0 });
  assert.equal(recorded(slash, [entry("system", "/effort ultracode on")], 0), true);
  // A note is the message only for a slash command, and only when it starts with it.
  assert.equal(recorded(message("ok", { after: 0 }), [entry("system", "Kept model as Opus 5.5 (token budget ok)")], 0), false);
  assert.equal(recorded(slash, [entry("system", "Ultracode on: /effort ultracode on")], 0), false);
});

test("a message whose result never came is found only as it was sent, not by another that starts alike", () => {
  const dir = "@/home/u/.local/share/gasho/attachments/s1";
  const sent = (text: string, files: string[] = []): SentAs => ({ text, files, after: 0, at: 0 });
  const found = (m: SentAs, entries: TranscriptEntry[]) => recordedAsSent([m], entries, 0)[0] !== -1;
  // Not reached: another message shows in the conversation.
  const url = sent("https://github.com/4rtofl/Gasho/pull/118 をレビューしてください。", ["notes.txt"]);
  assert.equal(found(url, [entry("user", "https://github.com/4rtofl/Gasho/pull/119 をレビューしてください。")]), false);
  const test1 = sent("テストして", ["notes.txt"]);
  assert.equal(found(test1, [entry("user", "先にテストしてから直してください")]), false);
  assert.equal(found(sent("テストして"), [entry("user", "先にテストしてから直してください")]), false);
  const alone = sent("", ["a.png"]);
  assert.equal(found(alone, [entry("user", `別の資料です\n\n${dir}/20261118T100000-1-b.png`)]), false);
  assert.equal(found(alone, [entry("user", `${dir}/20261118T100000-1-b.png`)]), false);
  assert.equal(found(test1, [entry("user", "テストして")]), false);

  // Reached: it shows as it was sent (spaces laid out otherwise, names as gasho-daemon saves them).
  assert.equal(found(url, [entry("user", `${url.text}\n\n${dir}/20261118T100000-1-notes.txt`)]), true);
  assert.equal(found(alone, [entry("user", `${dir}/20261118T100000-1-a.png`)]), true);
  const two = sent("見て", ["my notes.txt", "図.png"]);
  const both = `見 て\n\n${dir}/20261118T100000-1-my_notes.txt\n${dir}/20261118T100000-2-図.png`;
  assert.equal(found(two, [entry("user", both)]), true);
  assert.equal(found(sent("!git status"), [entry("user", "<bash-input>git status</bash-input>")]), true);
  assert.equal(found(sent("/effort ultracode on"), [entry("system", "/effort ultracode on")]), true);
  // Sent before, or by a subagent: not this one.
  assert.equal(found({ ...sent("テストして"), after: 1 }, [entry("user", "テストして")]), false);
  assert.equal(found(sent("テストして"), [entry("user", "テストして", { isSidechain: true })]), false);
});

test("one sent again with the same text is found neither by the entry of the one before nor by the entry found for an older one", () => {
  const time = (s: number) => Date.UTC(2026, 10, 18, 10, 0, s);
  const said = (text: string, s: number) => entry("user", text, { uuid: `${text}-${s}`, ts: new Date(time(s)).toISOString() });
  // The first はい reached the session, and the page had not had its entry when the second one was sent.
  const second = { id: "u2", sent: { text: "はい", files: [], after: 2, at: time(10) } };
  const before = [entry("user", "直して"), entry("assistant", "直してよいですか"), said("はい", 5), entry("assistant", "次も直しますか")];
  assert.equal(notRecordedYet([second], before, 0).length, 1);
  assert.deepEqual(notRecordedYet([second], [...before, said("はい", 12)], 0), []);

  // Two 続けて waited for their results, and only the first one shows.
  const go = (id: string, s: number) => ({ id, sent: { text: "続けて", files: [], after: 1, at: time(s) } });
  const one = [entry("user", "直して"), said("続けて", 30)];
  const left = notRecordedYet([go("u1", 20), go("u2", 21)], one, 0);
  assert.deepEqual(left.map((u) => [u.id, u.sent.after]), [["u2", 2]]);
  // Read again, the entry found for the first one is still not the second one's.
  assert.equal(notRecordedYet(left, one, 0), left);
  assert.deepEqual(notRecordedYet(left, [...one, said("続けて", 40)], 0), []);
});

test("a file's name is matched as gasho-daemon saves it", () => {
  // The name sent, and the name gasho-daemon saves it under (safeFileName of managed.ts in 4rtofl/Gasho.Legacy, as of
  // gasho-daemon 0.41.0).
  const names: [string, string][] = [
    ["notes.txt", "notes.txt"],
    ["my notes.txt", "my_notes.txt"],
    ["画面 1.png", "画面_1.png"],
    ["Cafe\u0301.txt", "Caf\u00e9.txt"],
    ["🙏.png", "png"],
    ["../../etc/passwd", "passwd"],
    ["..\\secret.txt", "secret.txt"],
    [".env", "env"],
    ["a;b|c$(d).sh", "a_b_c_d_.sh"],
    ["", "file"],
    [`${"x".repeat(150)}.pdf`, `${"x".repeat(96)}.pdf`],
  ];
  for (const [name, saved] of names) assert.equal(savedName(name), saved, JSON.stringify(name));
});

test("a message waiting on the working server is shown while the session has messages waiting there", () => {
  const queued = message("あとで", { state: "queued", at: 1_000 });
  assert.equal(pendingShown(queued, [], 0, 1, 1_000 + 10 * SENT_GRACE_MS), true);
  // No count seen: for a while after it was queued.
  assert.equal(pendingShown(queued, [], 0, 0, 1_000 + SENT_GRACE_MS - 1), true);
  assert.equal(pendingShown(queued, [], 0, 0, 1_000 + SENT_GRACE_MS), false);
  // Sending and sent ones are shown until the conversation shows them (a sent one is removed after a while).
  assert.equal(pendingShown(message("あとで"), [], 0, 0, 1_000 + 10 * SENT_GRACE_MS), true);
  assert.equal(pendingShown(message("あとで", { after: 0 }), [entry("user", "あとで")], 0, 0, 1_000), false);
});

test("a message with files typed while the session works waits in Claude Code like one without, until the conversation shows it", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const key = "m\u0000attach-session";
    sessionWorking(key, true);
    // gasho-daemon types it at once (4rtofl/Gasho.Daemon#96) and answers "sent", not "queued".
    const both = addPending(key, { text: "この画像を見て", files: ["画面 1.png"], after: 4 });
    const alone = addPending(key, { text: "", files: ["a.png", "b.pdf"], after: 4 });
    settlePending(key, both, "sent");
    settlePending(key, alone, "sent");
    assert.deepEqual(
      pendingOf(key).map((p) => [p.text, p.state, p.whileWorking]),
      [
        ["この画像を見て", "sent", true],
        ["", "sent", true],
      ],
    );
    // Shown while the session works, however long the step takes.
    mock.timers.tick(SENT_GRACE_MS * 5);
    const [p1, p2] = pendingOf(key);
    assert.ok(p1 && p2);
    const before = [entry("user", "前の画像 @/home/u/.local/share/gasho/attachments/s1/20261207T090000-1-old.png"), entry("assistant", "見ました")];
    const working = [...before, entry("user", "前の話"), entry("assistant", "調べています")];
    assert.equal(pendingShown(p1, working, 0, 0, Date.now()), true);
    assert.equal(pendingShown(p2, working, 0, 0, Date.now()), true);
    // Claude Code records a message typed while it worked as a queued_command, which gasho-daemon shows as the user's
    // message: its prompt as typed, the text and then the files' paths.
    const dir = "/home/u/.local/share/gasho/attachments/s1";
    const shown = [
      ...working,
      entry("user", `この画像を見て\n\n@${dir}/20261207T100000-1-画面_1.png`),
      entry("user", `@${dir}/20261207T100001-1-a.png\n@${dir}/20261207T100001-2-b.pdf`),
    ];
    assert.equal(pendingShown(p1, shown, 0, 0, Date.now()), false);
    assert.equal(pendingShown(p2, shown, 0, 0, Date.now()), false);
    // A message whose result never came is found there too, as it was sent.
    const sent = (text: string, files: string[]): SentAs => ({ text, files, after: 4, at: 0 });
    assert.deepEqual(recordedAsSent([sent("この画像を見て", ["画面 1.png"]), sent("", ["a.png", "b.pdf"])], shown, 0), [4, 5]);
    // Once the session stops, they go a while later.
    sessionWorking(key, false);
    mock.timers.tick(SENT_GRACE_MS);
    assert.deepEqual(pendingOf(key), []);
  } finally {
    mock.timers.reset();
  }
});
