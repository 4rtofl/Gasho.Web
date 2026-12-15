// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Skeleton (easyui.site/components/skeleton): a quiet block with a slow light sweep, in place of what is being
// read. Changed for Gasho: only the block (no text, avatar or reveal presets), in Gasho's colours (always dark), and
// still when motion is reduced.
import { motion, useReducedMotion } from "framer-motion";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Size it with className. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  const reduce = useReducedMotion();
  return (
    <div aria-hidden className={cn("relative overflow-hidden rounded-md bg-surface-raised", className)} {...props}>
      {!reduce && (
        <motion.span
          className="absolute inset-0 bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.07),transparent)]"
          initial={{ x: "-100%" }}
          animate={{ x: "100%" }}
          transition={{ duration: 1.6, ease: "easeInOut", repeat: Infinity, repeatDelay: 0.2 }}
        />
      )}
    </div>
  );
}
