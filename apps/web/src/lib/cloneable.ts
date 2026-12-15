// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The GitHub repositories that the working servers' gh can clone, for the clone dialog (clone-palette.tsx).
// Read from each working server when the dialog opens (repo.cloneable) and kept while Gasho is open; read again when it
// opens a minute later, so that a repository made meanwhile is there the next time.
import { useSyncExternalStore } from "react";
import type { CloneableRepo } from "@gasho/protocol";
import { sendCommand } from "@/lib/store";

export interface CloneableList {
  /** Absent until first read. */
  list?: CloneableRepo[];
  /** Why the last read failed (the list, if any, is from before). */
  error?: string;
  loading: boolean;
}

/** What the dialog shows: the repositories of every working server, each once, and whether any is still read. */
export interface CloneableRepos {
  repos: CloneableRepo[];
  /** No list yet, and one is being read. */
  loading: boolean;
  /** No list, and none is being read: why the first one failed. */
  error?: string;
}

const FRESH_MS = 60_000;
/** gasho-daemon reads up to 3 pages, each in 20 seconds at most; the Gasho server waits 65. */
const WAIT_MS = 70_000;
const NONE: CloneableList = { loading: false };
const kept = new Map<string, CloneableList & { at: number }>();
const listeners = new Set<() => void>();
/** Counts the changes of `kept`, which the dialog draws again at. */
let changes = 0;

function keep(machine: string, value: CloneableList & { at: number }): void {
  kept.set(machine, value);
  changes++;
  for (const l of listeners) l();
}

/** Reads the repositories of the working server, unless they are being read or were read within the minute. */
export function loadCloneable(machine: string): void {
  const cur = kept.get(machine);
  if (cur?.loading || (cur?.list && !cur.error && Date.now() - cur.at < FRESH_MS)) return;
  keep(machine, { list: cur?.list, loading: true, at: cur?.at ?? 0 });
  void sendCommand(machine, { type: "repo.cloneable" }, WAIT_MS).then((r) => {
    keep(
      machine,
      r.ok ? { list: r.cloneable ?? [], loading: false, at: Date.now() } : { list: cur?.list, error: r.error ?? "読み込めませんでした。", loading: false, at: Date.now() },
    );
  });
}

/**
 * The lists of several working servers as one: in the order of the working servers, a repository that two of them list
 * (the same GitHub account, or two that can read it) once, where it is first. Their gh may be logged in to different
 * accounts: a repository listed by one is cloned with the gh of the working server picked next.
 */
export function mergeCloneable(lists: readonly CloneableList[]): CloneableRepos {
  const seen = new Set<string>();
  const repos = lists.flatMap((l) => l.list ?? []).filter((r) => {
    const key = `${r.owner}/${r.name}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const listed = lists.some((l) => l.list);
  return {
    repos,
    loading: !listed && lists.some((l) => l.loading),
    error: listed || lists.some((l) => l.loading) ? undefined : lists.find((l) => l.error)?.error,
  };
}

/** Full-width letters and digits (typed with a Japanese input method left on) match their ASCII ones. */
const fold = (s: string) => s.normalize("NFKC").toLowerCase();

/**
 * The repositories whose owner/name has what is typed (a GitHub URL's, too, in the forms typedRepo takes): the dialog
 * offers a listed repository in place of the one typed, so a URL of one must find it.
 */
export function matchingRepos(repos: readonly CloneableRepo[], typed: string): CloneableRepo[] {
  const q = fold(typed.trim())
    .replace(/^(?:(?:https:\/\/)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])/, "")
    .replace(/\/$/, "")
    .replace(/\.git$/, "");
  return q ? repos.filter((r) => fold(`${r.owner}/${r.name}`).includes(q)) : [...repos];
}

/** The repositories of these working servers, as they are read. */
export function useCloneable(machines: readonly string[]): CloneableRepos {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => changes,
  );
  return mergeCloneable(machines.map((m) => kept.get(m) ?? NONE));
}
