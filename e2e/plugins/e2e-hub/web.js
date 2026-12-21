// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The web part (plugin API 1) of a plugin that has a hub part too (plugin API 2), for
// e2e/tests/plugin-hub-views.spec.ts: an item of the sidebar and its page, and the sidebar's sessions in one category,
// which the screen leaves out while the hub part's trees draw those places (the Beta feature wasm-plugins).
const { modules } = globalThis.__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];
const h = React.createElement;

const Icon = ({ className }) => h("svg", { className, "aria-hidden": true });

export default sdk.definePlugin({
  pages: { list: () => h(sdk.Page, { title: "web の一覧" }, "web のページ") },
  sidebar: [{ id: "list", label: "web の一覧", icon: Icon, page: { id: "list" } }],
  sessionList: {
    useCategories: ({ sessions }) => [{ id: "all", title: "web のすべて", sessions: sessions.map((s) => ({ machine: s.machine.id, sessionId: s.session.sessionId })) }],
  },
});
