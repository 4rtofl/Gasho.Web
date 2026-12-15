// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The ":" list of the chat box: while a ":" and the start of a name are typed before the cursor, the emoji that name
// could be, by the names GitHub and Slack give them ("smile", "tada", "+1"), from gemoji.

import type { Gemoji } from "gemoji";

/** A ":" and the name typed after it, right before the cursor. */
export interface EmojiQuery {
  /** Where the ":" is. */
  from: number;
  /** What follows it. */
  name: string;
}

/**
 * The ":" and the name being typed at the end of `before` (the text up to the cursor). The ":" is at the start of a line
 * or after a space, so that "12:30" and "https://" are not taken for names, and two characters of the name at least
 * are typed.
 */
export function emojiQuery(before: string): EmojiQuery | undefined {
  const name = /(?:^|\s):([a-z0-9_+-]{2,})$/i.exec(before)?.[1];
  return name === undefined ? undefined : { from: before.length - name.length - 1, name };
}

/** An emoji the typed name could be: by which of its names, and where in that name the typed text is (to underline it). */
export interface EmojiMatch {
  emoji: string;
  name: string;
  at: number;
}

// The rows beyond these are reached by typing more of the name: two letters can match hundreds of emoji.
const MOST = 50;

/**
 * The emoji with a name that starts with the typed text, then those with a part of a name that does (after "_" or "-":
 * "eyes" finds "heart_eyes"), each once, by the first of its names that does. Case is ignored. Each group has the
 * shorter names first, so that the name typed in full comes first ("heart" before "heart_eyes" and "hear_no_evil").
 */
export function matchEmoji(list: readonly Gemoji[], typed: string): EmojiMatch[] {
  const q = typed.toLowerCase();
  const found = list.flatMap(({ emoji, names }) => {
    let best: (EmojiMatch & { rank: number }) | undefined;
    for (const name of names) {
      if (name.startsWith(q)) return [{ emoji, name, at: 0, rank: 0 }];
      for (const sep of best ? [] : name.matchAll(/[_-]/g)) {
        const at = sep.index + 1;
        if (name.startsWith(q, at)) {
          best = { emoji, name, at, rank: 1 };
          break;
        }
      }
    }
    return best ? [best] : [];
  });
  found.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return found.slice(0, MOST).map(({ emoji, name, at }) => ({ emoji, name, at }));
}

let loading: Promise<readonly Gemoji[]> | undefined;

/** gemoji's list, read when it is first needed: it is a file of its own in the build (about 350 KB). */
export const loadEmoji = (): Promise<readonly Gemoji[]> =>
  (loading ??= import("gemoji").then(
    (m) => m.gemoji,
    (e: unknown) => {
      // Read again at the next ":", instead of failing from now on.
      loading = undefined;
      throw e;
    },
  ));
