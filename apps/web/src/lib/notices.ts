// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The notices plugins show at the bottom of the screen (WIT ui-types.screen.notify), which PluginNotices draws: several
// at a time, each until the person closes it or, unless it tells of an error, for a while.
import { useSyncExternalStore } from "react";

export type NoticeTone = "info" | "success" | "warning" | "error";

export interface Notice {
  id: number;
  message: string;
  tone: NoticeTone;
  /** A second line. */
  detail?: string;
  /** A button. `open`: whether it can still be pressed; `subscribe` tells when that changes. */
  action?: { label: string; run: () => void; open: () => boolean; subscribe: (l: () => void) => () => void };
}

/** Past it, the oldest go. */
const MOST = 4;

let notices: readonly Notice[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function set(next: readonly Notice[]): void {
  notices = next;
  for (const l of [...listeners]) l();
}

export function addNotice(notice: Omit<Notice, "id">): void {
  set([...notices, { ...notice, id: ++seq }].slice(-MOST));
}

export function closeNotice(id: number): void {
  set(notices.filter((n) => n.id !== id));
}

export function useNotices(): readonly Notice[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => notices,
  );
}
