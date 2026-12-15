// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (Stepper, easyui.site/components/stepper, MIT). Gasho shows on it the steps of an agent's work, as
// the agent wrote them with set_steps, while it works (4rtofl/Gasho.Epic#702). Gasho
// changed: the user-visible strings are in Japanese; the colors are the theme's (they follow the light and dark
// themes); each step has its own state (done, now, to come) in place of one current index, as the agent's list says
// it; a step's row opens and closes what is under it (`content`, its tool calls) instead of jumping back to it, and
// says more under its title (`description`); only the vertical form is kept, and StepPanels is left out; and nothing
// moves under prefers-reduced-motion (the ring, the check drawn, the line filled). ProgressRing is Gasho's: the small
// turning ring of a step at its work.

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 } as const;
const fill = { duration: 0.35, ease: [0.32, 0.72, 0, 1] } as const;
const still = { duration: 0 } as const;

/** A step's state: done, the one now, or one to come. */
export type StepState = "complete" | "current" | "upcoming";

export interface StepperStep {
  key: string;
  title: React.ReactNode;
  state: StepState;
  /** Under the title: what the step did, or how it goes. */
  description?: React.ReactNode;
  /** What the step's row opens: none, and the row is no button. */
  content?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface StepperProps {
  steps: readonly StepperStep[];
  /** What the list is named for assistive technology. */
  label?: string;
  className?: string;
}

const STATE_WORDS: Record<StepState, string> = { complete: "（完了）", current: "（実行中）", upcoming: "" };

export function Stepper({ steps, label = "工程", className }: StepperProps) {
  const uid = React.useId();
  const reduce = useReducedMotion();
  const last = steps.length - 1;

  // don't replay the check-draw for steps that are already done on first paint
  const ready = React.useRef(false);
  React.useEffect(() => {
    ready.current = true;
  }, []);

  return (
    <ol aria-label={label} className={cn("flex flex-col", className)}>
      {steps.map((step, i) => {
        const { state } = step;
        const opens = step.content !== undefined && step.onOpenChange !== undefined;
        const open = opens && step.open === true;
        const contentId = `${uid}-step-${i}`;

        const indicator = (
          <span
            data-step-indicator={state}
            className={cn(
              "relative grid size-7 shrink-0 place-items-center rounded-full border text-xs font-medium tabular-nums transition-colors duration-300 motion-reduce:transition-none",
              state === "complete" && "border-foreground bg-foreground text-background",
              state === "current" && "border-foreground bg-background text-foreground",
              state === "upcoming" && "border-border bg-background text-muted-foreground",
            )}
          >
            {state === "current" && (
              <motion.span layoutId={`${uid}-ring`} transition={reduce ? still : spring} aria-hidden className="absolute -inset-[5px] rounded-full border border-foreground/25" />
            )}
            {state === "complete" ? (
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <motion.path
                  d="M5 12.5l4.5 4.5L19 7.5"
                  initial={ready.current && !reduce ? { pathLength: 0 } : false}
                  animate={{ pathLength: 1 }}
                  transition={reduce ? still : { duration: 0.3, delay: 0.08, ease: "easeOut" }}
                />
              </svg>
            ) : (
              i + 1
            )}
          </span>
        );

        const text = (
          <span className="flex min-w-0 flex-1 flex-col pt-[3px] text-left">
            <span
              data-step-title=""
              className={cn(
                "text-[length:calc(14px*var(--chat-scale,1))] leading-normal break-words transition-colors duration-300 motion-reduce:transition-none",
                state === "upcoming" ? "text-muted-foreground" : "font-medium text-foreground",
                opens && "group-hover/step:underline group-hover/step:underline-offset-[3px]",
              )}
            >
              {step.title}
              {STATE_WORDS[state] && <span className="sr-only">{STATE_WORDS[state]}</span>}
            </span>
            {step.description}
          </span>
        );

        return (
          <li key={step.key} aria-current={state === "current" ? "step" : undefined} data-step-state={state} className="relative pb-[22px] last:pb-0">
            {opens ? (
              <button
                type="button"
                onClick={() => step.onOpenChange!(!open)}
                aria-expanded={open}
                aria-controls={contentId}
                className="group/step flex w-full items-start gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {indicator}
                {text}
                <motion.span
                  aria-hidden
                  animate={{ rotate: open ? 180 : 0 }}
                  transition={reduce ? still : { duration: 0.2 }}
                  className="mt-2 shrink-0 text-muted-foreground/80"
                >
                  <ChevronDown className="size-3.5" />
                </motion.span>
              </button>
            ) : (
              <div className="flex items-start gap-3">
                {indicator}
                {text}
              </div>
            )}

            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  id={contentId}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={reduce ? still : spring}
                  className="overflow-hidden pl-10"
                >
                  <div className="pt-2">{step.content}</div>
                </motion.div>
              )}
            </AnimatePresence>

            {i < last && (
              <span aria-hidden className="absolute top-[34px] bottom-1 left-[13.5px] w-px overflow-hidden bg-border">
                <motion.span
                  data-step-line={state === "complete" ? "filled" : "empty"}
                  initial={false}
                  animate={{ scaleY: state === "complete" ? 1 : 0 }}
                  transition={reduce ? still : fill}
                  className="absolute inset-0 origin-top bg-foreground"
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The small ring that turns while a step's tool runs; still under prefers-reduced-motion. */
export function ProgressRing({ className, label = "実行中" }: { className?: string; label?: string }) {
  return (
    <svg role="img" aria-label={label} viewBox="0 0 16 16" fill="none" className={cn("size-3.5 shrink-0 animate-spin motion-reduce:animate-none", className)}>
      <circle cx="8" cy="8" r="6" className="stroke-border" strokeWidth={2} />
      <circle cx="8" cy="8" r="6" className="stroke-emerald-400" strokeWidth={2} strokeLinecap="round" strokeDasharray="10 27.7" />
    </svg>
  );
}
