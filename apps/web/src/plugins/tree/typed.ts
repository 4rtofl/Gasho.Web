// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a field or a search box tells the plugin while the person types: the text, once they stop for a moment, one at
// a time and only the last; and at once when they leave it.
import { useLayoutEffect, useMemo, useRef } from "react";

export interface Typed {
  /** The text is `text` now. */
  type: (text: string) => void;
  /** Tells at once what waits to be told. */
  flush: () => void;
  /** Forgets what waits to be told. */
  drop: () => void;
}

/**
 * `tell` sends a text, and is done when it was handled. What still waits when the part goes is told then, or forgotten
 * (`atEnd`): what a closed search box waited to ask, nobody waits for.
 */
export function useTyped(waitMs: number, tell: (text: string) => Promise<unknown>, atEnd: "flush" | "drop" = "flush"): Typed {
  const latest = useRef(tell);
  useLayoutEffect(() => {
    latest.current = tell;
  });
  const typed = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waits: string | undefined;
    let going = false;
    const send = () => {
      clearTimeout(timer);
      timer = undefined;
      if (waits === undefined) return;
      const text = waits;
      waits = undefined;
      going = true;
      void latest.current(text).finally(() => {
        going = false;
        // What was typed meanwhile, when its moment has passed.
        if (timer === undefined) send();
      });
    };
    return {
      type: (text: string) => {
        waits = text;
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          if (!going) send();
        }, waitMs);
      },
      flush: send,
      drop: () => {
        clearTimeout(timer);
        timer = undefined;
        waits = undefined;
      },
    };
  }, [waitMs]);
  // Before the view tells that it closed, which it does in an effect of its own (plugins/views.tsx).
  useLayoutEffect(() => {
    const end = typed[atEnd];
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
  }, [typed, atEnd]);
  return typed;
}
