// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// JSON kept in this browser's localStorage, which its tabs and windows share: a change is made to what is saved now,
// not to what this page read before, and what another tab saved is shown here at once. A private window, or blocked or
// full storage, keeps a change for this page view only.
import { useSyncExternalStore } from "react";

/** What was saved (null: nothing, or not JSON), as the value it stands for. */
type Parse<T> = (saved: unknown) => T;

const listeners = new Set<() => void>();
/** The value of each key read so far, and the text storage held then: another text there was saved by another tab. */
const held = new Map<string, { value: unknown; text: string | null }>();

function json(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return null;
  }
}

/** The value kept under `key`: the same object until it changes. */
export function readStored<T>(key: string, parse: Parse<T>): T {
  const known = held.get(key) as { value: T; text: string | null } | undefined;
  let text: string | null;
  try {
    text = localStorage.getItem(key);
  } catch {
    text = known?.text ?? null; // storage unavailable
  }
  if (known && known.text === text) return known.value;
  const value = parse(json(text));
  held.set(key, { value, text });
  return value;
}

/** Keeps what `change` makes of the value saved now: undefined forgets it, and the same value writes nothing. */
export function changeStored<T>(key: string, parse: Parse<T>, change: (now: T) => T | undefined): void {
  const now = readStored(key, parse);
  const next = change(now);
  if (next === now) return;
  let text = held.get(key)?.text ?? null;
  try {
    if (next === undefined) {
      localStorage.removeItem(key);
      text = null;
    } else {
      const saved = JSON.stringify(next);
      localStorage.setItem(key, saved);
      text = saved;
    }
  } catch {
    // kept for this page view only
  }
  held.set(key, { value: next === undefined ? parse(null) : next, text });
  for (const l of listeners) l();
}

/** Calls `l` when a value kept may have changed, here or in another tab. */
export function subscribeStored(l: () => void): () => void {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
}

/** The value kept under `key`, as it changes here or in another tab. */
export function useStored<T>(key: string, parse: Parse<T>): T {
  return useSyncExternalStore(subscribeStored, () => readStored(key, parse));
}
