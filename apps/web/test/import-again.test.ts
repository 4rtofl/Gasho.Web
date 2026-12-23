// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { importAgain } from "../src/lib/import-again.ts";

/** A page with the links Vite put in it for a file's JS and CSS; the CSS put in it later ends with `outcome`. */
function fakePage(outcome: "load" | "error") {
  const page: FakeLink[] = [];
  class FakeLink extends EventTarget {
    rel: string;
    href: string;
    constructor(rel: string, href: string) {
      super();
      this.rel = rel;
      this.href = href;
    }
    cloneNode(): FakeLink {
      return new FakeLink(this.rel, this.href);
    }
    replaceWith(next: FakeLink): void {
      page[page.indexOf(this)] = next;
      queueMicrotask(() => next.dispatchEvent(new Event(outcome)));
    }
  }
  const js = new FakeLink("modulepreload", "http://page.test/assets/view-Ab1.js");
  const css = new FakeLink("stylesheet", "http://page.test/assets/view-Cd2.css");
  page.push(js, css);
  const asked: string[] = [];
  const doc = {
    querySelectorAll: (selector: string) => {
      asked.push(selector);
      return [...page];
    },
  } as unknown as Document;
  return { page, js, css, doc, asked };
}

const never = () => Promise.reject(new Error("the URL that failed was imported again"));

test("a file of the build that could not be loaded is loaded again by another URL, after its CSS", async () => {
  const { page, js, css, doc, asked } = fakePage("load");
  const imported: string[] = [];
  const importer = async (url: string) => {
    imported.push(url);
    return { ok: true };
  };
  assert.deepEqual(await importAgain("view", 1, never, { doc, importer }), { ok: true });
  assert.deepEqual(asked, ['link[href*="/assets/view-"]']);
  assert.deepEqual(imported, ["http://page.test/assets/view-Ab1.js?again=1"]);
  // The CSS is asked for by a link of its own, in the place of the one that failed.
  assert.equal(page[0], js);
  assert.notEqual(page[1], css);
  assert.equal(page[1]?.href, css.href);
});

test("a file whose CSS fails again is not loaded without it, and its links stay for the next try", async () => {
  const { page, doc } = fakePage("error");
  await assert.rejects(importAgain("view", 1, never, { doc, importer: never }), /CSS/);
  assert.deepEqual(page.map((l) => l.rel), ["modulepreload", "stylesheet"]);
});

test("without Vite's links (its dev server) the import is made again as it was", async () => {
  const doc = { querySelectorAll: () => [] } as unknown as Document;
  assert.equal(await importAgain("view", 1, async () => "loaded", { doc, importer: never }), "loaded");
});
