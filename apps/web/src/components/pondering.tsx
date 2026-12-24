// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The line at the end of a session's conversation while it works, as Claude Code's spinner: a twinkling star, a word
// for thinking, the time the work has taken and the tokens written, and below them the tool running now. Taken into
// Gasho from the Pondering plugin 1.0.2 (4rtofl/Gasho.Epic#220), which looks the same. The start of the work and the
// tokens written by then come from the Gasho server (SessionInfo.work), so that a reloaded page and every browser show
// the same; the tool comes from the hooks the screen keeps (lib/activity.ts).
import { useMemo } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { elapsed, tokenCount, toolLabel } from "@/lib/pondering/format";
import { pickPhrase } from "@/lib/pondering/phrases";
import { shown } from "@/lib/pondering/work";
import { useNow } from "@/lib/use-now";
import { useSessionActivity } from "@/lib/use-session-activity";

/**
 * Claude Code's star, there and back, a frame every 120 ms (index.css). ✳ asks for its text form (U+FE0E), so that it
 * is not drawn as an emoji.
 */
const FRAMES = ["·", "✢", "✳︎", "✶", "✻", "✽", "✻", "✶", "✳︎", "✢"];

/** The line, while `session` is busy. Waiting for an answer, it is still the same work, and goes on once busy again. */
export function Pondering({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  if (!machine.connected || session.status !== "busy") return null;
  return <Spinner machine={machine.id} session={session} />;
}

/** Drawn only while the session works: out of work, the hooks of every session do not draw the screen again. */
function Spinner({ machine, session }: { machine: string; session: SessionInfo }) {
  const activity = useSessionActivity(machine, session.sessionId);
  const { start, tokens, seed } = shown(session, activity.turnStartedAt);
  const tool = activity.tool;
  const now = useNow(1000);
  const phrase = useMemo(() => pickPhrase(seed), [seed]);
  const meta = [start !== undefined ? elapsed(now - start) : undefined, tokens && tokens > 0 ? `↓ ${tokenCount(tokens)} tokens` : undefined].filter(Boolean);
  return (
    <div className="pondering flex min-w-0 flex-col gap-0.5 text-sm">
      {/* Read out once for each piece of work: the time and the tool change too often. */}
      <p role="status" className="sr-only">
        <span lang={phrase.lang}>{phrase.text}…</span>
      </p>
      <div aria-hidden className="flex min-w-0 items-baseline gap-2">
        <span className="pondering-glyph">
          {FRAMES.map((f, i) => (
            <span key={i} style={{ animationDelay: `${i * 120}ms` }}>
              {f}
            </span>
          ))}
        </span>
        <span lang={phrase.lang} className="pondering-phrase shrink-0">
          {phrase.text}…
        </span>
        {meta.length > 0 && <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">({meta.join(" · ")})</span>}
      </div>
      {tool && (
        <div aria-hidden className="flex min-w-0 items-baseline gap-2 pl-7 text-xs text-muted-foreground">
          <span className="shrink-0">⎿</span>
          <span className="min-w-0 truncate font-mono" title={toolLabel(tool)}>
            {toolLabel(tool)}
          </span>
        </div>
      )}
    </div>
  );
}
