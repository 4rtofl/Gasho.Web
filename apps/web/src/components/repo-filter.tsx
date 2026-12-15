// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The repositories the sidebar's worktrees are narrowed to, checked in a menu at the right of their title. The menu
// also picks a grouping of the worktrees: none, Gasho's own, or one a plugin offers (docs/plugins.md, P18). It also opens the
// dialog that registers repositories with a working server (repos-dialog). Under "表示", it turns on or off the nesting
// of the worktrees under those they were started from (lib/worktree-nesting). While a plugin's categories list the
// sessions instead (P17), they need no narrowing: a button opens that dialog alone. Beside the menu, a button opens the
// dialog that clones a repository (clone-palette).
//
// The menu is a column as tall as the window allows: the repositories' rows, under "すべて", scroll in a box of about
// eight rows, which shrinks further on a low window; the sections below them (Section) always show whole. On a computer
// it opens at the right of the button, where it has the window's whole height (4rtofl/Gasho.Legacy#299: with the
// groupings, below the button it no longer fits a low window); in the phone's drawer, below it. There, when the menu
// (its repositories' box of up to eight rows) does not fit below the button, it moves up over the button, as far as it
// needs and the window's top edge lets it (4rtofl/Gasho.Web#135: with "Beta 機能" above the list, the button is too low
// on an iPhone even for the box of one row, and above it there is less room still); only then does the box shrink.
// Over the button, the menu lets the tap that opened it go: Radix opens it on the pointer's press, and selects the row
// the pointer is released on.
import { BookOpen, FolderGit2, ListFilter } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useCallback, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { DrawCheckbox } from "@/components/ui/draw-checkbox";
import { SECTION_BUTTON } from "@/components/ui/sidebar";
import type { RepoChoice } from "@/lib/sessions";
import { cn } from "@/lib/utils";
import type { GroupingOption } from "@/lib/worktree-groupings";

// Checking a repository leaves the menu open, to check another.
const keepOpen = (e: Event) => e.preventDefault();

/** The room kept between the menu and the button, and between the menu and the window's edges. */
const GAP = 4;
const EDGE = 8;
/** The tallest the repositories' box gets (about eight rows: its max-h-64). */
const BOX_MAX = 256;

/**
 * The distance from the button to the menu below it (Radix's sideOffset): GAP when the menu, `height` high, fits below
 * the button, else less, down to over the button, so that the menu ends at the window's bottom edge, and its top
 * stays in the window.
 */
export function offsetBelow(trigger: { bottom: number }, height: number, windowHeight: number): number {
  const room = windowHeight - EDGE - trigger.bottom;
  if (height + GAP <= room) return GAP;
  return Math.max(room - height, EDGE - trigger.bottom);
}

/**
 * The height of the menu `menu` with its repositories' box not shrunk, whatever the box is now: its parts (flex items,
 * whose margins stay theirs), the box at its rows up to BOX_MAX, and its own padding and borders. Not from its
 * scrollHeight, which WebKit gives without the bottom padding while the menu is cut short: the menu would move once it
 * fits.
 */
function wholeHeight(menu: HTMLElement): number {
  const style = getComputedStyle(menu);
  const own = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"] as const;
  let height = own.reduce((sum, p) => sum + parseFloat(style[p]), 0);
  for (const part of menu.children) {
    if (!(part instanceof HTMLElement)) continue;
    height += part.matches("[data-repo-box]") ? Math.min(part.scrollHeight, BOX_MAX) : part.offsetHeight;
  }
  return height;
}

/** The value of "分けない" among the groupings (theirs are `<plugin>/<grouping>`). */
const UNGROUPED = "\u001f";

/** The label of a part of the menu. */
const LABEL = "px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground";

/** A part of the menu under the repositories, after a line: it never scrolls away. */
function Section({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="shrink-0">
      <DropdownMenu.Separator className="my-1 h-px bg-border" />
      {label && <DropdownMenu.Label className={LABEL}>{label}</DropdownMenu.Label>}
      {children}
    </div>
  );
}

