// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The texts of the fields with `keep-draft` (WIT parts-2.field), kept on this device until their form is sent: they
// belong to the plugin, the id of the view, the session or the worktree the view is of, and the node's key. Each is one
// item of localStorage; a private window, or full storage, keeps them for this page view only.
import type { PluginViewContext } from "@gasho/protocol";

/** Where a view shows, as far as its parts need it: what a press opens, and whose the drafts are. */
export interface TreeHost {
  plugin: string;
  /** The view's id (PluginViewContext `id`). */
  view: string;
  /** Its place (PluginViewContext `slot`). */
  slot?: PluginViewContext["slot"];
  /** The working server whose daemon part draws it; none for the hub part's. */
  machine?: string;
  sessionId?: string;
  /** The worktree it shows for: its top folder. */
  worktree?: string;
}

const PREFIX = "gasho.pluginDraft:";
/** How many are kept in all: past it, the oldest go. */
const MOST = 500;
/** How many a view is told of (PluginViewContext `drafts`). */
const TOLD = 100;

interface Draft {
  /** When it was written (ms since the epoch). */
  at: number;
  text: string;
}

/** Those storage did not take. */
const unsaved = new Map<string, Draft>();

/** The ids the sessions of each working server had before /clear, and those they go on under. */
const moved = new Map<string, ReadonlyMap<string, string>>();

/** Of a session, by the id it has now, also when a view that closed before /clear asks. */
const ownerOf = (h: TreeHost): string =>
  JSON.stringify([h.plugin, h.view, ...(h.sessionId !== undefined ? ["s", h.machine ?? "", moved.get(h.machine ?? "")?.get(h.sessionId) ?? h.sessionId] : h.worktree !== undefined ? ["w", h.machine ?? "", h.worktree] : [])]);
const nameOf = (h: TreeHost, key: string): string => `${PREFIX}${ownerOf(h)}\n${key}`;

function parse(raw: string | null): Draft | undefined {
  try {
    const d = JSON.parse(raw ?? "null") as Partial<Draft> | null;
    return typeof d?.text === "string" && typeof d.at === "number" ? { at: d.at, text: d.text } : undefined;
  } catch {
    return undefined;
  }
}

/** The drafts whose names start with `prefix`, the newest first. */
function all(prefix: string): { name: string; draft: Draft }[] {
  const found = new Map<string, Draft>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      const draft = name?.startsWith(prefix) ? parse(localStorage.getItem(name)) : undefined;
      if (name && draft) found.set(name, draft);
    }
  } catch {
    // storage unavailable
  }
  for (const [name, draft] of unsaved) if (name.startsWith(prefix)) found.set(name, draft);
  return [...found].map(([name, draft]) => ({ name, draft })).sort((a, b) => b.draft.at - a.draft.at);
}

/**
 * The sessions of `machine` that go on under a new id, by the ones they had: the drafts of all their views go with them.
 * Called with each list of the sessions; storage is read only for those that are new in it.
 */
export function movePluginDrafts(machine: string, to: ReadonlyMap<string, string>): void {
  const known = moved.get(machine);
  moved.set(machine, to);
  if (![...to].some(([id, now]) => known?.get(id) !== now)) return;
  for (const { name, draft } of all(PREFIX)) {
    const end = name.indexOf("\n");
    const owner = ownerIn(name.slice(PREFIX.length, end));
    const now = owner?.[2] === "s" && owner[3] === machine ? to.get(owner[4] ?? "") : undefined;
    if (!owner || now === undefined) continue;
    const next = `${PREFIX}${JSON.stringify([...owner.slice(0, 4), now])}${name.slice(end)}`;
    const there = unsaved.get(next) ?? stored(next);
    forget(name);
    // One written under the new id already (another tab's) is the newer.
    if (!there || there.at < draft.at) store(next, draft);
  }
}

function ownerIn(text: string): string[] | undefined {
  try {
    const owner: unknown = JSON.parse(text);
    return Array.isArray(owner) && owner.every((o) => typeof o === "string") ? owner : undefined;
  } catch {
    return undefined;
  }
}

function stored(name: string): Draft | undefined {
  try {
    return parse(localStorage.getItem(name));
  } catch {
    return undefined;
  }
}

function forget(name: string): void {
  unsaved.delete(name);
  try {
    localStorage.removeItem(name);
  } catch {
    // storage unavailable
  }
}

function store(name: string, draft: Draft): void {
  unsaved.delete(name);
  try {
    localStorage.setItem(name, JSON.stringify(draft));
  } catch {
    unsaved.set(name, draft);
  }
}

export function readDraft(host: TreeHost, key: string): string | undefined {
  const name = nameOf(host, key);
  return (unsaved.get(name) ?? stored(name))?.text;
}

/** Keeps the text; undefined, or an empty one, forgets it. */
export function writeDraft(host: TreeHost, key: string, text: string | undefined): void {
  const name = nameOf(host, key);
  unsaved.delete(name);
  try {
    if (!text) {
      localStorage.removeItem(name);
      return;
    }
    const isNew = localStorage.getItem(name) === null;
    localStorage.setItem(name, JSON.stringify({ at: Date.now(), text } satisfies Draft));
    if (isNew) for (const old of all(PREFIX).slice(MOST)) localStorage.removeItem(old.name);
  } catch {
    if (text) unsaved.set(name, { at: Date.now(), text });
  }
}

/** What is left of `text` once `sent` was sent of it: undefined when nothing is, `text` when it is another by now. */
export function leftOf(text: string, sent: string): string | undefined {
  if (text === sent) return undefined;
  return sent !== "" && text.startsWith(sent) ? text.slice(sent.length) : text;
}

/** The views that show, told of a draft that was sent: one may have opened with it before the answer came. */
const views = new Set<(owner: string, key: string, sent: string) => void>();

/** Tells `l` of the drafts of `host` sent from another view of it. */
export function onDraftSent(host: TreeHost, l: (key: string, sent: string) => void): () => void {
  const listener = (owner: string, key: string, sent: string) => {
    if (owner === ownerOf(host)) l(key, sent);
  };
  views.add(listener);
  return () => void views.delete(listener);
}

/** The draft was sent, and the plugin took it: what was written after it stays. */
export function draftSent(host: TreeHost, key: string, sent: string): void {
  const text = readDraft(host, key);
  if (text !== undefined) {
    const left = leftOf(text, sent);
    if (left !== text) writeDraft(host, key, left);
  }
  for (const l of [...views]) l(ownerOf(host), key, sent);
}

/** The keys of the fields the view has a draft of, the newest first (PluginViewContext `drafts`). */
export function draftKeys(host: TreeHost): string[] {
  const prefix = nameOf(host, "");
  return all(prefix)
    .slice(0, TOLD)
    .map((d) => d.name.slice(prefix.length));
}
