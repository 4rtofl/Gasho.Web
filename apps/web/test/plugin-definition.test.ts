// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";
import { apiSupported, checkDefinition, WASM_API, wasmApiSupported, webApiSupported } from "../src/plugins/definition.ts";

test("the screen runs plugins written for its API's major and a minor up to its own, compared as numbers", () => {
  const [major = 0, minor = 0] = PLUGIN_API.split(".").map(Number);
  assert.equal(apiSupported(PLUGIN_API), true);
  assert.equal(apiSupported(`${major}.0`), true);
  assert.equal(apiSupported(`${major}.${Math.max(0, minor - 1)}`), true);
  // 1.9 is older than 1.10, though "9" comes after "10" as text.
  assert.equal(apiSupported(`${major}.9`), minor >= 9);
  assert.equal(apiSupported(`${major}.${minor + 1}`), false);
  assert.equal(apiSupported(`${major - 1}.${minor}`), false);
  for (const odd of [`${major}`, `${major}.${minor}.0`, `${major}.x`, "", ` ${PLUGIN_API}`]) assert.equal(apiSupported(odd), false, odd);
});

test("a plugin without a web part is written for the API of components, 2.x up to the screen's own, which no web part is", () => {
  const [major = 0, minor = 0] = WASM_API.split(".").map(Number);
  assert.equal(major, 2);
  for (const api of ["2.0", `2.${minor}`]) {
    assert.equal(apiSupported(api), true, api);
    assert.equal(webApiSupported(api), false, api);
  }
  // Compared as numbers: 2.10 is after 2.2.
  for (const later of [`2.${minor + 1}`, `2.${minor}0`, "3.0"]) assert.equal(apiSupported(later), false, later);
  for (const odd of ["2", "2.2.0", "2.x", " 2.2", "12.2"]) assert.equal(apiSupported(odd), false, odd);
  assert.equal(webApiSupported(PLUGIN_API), true);
  // The components of a plugin that has a web part too are drawn also when they are newer: what is not known shows so.
  assert.equal(wasmApiSupported(`2.${minor + 1}`), true);
});

test("a web.js definition of the right shape is taken as it is", () => {
  const def = {
    sidebar: [
      { id: "a", label: "メモ", icon: () => null, page: { id: "main" } },
      // What memo and forwardRef make, as lucide-react's icons are.
      { id: "b", label: "一覧", icon: { $$typeof: Symbol.for("react.forward_ref"), render: () => null }, page: { id: "main", params: { tag: "todo" } } },
    ],
    homeTiles: [],
    pages: { main: {} },
    pagePanels: { notes: {} },
    settings: () => null,
    sessionList: { useCategories: () => [], hideSessionTabs: true },
    worktreeGroupings: [{ id: "g", label: "分け方", useCategories: () => [] }],
    fileViewers: [{ id: "v", extensions: ["png", ".JPG"], component: () => null }],
    attachmentViewers: [{ id: "a", extensions: ["png"], component: () => null }],
  };
  assert.equal(checkDefinition(def), def);
  assert.deepEqual(checkDefinition({}), {});
});

test("a web.js definition that would fail to be drawn is refused, saying what to change", () => {
  const refused = (d: unknown) => {
    try {
      checkDefinition(d);
    } catch (e) {
      return (e as Error).message;
    }
    return assert.fail(`taken: ${JSON.stringify(d)}`);
  };
  for (const d of [undefined, null, [], "plugin", () => ({})]) assert.match(refused(d), /^web\.js が、プラグイン/);
  // Every place of the SDK's PluginDefinition is checked, each a list of items with an id or an object.
  for (const k of ["sidebar", "sessionHeader", "homeTiles", "conversationEnd", "replyCardEnd", "composerFooter", "sessionFooter", "worktreeTabs", "fileViewers", "answerSelection", "attachmentViewers"]) {
    assert.equal(refused({ [k]: {} }), `${k} は配列にしてください。`);
    assert.equal(refused({ [k]: [{ id: "" }] }), `${k} の項目に id がありません。`);
  }
  assert.equal(refused({ conversationEnd: [null] }), "conversationEnd の項目に id がありません。");
  // The file panel matches every file it opens against a viewer's extensions, and the conversation every attached file.
  for (const extensions of [undefined, "png", [], ["."], ["png", 3]]) {
    assert.equal(refused({ fileViewers: [{ id: "v", extensions }] }), 'fileViewers の v の extensions は、拡張子（"png" など）の配列にしてください。');
    assert.equal(refused({ attachmentViewers: [{ id: "a", extensions }] }), 'attachmentViewers の a の extensions は、拡張子（"png" など）の配列にしてください。');
  }
  // The sidebar draws an item's icon, and finds the item of the open page, outside the plugin's error boundary.
  for (const icon of [undefined, null, "", {}, 3]) {
    assert.equal(refused({ sidebar: [{ id: "a", label: "メモ", icon, page: { id: "main" } }] }), "sidebar の a の icon は部品（lucide-react のアイコンなど）にしてください。");
  }
  for (const page of [undefined, "main", {}, { id: "" }, { id: 3 }]) {
    assert.equal(refused({ sidebar: [{ id: "a", label: "メモ", icon: () => null, page }] }), "sidebar の a の page には、開くページの id を書いてください。");
  }
  assert.equal(refused({ sessionFooter: [{ id: "f", side: "top" }] }), 'sessionFooter の f の side は "left" か "right" にしてください。');
  for (const k of ["pages", "sessionPanels", "pagePanels", "worktreeViews"]) assert.equal(refused({ [k]: [] }), `${k} はオブジェクトにしてください。`);
  assert.equal(refused({ pagePanels: "notes" }), "pagePanels はオブジェクトにしてください。");
  assert.equal(refused({ settings: {} }), "settings は部品にしてください。");
  assert.equal(refused({ sessionList: { useCategories: [] } }), "sessionList には、関数 useCategories を書いてください。");
  assert.equal(refused({ sessionList: { useCategories: () => [], hideSessionTabs: "yes" } }), "sessionList の hideSessionTabs は true か false にしてください。");
  assert.equal(refused({ worktreeGroupings: {} }), "worktreeGroupings は配列にしてください。");
});