/**
 * Brings a row moved to with the keyboard (↑↓, Home, End, typing its name) into its box, at the nearest edge. The
 * pointer resting on a row half hidden at the edge does not scroll the box: Radix focuses that row without scrolling.
 */
function revealFocused(e: FocusEvent<HTMLElement>) {
  if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) e.target.scrollIntoView({ block: "nearest" });
}

/** The mark of a grouping in the menu: round, and filled for the one in use, as DrawCheckbox is when checked. */
function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
        checked ? "border-primary bg-primary" : "border-border bg-surface-raised",
      )}
    >
      {checked && <span className="size-1.5 rounded-full bg-primary-foreground" />}
    </span>
  );
}

export function RepoFilter({
  choices,
  picked,
  onPick,
  onRegister,
  machineNames,
  groupings = [],
  grouping,
  onGroup,
  nested,
  onNest,
  beside = false,
}: {
  choices: RepoChoice[];
  /** The repositories the worktrees are narrowed to, of choices; none: all of them. */
  picked: RepoChoice[];
  /** The keys of the repositories now checked, in the order of choices: one picked before that is not among them is left out. */
  onPick: (keys: string[]) => void;
  onRegister: () => void;
  /** Name each repository's working server too (there are several). */
  machineNames: boolean;
  /** The groupings of the worktrees offered (Gasho's own, then the plugins'); none: the menu does not offer "分け方". */
  groupings?: GroupingOption[];
  /** The key of the grouping in use; undefined: "分けない". */
  grouping?: string;
  onGroup?: (key: string | undefined) => void;
  /** Whether the worktrees are nested under those they were started from ("worktree を入れ子にする"). */
  nested: boolean;
  onNest: (on: boolean) => void;
  /** Open the menu at the right of the button (on a computer), not below it. */
  beside?: boolean;
}) {
  // The dialog opens once the menu has closed and given the focus back to the button: the dialog then gives it back
  // there too once it closes.
  const registering = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The press on the button that opens the menu, until its release.
  const opening = useRef(false);
  /** Keeps the release of the press that opened the menu, on the button under it, from selecting a row there. */
  const letTapGo = (e: PointerEvent) => {
    if (!opening.current) return;
    opening.current = false;
    const b = trigger.current?.getBoundingClientRect();
    if (b && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) e.preventDefault();
  };
  const [offset, setOffset] = useState(GAP);
  // Below the button, the offset that lets the menu fit, measured again as the menu or the window changes size.
  const measure = useCallback(
    (menu: HTMLElement | null) => {
      if (!menu || beside) return;
      const place = () => {
        const t = trigger.current;
        if (t) setOffset(offsetBelow(t.getBoundingClientRect(), wholeHeight(menu), window.innerHeight));
      };
      place();
      const observer = new ResizeObserver(place);
      observer.observe(menu);
      window.addEventListener("resize", place);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", place);
      };
    },
    [beside],
  );
  const narrowing = picked.length > 0 ? picked.map((r) => r.name).join("、") : undefined;
  const grouped = groupings.find((g) => g.key === grouping)?.label;
  const states = [narrowing && `絞り込み：${narrowing}`, grouped && `分け方：${grouped}`].filter(Boolean).join("、");
  const label =
    groupings.length === 0 ? (narrowing ? `リポジトリで絞り込む（${narrowing}）` : "リポジトリで絞り込む") : states ? `絞り込みと分け方（${states}）` : "絞り込みと分け方";
  const isPicked = (key: string) => picked.some((r) => r.key === key);
  const toggle = (key: string, on: boolean) => onPick(choices.flatMap((c) => ((c.key === key ? on : isPicked(c.key)) ? [c.key] : [])));
  return (
    <DropdownMenu.Root
      onOpenChange={(open) => {
        if (open) registering.current = false;
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          ref={trigger}
          type="button"
          onPointerDown={() => {
            opening.current = true;
            window.addEventListener("pointerup", () => (opening.current = false), { once: true });
          }}
          aria-label={label}
          title={label}
          className={cn(SECTION_BUTTON, (picked.length > 0 || grouped) && "text-neutral-900 dark:text-white")}
        >
          <ListFilter />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={measure}
          side={beside ? "right" : "bottom"}
          align={beside ? "start" : "end"}
          sideOffset={beside ? GAP : offset}
          collisionPadding={EDGE}
          onPointerUpCapture={letTapGo}
          className={cn(MENU, "flex max-h-(--radix-dropdown-menu-content-available-height) flex-col overflow-y-auto")}
          onCloseAutoFocus={() => {
            if (!registering.current) return;
            registering.current = false;
            onRegister();
          }}
        >
          <DropdownMenu.Label className={cn(LABEL, "shrink-0")}>リポジトリで絞り込む</DropdownMenu.Label>
          <DropdownMenu.CheckboxItem
            checked={picked.length === 0}
            onCheckedChange={() => onPick([])}
            onSelect={keepOpen}
            className={cn(MENU_ITEM, "shrink-0")}
          >
            <DrawCheckbox checked={picked.length === 0} />
            <span className="min-w-0 flex-1 truncate">すべて</span>
          </DropdownMenu.CheckboxItem>
          {choices.length > 0 && (
            // About eight rows (32px each); at least one on a window too low for the rest, when the menu scrolls whole.
            <DropdownMenu.Group
              aria-label="リポジトリ"
              data-repo-box
              onFocus={revealFocused}
              className="max-h-64 min-h-8 shrink overflow-y-auto overscroll-contain"
            >
              {choices.map((c) => (
                <DropdownMenu.CheckboxItem
                  key={c.key}
                  checked={isPicked(c.key)}
                  onCheckedChange={(on) => toggle(c.key, on)}
                  onSelect={keepOpen}
                  className={MENU_ITEM}
                >
                  <DrawCheckbox checked={isPicked(c.key)} />
                  <span className="min-w-0 flex-1 truncate">
                    {c.name}
                    {machineNames && <span className="text-xs text-muted-foreground"> · {c.machine.name}</span>}
                  </span>
                </DropdownMenu.CheckboxItem>
              ))}
            </DropdownMenu.Group>
          )}
          {groupings.length > 0 && (
            <Section label="分け方">
              <DropdownMenu.RadioGroup value={grouped ? grouping : UNGROUPED} onValueChange={(v) => onGroup?.(v === UNGROUPED ? undefined : v)}>
                <DropdownMenu.RadioItem value={UNGROUPED} className={MENU_ITEM}>
                  <RadioMark checked={!grouped} />
                  <span className="min-w-0 flex-1 truncate">分けない</span>
                </DropdownMenu.RadioItem>
                {groupings.map((g) => (
                  <DropdownMenu.RadioItem key={g.key} value={g.key} className={MENU_ITEM}>
                    <RadioMark checked={g.key === grouping} />
                    <span className="min-w-0 flex-1 truncate">
                      {g.label}
                      {g.ambiguous && <span className="text-xs text-muted-foreground"> · {g.pluginName}</span>}
                    </span>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </Section>
          )}
          <Section label="表示">
            <DropdownMenu.CheckboxItem checked={nested} onCheckedChange={onNest} onSelect={keepOpen} className={MENU_ITEM}>
              <DrawCheckbox checked={nested} />
              <span className="min-w-0 flex-1 truncate">worktree を入れ子にする</span>
            </DropdownMenu.CheckboxItem>
          </Section>
          <Section>
            <DropdownMenu.Item
              onSelect={() => {
                registering.current = true;
              }}
              className={cn(MENU_ITEM, "[&>svg]:text-muted-foreground")}
            >
              <FolderGit2 />
              リポジトリを登録・解除…
            </DropdownMenu.Item>
          </Section>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The button that opens the dialog registering repositories, in place of the menu while a plugin's categories show. */
export function RegisterRepos({ onRegister }: { onRegister: () => void }) {
  return (
    <button type="button" onClick={onRegister} aria-label="リポジトリを登録・解除…" title="リポジトリを登録・解除…" className={SECTION_BUTTON}>
      <FolderGit2 />
    </button>
  );
}

/** The button that opens the dialog cloning a repository onto a working server. */
export function CloneRepoButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="リポジトリを clone" title="リポジトリを clone" className={SECTION_BUTTON}>
      <BookOpen />
    </button>
  );
}
