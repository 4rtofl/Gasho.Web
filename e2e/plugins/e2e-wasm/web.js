// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The web part (plugin API 1) of a plugin whose daemon part has a component too (plugin API 2), for
// e2e/tests/plugin-views.spec.ts: its bubble over the text selected in an answer, which the screen leaves out where the
// component's tree draws that place (the Beta feature wasm-plugins).
const { modules } = globalThis.__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];
const h = React.createElement;

export default sdk.definePlugin({
  answerSelection: [{ id: "meaning", component: ({ text }) => h("p", null, `web の吹き出し ${text}`) }],
});
