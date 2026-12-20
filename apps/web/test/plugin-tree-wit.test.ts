// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree's types (packages/protocol/src/parts.ts) and the parts the screen draws, held to the WIT they are copied
// from: fixtures/parts.wit, a copy of Gasho.Plugins' wit/parts.wit (interface `parts`, revision 1).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PART_TAGS, WIT_SHAPES } from "../src/plugins/tree/schema.ts";

const wit = readFileSync(new URL("./fixtures/parts.wit", import.meta.url), "utf8");

/** The items of each `kind NAME { ... }` of the WIT: a variant's cases, a record's fields, an enum's cases. */
function items(kind: "variant" | "record" | "enum"): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of wit.matchAll(new RegExp(`^\\s*${kind} ([a-z0-9-]+) \\{([^}]*)\\}`, "gm"))) {
    const body = m[2]!
      .split("\n")
      .map((line) => line.replace(/\/\/.*$/, "").trim())
      .filter(Boolean)
      .join(" ");
    // The commas of generic types (tuple<string, field-value>) part no items.
    let flat = body;
    while (/<[^<>]*>/.test(flat)) flat = flat.replace(/<[^<>]*>/g, "");
    out[m[1]!] = flat
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => item.replace(/[:(].*$/, "").trim());
  }
  return out;
}

const camel = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

test("the WIT is revision 1 of gasho:plugin@2.0.0's interface parts", () => {
  assert.match(wit, /^package gasho:plugin@2\.0\.0;/m);
  assert.match(wit, /^interface parts \{/m);
});

test("the screen draws every part of the WIT's variant part, and no other", () => {
  assert.deepEqual([...PART_TAGS], items("variant").part);
});

test("the variants are those of the WIT, case for case", () => {
  assert.deepEqual(WIT_SHAPES.variants, items("variant"));
});

test("the records have the WIT's fields, in camelCase", () => {
  const records = Object.fromEntries(Object.entries(items("record")).map(([name, fields]) => [name, fields.map(camel)]));
  assert.deepEqual(WIT_SHAPES.records, records);
});

test("the enums have the WIT's cases, as written", () => {
  assert.deepEqual(WIT_SHAPES.enums, items("enum"));
});
