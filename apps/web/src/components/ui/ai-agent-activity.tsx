// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (AI Agent Activity, easyui.site/components/ai-agent-activity). Gasho shows in it what Claude does in a
// turn, in the turn's card of its reply (4rtofl/Gasho.Epic#471): the tool calls, the
// skills it runs and what it says on the way, oldest first. Gasho changed: the user-visible strings are in Japanese, the
// colors are the theme's (they follow the light and dark themes; red is Gasho's red-400) and the font is the page's;
// the header opens and closes the whole timeline (open / onOpenChange: open while Claude works, closed once it is done)
// and says how many steps failed; a step's title can be any node, and it shows labelled parts (`details`: what went in,
// what came out) that scroll in boxes of their own and are drawn only while the step is open; a long timeline shows its
// latest steps (`limit`) with a button for the ones before; the boxes are smaller, to sit in a card; and the running icon
// stops turning under prefers-reduced-motion. No accent color. With `bare`
// (4rtofl/Gasho.Epic#548) it has no frame, to sit in the conversation itself; with `peek` it does not open, and shows its
// latest `peek` steps, the ones before above them on a press (4rtofl/Gasho.Epic#655).

import React, { createContext, useContext, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, ChevronUp, CircleAlert, Pause, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

// =============================================================================
// DESIGN SYSTEM CONSTANTS & SPRING TOKENS
// =============================================================================

const SPRING_PHYSICS = {
  type: "spring" as const,
  stiffness: 300,
  damping: 32,
  mass: 0.6,
};

// =============================================================================
// TYPES & INTERFACES
// =============================================================================

export type ActivityType =
  | "thinking"
  | "searching"
  | "reading"
  | "writing"
  | "tool_execution"
  | "skill"
  | "api_request"
  | "database_query"
  | "code_execution"
  | "completed"
  | "failed"
  | "cancelled";

export type ActivityStatus = "pending" | "running" | "success" | "error" | "cancelled";

/** Gasho: a labelled part of what a step shows (its input, its result). */
export interface AgentActivityDetail {
  label: string;
  text: string;
  tone?: "error";
}

export interface AgentActivityItemData {
  id: string;
  type: ActivityType;
  title: React.ReactNode;
  description?: string;
  status: ActivityStatus;
  duration?: string;
  timestamp?: string;
  metadata?: Record<string, string | number>;
  /** Gasho: called only while the step is open, so that a long timeline makes its parts only for what is read. */
  details?: () => AgentActivityDetail[];
}

export interface AgentActivityContextValue {
  activities: AgentActivityItemData[];
  isRunning?: boolean;
  expandedIds: Set<string>;
  toggleExpand: (id: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Gasho: what the header says in place of 「実行中」 or the count while nothing runs (「待機中」). */
  statusLabel?: string;
}

const AgentActivityContext = createContext<AgentActivityContextValue | null>(null);

export function useAgentActivity() {
  const ctx = useContext(AgentActivityContext);
  if (!ctx) {
    throw new Error("AgentActivity compound subcomponents must be used within <AIAgentActivity>");
  }
  return ctx;
}

const STATUS_LABELS: Record<ActivityStatus, string> = {
  pending: "待機中",
  running: "実行中",
  success: "成功",
  error: "エラー",
  cancelled: "結果なし",
};

// =============================================================================
// HELPER: TYPE & STATUS ICONS (MINIMALIST & REFINED)
// =============================================================================

export function getActivityIcon(_type: ActivityType, status: ActivityStatus): React.ReactNode {
  if (status === "running") {
    return <RotateCw aria-hidden className="size-3 animate-spin stroke-2 text-foreground motion-reduce:animate-none" />;
  }
  if (status === "error") {
    return <CircleAlert aria-hidden className="size-3.5 stroke-2 text-red-400" />;
  }
  if (status === "cancelled") {
    return <Pause aria-hidden className="size-3 stroke-2 text-muted-foreground" />;
  }
  if (status === "success") {
    return <Check aria-hidden className="size-3 stroke-[2.5] text-emerald-400" />;
  }

  // Pending / default: clean minimal point
  return <span aria-hidden className="size-1.5 rounded-full bg-border" />;
}

// =============================================================================
// SUB-COMPONENTS (MINIMALIST, SPATIOUS)
// =============================================================================

export interface AgentActivityHeaderProps {
  title?: string;
  agentName?: string;
  showControls?: boolean;
  /** Gasho: whether its title opens and closes the timeline; without it, the header only says how it goes. */
  toggles?: boolean;
  className?: string;
}

/** Gasho: its title opens and closes the timeline; while it is closed, it says what is running or how it went. */
export const AgentActivityHeader: React.FC<AgentActivityHeaderProps> = ({ title = "作業の流れ", agentName, showControls = true, toggles = true, className }) => {
  const { activities, isRunning, expandAll, collapseAll, open, setOpen, statusLabel } = useAgentActivity();
  const reduce = useReducedMotion();
  const completedCount = activities.filter((a) => a.status === "success").length;
  const errorCount = activities.filter((a) => a.status === "error").length;

  const label = (
    <>
      <span className="truncate text-[length:calc(13px*var(--chat-scale,1))] font-medium tracking-tight text-foreground">{title}</span>
      {agentName && <span className="truncate text-xs font-normal text-muted-foreground">— {agentName}</span>}
      <span aria-hidden className="hidden size-1 shrink-0 rounded-full bg-border sm:inline-block" />
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
        {isRunning ? (
          <span className="flex items-center gap-1.5 text-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />
            実行中
          </span>
        ) : statusLabel ? (
          <span className="flex items-center gap-1.5 text-foreground">
            <span className="size-1.5 rounded-full bg-sky-400" />
            {statusLabel}
          </span>
        ) : (
          <span>
            {activities.length} 件中 {completedCount} 件完了
          </span>
        )}
        {errorCount > 0 && <span className="text-red-400">エラー {errorCount} 件</span>}
      </span>
    </>
  );

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 select-none", open && "border-b border-border/60", className)}>
      {toggles ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left text-muted-foreground hover:text-foreground"
        >
          <motion.span
            aria-hidden
            animate={{ rotate: open ? 0 : -90 }}
            transition={reduce ? { duration: 0 } : SPRING_PHYSICS}
            className="shrink-0 text-muted-foreground/70"
          >
            <ChevronDown className="size-3.5" />
          </motion.span>
          {label}
        </button>
      ) : (
        <div className="flex min-h-8 min-w-0 flex-1 items-center gap-2">{label}</div>
      )}

      {showControls && open && (
        <div className="ml-auto flex shrink-0 items-center gap-2.5 text-xs font-normal text-muted-foreground">
          <button type="button" onClick={expandAll} className="cursor-pointer py-1 transition-colors hover:text-foreground">
            すべて開く
          </button>
          <span className="text-border/80">/</span>
          <button type="button" onClick={collapseAll} className="cursor-pointer py-1 transition-colors hover:text-foreground">
            すべて閉じる
          </button>
        </div>
      )}
    </div>
  );
};

