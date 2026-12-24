// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The trees of revision 1 (plugin API 2.0 and 2.1) look as they did before the parts of revision 2
// (4rtofl/Gasho.Web#442): those of word-meaning and session-list-rewind, and one or more of every part
// (fixtures/parts-1/trees.json), held to what the code before drew of them (fixtures/parts-1/drawn.json, written by this
// test with GASHO_RECORD_PARTS_1=1, at the commit before that change).
import { writeFileSync } from "node:fs";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { PluginInfo, PluginTree } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PluginScope } from "@/plugins/parts";
import { TreeView } from "@/plugins/tree";
import drawnFile from "./fixtures/parts-1/drawn.json";
import treesFile from "./fixtures/parts-1/trees.json";
import { connectHub, machine, session } from "./hub";

/** An element as it was drawn: its tag, its attributes (the classes sorted), and what it holds. */
type Drawn = string | { tag: string; attrs: Record<string, string>; in: Drawn[] };

const TREES = treesFile as unknown as Record<string, PluginTree>;
const DRAWN = drawnFile as unknown as Record<string, Drawn[]>;
const RECORD = process.env.GASHO_RECORD_PARTS_1 === "1";

const plugin: PluginInfo = {
  id: "wasm-demo",
  manifest: { id: "wasm-demo", name: "Wasm デモ", version: "1.0.0", api: "1.21", permissions: ["session.input"], wasm: { api: "2.0", daemon: "daemon.wasm" } },
  dev: false,
  enabled: true,
  hash: "h1",
  values: {},
  shared: {},
};

/** The attributes whose values are ids React and Radix make anew: only that they are there is held. */
const IDS = new Set(["id", "for", "aria-labelledby", "aria-controls", "aria-describedby", "data-node", "data-column"]);

/**
 * What the parts of revision 2 brought to those of revision 1, which is not a look: how the keyboard and a screen reader
 * reach them, and what holds them together. Everything else is as it was.
 */
const BROUGHT = {
  // A tab and what it shows, and a disclosure and its inside, name each other; the arrow keys go from tab to tab; a card
  // moves with the keys. `novalidate` and `step`: the screen says itself why a number is not sent, and takes "1.5".
  // `data-over`, `data-overlay`: what a press reaches over. `data-node` went: nothing read it.
  attrs: new Set(["tabindex", "aria-controls", "aria-keyshortcuts", "novalidate", "step", "data-over", "data-overlay", "data-part=icon", "data-node"]),
  // The ring of what has the keyboard's focus; a row's press that reaches over all of it; where a column's edge lies; a
  // menu higher than the screen scrolls.
  classes: /^(outline-none|relative|focus-visible:ring(-2|-ring)|after:(absolute|inset-0|rounded-\[inherit\])|\[&_:is\(.*|max-h-\(--radix-.*|overflow-y-auto)$/,
};

/** Texts beside each other as one: React writes a text in as many pieces as the code has. */
const joined = (drawn: Drawn[]) => drawn.reduce<Drawn[]>((out, d) => (typeof d === "string" && typeof out.at(-1) === "string" ? [...out.slice(0, -1), `${out.at(-1) as string}${d}`] : [...out, d]), []);

/** Without what BROUGHT names, and the edge that makes a column wider. */
function asBefore(drawn: Drawn[]): Drawn[] {
  return joined(drawn).flatMap((d): Drawn[] => {
    if (typeof d === "string") return [d];
    if (d.attrs.role === "separator" && d.attrs["aria-orientation"] === "vertical") return [];
    const attrs = Object.fromEntries(
      Object.entries(d.attrs).flatMap(([k, v]) => {
        if (BROUGHT.attrs.has(k) || BROUGHT.attrs.has(`${k}=${v}`)) return [];
        if (k !== "class") return [[k, v]];
        const kept = v.split(" ").filter((c) => !BROUGHT.classes.test(c) && !(c === "rounded-lg" && d.attrs["data-part"] === "row"));
        return kept.length > 0 ? [[k, kept.join(" ")]] : [];
      }),
    );
    // The id that a tab or a disclosure's button names it by.
    if (attrs.role === "tabpanel" || (d.tag === "div" && attrs.class === "flex flex-col gap-1 min-w-0 pl-4.5")) delete attrs.id;
    return [{ tag: d.tag, attrs, in: asBefore(d.in) }];
  });
}

/** What `parent` holds. The times' texts are held without their digits, which depend on the time zone. */
function drawnIn(parent: Element, time = false): Drawn[] {
  return [...parent.childNodes].flatMap((n): Drawn[] => {
    if (n.nodeType === 3) return n.textContent ? [time ? n.textContent.replace(/\d+/g, "0") : n.textContent] : [];
    if (!(n instanceof Element)) return [];
    const inTime = n.tagName === "TIME";
    const attrs: Record<string, string> = {};
    for (const a of [...n.attributes].sort((x, y) => (x.name < y.name ? -1 : 1))) {
      attrs[a.name] = IDS.has(a.name) ? "" : a.name === "class" ? a.value.split(/\s+/).filter(Boolean).sort().join(" ") : inTime && a.name === "title" ? a.value.replace(/\d+/g, "0") : a.value;
    }
    return [{ tag: n.tagName.toLowerCase(), attrs, in: drawnIn(n, inTime) }];
  });
}

async function draw(tree: PluginTree): Promise<Drawn[]> {
  await connectHub({ machines: [machine("m1", [session("s1", { name: "作業のセッション" })])], plugins: [plugin] });
  const { container } = render(
    <PluginScope id="wasm-demo">
      <TreeView tree={tree} onEvent={() => {}} />
    </PluginScope>,
  );
  await act(async () => {});
  return drawnIn(container);
}

/** The first menu of the tree, opened: what it shows. */
async function menuOf(): Promise<Drawn[]> {
  const trigger = document.querySelector('[data-part="menu"] > button');
  if (!trigger) return [];
  fireEvent.keyDown(trigger, { key: "Enter" });
  await act(async () => {});
  return drawnIn(document.querySelector('[role="menu"]')!);
}

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T12:00:00+09:00") });
});
afterEach(() => vi.useRealTimers());

if (RECORD) {
  test("record", async () => {
    const out: Record<string, Drawn[]> = {};
    for (const [name, tree] of Object.entries(TREES)) {
      out[name] = [...(await draw(tree)), ...(await menuOf())];
      cleanup();
    }
    const lines = Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    writeFileSync("test/fixtures/parts-1/drawn.json", `{\n${lines.join(",\n")}\n}\n`);
  }, 60_000);
} else {
  test.each(Object.entries(TREES))("%s", async (name, tree) => {
    const now = [...(await draw(tree)), ...(await menuOf())];
    expect(DRAWN[name]).toBeDefined();
    expect(asBefore(now)).toEqual(asBefore(DRAWN[name]!));
  });
}
