// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a session is working on (lib/activity.ts), from the store.
import { useMemo } from "react";
import type { SessionActivity } from "@gasho/plugin-sdk";
import { sessionActivity } from "@/lib/activity";
import { transcriptKey, useAppSelector } from "@/lib/store";

/** Kept while its inputs stay the same, so that a part using it is drawn again only when something changed. */
export function useSessionActivity(machine: string, sessionId: string): SessionActivity {
  const { status, events, entries } = useAppSelector((st) => ({
    status: st.machines.find((m) => m.id === machine)?.sessions.find((s) => s.sessionId === sessionId)?.status,
    events: st.events,
    entries: st.transcripts[transcriptKey(machine, sessionId)]?.entries,
  }));
  return useMemo(() => sessionActivity({ machine, sessionId, status }, events, entries), [machine, sessionId, status, events, entries]);
}
