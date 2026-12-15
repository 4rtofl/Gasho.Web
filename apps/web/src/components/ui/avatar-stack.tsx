// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (AvatarStack, src/components/ui/AvatarStack.tsx). Changed for Gasho: an avatar is a button that
// opens what it stands for (`onClick`), its fallback is any node (a Reaction's emoji, or its name's initials), it can be
// drawn dim (a Reaction paused) and carry a blue dot at its top right (posts not read), its tooltip says `tip` and is
// drawn on the page's body (the sidebar cuts off what goes out of it), also on the keyboard's focus, and the "+N" badge
// is a button, wrapped by `wrapMore` (a dropdown of the rest). User-visible strings are in Japanese.

import * as React from "react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { cn } from "../../lib/utils";

export interface AvatarStackItem {
  id: string | number;
  src?: string;
  alt?: string;
  name?: string;
  /** Gasho: what shows without `src`; the initials of `alt` when absent. */
  fallback?: React.ReactNode;
  /** Gasho: the fallback is an emoji (drawn a little larger, in the emoji font). */
  emoji?: boolean;
  /** Gasho: drawn dim (a Reaction paused). */
  dim?: boolean;
  /** Gasho: a blue dot at its top right, with what it says to a screen reader (posts not read). */
  dot?: string;
  /** Gasho: the tooltip, in place of `name`. */
  tip?: string;
  /** Gasho: what the avatar's button is called, in place of `name`. */
  label?: string;
  /** Gasho: pressed. */
  onClick?: () => void;
}

export interface AvatarStackProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Array of avatar objects to render */
  avatars: AvatarStackItem[];
  /** Maximum number of avatars shown before truncation (+N badge) */
  max?: number;
  /** Size of each avatar circle */
  size?: "sm" | "md" | "lg" | "xl";
  /** Spacing / overlap amount between adjacent avatars */
  overlap?: "sm" | "md" | "lg";
  /** Whether to show the count badge when total avatars exceed max */
  showCount?: boolean;
  /** Whether to display a floating name/alt tooltip on hover */
  showTooltip?: boolean;
  /** Gasho: what the "+N" badge's button is called. */
  moreLabel?: (count: number) => string;
  /** Gasho: wraps the "+N" badge's button (a dropdown of the rest, which opens itself). */
  wrapMore?: (button: React.ReactElement) => React.ReactNode;
}

const sizeClasses = {
  sm: "h-7 w-7 text-xs",
  md: "h-9 w-9 text-sm",
  lg: "h-11 w-11 text-base",
  xl: "h-14 w-14 text-lg",
};

// Gasho: an emoji a size up from the initials.
const emojiSizes = { sm: "text-sm", md: "text-base", lg: "text-lg", xl: "text-2xl" };

const overlapClasses = {
  sm: "-ml-2",
  md: "-ml-3",
  lg: "-ml-4",
};

function getInitials(name?: string) {
  if (!name) return "?";

  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => (Array.from(part)[0] ?? "").toUpperCase())
    .join("");
}

/** Gasho: the margin a tooltip keeps from the window's edges. */
const TIP_MARGIN = 8;

/**
 * Gasho: the tooltip, above the avatar's box, on the page's body: centered on it, but within the window (the first
 * avatar sits at the sidebar's left edge).
 */
function Tooltip({ text, at }: { text: string; at: DOMRect }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  React.useLayoutEffect(() => {
    if (box.current) setWidth(box.current.offsetWidth);
  }, [text]);
  const center = at.left + at.width / 2;
  const left = Math.max(TIP_MARGIN, Math.min(center - width / 2, window.innerWidth - TIP_MARGIN - width));
  // The arrow stays over the avatar.
  const arrow = Math.max(8, Math.min(width - 8, center - left));
  return createPortal(
    <div ref={box} className="pointer-events-none fixed z-[110] -translate-y-full" style={{ left, top: at.top - 8, visibility: width ? undefined : "hidden" }}>
      <motion.div
        role="tooltip"
        initial={{ opacity: 0, y: 6, scale: 0.85 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 4, scale: 0.9 }}
        transition={{ type: "spring", stiffness: 450, damping: 25 }}
        className="relative whitespace-nowrap rounded-md border border-white/10 bg-[#121214] px-2 py-0.5 text-xs font-medium text-white shadow-xl"
      >
        {text}
        <div className="absolute -bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 border-r border-b border-white/10 bg-[#121214]" style={{ left: arrow }} />
      </motion.div>
    </div>,
    document.body,
  );
}

