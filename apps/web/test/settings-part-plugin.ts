// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part whose settings are a part of its own, with none in its gasho-plugin.json, as Just Chat's: for the
// tests of the link from a plugin's detail to its settings (plugins-view.test.tsx, settings-nav.test.tsx). Loaded as
// the screen loads any (registry.ts).
import type { GashoSdk } from "@gasho/plugin-sdk";
import type * as ReactType from "react";

const { modules } = (globalThis as unknown as { __gasho: { modules: { react: typeof ReactType; "@gasho/plugin-sdk": GashoSdk } } }).__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];

export default sdk.definePlugin({
  settings: () => React.createElement("p", null, "チャットを始めるときの既定"),
});
