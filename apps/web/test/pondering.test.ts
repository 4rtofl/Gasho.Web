// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The words, the writing and the values of the line at the end of a session's conversation while it works
// (components/pondering.tsx): the tests of format.ts and phrases.ts come from the Pondering plugin 1.0.2.
import assert from "node:assert/strict";
import { test } from "node:test";
import { elapsed, tokenCount, toolLabel } from "../src/lib/pondering/format.ts";
import { hash, PHRASES, pickPhrase } from "../src/lib/pondering/phrases.ts";
import { shown } from "../src/lib/pondering/work.ts";

test("the time is written as Claude Code's spinner writes it", () => {
  assert.equal(elapsed(0), "0s");
  assert.equal(elapsed(999), "0s");
  assert.equal(elapsed(12_500), "12s");
  assert.equal(elapsed(59_999), "59s");
  assert.equal(elapsed(60_000), "1m 0s");
  assert.equal(elapsed(65_000), "1m 5s");
  assert.equal(elapsed(3_599_000), "59m 59s");
  assert.equal(elapsed(3_600_000), "1h 0m 0s");
  assert.equal(elapsed(3_725_000), "1h 2m 5s");
  // The Gasho server's clock ahead of the browser's.
  assert.equal(elapsed(-4000), "0s");
});

test("tokens are cut, never rounded up, and keep no .0", () => {
  assert.equal(tokenCount(0), "0");
  assert.equal(tokenCount(850), "850");
  assert.equal(tokenCount(999), "999");
  assert.equal(tokenCount(1000), "1k");
  assert.equal(tokenCount(1250), "1.2k");
  assert.equal(tokenCount(1300), "1.3k");
  assert.equal(tokenCount(1999), "1.9k");
  assert.equal(tokenCount(9999), "9.9k");
  assert.equal(tokenCount(10_000), "10k");
  assert.equal(tokenCount(999_999), "999k");
  assert.equal(tokenCount(1_000_000), "1M");
  assert.equal(tokenCount(1_250_000), "1.2M");
  assert.equal(tokenCount(-5), "0");
});

test("a tool is written as its call, an MCP server's tool with its server", () => {
  assert.equal(toolLabel({ name: "Bash", summary: "npm test" }), "Bash(npm test)");
  assert.equal(toolLabel({ name: "Bash", summary: "cd app &&\n  npm   test" }), "Bash(cd app && npm test)");
  assert.equal(toolLabel({ name: "Read" }), "Read");
  assert.equal(toolLabel({ name: "Read", summary: "  " }), "Read");
  assert.equal(toolLabel({ name: "mcp__claude_ai_Gmail__search_threads", summary: "from:me" }), "claude_ai_Gmail · search_threads(from:me)");
});

test("the phrases are six languages' words, none empty and none twice", () => {
  assert.deepEqual(Object.keys(PHRASES).sort(), ["de", "en", "ja", "ko", "tok", "zh-Hans"]);
  for (const [lang, list] of Object.entries(PHRASES)) {
    assert.ok(list.length >= 8, lang);
    assert.equal(new Set(list).size, list.length, lang);
    for (const p of list) assert.ok(p.trim() === p && p.length > 0 && !p.endsWith("…"), `${lang}: ${p}`);
  }
});

test("a seed always gets the same phrase, and the seeds of many works reach every language and most phrases", () => {
  assert.deepEqual(pickPhrase("s1/1731580000000"), pickPhrase("s1/1731580000000"));
  assert.equal(hash("a"), hash("a"));
  assert.notEqual(hash("a"), hash("b"));
  const seen = new Map<string, Set<string>>();
  for (let i = 0; i < 6000; i++) {
    const p = pickPhrase(`d5f0c1aa-session/${1_731_580_000_000 + i * 37_123}`);
    assert.ok(PHRASES[p.lang]?.includes(p.text), JSON.stringify(p));
    if (!seen.has(p.lang)) seen.set(p.lang, new Set());
    seen.get(p.lang)?.add(p.text);
  }
  assert.equal(seen.size, 6);
  // Each language about as often as the others: a sixth of 6000 is 1000.
  const counts = [...seen.keys()].map((lang) => [...Array(6000).keys()].filter((i) => pickPhrase(`d5f0c1aa-session/${1_731_580_000_000 + i * 37_123}`).lang === lang).length);
  for (const n of counts) assert.ok(n > 800 && n < 1200, String(counts));
  for (const [lang, texts] of seen) assert.equal(texts.size, PHRASES[lang]?.length, lang);
});

const START = 1_731_580_000_000;
const tokens = (output: number) => ({ input: 0, output, cacheWrite: 0, cacheRead: 0 });

test("the time and the tokens count from the start the Gasho server keeps, and the phrase is picked from it", () => {
  const s = { sessionId: "s1", work: { startedAt: START, outputTokens: 1000 }, tokens: tokens(13_300) };
  assert.deepEqual(shown(s, START + 230), { start: START, tokens: 12_300, seed: `s1/${START}` });
  // The start read from the hooks moves while the conversation catches up: the Gasho server's stays.
  assert.deepEqual(shown(s, undefined), shown(s, START - 300));
});

test("an agent that counts no tokens shows the time alone", () => {
  // The work started before the session had any tokens: the Gasho server leaves them out for the whole work.
  assert.deepEqual(shown({ sessionId: "s1", work: { startedAt: START }, tokens: tokens(500) }, undefined), { start: START, tokens: undefined, seed: `s1/${START}` });
  assert.deepEqual(shown({ sessionId: "s1", work: { startedAt: START, outputTokens: 0 } }, undefined), { start: START, tokens: undefined, seed: `s1/${START}` });
});

test("from a Gasho server that keeps no start, the start of the turn is shown, without the tokens", () => {
  assert.deepEqual(shown({ sessionId: "s1", tokens: tokens(500) }, START), { start: START, tokens: undefined, seed: "s1/" });
  assert.deepEqual(shown({ sessionId: "s1" }, undefined), { start: undefined, tokens: undefined, seed: "s1/" });
});