export interface AgentActivityItemProps {
  activity: AgentActivityItemData;
  isLast?: boolean;
  className?: string;
}

export const AgentActivityItem: React.FC<AgentActivityItemProps> = ({ activity, isLast = false, className }) => {
  const { expandedIds, toggleExpand } = useAgentActivity();
  const isExpanded = expandedIds.has(activity.id);
  const hasDetails = Boolean(activity.details || (activity.metadata && Object.keys(activity.metadata).length > 0));
  const shouldReduceMotion = useReducedMotion();
  const detailsId = `activity-details-${activity.id}`;

  return (
    <div data-activity-status={activity.status} className={cn("group relative flex items-start gap-2.5", className)}>
      {/* Subtle timeline connector line */}
      {!isLast && <div aria-hidden className="absolute top-6 bottom-[-8px] left-[9.5px] w-px bg-border/60" />}

      {/* Minimal state indicator */}
      <div
        role="img"
        aria-label={STATUS_LABELS[activity.status]}
        title={STATUS_LABELS[activity.status]}
        className="relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center"
      >
        <div
          className={cn(
            "flex size-4.5 items-center justify-center rounded-full transition-all",
            activity.status === "running"
              ? "border border-border bg-surface ring-2 ring-emerald-500/20"
              : activity.status === "success"
                ? "bg-emerald-500/15"
                : activity.status === "error"
                  ? "bg-red-500/20"
                  : "border border-border/80 bg-surface",
          )}
        >
          {getActivityIcon(activity.type, activity.status)}
        </div>
      </div>

      {/* Item Body */}
      <div className="min-w-0 flex-1 pb-3">
        <div
          onClick={() => hasDetails && toggleExpand(activity.id)}
          role={hasDetails ? "button" : undefined}
          tabIndex={hasDetails ? 0 : undefined}
          aria-expanded={hasDetails ? isExpanded : undefined}
          aria-controls={hasDetails ? detailsId : undefined}
          onKeyDown={(event) => {
            if (hasDetails && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              toggleExpand(activity.id);
            }
          }}
          className={cn("transition-colors select-none", hasDetails && "group/row cursor-pointer")}
        >
          {/* Title and metadata row */}
          <div className="flex items-center justify-between gap-2.5">
            <div
              className={cn(
                "flex min-w-0 flex-1 items-center gap-2 text-[length:calc(13px*var(--chat-scale,1))] tracking-tight transition-colors",
                activity.status === "running" ? "font-medium text-foreground" : "font-normal text-foreground/85 group-hover/row:text-foreground",
              )}
            >
              {activity.title}
            </div>

            <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
              {activity.duration && <span>{activity.duration}</span>}
              {hasDetails && (
                <motion.div
                  animate={{ rotate: isExpanded ? 180 : 0 }}
                  transition={shouldReduceMotion ? { duration: 0 } : SPRING_PHYSICS}
                  className="text-muted-foreground/60 transition-colors group-hover/row:text-foreground"
                >
                  <ChevronDown aria-hidden className="size-3.5" />
                </motion.div>
              )}
            </div>
          </div>

          {/* Optional concise description */}
          {activity.description && <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{activity.description}</p>}
        </div>

        {/* Expandable Details Drawer */}
        <AnimatePresence initial={false}>
          {hasDetails && isExpanded && (
            <motion.div
              id={detailsId}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={shouldReduceMotion ? { duration: 0 } : SPRING_PHYSICS}
              className="mt-2 space-y-2.5 overflow-hidden border-l border-border/60 pt-1 pl-3 text-xs"
            >
              {activity.details?.().map((d) => (
                <div key={d.label} className="space-y-1">
                  <div className={cn("text-[length:calc(10.5px*var(--chat-scale,1))] font-medium text-muted-foreground", d.tone === "error" && "text-red-400")}>{d.label}</div>
                  <pre className="max-h-80 overflow-auto rounded-lg border border-border/40 bg-surface-raised/50 p-2.5 font-mono text-[length:calc(11px*var(--chat-scale,1))] leading-relaxed break-all whitespace-pre-wrap text-foreground/80 select-text">
                    {d.text}
                  </pre>
                </div>
              ))}

              {/* Metadata */}
              {activity.metadata && Object.keys(activity.metadata).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 text-xs text-muted-foreground">
                  {Object.entries(activity.metadata).map(([key, val]) => (
                    <span key={key} className="inline-flex items-center gap-1.5 rounded-md border border-border/40 bg-surface-raised/50 px-2 py-0.5 text-[11px]">
                      <span className="text-muted-foreground">{key}:</span>
                      <span className="font-medium text-foreground">{String(val)}</span>
                    </span>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export interface AgentActivityTimelineProps {
  className?: string;
  /** Gasho: how many of the latest steps show at first; the ones before show on a press. All of them without it. */
  limit?: number;
  /**
   * Gasho: the timeline of an activity that does not open (AIAgentActivity's `peek`): its latest `peek` steps, under a
   * line 「ほか N 件の作業」 that puts the ones before above them and turns into 「たたむ」, which takes them away again.
   */
  peek?: number;
}

export const AgentActivityTimeline: React.FC<AgentActivityTimelineProps> = ({ className, limit, peek }) => {
  const { activities } = useAgentActivity();
  const [all, setAll] = useState(false);

  if (activities.length === 0) {
    return <div className="py-6 text-center text-xs font-normal text-muted-foreground">まだ何もしていません</div>;
  }

  if (peek !== undefined) {
    const before = Math.max(0, activities.length - peek);
    // The line stays over the steps, open or not: 「たたむ」 is where 「ほか N 件の作業」 was pressed.
    const shown = all ? activities : activities.slice(before);
    return (
      <div className={cn("space-y-1 px-3 pt-3 pb-1", className)}>
        {before > 0 && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            aria-expanded={all}
            className="mb-1 flex min-h-8 items-center gap-2.5 text-left text-xs text-muted-foreground hover:text-foreground"
          >
            <span aria-hidden className="flex w-5 shrink-0 justify-center tracking-[2px]">
              {all ? <ChevronUp className="size-3.5" /> : "⋮"}
            </span>
            {all ? "たたむ" : `ほか ${before} 件の作業`}
          </button>
        )}
        {shown.map((activity, index) => (
          <AgentActivityItem key={activity.id} activity={activity} isLast={index === shown.length - 1} />
        ))}
      </div>
    );
  }

  const hidden = !all && limit !== undefined ? Math.max(0, activities.length - limit) : 0;
  const shown = hidden > 0 ? activities.slice(hidden) : activities;
  return (
    <div className={cn("space-y-1 px-3 pt-3 pb-1", className)}>
      {hidden > 0 && (
        <button type="button" onClick={() => setAll(true)} className="mb-2 min-h-8 text-xs text-muted-foreground hover:text-foreground hover:underline">
          前の {hidden} 件を見る
        </button>
      )}
      {shown.map((activity, index) => (
        <AgentActivityItem key={activity.id} activity={activity} isLast={index === shown.length - 1} />
      ))}
    </div>
  );
};

// =============================================================================
// ROOT COMPOUND COMPONENT & STANDALONE
// =============================================================================

export interface AIAgentActivityProps {
  activities: AgentActivityItemData[];
  isRunning?: boolean;
  title?: string;
  agentName?: string;
  defaultExpandedIds?: string[];
  /** Gasho: whether the timeline shows under the header; without onOpenChange, the header changes it by itself. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Gasho: see AgentActivityTimeline. */
  limit?: number;
  /**
   * Gasho: how many of the latest steps show, in an activity that does not open (its header only says how it goes, and
   * open, defaultOpen and onOpenChange do nothing); see AgentActivityTimeline.
   */
  peek?: number;
  /** Gasho: no frame and no padding at its sides, to sit in the conversation itself. */
  bare?: boolean;
  /** Gasho: see AgentActivityContextValue. */
  statusLabel?: string;
  className?: string;
  children?: React.ReactNode;
}

export const AIAgentActivity: React.FC<AIAgentActivityProps> = ({
  activities = [],
  isRunning = false,
  title,
  agentName,
  defaultExpandedIds = [],
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  limit,
  peek,
  bare = false,
  statusLabel,
  className,
  children,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(defaultExpandedIds));
  const [openOwn, setOpenOwn] = useState(defaultOpen);
  const open = peek === undefined && (openProp ?? openOwn);
  const reduce = useReducedMotion();

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(activities.map((a) => a.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const contextValue: AgentActivityContextValue = {
    activities,
    isRunning,
    expandedIds,
    toggleExpand,
    expandAll,
    collapseAll,
    open,
    statusLabel,
    setOpen: (o) => {
      setOpenOwn(o);
      onOpenChange?.(o);
    },
  };

  return (
    <AgentActivityContext.Provider value={contextValue}>
      <section
        aria-label={title ?? "作業の流れ"}
        data-bare={bare || undefined}
        className={cn(
          "w-full overflow-hidden text-foreground transition-colors",
          !bare && "rounded-xl border border-border/70 bg-foreground/[0.02]",
          className,
        )}
      >
        {children || (
          <>
            <AgentActivityHeader title={title} agentName={agentName} toggles={peek === undefined} className={cn(bare && "border-b-0 px-0")} />
            {peek !== undefined ? (
              <AgentActivityTimeline peek={peek} className={cn("pt-1", bare && "px-0")} />
            ) : (
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={reduce ? { duration: 0 } : SPRING_PHYSICS}
                    className="overflow-hidden"
                  >
                    <AgentActivityTimeline limit={limit} className={cn(bare && "px-0 pt-1")} />
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </>
        )}
      </section>
    </AgentActivityContext.Provider>
  );
};

export default AIAgentActivity;
