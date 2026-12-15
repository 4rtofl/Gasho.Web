// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's AI Agent Activity (easyui.site/components/ai-agent-activity): a timeline of what an agent did, each step
// with an icon of its state on a line that joins the steps, opened to show what went in and what came out. Taken for
// Gasho: there is no header (the fold the timeline is in names it), a step opens as a <details> as the other folds of
// the conversation do, and its parts scroll in boxes of their own. The states are those of a tool call: easyui's
// cancelled is a call that will not get its result. Their names are in Japanese, red is Gasho's red-400, and the
// running icon stops turning under prefers-reduced-motion.
import { Check, ChevronDown, CircleAlert, Pause, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ActivityStatus = "running" | "success" | "error" | "stopped";

const STATUS_LABEL: Record<ActivityStatus, string> = {
  running: "実行中",
  success: "成功",
  error: "エラー",
  stopped: "結果なし",
};

/** A step's state as an icon, named for screen readers and on hover. Opaque, it hides the line behind it. */
function StatusIcon({ status }: { status: ActivityStatus }) {
  return (
    <span role="img" aria-label={STATUS_LABEL[status]} title={STATUS_LABEL[status]} className="relative z-10 shrink-0 rounded-full bg-surface">
      <span
        className={cn(
          "grid size-4.5 place-items-center rounded-full",
          status === "running"
            ? "border border-border ring-2 ring-emerald-500/20"
            : status === "success"
              ? "bg-emerald-500/15"
              : status === "error"
                ? "bg-red-500/20"
                : "border border-border/80",
        )}
      >
        {status === "running" ? (
          <RotateCw aria-hidden className="size-3 animate-spin stroke-2 text-foreground motion-reduce:animate-none" />
        ) : status === "success" ? (
          <Check aria-hidden className="size-3 stroke-[2.5] text-emerald-400" />
        ) : status === "error" ? (
          <CircleAlert aria-hidden className="size-3.5 stroke-2 text-red-400" />
        ) : (
          <Pause aria-hidden className="size-3 stroke-2 text-muted-foreground" />
        )}
      </span>
    </span>
  );
}

/** The line that joins the icons, through the middle of theirs (left-2.5 of the row, then half of size-4.5). */
const LINE = "absolute left-[18.5px] w-px bg-border";

/** The steps, oldest first. */
export function AgentActivity({ children, className }: { children: ReactNode; className?: string }) {
  return <ol className={cn("py-1", className)}>{children}</ol>;
}

/**
 * A step: its icon and `title` on one line, which opens what `children` show. The line runs from the middle of the
 * first step's icon to the middle of the last one's, beside what an open step shows; the text can be made larger in
 * the conversation, so it is drawn in parts that follow the row's height rather than at fixed places.
 */
export function AgentActivityItem({ status, title, children }: { status: ActivityStatus; title: ReactNode; children: ReactNode }) {
  return (
    <li className="group/step">
      <details className="group/open">
        <summary className="relative flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <span aria-hidden className={cn(LINE, "top-0 bottom-1/2 group-first/step:hidden")} />
          <span aria-hidden className={cn(LINE, "top-1/2 bottom-0 group-last/step:hidden")} />
          <StatusIcon status={status} />
          <span className={cn("flex min-w-0 flex-1 items-center gap-2", status === "running" && "text-foreground")}>{title}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-open/open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="relative space-y-2 pr-2.5 pb-2 pl-9">
          <span aria-hidden className={cn(LINE, "top-0 bottom-0 group-last/step:hidden")} />
          {children}
        </div>
      </details>
    </li>
  );
}

/** A part of what a step shows (what went in, what came out), labelled, in a box that scrolls on its own. */
export function AgentActivityDetail({ label, tone, children }: { label: string; tone?: "error"; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className={cn("text-[length:calc(10.5px*var(--chat-scale,1))] font-medium text-muted-foreground", tone === "error" && "text-red-400")}>{label}</div>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border/40 bg-surface-raised/50 p-2.5 font-mono text-[length:calc(11px*var(--chat-scale,1))] leading-relaxed text-foreground/80">
        {children}
      </pre>
    </div>
  );
}
