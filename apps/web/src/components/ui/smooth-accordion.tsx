// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's SmoothAccordion (easyui.site/components/smooth-accordion): one of its items, as a fold of its own, and
// changed for Gasho: whether it is open is given (`open`, `onOpenChange`), so that its place keeps it (「いまの様子」 keeps
// it for the turn); the title is any node and stays on one line, cut with an ellipsis, open or folded; the button names
// what it opens (`aria-controls`) while it is open; under prefers-reduced-motion it opens and folds with no motion, the
// chevron too; with `bare` it has no frame, to sit in what holds it; the colors are Gasho's tokens, and the motion
// Gasho's motion-tokens. As EasyUI's, the chevron is a ChevronDown at the right, turned 180° open, and the content is
// drawn only while it is open.
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useId, type ReactNode } from "react";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

const NONE = { duration: 0 };

export function SmoothAccordionItem({
  title,
  open,
  onOpenChange,
  bare = false,
  className,
  titleClassName,
  bodyClassName,
  children,
}: {
  title: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** No frame: it sits in what holds it. */
  bare?: boolean;
  className?: string;
  titleClassName?: string;
  bodyClassName?: string;
  children?: ReactNode;
}) {
  const contentId = `${useId()}-content`;
  const reduceMotion = useReducedMotion();
  return (
    <div data-smooth-accordion="" data-open={open || undefined} className={cn(!bare && "overflow-hidden rounded-xl border border-border bg-surface", className)}>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-controls={open ? contentId : undefined}
        className={cn(
          "group flex w-full cursor-pointer items-center justify-between gap-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
          bare ? "-mx-1.5 w-[calc(100%+0.75rem)] rounded-lg px-1.5 py-1 hover:bg-foreground/[0.04]" : "p-4 hover:bg-surface-hover",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate text-sm font-medium text-foreground", titleClassName)}>{title}</span>
        <motion.span
          aria-hidden
          initial={false}
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduceMotion ? NONE : motionTransitions.springSnappy}
          className="shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
        >
          <ChevronDown className="size-4" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content"
            id={contentId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduceMotion ? NONE : motionTransitions.springGentle}
            className="overflow-hidden"
          >
            <div className={cn(bare ? "pt-1" : "px-4 pt-1 pb-4", "text-sm leading-relaxed text-foreground", bodyClassName)}>{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
