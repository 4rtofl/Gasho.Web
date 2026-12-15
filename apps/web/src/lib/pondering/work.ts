// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the line at the end of a session's conversation (components/pondering.tsx) shows of the work going on: from the
// start of the work and the tokens written by then, as the Gasho server keeps them (SessionInfo.work). Pondering 1.0.2
// took them from this browser (localStorage) and from guesses; those are left out (4rtofl/Gasho.Epic#220).
import type { SessionInfo } from "@gasho/protocol";

/** What the line shows of the work going on. */
export interface Shown {
  /** When it started; undefined when not known. */
  start: number | undefined;
  /** The tokens written since; undefined when the session's agent does not count them. */
  tokens: number | undefined;
  /** What its phrase is picked from: the same for the whole work, on every screen. */
  seed: string;
}

/**
 * What the line shows of `session`'s work. A Gasho server before SessionInfo.work tells no start of its own: the start
 * of the turn read from the hooks and the conversation (`turnStartedAt`) is shown then, without the tokens.
 */
export function shown(session: Pick<SessionInfo, "sessionId" | "work" | "tokens">, turnStartedAt: number | undefined): Shown {
  const { work } = session;
  const output = session.tokens?.output;
  return {
    start: work?.startedAt ?? turnStartedAt,
    tokens: work?.outputTokens !== undefined && output !== undefined ? output - work.outputTokens : undefined,
    seed: `${session.sessionId}/${work?.startedAt ?? ""}`,
  };
}
