// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Peek Card (easyui.site/components/peek-card): a small card that opens from what it is about, with the pointer
// on it (after a moment), with the focus on it, or with a tap, and closes when they leave. Changed for Gasho: the
// trigger is a button the caller dresses; only the caller's content (no data card); placed above or below as there is
// room; in Gasho's colors.
import { AnimatePresence, motion } from "framer-motion";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export function PeekCard({
  trigger,
  label,
  children,
  className,
  delay = 200,
}: {
  /** What the button shows. */
  trigger: ReactNode;
  /** What the button is called. */
  label: string;
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(true);
  const root = useRef<HTMLSpanElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const show = () => {
    const r = root.current?.getBoundingClientRect();
    // Below unless it would run off the bottom while there is more room above.
    if (r) setBelow(window.innerHeight - r.bottom >= 180 || r.top < window.innerHeight - r.bottom);
    setOpen(true);
  };
  const hide = () => {
    clearTimeout(wait.current);
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => () => clearTimeout(wait.current), []);
  return (
    <span
      ref={root}
      className="relative inline-flex"
      onMouseEnter={() => {
        clearTimeout(wait.current);
        wait.current = setTimeout(show, delay);
      }}
      onMouseLeave={hide}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={show}
        onBlur={hide}
        // Only opens: a tap focuses the button first, which has opened it already.
        onClick={show}
        className={className}
      >
        {trigger}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: below ? -6 : 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
            transition={motionTransitions.springSnappy}
            className={cn(
              "absolute left-0 z-30 w-64 rounded-xl border border-border bg-surface-raised p-3 text-left shadow-[0_16px_40px_rgba(0,0,0,0.6)]",
              below ? "top-full mt-2" : "bottom-full mb-2",
            )}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}
