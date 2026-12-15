// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Animated Tabs (easyui.site/components/animated-tabs), its pill look, as tabs that switch a panel:
// tabs in a rounded bar, the pill under the chosen one gliding to the next, ← → Home End moving between them. Changed for
// Gasho: only the bar (the caller shows what a tab chooses, in the panel `panel` names); a tab has a count beside its
// name, in the accent when `accent`. animated-tabs.tsx is the same component as a radio group that picks a value.
import { motion } from "framer-motion";
import { useId } from "react";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface AnimatedTabListItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  /** The count in the accent (when it is not 0). */
  accent?: boolean;
}

export function AnimatedTabList<T extends string>({
  tabs,
  value,
  onChange,
  label,
  panel,
}: {
  tabs: AnimatedTabListItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** The id of the element that shows the chosen tab's content. */
  panel: string;
}) {
  const id = useId();
  const tabId = (t: T) => `${id}-${t}`;
  return (
    <div role="tablist" aria-label={label} className="flex shrink-0 items-center gap-0.5 self-start rounded-full border border-border bg-surface p-[3px] select-none">
      {tabs.map((tab, i) => {
        const on = tab.id === value;
        return (
          <button
            key={tab.id}
            id={tabId(tab.id)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panel}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => {
              const n = tabs.length;
              const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : undefined;
              const t = next === undefined ? undefined : tabs[next];
              if (!t) return;
              e.preventDefault();
              onChange(t.id);
              document.getElementById(tabId(t.id))?.focus();
            }}
            className={cn(
              "relative flex h-[30px] items-center rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {on && <motion.span layoutId={`${id}-pill`} transition={motionTransitions.springMorph} className="absolute inset-0 rounded-full bg-surface-raised" />}
            <span className="relative flex items-center gap-1.5">
              {tab.label}
              {tab.count !== undefined && <span className={cn("text-xs tabular-nums", tab.accent && tab.count > 0 ? "text-emerald-400" : "text-muted-foreground")}>{tab.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
