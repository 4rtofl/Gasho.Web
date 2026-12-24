// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A question that shows takes no press and no key in its first half second (WIT parts-2.confirmation and dialog): one
// meant for what was there before is no answer.
import { useLayoutEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from "react";

export const GUARD_MS = 500;

export interface Guard {
  /** Whether it takes nothing yet. */
  shut: () => boolean;
  /** For the element that holds the question: what comes too early goes no further. */
  props: {
    onPointerDownCapture: (e: PointerEvent) => void;
    onKeyDownCapture: (e: KeyboardEvent) => void;
    onKeyUpCapture: (e: KeyboardEvent) => void;
    onClickCapture: (e: SyntheticEvent) => void;
    onSubmitCapture: (e: SyntheticEvent) => void;
  };
}

/** The guard of a question; `shown` tells one from the next, undefined while there is none. */
export function useGuard(shown: string | undefined): Guard {
  const since = useRef(0);
  // A press or a key that began too early does not end as one later.
  const earlyPress = useRef(false);
  const earlyKey = useRef(false);
  useLayoutEffect(() => {
    since.current = shown === undefined ? 0 : Date.now();
    earlyPress.current = earlyKey.current = false;
  }, [shown]);
  return useMemo(() => {
    const shut = () => Date.now() - since.current < GUARD_MS;
    const stop = (e: SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const presses = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";
    return {
      shut,
      props: {
        onPointerDownCapture: (e) => {
          earlyPress.current = shut();
          if (earlyPress.current) stop(e);
        },
        onKeyDownCapture: (e) => {
          // A key held from before goes on repeating: Enter held down answers nothing.
          const early = shut() || (e.repeat && presses(e));
          if (presses(e)) earlyKey.current = early;
          if (early) stop(e);
        },
        onKeyUpCapture: (e) => {
          // Space presses a button when it is let go.
          if (earlyKey.current && presses(e)) stop(e);
        },
        onClickCapture: (e) => {
          if (shut() || earlyPress.current) stop(e);
          earlyPress.current = false;
        },
        onSubmitCapture: (e) => {
          if (shut()) stop(e);
        },
      },
    };
  }, []);
}
