// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A row that scrolls across (the tabs above a session, components/session-tabs) turned by a mouse's wheel: turned down,
// it scrolls right; turned up, left. A trackpad's swipe across and Shift with the wheel already scroll it, and are left
// to the browser; so is a wheel the row cannot take, when it does not overflow or is at the end it would go to.
import { useEffect, type RefObject } from "react";

/** A line of a wheel's delta (deltaMode 1), in px, as browsers take it. */
const LINE = 16;

export interface WheelDelta {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
}

export interface ScrollRow {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

/**
 * How far across, in px, a wheel event scrolls `row`: right when above 0, left when below. 0 when it is left to the
 * browser: a move mostly across or with Shift, a row that does not overflow, or one at the end the wheel goes to. A
 * delta in lines or pages (deltaMode 1, 2) is turned into px: a line as LINE, a page as the row's width.
 */
export function wheelScrollBy(e: WheelDelta, row: ScrollRow): number {
  if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return 0;
  const px = e.deltaMode === 1 ? e.deltaY * LINE : e.deltaMode === 2 ? e.deltaY * row.clientWidth : e.deltaY;
  const max = row.scrollWidth - row.clientWidth;
  // Scrolled to a fraction of a pixel short of the end, the row is at it.
  if (max < 1) return 0;
  if (px > 0 && row.scrollLeft >= max - 1) return 0;
  if (px < 0 && row.scrollLeft <= 1) return 0;
  return px;
}

/**
 * Scrolls the row in `ref` across by a mouse's wheel (wheelScrollBy), keeping the page from scrolling then. React's own
 * wheel listener is passive, and could not keep it.
 */
export function useWheelScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const by = wheelScrollBy(e, el);
      if (by === 0) return;
      e.preventDefault();
      el.scrollLeft += by;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [ref]);
}
