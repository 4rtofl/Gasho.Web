// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// EasyUI's StretchSwitch (easyui.site/components/stretch-switch): a switch whose thumb stretches while it is pressed,
// then springs to its place. Changed for Gasho: two sizes (a list's row and a detail's heading), in Gasho's colours
// (always dark), with no label of its own: give it an aria-label. The button is the area that takes a press, which may
// be bigger than its track (className); the track keeps its size in its middle.
import { animate, motion, useMotionValue } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

const SIZES = {
  sm: { width: 28, height: 16, pad: 2, thumb: 12 },
  md: { width: 40, height: 24, pad: 3, thumb: 18 },
} as const;

export function StretchSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  size = "md",
  className,
  children,
  ...aria
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: keyof typeof SIZES;
  className?: string;
  /** What shows before the track, inside the button (「On」・「Off」). */
  children?: ReactNode;
  "aria-label": string;
  title?: string;
}) {
  const s = SIZES[size];
  const travel = s.width - s.thumb - s.pad * 2;
  const x = useMotionValue(checked ? travel : 0);
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    void animate(x, checked ? travel : 0, motionTransitions.springSnappy);
  }, [checked, travel, x]);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onPointerDown={() => !disabled && setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "flex shrink-0 cursor-pointer items-center justify-center gap-2.5 rounded-lg outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...aria}
    >
      {children}
      <span
        aria-hidden
        className={cn("flex shrink-0 items-center rounded-full transition-colors duration-200", checked ? "bg-primary" : "bg-neutral-700")}
        style={{ width: s.width, height: s.height, paddingInline: s.pad }}
      >
        <motion.span
          className={cn("block origin-center rounded-full shadow-xs", checked ? "bg-primary-foreground" : "bg-neutral-400")}
          style={{ x, width: s.thumb, height: s.thumb }}
          animate={{ scaleX: pressed ? 1.18 : 1, scaleY: pressed ? 0.86 : 1 }}
          transition={motionTransitions.springSnappy}
        />
      </span>
    </button>
  );
}
