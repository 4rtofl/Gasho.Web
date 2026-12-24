// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The frame of a plugin's tile on the home screen.
import type { ReactNode } from "react";
import { TILE, TILE_SHADOW } from "@/components/ui/stat-card";
import { cn } from "@/lib/utils";

/**
 * The size of a home tile. The home has as many columns as its width holds at 210px each, from 2 (a phone) to 5:
 * stat (1 column), small (1; both of 2), medium (2), large (all but one; both of 2 or 3).
 */
export type TileSize = "stat" | "small" | "medium" | "large";

export function Tile({ title, icon, className, children }: { title?: string; icon?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <section className={cn(TILE, TILE_SHADOW, "flex h-full flex-col p-4", className)}>
      {title && (
        <h2 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
          <span className="text-neutral-500">{icon}</span>
          {title}
        </h2>
      )}
      <div className="@container min-h-0 flex-1">{children}</div>
    </section>
  );
}
