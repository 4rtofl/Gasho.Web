// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The notices of plugins at the bottom of the screen (lib/notices.ts), over what is there: one under the other, the
// newest last. One goes by itself after a while, but not while it is pointed at or has the focus; one of an error stays
// until it is closed.
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { closeNotice, useNotices, type Notice, type NoticeTone } from "@/lib/notices";
import { cn } from "@/lib/utils";

/** How long one shows; longer with a button, which takes a moment to read and to reach. */
const SHOWN_MS = 6_000;
const WITH_BUTTON_MS = 12_000;

const LOOK: Record<NoticeTone, { icon: typeof Info; color: string }> = {
  info: { icon: Info, color: "text-sky-600 dark:text-sky-400" },
  success: { icon: CircleCheck, color: "text-emerald-600 dark:text-emerald-400" },
  warning: { icon: TriangleAlert, color: "text-amber-600 dark:text-amber-400" },
  error: { icon: CircleAlert, color: "text-red-600 dark:text-red-400" },
};

export function PluginNotices() {
  const notices = useNotices();
  if (notices.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-[110] flex flex-col items-center gap-2 md:right-4 md:left-auto md:items-end">
      {notices.map((n) => (
        <Shown key={n.id} notice={n} />
      ))}
    </div>
  );
}

function Shown({ notice: { id, message, tone, detail, action } }: { notice: Notice }) {
  const [held, setHeld] = useState(false);
  const stays = tone === "error" || held;
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(() => closeNotice(id), action ? WITH_BUTTON_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [id, stays, action]);
  const { icon: Icon, color } = LOOK[tone] ?? LOOK.info;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-notice={tone}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border border-border bg-surface py-2.5 pr-2 pl-3 text-sm text-foreground shadow-xl"
    >
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", color)} />
      <div className="min-w-0 flex-1">
        <p className="break-words whitespace-pre-wrap">{message}</p>
        {detail !== undefined && <p className="mt-0.5 max-h-32 overflow-y-auto text-xs break-words whitespace-pre-wrap text-muted-foreground">{detail}</p>}
      </div>
      {action && <ActionButton id={id} action={action} />}
      <button
        type="button"
        aria-label="閉じる"
        onClick={() => closeNotice(id)}
        className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

/** Its button, for as long as the view it is of shows. */
function ActionButton({ id, action }: { id: number; action: NonNullable<Notice["action"]> }) {
  const open = useSyncExternalStore(action.subscribe, action.open);
  if (!open) return null;
  return (
    <button
      type="button"
      onClick={() => {
        closeNotice(id);
        action.run();
      }}
      className="shrink-0 rounded-md border border-border px-2 py-0.5 text-xs font-medium outline-none hover:border-border-hover hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring"
    >
      {action.label}
    </button>
  );
}
