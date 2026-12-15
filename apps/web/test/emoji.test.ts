// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { gemoji } from "gemoji";
import { emojiQuery, matchEmoji } from "../src/lib/emoji.ts";

test("a ':' and two characters of a name are read at the start of a line or after a space, anywhere in the text", () => {
  assert.deepEqual(emojiQuery(":tad"), { from: 0, name: "tad" });
  assert.deepEqual(emojiQuery("できた :tad"), { from: 4, name: "tad" });
  assert.deepEqual(emojiQuery("一行目\n:+1"), { from: 4, name: "+1" });
  assert.deepEqual(emojiQuery("いいね　:Smi"), { from: 4, name: "Smi" });
  assert.equal(emojiQuery("できた :t"), undefined);
  assert.equal(emojiQuery("できた :tada "), undefined);
  assert.equal(emojiQuery("できた :tada:"), undefined);
  assert.equal(emojiQuery("12:30"), undefined);
  assert.equal(emojiQuery("https://ex"), undefined);
  assert.equal(emojiQuery("見て:tad"), undefined);
  assert.equal(emojiQuery("できた :たっ"), undefined);
});

test("the emoji by GitHub's names: those a name starts with first, the shorter names first, then those with a part that does", () => {
  const rows = (q: string) => matchEmoji(gemoji, q).map((m) => `${m.emoji}${m.name}@${m.at}`);
  assert.deepEqual(rows("tad"), ["🎉tada@0"]);
  assert.deepEqual(rows("smi").slice(0, 3), ["😄smile@0", "😏smirk@0", "😃smiley@0"]);
  assert.deepEqual(rows("HEART").slice(0, 2), ["❤️heart@0", "♥️hearts@0"]);
  // An emoji of several names is offered once, by the name typed.
  assert.deepEqual(rows("+1"), ["👍+1@0"]);
  assert.deepEqual(rows("thumbsu"), ["👍thumbsup@0"]);
  assert.ok(rows("eyes").includes("😍heart_eyes@6"));
  assert.ok(rows("eyes").indexOf("👀eyes@0") < rows("eyes").indexOf("😍heart_eyes@6"));
  assert.deepEqual(rows("zzzz"), []);
  assert.equal(matchEmoji(gemoji, "fa").length, 50);
});
