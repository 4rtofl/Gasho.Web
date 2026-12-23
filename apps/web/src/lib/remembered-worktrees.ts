// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The worktrees this browser keeps in the sidebar once their sessions are gone, in localStorage (lib/stored), until each
// is taken off. A private window or blocked storage keeps them for this page view only.
import { useMemo } from "react";
import { worktreeKey, type RememberedWorktree } from "./sessions.ts";
import { changeStored, readStored, useStored } from "./stored.ts";

const KEY = "gasho.worktrees";
/** Kept at most: the oldest go first. */
const MAX = 100;

function valid(x: unknown): x is RememberedWorktree {
  const r = x as Partial<RememberedWorktree> | null;
  return (
    typeof r?.machine === "string" &&
    typeof r.path === "string" &&
    typeof r.label === "string" &&
    typeof r.subfolders === "boolean" &&
    (r.repo === undefined || typeof r.repo === "string") &&
    (r.branch === undefined || typeof r.branch === "string") &&
    (r.repoFolder === undefined || typeof r.repoFolder === "string") &&
    (r.github === undefined || (typeof r.github?.owner === "string" && typeof r.github.name === "string" && typeof r.github.url === "string"))
  );
}

const parse = (saved: unknown): RememberedWorktree[] => (Array.isArray(saved) ? saved.filter(valid) : []);

/** The worktrees kept, now (what useRememberedWorktrees gives). */
export const rememberedWorktrees = (): RememberedWorktree[] => readStored(KEY, parse);

const keyOf = (r: RememberedWorktree) => worktreeKey(r.machine, r.path);

/** Keeps these worktrees: new ones first; ones already kept are updated (a branch switched, say) where they are. */
export function rememberWorktrees(items: RememberedWorktree[]): void {
  changeStored(KEY, parse, (current) => {
    const updated = new Map(current.map((r) => [keyOf(r), r]));
    const added: RememberedWorktree[] = [];
    let changed = false;
    for (const r of items) {
      const old = updated.get(keyOf(r));
      if (!old) {
        if (!added.some((a) => keyOf(a) === keyOf(r))) added.push(r);
        changed = true;
      } else if (JSON.stringify(old) !== JSON.stringify(r)) {
        updated.set(keyOf(r), r);
        changed = true;
      }
    }
    return changed ? [...added, ...current.map((r) => updated.get(keyOf(r)) ?? r)].slice(0, MAX) : current;
  });
}

/** Takes a worktree off the sidebar (it shows again while it has sessions). */
export function forgetWorktree(machine: string, path: string): void {
  changeStored(KEY, parse, (current) => current.filter((r) => !(r.machine === machine && r.path === path)));
}

export const useRememberedWorktrees = (): RememberedWorktree[] => useStored(KEY, parse);

// The folders the worktrees were started from (lib/worktree-nesting, launchFolders), by the worktree's key: a child
// stays under its parent once its sessions, which tell the folder, are gone.
const PARENTS_KEY = "gasho.worktreeParents";
/** Kept at most: the oldest go first. */
const MAX_PARENTS = 300;

const parseParents = (saved: unknown): [string, string][] =>
  Array.isArray(saved)
    ? saved.filter((e): e is [string, string] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string" && typeof e[1] === "string")
    : [];

/** Keeps these folders (by the worktree's key): new and changed ones last, so that the oldest go first. */
export function rememberParents(folders: ReadonlyMap<string, string>): void {
  changeStored(PARENTS_KEY, parseParents, (current) => {
    const next = new Map(current);
    const changed = [...folders].filter(([k, cwd]) => next.get(k) !== cwd);
    if (changed.length === 0) return current;
    for (const [k, cwd] of changed) {
      next.delete(k);
      next.set(k, cwd);
    }
    return [...next].slice(-MAX_PARENTS);
  });
}

export function useRememberedParents(): ReadonlyMap<string, string> {
  const parents = useStored(PARENTS_KEY, parseParents);
  return useMemo(() => new Map(parents), [parents]);
}
