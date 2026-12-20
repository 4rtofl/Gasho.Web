// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree's types (packages/protocol/src/parts.ts) and the parts the screen draws, held to the WIT they are copied
// from: fixtures/parts.wit, a copy of Gasho.Plugins' wit/parts.wit (interface `parts`, revision 1).
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { PART_TAGS, WIT_SHAPES } from "@/plugins/tree/schema";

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
    out[m[1]!] = body
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => item.replace(/[:(].*$/, "").trim());
  }
  return out;
}

const camel = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

test("the WIT is revision 1 of gasho:plugin@2.0.0's interface parts", () => {
  expect(wit).toMatch(/^package gasho:plugin@2\.0\.0;/m);
  expect(wit).toMatch(/^interface parts \{/m);
});

test("the screen draws every part of the WIT's variant part, and no other", () => {
  expect([...PART_TAGS]).toEqual(items("variant").part);
});

test("the variants are those of the WIT, case for case", () => {
  expect(WIT_SHAPES.variants).toEqual(items("variant"));
});

test("the records have the WIT's fields, in camelCase", () => {
  const records = Object.fromEntries(Object.entries(items("record")).map(([name, fields]) => [name, fields.map(camel)]));
  expect(WIT_SHAPES.records).toEqual(records);
});

test("the enums have the WIT's cases, as written", () => {
  expect(WIT_SHAPES.enums).toEqual(items("enum"));
});
