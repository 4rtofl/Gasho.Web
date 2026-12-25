// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The order the user put things in by dragging them: the tiles of the home screen, the sessions of the sidebar and the
// tabs above a session.
// Kept in this browser's localStorage (lib/stored), so a phone and a computer each keep their own; a private window or
// blocked storage keeps it for this page view only. Without a saved order, the default order applies.
import { useCallback } from "react";
import { changeStored, useStored } from "./stored.ts";

/** Saved orders keep at most this many ids (sessions that ended are dropped from the end). */
const MAX_SAVED = 200;

/** A saved order; undefined: none, so the default order. */
type SavedOrder = string[] | undefined;

const parse = (saved: unknown): SavedOrder => (Array.isArray(saved) && saved.every((id) => typeof id === "string") ? saved : undefined);

/**
 * The saved order (undefined: none), and a way to save another or to go back to the default (undefined). A function is
 * given the order saved now, which another tab of this browser may have changed since this one was drawn.
 */
export function useSavedOrder(key: string): [SavedOrder, (next: SavedOrder | ((saved: SavedOrder) => SavedOrder)) => void] {
  const save = useCallback(
    (next: SavedOrder | ((saved: SavedOrder) => SavedOrder)) => changeStored(key, parse, typeof next === "function" ? next : () => next),
    [key],
  );
  return [useStored(key, parse), save];
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * The tiles in the saved order. A tile missing from it (one Gasho added later) goes after the tile it follows by
 * default; a saved id that is no longer a tile is left out.
 */
export function arrangeTiles(defaults: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved) return [...defaults];
  const known = new Set(defaults);
  const result = [...new Set(saved.filter((id) => known.has(id)))];
  defaults.forEach((id, i) => {
    if (result.includes(id)) return;
    const before = defaults.slice(0, i).findLast((d) => result.includes(d));
    result.splice(before === undefined ? 0 : result.indexOf(before) + 1, 0, id);
  });
  return result;
}

/**
 * What to save after the tiles shown were put in the order `ids`: a saved id that is no tile now (its plugin is still
 * loading, is off or failed to load) keeps its place. Back in the default order, nothing (undefined), so that a tile
 * Gasho adds later goes where it belongs; not while such an id is kept.
 */
export function rememberTiles(ids: readonly string[], defaults: readonly string[], saved: readonly string[] | undefined): string[] | undefined {
  const known = new Set(defaults);
  const hidden = (saved ?? []).filter((id) => !known.has(id));
  if (hidden.length === 0) return sameOrder(ids, defaults) ? undefined : [...ids];
  return reorderShown(arrangeTiles([...defaults, ...hidden], saved), ids);
}

/**
 * The sessions in the saved order. Sessions missing from it (started or forked since) come first, in the order
 * given (the one used last first).
 */
export function arrangeSessions(ids: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved) return [...ids];
  const shown = new Set(ids);
  const placed = new Set(saved);
  return [...ids.filter((id) => !placed.has(id)), ...new Set(saved.filter((id) => shown.has(id)))];
}

/**
 * A worktree's tabs in the saved order. Tabs missing from it (sessions started or forked since) come last, before
 * "＋", in the order given (the order they started).
 */
export function arrangeTabs(ids: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved) return [...ids];
  const shown = new Set(ids);
  const placed = new Set(saved);
  return [...new Set(saved.filter((id) => shown.has(id))), ...ids.filter((id) => !placed.has(id))];
}

/**
 * `ids` with `id` put back where it was in `before`: before the first of the ids that followed it there, or last when
 * none of them is in `ids`. The others stay in the order of `ids`, however they moved since `before`.
 */
export function putBack(ids: readonly string[], id: string, before: readonly string[]): string[] {
  const followed = new Set(before.slice(before.indexOf(id) + 1));
  const rest = ids.filter((x) => x !== id);
  const at = rest.findIndex((x) => followed.has(x));
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * What to save after the sessions shown were put in the order `ids`: that order, then the saved sessions not shown
 * now, at most MAX_SAVED in all. Those shown are all kept: one left out would come first next time (arrangeSessions).
 */
export function rememberSessions(ids: readonly string[], saved: readonly string[] | undefined): string[] {
  const shown = new Set(ids);
  return [...ids, ...(saved ?? []).filter((id) => !shown.has(id)).slice(0, Math.max(0, MAX_SAVED - ids.length))];
}

/**
 * The whole list in order once the part of it that is shown (the sidebar narrowed to one repository) was put in the
 * order `ids`: the shown items take their places among the others, which stay where they were.
 */
export function reorderShown(all: readonly string[], ids: readonly string[]): string[] {
  const shown = new Set(ids);
  let next = 0;
  return all.map((id) => (shown.has(id) ? (ids[next++] ?? id) : id));
}
