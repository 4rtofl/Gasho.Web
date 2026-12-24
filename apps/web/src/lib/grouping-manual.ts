// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「手で決めた状態」, one of Gasho's own groupings of the sidebar's worktrees (lib/worktree-groupings), taken in from the
// plugin Worktree Status 1.0.0 (4rtofl/Gasho.Epic#221), with its headings' ids: the worktrees under the headings the
// person makes on the settings screen (進行中, レビュー待ち…), put there by dragging their rows. The Gasho server keeps
// both for every browser (ServerInfo.headings, MachineInfo.worktreeHeadings; 4rtofl/Gasho.Hub docs/worktree-headings.md).
// A worktree put under none, or under a heading removed since, shows in the category Gasho adds at the end (「その他」).
import type { WorktreeHeading } from "@gasho/protocol";
import type { WorktreeCategory, WorktreeListContext, WorktreeMove } from "./sidebar-lists.ts";

/** A heading's name is at most this long (as the Gasho server takes it). */
export const MAX_HEADING_TITLE = 80;

/**
 * A category per heading, in the headings' order, even an empty one: the person can drop a row only in a category that
 * shows. In each, the worktrees come in Gasho's order (the one used last first); their second line is Gasho's.
 */
export function headingCategories(headings: readonly WorktreeHeading[], ctx: WorktreeListContext): WorktreeCategory[] {
  return headings.map((h) => ({
    id: h.id,
    title: h.title,
    worktrees: ctx.worktrees.filter((w) => w.machine.worktreeHeadings?.[w.path] === h.id).map((w) => ({ key: w.key })),
  }));
}

/** What worktree.place asks for when a worktree's row is dropped in a heading, or in 「その他」 (no heading). */
export interface Placement {
  machine: string;
  path: string;
  heading?: string;
}

/** The placement of a row dropped (`move`), or undefined when its worktree is not one of the context's. */
export function placementOf(move: WorktreeMove, ctx: WorktreeListContext): Placement | undefined {
  const w = ctx.worktrees.find((x) => x.key === move.worktree);
  if (!w) return undefined;
  return { machine: w.machine.id, path: w.path, ...(move.to !== null ? { heading: move.to } : {}) };
}
