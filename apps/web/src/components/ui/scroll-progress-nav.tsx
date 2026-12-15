// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Scroll Progress Navigation (easyui.site/components/scroll-progress-nav): a floating pill that names the
// section being read, and opens the list of the sections to scroll to. Its phone layout is taken, and changed for
// Gasho: the page says which section is being read (`activeId`) and scrolls to the one picked (`onSectionClick`); the
// pill is as tall as a line of its text (text-sm, or the size given in `className`), its label cut to one line; the
// list is a Radix DropdownMenu (closed by a click outside it or Esc, moved through with the arrow keys) in the order
// given, with a line on the right of each section (`aside`), and opens at the section being read; a touch opens it on
// a tap, not when the finger lands.
// There is no progress line and no button to the top: what is loaded of a conversation grows as it is read upwards.
// Gasho's colours.
import { ChevronDown, MessageSquare } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useCallback, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface NavSectionItem {
  id: string;
  label: string;
  aside?: ReactNode;
}

export function ScrollProgressNav({
  sections,
  activeId,
  onSectionClick,
  open,
  onOpenChange,
  title,
  className,
}: {
  sections: readonly NavSectionItem[];
  activeId: string | undefined;
  onSectionClick: (id: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the sections are: the list's heading, and the pill's name before the label. */
  title: string;
  /** Of the pill: its text size, which its height follows. */
  className?: string;
}) {
  const titleId = useId();
  // The list opens at the section being read.
  const openAtActive = useCallback((box: HTMLDivElement | null) => {
    const item = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && item) box.scrollTop = item.offsetTop - (box.clientHeight - item.offsetHeight) / 2;
  }, []);
  // A touch opens the list on a tap: a scroll of the conversation that starts on the pill must only scroll it.
  const touch = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = sections.find((s) => s.id === activeId);
  if (!active) return null;
  return (
    // Not modal: a modal menu would lock the scrolling of the conversation behind it.
    <DropdownMenu.Root modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`${title}：${active.label}`}
          onPointerDown={(e) => {
            touch.current = e.pointerType !== "mouse";
            // Keeps Radix from opening the list now.
            if (touch.current) e.preventDefault();
          }}
          onClick={() => {
            if (touch.current) onOpenChange(!open);
            touch.current = false;
          }}
          // As tall as a line of its text (1lh), with the label smaller in it. The ::before makes it easier to tap than it
          // looks.
          className={cn(
            "group pointer-events-auto relative flex h-[1lh] max-w-full min-w-0 items-center gap-1.5 rounded-full border border-border bg-surface/95 pr-2 pl-2.5 text-sm text-foreground shadow-[0_10px_30px_rgba(0,0,0,0.6)] ring-1 ring-white/5 backdrop-blur-md outline-none transition-colors",
            "before:absolute before:inset-x-0 before:-inset-y-1.5 hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:border-border-hover",
            className,
          )}
        >
          <MessageSquare aria-hidden className="size-3 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate text-[length:calc(12em/14)]">{active.label}</span>
          <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={openAtActive}
          align="center"
          sideOffset={6}
          collisionPadding={12}
          aria-labelledby={titleId}
          onCloseAutoFocus={(e) => {
            // Radix focuses the pill without preventScroll: in a scrolling box it is scrolled to where the pill would
            // be if it did not stick to the top, which stops the scroll to the section picked. Nor is the focus taken
            // from what was clicked outside the list.
            e.preventDefault();
            if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
          }}
          className="relative z-[100] max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-[min(36rem,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 text-xs shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <DropdownMenu.Label id={titleId} className="px-2.5 pt-1 pb-1.5 text-muted-foreground">
            {title}
          </DropdownMenu.Label>
          {sections.map((s) => (
            <DropdownMenu.Item
              key={s.id}
              onSelect={() => onSectionClick(s.id)}
              aria-current={s.id === activeId ? "true" : undefined}
              className={cn(
                "flex cursor-default items-start gap-3 rounded-xl border border-transparent px-2.5 py-1.5 outline-none select-none data-[highlighted]:bg-surface-hover",
                s.id === activeId && "border-border bg-surface-raised",
              )}
            >
              <span className="line-clamp-2 min-w-0 flex-1 break-words">{s.label}</span>
              {s.aside && <span className="shrink-0 tabular-nums text-muted-foreground">{s.aside}</span>}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
