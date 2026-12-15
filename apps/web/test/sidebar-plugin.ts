// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part with two sidebar items, for the tests of the sidebar's order and 「その他のツール」
// (sidebar-items.test.tsx): 「チャット」, and 「レビュー」 with a badge of 2. Loaded as the screen loads any (registry.ts).
import type { GashoSdk } from "@gasho/plugin-sdk";
import type * as ReactType from "react";

const { modules } = (globalThis as unknown as { __gasho: { modules: { react: typeof ReactType; "@gasho/plugin-sdk": GashoSdk } } }).__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];
const h = React.createElement;

const Icon = ({ className }: { className?: string }) => h("svg", { className, "aria-hidden": true });

export default sdk.definePlugin({
  pages: {
    chat: () => h(sdk.Page, { title: "チャット" }, "チャットのページ"),
    review: () => h(sdk.Page, { title: "レビュー" }, "レビューのページ"),
  },
  sidebar: [
    { id: "chat", label: "チャット", icon: Icon, page: { id: "chat" } },
    { id: "review", label: "レビュー", icon: Icon, page: { id: "review" }, useBadge: () => 2 },
  ],
});
