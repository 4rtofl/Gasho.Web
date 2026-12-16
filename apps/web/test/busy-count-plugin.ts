// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part with one part in the left of a session's footer (P21), which tells how many sessions of the working
// server are working: it reads other sessions of the working server than the one shown, for the tests of what the
// session's screen draws again (session-rerenders.test.tsx). Loaded as the screen loads any (registry.ts).
import type { GashoSdk, SessionFooterProps } from "@gasho/plugin-sdk";
import type * as ReactType from "react";

const { modules } = (globalThis as unknown as { __gasho: { modules: { react: typeof ReactType; "@gasho/plugin-sdk": GashoSdk } } }).__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];

function BusyCount({ machine }: SessionFooterProps) {
  return React.createElement("span", null, `作業中 ${machine.sessions.filter((s) => s.status === "busy").length}`);
}

export default sdk.definePlugin({
  sessionFooter: [{ id: "busy", side: "left", component: BusyCount }],
});
