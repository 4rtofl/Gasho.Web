// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The look of the panels above the chat box (the work running in the background, Claude's questions): EasyUI's panels
// (the model picker, the slash menu), with a heading row, rows with a tile on their left, and quiet buttons.
import { type HTMLMotionProps, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** A panel: it glides in from below, as EasyUI's panels open. Shrinks with the cards above the chat box, its rows scrolling. */
export function Panel({ className, ...props }: HTMLMotionProps<"section">) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      initial={{ opacity: 0, y: reduce ? 0 : 6, scale: reduce ? 1 : 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.16, ease: EASE_OUT }}
      style={{ transformOrigin: "bottom left" }}
      className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl bg-popover shadow-xl ring-1 ring-white/[0.1]", className)}
      {...props}
    />
  );
}

/** The heading row of a panel. */
export const PANEL_HEAD = "flex min-h-10 shrink-0 items-center gap-2 py-1 pr-1.5 pl-3.5";
/** The heading of a panel, small and grey. */
export const PANEL_TITLE = "truncate text-xs font-medium text-neutral-400";
/** The count beside a panel's heading. */
export const PANEL_COUNT = "rounded-full bg-white/[0.08] px-1.5 py-px text-[10.5px] font-medium text-neutral-400 tabular-nums";
/** A row of a panel: a tile (PANEL_TILE), a title and a small line under it. */
export const PANEL_ROW = "flex min-h-12 items-center gap-3 rounded-xl px-2 py-1.5";
/** The tile on a row's left. */
export const PANEL_TILE = "grid size-8 shrink-0 place-items-center rounded-lg ring-1";
/** A row's title, and the small line under it. */
export const PANEL_ROW_TITLE = "block text-[13.5px] font-medium text-neutral-100";
export const PANEL_ROW_NOTE = "block text-[12px] text-neutral-500";

/** A stop button: quiet until it is pointed at, then red. */
export const STOP =
  "h-8 shrink-0 rounded-lg px-2.5 text-[12.5px] font-medium transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-40 [@media(hover:hover)]:hover:bg-red-500/10 [@media(hover:hover)]:hover:text-red-300";
