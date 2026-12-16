// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The steps of an agent's work beside its reply's card while it waits to go on
// (4rtofl/Gasho.Epic#734): the steps it wrote with set_steps (lib/work-steps.ts, as the activity puts them together while
// it works, 4rtofl/Gasho.Epic#702), with no frame and no ground of their own. Where the conversation's box is wide, at
// the right of the card, its first line level with the card's header; where it is not, a line over the card that opens
// the list. Under the step now, what the agent waits for and what it does then (`gasho-daemon session wait`).
import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { SessionAwaiting } from "@gasho/protocol";
import { clockTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { stepsProgress, type PlanStep } from "@/lib/work-steps";

/** What a step's state is called, for assistive technology. */
const STATE_WORDS: Record<PlanStep["status"], string> = { completed: "（完了）", in_progress: "（いまの工程）", pending: "" };

/** What the card's header says while the agent waits: 「作業中 · 18:44 から」, from when it said it waits. */
export const waitingLabel = (awaiting: SessionAwaiting): string => {
  const at = clockTime(new Date(awaiting.at).toISOString());
  return at ? `作業中 · ${at} から` : "作業中";
};

/** A step's mark: a check when done, a blue ring that pulses (still under reduced motion) now, a dashed circle to come. */
function StepMark({ status, className }: { status: PlanStep["status"]; className?: string }) {
  if (status === "completed") {
    return (
      <span data-step-mark="completed" aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full bg-foreground/15 text-foreground", className)}>
        <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span data-step-mark="in_progress" aria-hidden className={cn("relative grid size-5 shrink-0 place-items-center", className)}>
        <span data-step-pulse="" className="absolute inset-0 rounded-full bg-blue-500/30 motion-safe:animate-ping motion-reduce:hidden dark:bg-blue-400/30" />
        <span className="relative grid size-5 place-items-center rounded-full border-2 border-blue-600 bg-background dark:border-blue-400">
          <span className="size-2 rounded-full bg-blue-600 dark:bg-blue-400" />
        </span>
      </span>
    );
  }
  return <span data-step-mark="pending" aria-hidden className={cn("size-5 shrink-0 rounded-full border-[1.5px] border-dashed border-muted-foreground/70", className)} />;
}

/** The steps, oldest first, and under the step now what the agent waits for and what it does then. */
function StepsList({ steps, awaiting, id }: { steps: readonly PlanStep[]; awaiting: SessionAwaiting; id?: string }) {
  const last = steps.length - 1;
  return (
    <ol id={id} aria-label="作業工程" className="flex flex-col">
      {steps.map((s, i) => (
        <li key={`${i}:${s.title}`} data-waiting-step={s.status} aria-current={s.status === "in_progress" ? "step" : undefined} className="flex gap-2.5">
          <div className="flex w-5 shrink-0 flex-col items-center">
            <StepMark status={s.status} />
            {i < last && <span aria-hidden className={cn("my-[3px] min-h-3.5 w-0.5 flex-1 rounded-full", s.status === "completed" ? "bg-foreground/25" : "bg-border")} />}
          </div>
          <div className={cn("min-w-0 flex-1", i < last && "pb-3.5")}>
            <p
              className={cn(
                "text-[length:calc(13px*var(--chat-scale,1))] leading-5 break-words",
                s.status === "pending" ? "text-muted-foreground" : "text-foreground",
                s.status === "in_progress" && "font-semibold",
              )}
            >
              {s.title}
              {STATE_WORDS[s.status] && <span className="sr-only">{STATE_WORDS[s.status]}</span>}
            </p>
            {s.status === "in_progress" && (
              <dl data-waiting-for="" className="mt-1 text-[length:calc(12px*var(--chat-scale,1))] leading-relaxed">
                <dt className="text-blue-700 dark:text-blue-300">待っているもの</dt>
                <dd className="break-words text-foreground">{awaiting.for}</dd>
                <dt className="mt-0.5 text-blue-700 dark:text-blue-300">終わったら</dt>
                <dd className="break-words text-foreground">{awaiting.then}</dd>
              </dl>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 「作業工程」 and how far the steps are, 「4 / 6」. */
function Progress({ steps }: { steps: readonly PlanStep[] }) {
  const { at, of } = stepsProgress(steps);
  return (
    <span className="text-[length:calc(12px*var(--chat-scale,1))] text-muted-foreground tabular-nums">
      {at} / {of}
    </span>
  );
}

/**
 * The steps at the right of the card: no frame, the heading level with the card's header (24px down its padding, sm:p-6
 * of AIResponse). Once the card's top has gone over the top of the conversation's box, they stick to it (4rtofl/Gasho.Web#247)
 * and go with the card down to its bottom (the row of CardWithSteps), their heading 8px under the pill at the top
 * (ScrollProgressNav: 6px down, a line of 20px at the conversation's text size). At most as tall as the box leaves
 * between there and where the blur over the chat box begins, 40px over it (--transcript-height and
 * --transcript-footer-height, set by Transcript): what does not fit scrolls in the list.
 */
function StepsAside({ steps, awaiting, className }: { steps: readonly PlanStep[]; awaiting: SessionAwaiting; className?: string }) {
  return (
    <aside
      aria-label="作業工程"
      data-waiting-steps="aside"
      className={cn(
        "sticky top-[calc(20px*var(--chat-scale,1)_-_10px)] w-[300px] shrink-0 flex-col pt-6",
        "max-h-[calc(var(--transcript-height,100dvh)_-_var(--transcript-footer-height,0px)_-_20px*var(--chat-scale,1)_-_30px)]",
        className,
      )}
    >
      <div className="mb-0.5 flex shrink-0 items-baseline gap-2">
        <h3 className="text-[length:calc(13px*var(--chat-scale,1))] font-semibold text-foreground">作業工程</h3>
        <Progress steps={steps} />
      </div>
      {/* 10px more on every side (and as much less outside it), so that the ring's pulse, twice its size, is not cut. */}
      <div data-waiting-steps-scroll="" className="-mx-2.5 -mb-2.5 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain p-2.5">
        <StepsList steps={steps} awaiting={awaiting} />
      </div>
    </aside>
  );
}

/** The steps over the card where the box is narrow: a line (the step now, and a bar a step) that opens the list. */
function StepsLine({ steps, awaiting, className }: { steps: readonly PlanStep[]; awaiting: SessionAwaiting; className?: string }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const { at, of } = stepsProgress(steps);
  const now = steps[at - 1];
  return (
    <section aria-label="作業工程" data-waiting-steps="line" className={cn("flex flex-col gap-1.5", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-0.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <StepMark status={now?.status ?? "pending"} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[length:calc(12px*var(--chat-scale,1))] text-muted-foreground tabular-nums">
            作業工程 {at} / {of}
          </span>
          <span className="truncate text-[length:calc(13px*var(--chat-scale,1))] font-semibold text-foreground">{now?.title}</span>
        </span>
        <span aria-hidden className="flex shrink-0 gap-[3px]">
          {steps.map((s, i) => (
            <span
              key={i}
              data-step-bar={s.status}
              className={cn("h-1 w-3 rounded-full", s.status === "completed" ? "bg-muted-foreground" : s.status === "in_progress" ? "bg-blue-600 dark:bg-blue-400" : "bg-border")}
            />
          ))}
        </span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-0.5 pb-1.5">
          <StepsList steps={steps} awaiting={awaiting} id={listId} />
        </div>
      )}
    </section>
  );
}

/**
 * A reply's card (`children`) with the steps beside it. The conversation's box (the container `chat`) decides the form:
 * from 1000px wide, the steps at the right of the card, taking up to 324px of the room at the right of the conversation's
 * column (the card narrows by what that room lacks); narrower, the line over the card. Both are drawn, and the one that
 * does not fit is hidden (display: none, so it is not read either).
 */
export function CardWithSteps({ steps, awaiting, children }: { steps: readonly PlanStep[]; awaiting: SessionAwaiting; children: ReactNode }) {
  return (
    <div data-card-with-steps="" className="flex flex-col gap-2 @min-[1000px]/chat:-mr-[min(324px,calc((100cqw_-_768px)/2_+_8px))] @min-[1000px]/chat:flex-row @min-[1000px]/chat:items-start @min-[1000px]/chat:gap-6">
      <StepsLine steps={steps} awaiting={awaiting} className="@min-[1000px]/chat:hidden" />
      <div className="min-w-0 flex-1">{children}</div>
      <StepsAside steps={steps} awaiting={awaiting} className="hidden @min-[1000px]/chat:flex" />
    </div>
  );
}
