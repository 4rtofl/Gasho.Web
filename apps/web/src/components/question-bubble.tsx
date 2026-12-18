// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The bubble 「✋質問」 under a session's tab, for 5 seconds, when the session comes to wait for an answer
// (lib/question-bubbles; the Beta feature tab-question-bubble, 4rtofl/Gasho.Epic#958). It is the tooltip of EasyUI's
// AvatarStack (components/ui/avatar-stack) turned to come down from the tab: its arrow points up at the tab's middle,
// and stays there when the bubble keeps within the window. It shows only once the tab is in view and the page is seen:
// a tab scrolled out of the row of tabs (more of them than fit), the worktree's tabs not shown, or the page hidden,
// keep it owed until then. Drawn on the page's body, since the row of tabs cuts off what goes out of it: it follows the
// tab as the row scrolls, and is not drawn while the tab's middle is out of the row.
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { questionBubbleShown, useOwesQuestionBubble } from "@/lib/question-bubbles";

/** How long the bubble shows. */
export const QUESTION_BUBBLE_MS = 5000;
/** How much of the tab must be in the row for it to be in view. */
const IN_VIEW = 0.6;
/** The room the bubble keeps from the window's edges. */
const MARGIN = 8;
/** How far the arrow keeps from the bubble's ends. */
const ARROW_INSET = 10;
/** The bubble's border: its arrow is placed from inside it. */
const BORDER = 1;
/** The gap between the tab's bottom and the bubble's top (the arrow's tip is in it). */
const GAP = 6;
/**
 * How fast the bubble catches up with its tab as the row scrolls: the share of the way left that it closes in a second
 * is 1 - e^-FOLLOW, the same whatever the frame rate.
 */
const FOLLOW = 14;
/** The longest step one frame takes, in seconds: after a frame that came late (a tab in the background), it jumps less. */
const MAX_STEP = 0.1;

/**
 * `tabs`: the row's tabs, by session (this one's among them once drawn). `row`: the row of tabs, which scrolls.
 * `label`: the session's name, for screen readers.
 */
export function QuestionBubble({
  machine,
  sessionId,
  label,
  tabs,
  row,
}: {
  machine: string;
  sessionId: string;
  label: string;
  tabs: React.RefObject<Map<string, HTMLElement>>;
  row: React.RefObject<HTMLElement | null>;
}) {
  const owed = useOwesQuestionBubble(machine, sessionId);
  const anchor = useCallback(() => tabs.current.get(sessionId), [tabs, sessionId]);
  const [shown, setShown] = useState(false);

  // Owed: waits until the tab is in view and the page is seen, then shows for 5 seconds.
  useEffect(() => {
    if (!owed) return;
    const el = anchor();
    if (!el) return;
    let inView = false;
    const check = () => {
      if (!inView || document.visibilityState !== "visible") return;
      questionBubbleShown(machine, sessionId);
      setShown(true);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        inView = (e?.intersectionRatio ?? 0) >= IN_VIEW;
        check();
      },
      { root: row.current, threshold: [0, IN_VIEW, 1] },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", check);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", check);
    };
  }, [owed, machine, sessionId, anchor, row]);

  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(false), QUESTION_BUBBLE_MS);
    return () => clearTimeout(t);
  }, [shown]);

  return (
    <>
      {createPortal(<AnimatePresence>{shown && <Bubble anchor={anchor} row={row} />}</AnimatePresence>, document.body)}
      {/* Said once to screen readers, as it shows. */}
      <span className="sr-only" aria-live="polite">
        {shown ? `「${label}」が質問しています` : ""}
      </span>
    </>
  );
}

function Bubble({ anchor, row }: { anchor: () => HTMLElement | undefined; row: React.RefObject<HTMLElement | null> }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);

  // Follows the tab every frame while shown (the row scrolls, the window is resized, the tabs move): the point under the
  // tab's middle is lerped towards where the tab is now, and the bubble is placed from it, within the window. Written
  // straight to the elements, so that following draws nothing again in React. With less motion, it keeps to the tab.
  useLayoutEffect(() => {
    let frame = 0;
    let at: { x: number; y: number } | undefined;
    let last = 0;
    const place = (now: number) => {
      const tab = anchor()?.getBoundingClientRect();
      const r = row.current?.getBoundingClientRect();
      const el = box.current;
      if (tab && r && el) {
        const target = { x: tab.left + tab.width / 2, y: tab.bottom + GAP };
        const dt = last ? Math.min((now - last) / 1000, MAX_STEP) : 0;
        const k = reduce || !at ? 1 : 1 - Math.exp(-FOLLOW * dt);
        at = at ? { x: at.x + (target.x - at.x) * k, y: at.y + (target.y - at.y) * k } : target;
        // Settled: no fractions of a pixel left over.
        if (Math.abs(target.x - at.x) < 0.1 && Math.abs(target.y - at.y) < 0.1) at = target;
        const width = el.offsetWidth;
        const left = Math.max(MARGIN, Math.min(at.x - width / 2, window.innerWidth - MARGIN - width));
        const point = Math.max(ARROW_INSET, Math.min(width - ARROW_INSET, at.x - left));
        el.style.transform = `translate(${left}px, ${at.y}px)`;
        el.style.visibility = target.x < r.left || target.x > r.right ? "hidden" : "visible";
        if (arrow.current) arrow.current.style.left = `${point - BORDER}px`;
        if (body.current) body.current.style.transformOrigin = `${point}px 0px`;
      }
      last = now;
      frame = requestAnimationFrame(place);
    };
    frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [anchor, row, reduce]);

  return (
    <div ref={box} data-question-bubble className="pointer-events-none fixed top-0 left-0 z-[110]" style={{ visibility: "hidden" }}>
      <motion.div
        ref={body}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.85 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.9 }}
        transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 450, damping: 25 }}
        className="relative whitespace-nowrap rounded-md border border-white/10 bg-[#121214] px-3 py-1.5 text-xs font-medium text-white shadow-xl"
      >
        <div ref={arrow} className="absolute -top-1 h-2 w-2 -translate-x-1/2 rotate-45 border-t border-l border-white/10 bg-[#121214]" />
        <span aria-hidden>✋</span>質問
      </motion.div>
    </div>
  );
}
