// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Undo Toast (easyui.site/components/undo-toast): a notice at the bottom of the screen with 「元に戻す」 and a
// bar that counts down; the pointer on it (or the focus in it) stops the count. Changed for Gasho: what was done is
// done by the caller once the count ends (onExpire, also when × is pressed), or never if 「元に戻す」 is pressed (onUndo;
// the caller then says so with `restored`); one look (no variants nor places), in Gasho's colors with the bar in the
// accent (the screen's one color); the count is a timer, as the bar's motion only shows it.
import { animate, motion, useMotionValue } from "framer-motion";
import { Check, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { motionTransitions } from "@/lib/motion-tokens";

export function UndoToast({
  title,
  restored,
  restoredMessage,
  duration = 5000,
  onUndo,
  onExpire,
}: {
  title: string;
  /** 「元に戻す」 was pressed: the toast says `restoredMessage` and counts no more. */
  restored: boolean;
  restoredMessage: string;
  duration?: number;
  onUndo: () => void;
  onExpire: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const left = useRef(duration);
  const expire = useRef(onExpire);
  expire.current = onExpire;
  const bar = useMotionValue(1);
  useEffect(() => {
    if (paused || restored) return;
    const started = Date.now();
    const timer = setTimeout(() => expire.current(), left.current);
    const run = animate(bar, 0, { duration: left.current / 1000, ease: "linear" });
    return () => {
      clearTimeout(timer);
      run.stop();
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [paused, restored, bar]);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+var(--safe-bottom))] z-[95] flex justify-center px-4">
      <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={motionTransitions.springSnappy}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          role="status"
          aria-live="polite"
          className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-xl border border-border bg-surface p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.6)] select-none"
        >
          <div className="flex items-center gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-raised">
              {restored ? <Check className="size-4" /> : <Trash2 className="size-4 text-muted-foreground" />}
            </div>
            <p className="min-w-0 flex-1 truncate text-sm">{restored ? restoredMessage : title}</p>
            {!restored && (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onUndo}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-raised px-2.5 py-1 text-xs font-medium outline-none transition-colors hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <Undo2 className="size-3 text-muted-foreground" />
                  元に戻す
                </button>
                <button
                  type="button"
                  onClick={() => expire.current()}
                  aria-label="閉じる"
                  className="rounded-md p-1 text-muted-foreground outline-none transition-colors hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </div>
          {!restored && (
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-background">
              <motion.div className="h-full origin-left bg-emerald-400" style={{ scaleX: bar }} />
            </div>
          )}
      </motion.div>
    </div>
  );
}
