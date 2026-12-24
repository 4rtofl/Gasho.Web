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

const ownerOf = (h: TreeHost): string =>
  JSON.stringify([h.plugin, h.view, ...(h.sessionId !== undefined ? ["s", h.machine ?? "", h.sessionId] : h.worktree !== undefined ? ["w", h.machine ?? "", h.worktree] : [])]);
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

export function readDraft(host: TreeHost, key: string): string | undefined {
  const name = nameOf(host, key);
  const known = unsaved.get(name);
  if (known) return known.text;
  try {
    return parse(localStorage.getItem(name))?.text;
  } catch {
    return undefined;
  }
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
  const mine = ownerOf(host);
  const listener = (owner: string, key: string, sent: string) => {
    if (owner === mine) l(key, sent);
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