export function AvatarStack({
  avatars,
  max = 5,
  size = "lg",
  overlap = "md",
  showCount = true,
  showTooltip = true,
  moreLabel = (n) => `ほか ${n} 件`,
  wrapMore,
  className,
  ...props
}: AvatarStackProps) {
  const [hovered, setHovered] = useState<{ index: number; at: DOMRect } | null>(null);
  const reduce = useReducedMotion();

  const visibleAvatars = avatars.slice(0, max);
  const remainingCount = Math.max(avatars.length - max, 0);
  const shownTip = hovered && visibleAvatars[hovered.index];
  const tipText = shownTip ? (shownTip.tip ?? shownTip.name ?? shownTip.alt) : undefined;

  const more = (
    <button
      type="button"
      className={cn(
        "relative z-10 flex shrink-0 cursor-pointer items-center justify-center",
        "rounded-full border-2 border-background",
        "bg-muted font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:ring-2 data-[state=open]:ring-primary/40",
        overlapClasses[overlap],
        sizeClasses[size],
      )}
      aria-label={moreLabel(remainingCount)}
    >
      +{remainingCount}
    </button>
  );

  return (
    <div className={cn("flex items-center justify-center", className)} role="group" {...props}>
      {visibleAvatars.map((avatar, index) => {
        const isHovered = hovered?.index === index;
        const displayName = avatar.name ?? avatar.alt;
        const show = (e: React.SyntheticEvent<HTMLElement>) => setHovered({ index, at: e.currentTarget.getBoundingClientRect() });

        return (
          <div
            key={avatar.id}
            className={cn("relative shrink-0 select-none", index > 0 && overlapClasses[overlap])}
            style={{
              zIndex: isHovered ? 50 : visibleAvatars.length - index,
            }}
            // Gasho: under a mouse only. A tap brings the mouse's events too, and on an iPhone what a mouseover shows
            // takes the tap as a hover: the avatar would not be pressed until a second tap.
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") show(e);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") setHovered(null);
            }}
          >
            {/* Avatar Circle */}
            <motion.button
              type="button"
              onClick={avatar.onClick}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible")) show(e);
              }}
              onBlur={() => setHovered(null)}
              aria-label={avatar.label ?? displayName}
              aria-description={avatar.tip}
              animate={{
                scale: isHovered && !reduce ? 1.25 : 1,
                y: isHovered && !reduce ? -6 : 0,
              }}
              transition={{
                type: "spring",
                stiffness: 400,
                damping: 25,
              }}
              className={cn(
                "relative block overflow-hidden rounded-full cursor-pointer outline-none",
                "border-2 border-background bg-muted",
                isHovered && "ring-2 ring-primary/40 shadow-xl shadow-black/40",
                sizeClasses[size],
              )}
            >
              {avatar.src ? (
                <img src={avatar.src} alt={avatar.alt ?? ""} className={cn("block h-full w-full object-cover", avatar.dim && "opacity-45")} loading="lazy" />
              ) : (
                <span
                  aria-hidden
                  className={cn(
                    "flex h-full w-full items-center justify-center bg-muted",
                    "font-medium text-muted-foreground",
                    avatar.emoji && cn("font-emoji leading-none", emojiSizes[size]),
                    avatar.dim && "opacity-45",
                  )}
                >
                  {avatar.fallback ?? getInitials(avatar.alt)}
                </span>
              )}
            </motion.button>
            {avatar.dot && (
              <span
                role="img"
                aria-label={avatar.dot}
                className="pointer-events-none absolute -top-px -right-px z-[2] size-2.5 rounded-full border-2 border-background bg-sky-400"
              />
            )}
          </div>
        );
      })}

      {showCount && remainingCount > 0 && (wrapMore ? wrapMore(more) : more)}

      <AnimatePresence>{showTooltip && hovered && tipText && <Tooltip key={hovered.index} text={tipText} at={hovered.at} />}</AnimatePresence>
    </div>
  );
}

export default AvatarStack;
