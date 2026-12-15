// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// EasyUI's Animated Tabs (easyui.site/components/animated-tabs): a row of tabs with a pill that slides to the one
// picked. Changed for Gasho: it picks one value, a radio group whose items are radios (← → and Home / End move to
// another and pick it, as they did), with no content under it and no glass variant, and its items wrap on a narrow
// screen. `value` may be none of them: none is picked, and the first one takes the focus.
import { motion } from "framer-motion";
import { useId } from "react";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface AnimatedTab {
  id: string;
  label: string;
}

export function AnimatedTabs({
  tabs,
  value,
  onChange,
  label,
  disabled = false,
  className,
}: {
  tabs: AnimatedTab[];
  value: string | undefined;
  onChange: (id: string) => void;
  /** What is picked, for a screen reader. */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const uid = useId();
  const focusable = tabs.some((t) => t.id === value) ? value : tabs[0]?.id;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cn("flex max-w-full flex-wrap items-center gap-1 self-start rounded-xl border border-border bg-surface p-1 select-none", className)}
    >
      {tabs.map((tab, i) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            id={`${uid}-${tab.id}`}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            tabIndex={tab.id === focusable ? 0 : -1}
            onClick={() => !active && onChange(tab.id)}
            onKeyDown={(event) => {
              let next = i;
              if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (i + 1) % tabs.length;
              else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (i - 1 + tabs.length) % tabs.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              else return;
              event.preventDefault();
              const to = tabs[next];
              if (!to) return;
              onChange(to.id);
              document.getElementById(`${uid}-${to.id}`)?.focus();
            }}
            className={cn(
              "relative flex h-8 cursor-pointer items-center rounded-lg px-3.5 text-sm font-medium transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
              active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active && <motion.span layoutId={`${uid}-pill`} className="absolute inset-0 rounded-lg bg-primary" transition={motionTransitions.springMorph} />}
            <span className="relative z-10">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
