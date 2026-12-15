// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { importModule } from "../src/plugins/load-module.ts";

class FakeScript extends EventTarget {
  type = "";
  crossOrigin: string | null = null;
  src = "";
  removed = false;
  remove(): void {
    this.removed = true;
  }
}

/** A document whose scripts end with `outcome` once put in the page. */
function fakeDoc(outcome: "load" | "error") {
  const scripts: FakeScript[] = [];
  const doc = {
    createElement: () => {
      const s = new FakeScript();
      scripts.push(s);
      return s;
    },
    head: { append: (s: FakeScript) => queueMicrotask(() => s.dispatchEvent(new Event(outcome))) },
  } as unknown as Document;
  return { doc, scripts };
}

test("a plugin's web.js on gasho-hub's origin is loaded by a script that sends the cookie, then imported from the module map", async () => {
  const { doc, scripts } = fakeDoc("load");
  const imported: string[] = [];
  const mod = await importModule("http://host:7742/plugins/notes/h1/web.js", {
    doc,
    pageHref: "http://host:7740/#/",
    importer: async (url) => {
      // The script has loaded it by then.
      assert.equal(scripts.length, 1);
      imported.push(url);
      return { default: "plugin" };
    },
  });
  assert.deepEqual(mod, { default: "plugin" });
  assert.deepEqual(imported, ["http://host:7742/plugins/notes/h1/web.js"]);
  assert.equal(scripts[0]?.type, "module");
  assert.equal(scripts[0]?.crossOrigin, "use-credentials");
  assert.equal(scripts[0]?.src, "http://host:7742/plugins/notes/h1/web.js");
  assert.equal(scripts[0]?.removed, true);
});

test("a web.js gasho-hub refused (not registered, or not allowed by CORS) is not imported", async () => {
  const { doc } = fakeDoc("error");
  let imported = false;
  await assert.rejects(
    importModule("http://host:7742/plugins/notes/h1/web.js", {
      doc,
      pageHref: "http://host:7740/",
      importer: async () => {
        imported = true;
      },
    }),
    /web\.js を読み込めませんでした/,
  );
  assert.equal(imported, false);
});

test("a web.js of the page's own origin is imported as it is", async () => {
  const { doc, scripts } = fakeDoc("load");
  const imported: string[] = [];
  await importModule("/plugins/notes/h1/web.js", { doc, pageHref: "http://host:7740/", importer: async (url) => void imported.push(url) });
  assert.deepEqual(imported, ["/plugins/notes/h1/web.js"]);
  assert.equal(scripts.length, 0);
});
