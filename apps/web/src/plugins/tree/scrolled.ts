// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the lists of a view, and the place it shows in, are scrolled: kept while the view shows (state.ts).
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";
import { useScope } from "./scope";
import type { ViewState } from "./state";

/** How near its end, in pixels, what follows it still counts as at its end. */
const NEAR = 24;

const atEnd = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop <= NEAR;

/** Keeps where the element is scrolled under `id`, and puts it back when it shows again. `follow`: it stays at its end. */
export function useScrolled(id: string, follow = false): { ref: RefObject<HTMLDivElement | null>; onScroll: (e: UIEvent<HTMLElement>) => void } {
  const { state } = useScope();
  const ref = useRef<HTMLDivElement>(null);
  /** Its height when it was last put at its end, or scrolled by the person. */
  const height = useRef<number>(undefined);
  const toEnd = useCallback(() => {
    const el = ref.current;
    if (!el || !(state.scrolled.get(id)?.end ?? true)) return;
    el.scrollTop = el.scrollHeight;
    height.current = el.clientHeight;
    state.scrolled.set(id, { top: el.scrollTop, end: true });
  }, [state, id]);
  useLayoutEffect(() => {
    const kept = state.scrolled.get(id);
    if (ref.current && kept && !(follow && kept.end)) ref.current.scrollTop = kept.top;
  }, [state, id, follow]);
  // After every draw: what it holds may have grown.
  useLayoutEffect(() => {
    if (follow) toEnd();
  });
  // And when that grows by itself (an image, a disclosure), or the room it has changes (a field under it, the window).
  useEffect(() => {
    const el = ref.current;
    if (!follow || !el) return;
    const watch = new ResizeObserver(toEnd);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  }, [follow, toEnd]);
  const onScroll = useCallback(
    (e: UIEvent<HTMLElement>) => {
      // Of a list in it, which tells its own.
      if (e.target !== e.currentTarget) return;
      const { scrollTop: top, clientHeight } = e.currentTarget;
      const kept = state.scrolled.get(id);
      // Another height moved it, not the person: Safari tells of the scroll before `watch` hears of the height.
      if (follow && kept?.end === true && height.current !== clientHeight) return toEnd();
      // The event comes later than the scroll, and its end may be further by then: only who went up from it left it.
      const stays = follow && kept?.end === true && top >= kept.top - 1;
      height.current = clientHeight;
      // Told from where the end was, not from the last event: many small steps up leave it too.
      state.scrolled.set(id, stays ? { top: Math.max(top, kept.top), end: true } : { top, end: atEnd(e.currentTarget) });
    },
    [state, id, follow, toEnd],
  );
  return { ref, onScroll };
}

/** The places a view is all of what scrolls there: elsewhere, the place is a conversation's or a list's. */
const OWN_PLACES: ReadonlySet<string> = new Set(["page", "page-panel", "session-panel", "worktree-view"]);

function scroller(from: HTMLElement | null): HTMLElement | undefined {
  for (let el = from; el; el = el.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) return el;
  }
  return undefined;
}

/** Keeps where the place of the view is scrolled by the key of its root: a list comes back where it was. */
export function usePlaceScrolled(view: RefObject<HTMLElement | null>, state: ViewState, root: string | undefined, on: boolean): void {
  const own = on && OWN_PLACES.has(state.host.slot ?? "");
  const shown = useRef<{ root: string } | undefined>(undefined);
  const at = `place ${root ?? ""}`;
  useLayoutEffect(() => {
    if (!own || root === undefined) return;
    const place = scroller(view.current?.parentElement ?? null);
    if (!place) return;
    if (shown.current && shown.current.root !== at) place.scrollTop = state.scrolled.get(at)?.top ?? 0;
    shown.current = { root: at };
    const keep = () => void state.scrolled.set(at, { top: place.scrollTop, end: false });
    place.addEventListener("scroll", keep, { passive: true });
    return () => place.removeEventListener("scroll", keep);
  }, [view, state, own, root, at]);
}
