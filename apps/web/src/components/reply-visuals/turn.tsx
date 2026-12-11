// Where the figures of replies are drawn (the Beta feature reply-visuals): the conversation says which turn a reply is
// in (VisualTurnOf), and an agent's reply draws its gasho-ui blocks as figures (ReplyVisuals).
import { useContext, useMemo, useState, type ReactNode } from "react";
import { REPLY_VISUALS } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";
import { VisualEnv, VisualTurn, type VisualTurnValue } from "./env";

/**
 * Whether `generating` has been true since this part was drawn first: a turn seen at its work. Its figures come in
 * with motion; those of a turn done before the conversation was opened do not.
 */
export function useSeenGenerating(generating: boolean): boolean {
  const [seen, setSeen] = useState(generating);
  if (generating && !seen) setSeen(true);
  return seen || generating;
}

/** The value of VisualTurn for a turn: being written while `generating`, with motion once seen at its work. */
export function useVisualTurn(generating: boolean): VisualTurnValue {
  const animate = useSeenGenerating(generating);
  return useMemo(() => ({ animate, streaming: generating }), [animate, generating]);
}

/** The replies of a turn, which an agent may still be writing (`generating`). */
export function VisualTurnOf({ generating, children }: { generating: boolean; children: ReactNode }) {
  return <VisualTurn.Provider value={useVisualTurn(generating)}>{children}</VisualTurn.Provider>;
}

/** An agent's reply: its gasho-ui blocks are figures while reply-visuals is on. */
export function ReplyVisuals({ children }: { children: ReactNode }) {
  const enabled = useBetaFeature(REPLY_VISUALS);
  const turn = useContext(VisualTurn);
  const value = useMemo(() => ({ enabled, ...turn }), [enabled, turn]);
  return <VisualEnv.Provider value={value}>{children}</VisualEnv.Provider>;
}
