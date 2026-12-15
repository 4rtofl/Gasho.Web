// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's Reactions (4rtofl/Gasho.Epic#823, Beta feature reactions): under its items, the heading 「Reactions」
// (which opens the conversation opened last) and EasyUI's AvatarStack of the Reactions of every working server, in the
// order they ran (the latest on the left, on top), five at most; the rest are in the dropdown of "+N", in the same
// order. Each shows its emoji or its name's initials, dim while it is paused, with a blue dot while it has posts not
// read in this browser, and its name and when it last ran in its tooltip. Pressed, it opens its conversation. The
// icon-only sidebar has one icon in their place (lucide's smile, 4rtofl/Gasho.GPUI#460), which opens the Reactions
// screen, with the same blue dot while any has posts not read.
import { Smile } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useMemo, useState, type ReactElement } from "react";
import { PANEL_COUNT, PANEL_HEAD, PANEL_ROW, PANEL_ROW_NOTE, PANEL_ROW_TITLE, PANEL_TITLE } from "@/components/panel";
import { AvatarStack, type AvatarStackItem } from "@/components/ui/avatar-stack";
import { REACTIONS } from "@/lib/beta";
import { byLastRun, glyphOf, isUnread, listReactions, monthDayTime, showsReactions, stackTip, type ListedReaction } from "@/lib/reactions";
import { seeReactions, useOpened } from "@/lib/reaction-store";
import { go } from "@/lib/route";
import { useAppSelector, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";

/** The Reactions shown at most in the stack: the rest are in the dropdown of "+N". */
export const STACK_MAX = 5;

/** Whether the screen shows the automations as Reactions: the Beta feature is on, and a gasho-daemon keeps them. */
export function useReactionsShown(): boolean {
  const on = useBetaFeature(REACTIONS);
  return useAppSelector((s) => showsReactions(on, s.machines));
}

/** Every working server's Reactions in the order they ran, and those not read in this browser. */
export function useStackedReactions(): { list: ListedReaction[]; unread: Set<string> } {
  const machines = useAppSelector((s) => s.machines);
  const list = useMemo(() => byLastRun(listReactions(machines)), [machines]);
  const opened = useOpened();
  const keys = list.map((r) => r.key).join("\n");
  // Seen for the first time: what they posted before is not new.
  useEffect(() => {
    if (keys) seeReactions(keys.split("\n"));
  }, [keys]);
  const unread = useMemo(() => new Set(list.filter((r) => isUnread(opened[r.key], r.automation)).map((r) => r.key)), [list, opened]);
  return { list, unread };
}

/** The icon-only sidebar's icon of the Reactions, with a blue dot at its top right while any has posts not read. */
export function ReactionsIcon() {
  const { unread } = useStackedReactions();
  return (
    <span className="relative grid size-5 place-items-center">
      <Smile className="size-[18px]" aria-hidden />
      {unread.size > 0 && <span role="img" aria-label="新しい投稿" className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-sky-400" />}
    </span>
  );
}

/** Opens a Reaction's conversation on the Reactions screen. */
export const openReaction = (r: Pick<ListedReaction, "machine" | "automation">) => go({ name: "automations", machine: r.machine.id, id: r.automation.id });

/** A Reaction's emoji or initials in a round tile, for the rows of a list. */
export function ReactionGlyph({ automation: a, className }: { automation: ListedReaction["automation"]; className?: string }) {
  const g = glyphOf(a);
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-[18px] shrink-0 place-items-center rounded-full font-medium text-muted-foreground",
        g.emoji ? "font-emoji text-[15px] leading-none" : "bg-muted text-[10px]",
        !a.enabled && !a.draft && "opacity-45",
        className,
      )}
    >
      {g.text}
    </span>
  );
}

/** The AvatarStack under the sidebar's heading 「Reactions」. `onOpen`: a Reaction was opened (a phone's drawer closes). */
export function ReactionsStack({ onOpen }: { onOpen?: () => void }) {
  const { list, unread } = useStackedReactions();
  const open = (r: ListedReaction) => {
    onOpen?.();
    openReaction(r);
  };
  if (list.length === 0) return <p className="px-2.5 pb-1 text-xs text-muted-foreground">Reaction はまだありません</p>;
  const avatars: AvatarStackItem[] = list.map((r) => {
    const g = glyphOf(r.automation);
    return {
      id: r.key,
      name: r.automation.name,
      label: `${r.automation.name} の会話を開く`,
      fallback: g.text,
      emoji: g.emoji,
      dim: !r.automation.enabled && !r.automation.draft,
      dot: unread.has(r.key) ? "新しい投稿" : undefined,
      tip: stackTip(r.automation),
      onClick: () => open(r),
    };
  });
  const rest = list.slice(STACK_MAX);
  return (
    <AvatarStack
      avatars={avatars}
      max={STACK_MAX}
      size="md"
      overlap="md"
      aria-label="Reactions"
      className="justify-start px-2 pt-2 pb-1.5"
      moreLabel={(n) => `ほか ${n} 個の Reaction`}
      wrapMore={(button) => (
        <MoreReactions list={rest} unread={unread} onPick={open}>
          {button}
        </MoreReactions>
      )}
    />
  );
}

/** The dropdown of "+N": the Reactions not in the stack, in the order they ran (the latest at the top). */
function MoreReactions({ list, unread, onPick, children }: { list: ListedReaction[]; unread: Set<string>; onPick: (r: ListedReaction) => void; children: ReactElement }) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-labelledby={titleId}
          className="z-[100] flex max-h-(--radix-dropdown-menu-content-available-height) w-64 max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-xl ring-1 ring-black/[0.08] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 dark:ring-white/[0.1]"
        >
          <DropdownMenu.Label className={PANEL_HEAD}>
            <span id={titleId} className={cn(PANEL_TITLE, "text-neutral-500 dark:text-neutral-400")}>
              動いた順
            </span>
            <span className={cn(PANEL_COUNT, "bg-neutral-900/[0.06] text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400")}>{list.length}</span>
          </DropdownMenu.Label>
          <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1.5 pb-1.5">
            {list.map((r) => (
              <DropdownMenu.Item
                key={r.key}
                onSelect={() => onPick(r)}
                className={cn(PANEL_ROW, "cursor-pointer outline-none select-none data-[highlighted]:bg-neutral-100 dark:data-[highlighted]:bg-white/[0.05]")}
              >
                <ReactionGlyph automation={r.automation} />
                <span className="min-w-0 flex-1">
                  <span className={cn(PANEL_ROW_TITLE, "truncate text-neutral-900 dark:text-neutral-100")}>{r.automation.name}</span>
                  <span className={cn(PANEL_ROW_NOTE, "truncate text-neutral-500 tabular-nums")}>
                    {r.automation.lastRunAt ? monthDayTime(r.automation.lastRunAt) : "まだ動いていません"}
                  </span>
                </span>
                {unread.has(r.key) && <span role="img" aria-label="新しい投稿" className="size-1.5 shrink-0 rounded-full bg-sky-400" />}
              </DropdownMenu.Item>
            ))}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
