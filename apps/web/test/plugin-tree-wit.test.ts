// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree's types (packages/protocol/src/parts.ts) and the parts the screen draws, held to the WIT they are copied
// from: fixtures/parts.wit and parts-2.wit, copies of Gasho.Plugins' wit/parts.wit (interface `parts`, revision 1) and
// wit/parts-2.wit (interface `parts-2`, revision 2).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ICON_NAMES } from "../src/plugins/tree/icon-names.ts";
import { PART_TAGS, PART_TAGS_2, REVISION, WIT_SHAPES, WIT_SHAPES_2 } from "../src/plugins/tree/schema.ts";

const wit = readFileSync(new URL("./fixtures/parts.wit", import.meta.url), "utf8");
const wit2 = readFileSync(new URL("./fixtures/parts-2.wit", import.meta.url), "utf8");

/** The items of each `kind NAME { ... }` of the WIT: a variant's cases, a record's fields, an enum's cases. */
function items(kind: "variant" | "record" | "enum", wit: string): Record<string, string[]> {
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
  assert.deepEqual([...PART_TAGS], items("variant", wit).part);
});

test("the variants are those of the WIT, case for case", () => {
  assert.deepEqual(WIT_SHAPES.variants, items("variant", wit));
});

test("the records have the WIT's fields, in camelCase", () => {
  const records = Object.fromEntries(Object.entries(items("record", wit)).map(([name, fields]) => [name, fields.map(camel)]));
  assert.deepEqual(WIT_SHAPES.records, records);
});

test("the enums have the WIT's cases, as written", () => {
  assert.deepEqual(WIT_SHAPES.enums, items("enum", wit));
});

test("the WIT is revision 2: gasho:plugin@2.2.0's interface parts-2", () => {
  assert.equal(REVISION, 2);
  assert.match(wit2, /^package gasho:plugin@2\.2\.0;/m);
  assert.match(wit2, /^interface parts-2 \{/m);
});

test("the screen draws every part of revision 2, and no other", () => {
  assert.deepEqual([...PART_TAGS_2], items("variant", wit2).part);
});

test("the variants, records and enums of revision 2 are those of the WIT", () => {
  assert.deepEqual(WIT_SHAPES_2.variants, items("variant", wit2));
  const records = Object.fromEntries(Object.entries(items("record", wit2)).map(([name, fields]) => [name, fields.map(camel)]));
  assert.deepEqual(WIT_SHAPES_2.records, records);
  assert.deepEqual(WIT_SHAPES_2.enums, items("enum", wit2));
});

/** The names in the WIT's comment of `record icon`. */
function iconNames(): string[] {
  const comment = wit2.slice(wit2.indexOf("/// One of Gasho's icons, by its name:"), wit2.indexOf("record icon {"));
  const [about, list] = comment.split(/^\s*\/\/\/\s*$/m) as [string, string];
  const quoted = [...about.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]!);
  return [...quoted, ...list.replaceAll("///", " ").trim().split(/\s+/)];
}

test("the screen has every icon the WIT lists, the marks of the agents and the other names", () => {
  const names = iconNames();
  assert.ok(names.includes("claude") && names.includes("warning") && names.includes("archive") && names.includes("zap"));
  assert.ok(names.length > 120);
  assert.deepEqual(
    names.filter((n) => !ICON_NAMES.includes(n)),
    [],
  );
});
