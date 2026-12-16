// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part that lists the sidebar's sessions in one category (P17), the one used last first, for the tests
// of the sidebar's rows (sidebar-rows.test.tsx). Loaded as the screen loads any (registry.ts).
import type { GashoSdk, SessionListContext } from "@gasho/plugin-sdk";

const { modules } = (globalThis as unknown as { __gasho: { modules: { "@gasho/plugin-sdk": GashoSdk } } }).__gasho;
const sdk = modules["@gasho/plugin-sdk"];

const used = (s: SessionListContext["sessions"][number]) => s.session.lastActivityAt ?? 0;

export default sdk.definePlugin({
  sessionList: {
    useCategories: ({ sessions }: SessionListContext) => [
      {
        id: "all",
        title: "すべて",
        sessions: [...sessions].sort((a, b) => used(b) - used(a)).map((s) => ({ machine: s.machine.id, sessionId: s.session.sessionId })),
      },
    ],
  },
});
