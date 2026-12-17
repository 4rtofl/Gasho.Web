// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (Sidebar). Changed for Gasho: user-visible strings are in Japanese, an item can have a second line
// (`description`), for a worktree's repository, a mark at its right (`mark`) and its button wrapped (`wrap`, for a
// session's context menu), a section's title can have buttons (`action`, for "＋", `secondaryAction`, and `tools`), the
// items of a section can be put in another order by dragging them (`sort`), a section can hold groups of items under
// headings of their own that fold (`groups`, a plugin's categories of sessions), which can be dragged too
// (`groupSort`), whose items can be dragged from one group into another (`itemMove`), and the width on a computer can
// be changed by dragging the right edge (`ResizeHandle`, lib/widths), and an item's tooltip can show while the sidebar
// is open too (`tip`, for the branch of a worktree that has a name), an item's icon can be on a colored tile (`tile`,
// for a category of the settings), what stays under the header can be given (`subheader`, the settings' search), and
// items can be selected together (`selected`,
// `onShiftClick`, for the worktrees pressed with Shift), and items can be nested under an item, which folds them (`nest`,
// for the worktrees started from a worktree), and the active item scrolls into view when it changes, and a section's
// title can be a button and the full sidebar can show something else in place of its items (`onTitleClick`, `body`, for
// the Reactions' AvatarStack). ⌘B is one of the
// screen's shortcuts (lib/shortcuts): ⌥⌘B and ⇧⌘B are left to the browser. Only the items of the
// last section scroll, under the rest (the other sections and that section's title), which stays, as the list of
// conversations does under the top row in EasyUI's Chat (with Data Table's shadow under it once scrolled). What the
// sidebar holds shows an error in its place when it throws while drawing, and is drawn again once another item is active.

import * as React from "react";
import { AnimatePresence, motion, useDragControls, type PanInfo } from "framer-motion";
import { ChevronRight, GripVertical, PanelLeft } from "lucide-react";
import { useWindowWidth } from "../../lib/media";
import { SIDEBAR_WIDTH_DEFAULT, SIDEBAR_WIDTH_MAX, SIDEBAR_WIDTH_MIN, clampSidebarWidth, useSidebarWidth } from "../../lib/widths";
import { groupDrop, itemsByGroup, useSortable, type Sortable, type SortableItem } from "../../lib/sortable";
import { shortcutOf } from "../../lib/shortcuts";
import { appleKeys, typingIn } from "../../lib/text-input";
import { cn } from "../../lib/utils";
import { ErrorBoundary, PartError } from "../error-boundary";
import { ResizeHandle } from "../resize-handle";

function useControllableState<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (value: T) => void
): [T, (next: T) => void] {
  const [internal, setInternal] = React.useState<T>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? (value as T) : internal;

  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  });

  const set = React.useCallback(
    (next: T) => {
      if (!controlled) setInternal(next);
      onChangeRef.current?.(next);
    },
    [controlled]
  );

  return [current, set];
}

const spring = { type: "spring", stiffness: 420, damping: 36, mass: 0.8 } as const;
const COLLAPSED = 56;

export type SidebarChild = { id: string; label: string; badge?: string | number };
export type SidebarItem = {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  children?: SidebarChild[];
  /** Gasho: a smaller line under the label. */
  description?: string;
  /** Gasho: a small mark at the right of the label (a spinner, for a session's work in the background). */
  mark?: React.ReactNode;
  /** Gasho: the classes of a colored tile the icon is drawn on (its background), for a category of the settings. */
  tile?: string;
  /** Gasho: wraps the item's button, for a session's context menu (the wrapper passes the button's props on). */
  wrap?: (button: React.ReactElement) => React.ReactNode;
  /**
   * Gasho: the tooltip while the sidebar is open, on the mouse's hover or the keyboard's focus (in the icon-only
   * sidebar, the label and the description show there as before).
   */
  tip?: string;
  /** Gasho: one of the items selected together, which shows so (with DataTable's look of a selected row). */
  selected?: boolean;
  /** Gasho: called in place of `onActiveChange` when the item is pressed with Shift (it selects the items up to it). */
  onShiftClick?: () => void;
  /**
   * Gasho: items nested under this one (the worktrees started from a worktree), drawn under it one step in, joined by a
   * line, and moved with it when it is dragged (they are not dragged on their own). A mark at its left folds them; what
   * shows while folded is up to `items`. In the icon-only sidebar they are items as the rest.
   */
  nest?: SidebarNest;
  /**
   * Gasho: pressing it opens what `wrap` puts around it (a menu, which opens itself): it is not made active, and the
   * drawer stays open.
   */
  opensMenu?: boolean;
  /**
   * Gasho: all the row shows, as one string (its icon, mark, badge, menu and the items nested under it included). A row
   * whose item has the same `rowKey` as before, and whose place and state in the sidebar are the same, is not drawn
   * again: what it does when pressed is taken from the latest item, and what its `wrap` puts around it reads what it
   * needs when it opens. Without it, the row is drawn again each time the sidebar is.
   */
  rowKey?: string;
};
/** Gasho: the items nested under an item, and whether they are folded. */
export type SidebarNest = { items: SidebarItem[]; folded: boolean; onFoldedChange: (folded: boolean) => void };
/** Gasho: a button at the right of a section's title, such as "＋" to add an item. */
export type SidebarAction = {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  /** Gasho: wraps the button (a menu of its own). */
  wrap?: (button: React.ReactElement) => React.ReactElement;
};
/**
 * Gasho: the items of a section can be put in another order: dragged with a mouse (a click still opens them), dragged
 * by the handle at their right on a touch screen, or moved with Alt+↑/↓. `onReorder` gets the new order.
 */
export type SidebarSort = { onReorder: (ids: string[]) => void };
/**
 * Gasho: items under a heading of their own in a section (a category of sessions). Pressing the heading folds or
 * unfolds them; what shows while folded is up to `items`. In the icon-only sidebar the heading is a divider, or, folded,
 * one item (`icon`) that opens the sidebar and unfolds it.
 */
export type SidebarGroup = {
  id: string;
  title: string;
  /** Dimmer text after the title. */
  description?: string;
  /** Shown on hover over the heading. */
  hint?: string;
  badge?: string | number;
  icon?: React.ReactNode;
  /** A button at the right of the heading ("＋"), only in the full sidebar. */
  action?: SidebarAction;
  folded: boolean;
  onFoldedChange: (folded: boolean) => void;
  /** Gasho: wraps the heading's button in the full sidebar, for a menu of its own (the wrapper passes the button's props on). */
  wrap?: (button: React.ReactElement) => React.ReactElement;
  items: SidebarItem[];
  sort?: SidebarSort;
  /**
   * Gasho: all the heading shows, as one string (its action and what `wrap` puts around it included), as an item's
   * `rowKey`: a heading whose group has the same `headingKey` as before is not drawn again. Without it, it is drawn
   * each time the sidebar is.
   */
  headingKey?: string;
};
/**
 * Gasho: an item dropped in another group of its section (`id`: the item; `from`, `to`: the groups), with the items of
 * the group it went into, in their order then.
 */
export type SidebarMove = { id: string; from: string; to: string; ids: string[] };
export type SidebarSection = {
  title?: string;
  items: SidebarItem[];
  action?: SidebarAction;
  /** Gasho: a button before `action`, only in the full sidebar (not in the icon-only one). */
  secondaryAction?: SidebarAction;
  /** Gasho: what goes before `secondaryAction`, such as a menu, also only in the full sidebar. */
  tools?: React.ReactNode;
  sort?: SidebarSort;
  /** Gasho: a line under the title, in the full sidebar (why the list is not what it was). */
  notice?: React.ReactNode;
  /** Gasho: groups after the items, each under a heading; with `groupSort`, they are dragged by their headings. */
  groups?: SidebarGroup[];
  groupSort?: SidebarSort;
  /**
   * Gasho: the groups' items can also be dragged from one group into another (all of them, those of a folded group
   * too), and moved past a heading with Alt+↑/↓. A drop in the same group still goes to that group's `sort`.
   */
  itemMove?: (move: SidebarMove) => void;
  /** Gasho: the title is a button that opens what the section is of (the Reactions screen), in the full sidebar. */
  onTitleClick?: () => void;
  /** Gasho: …and what it opens is open: the title shows brighter. */
  titleCurrent?: boolean;
  /**
   * Gasho: what the full sidebar shows in place of the section's items (the Reactions' AvatarStack); the icon-only one
   * shows the items.
   */
  body?: React.ReactNode;
  /**
   * Gasho: with `onFoldedChange`, a button at the right end of the title's row folds or unfolds the section: folded, the full
   * sidebar shows the title alone, without its items or `body`. The icon-only sidebar shows them as before.
   */
  folded?: boolean;
  onFoldedChange?: (folded: boolean) => void;
};

const SidebarContext = React.createContext<{
  collapsed: boolean;
  /** Gasho: shows the sidebar's tooltip beside `el` (as its items' tooltips show), or hides it (null). */
  tip?: (label: string | null, el?: HTMLElement) => void;
}>({ collapsed: false });
/** Use inside `header` / `footer` to adapt to the icon-only state. */
export const useSidebar = () => React.useContext(SidebarContext);

export interface SidebarProps {
  sections: SidebarSection[];
  activeId: string;
  onActiveChange: (id: string) => void;
  header?: React.ReactNode;
  /** Gasho: what stays under the header, in the full sidebar only (the settings' title and search). */
  subheader?: React.ReactNode;
  footer?: React.ReactNode;
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  /** Gasho: the mouse came over the list of items, or left it. */
  onPointerInside?: (inside: boolean) => void;
  className?: string;
}

export function Sidebar({
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  mobileOpen: mobileProp,
  onMobileOpenChange,
  className,
  ...content
}: SidebarProps) {
  const [collapsed, setCollapsed] = useControllableState(collapsedProp, defaultCollapsed, onCollapsedChange);
  const [mobileOpen, setMobileOpen] = useControllableState(mobileProp, false, onMobileOpenChange);
  // Gasho: the drawer is swiped closed from anywhere but what drags an item to another place.
  const drawerDrag = useDragControls();
  // Gasho: the width saved, or the one being dragged to (saved when the drag ends).
  const [savedWidth, setSavedWidth] = useSidebarWidth();
  const [dragWidth, setDragWidth] = React.useState<number | null>(null);
  const windowWidth = useWindowWidth();
  const clampWidth = (w: number) => clampSidebarWidth(w, windowWidth);
  const width = clampWidth(dragWidth ?? savedWidth ?? SIDEBAR_WIDTH_DEFAULT);

  // ⌘B / Ctrl+B
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutOf(e, appleKeys(navigator.userAgent), typingIn(e.target)) === "sidebar") {
        e.preventDefault();
        if (window.matchMedia("(min-width: 768px)").matches) setCollapsed(!collapsed);
        else setMobileOpen(!mobileOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, mobileOpen, setCollapsed, setMobileOpen]);

  // drawer: Esc to close + scroll lock
  React.useEffect(() => {
    if (!mobileOpen || window.matchMedia("(min-width: 768px)").matches) return;
    // One Esc does one thing: what takes it first marks it (preventDefault), and the drawer stays open for the next Esc.
    // That is a menu or dialog open in the drawer, which closes, or the chat box left focused behind the drawer (opened
    // with ⌘B), which stops the answer being written.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setMobileOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen, setMobileOpen]);

  return (
    <>
      {/* Gasho: under the notch of an iPhone held sideways, the sidebar's background (its content stays beside it). */}
      <div aria-hidden className="hidden w-(--safe-left) shrink-0 bg-white md:block dark:bg-neutral-950" />
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? COLLAPSED : width }}
        // While dragged, the edge stays under the pointer.
        transition={dragWidth === null ? spring : { duration: 0 }}
        className={cn(
          "relative hidden h-full shrink-0 overflow-hidden border-r border-neutral-200 bg-white pt-(--safe-top) md:block dark:border-neutral-800 dark:bg-neutral-950",
          className
        )}
      >
        <ErrorBoundary
          resetKey={content.activeId}
          fallback={(error, retry) => <PartError what="サイドバー" error={error} retry={retry} compact={collapsed} />}
        >
          <Panel {...content} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
        </ErrorBoundary>
        {!collapsed && (
          <ResizeHandle
            edge="right"
            label="サイドバーの幅"
            width={width}
            min={SIDEBAR_WIDTH_MIN}
            max={clampWidth(SIDEBAR_WIDTH_MAX)}
            clamp={clampWidth}
            onDrag={setDragWidth}
            // The default width is not saved, so that it is followed if it changes.
            onChange={(w) => setSavedWidth(w === SIDEBAR_WIDTH_DEFAULT ? null : w)}
            onReset={() => setSavedWidth(null)}
          />
        )}
      </motion.aside>

      <AnimatePresence>
        {mobileOpen && (
          <div key="drawer" className="fixed inset-0 z-50 md:hidden">
            <motion.div
              aria-hidden
              className="absolute inset-0 bg-neutral-950/40 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="サイドバー"
              className="absolute inset-y-0 left-0 w-[17rem] max-w-[85vw] overflow-hidden border-r border-neutral-200 bg-white pt-(--safe-top) pl-(--safe-left) shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={spring}
              drag="x"
              dragListener={false}
              dragControls={drawerDrag}
              onPointerDown={(e) => {
                const target = e.target as Element;
                if (target.closest("[data-sort-handle]") || (e.pointerType === "mouse" && target.closest("[data-sort-row]"))) return;
                drawerDrag.start(e);
              }}
              // What framer-motion sets on a drag="x" element that starts its own drags.
              draggable={false}
              style={{ touchAction: "pan-y", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.5, right: 0 }}
              dragMomentum={false}
              onDragEnd={(_, info: PanInfo) => {
                if (info.offset.x < -80 || info.velocity.x < -400) setMobileOpen(false);
              }}
            >
              <ErrorBoundary resetKey={content.activeId} fallback={(error, retry) => <PartError what="サイドバー" error={error} retry={retry} />}>
                <Panel {...content} collapsed={false} onNavigate={() => setMobileOpen(false)} />
              </ErrorBoundary>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Put anywhere (e.g. your top bar). Only visible below md. */
export function SidebarTrigger({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label="サイドバーを開く"
      className={cn(
        "grid size-9 place-items-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 md:hidden dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white",
        className
      )}
      {...props}
    >
      <PanelLeft className="size-[18px]" />
    </button>
  );
}

/* ───────────────────────── internals ───────────────────────── */

/** Gasho: the look of a button at the right of a section's title (SectionAction, and what `tools` gives). */
export const SECTION_BUTTON =
  "grid size-6 shrink-0 place-items-center rounded-md text-neutral-400 outline-none transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-white [&>svg]:size-4";

/** Gasho: the button at the right of a section's title. In the drawer, it closes the drawer too (`onNavigate`). */
function SectionAction({ action, onNavigate }: { action: SidebarAction; onNavigate?: () => void }) {
  const button = (
    <button
      type="button"
      onClick={() => {
        action.onClick();
        onNavigate?.();
      }}
      aria-label={action.label}
      title={action.label}
      className={SECTION_BUTTON}
    >
      {action.icon}
    </button>
  );
  return action.wrap ? action.wrap(button) : button;
}

/** Gasho: tells the panel while something of its is dragged (each list by its own id), to keep the hover highlight away. */
type OnSorting = (list: string, dragging: boolean) => void;

function useTellSorting(onSorting: OnSorting, dragging: boolean): void {
  const list = React.useId();
  React.useEffect(() => onSorting(list, dragging), [onSorting, list, dragging]);
  React.useEffect(() => () => onSorting(list, false), [onSorting, list]);
}

/**
 * Gasho: the items of a section or a group that can be put in another order (`sort`), drawn by `children` with what
 * makes one draggable. `still`: the group they are in is being dragged, so they do not slide in it.
 */
function SortableItems({
  items,
  sort,
  onSorting,
  still = false,
  children,
}: {
  items: SidebarItem[];
  sort: SidebarSort;
  onSorting: OnSorting;
  still?: boolean;
  children: (item: SidebarItem, list: RowList, still: boolean) => React.ReactNode;
}) {
  const ids = React.useMemo(() => items.map((i) => i.id), [items]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const sortable = useSortable({ ids, mode: "list", onCommit: sort.onReorder, label: (id) => byId.get(id)?.label ?? id });
  useTellSorting(onSorting, sortable.dragging);
  const list = useRowList(sortable);
  return (
    <>
      {sortable.order.map((id) => {
        const item = byId.get(id);
        return item ? children(item, list, still) : null;
      })}
      <p className="sr-only" aria-live="polite">
        {sortable.announcement}
      </p>
    </>
  );
}

/**
 * Gasho: a list whose items can be put in another order, as its rows get it: what it is now, the latest of it (for what
 * a row does when pressed, as a row is not drawn again for each change of the list), and the order it shows, one id a
 * line (while dragging, the order the drag has made so far).
 */
type RowList = { sortable: Sortable; latest: React.RefObject<Sortable>; order: string };

function useRowList(sortable: Sortable): RowList {
  const latest = React.useRef(sortable);
  latest.current = sortable;
  return { sortable, latest, order: useSameString(sortable.order.join("\n")) };
}

/** Gasho: the string drawn last when it is the same as this one, so that comparing the two again takes no time. */
function useSameString(s: string): string {
  const last = React.useRef(s);
  if (last.current !== s) last.current = s;
  return last.current;
}

/** Gasho: the groups of a section that can be put in another order (`groupSort`), each dragged by its heading. */
function SortableGroups({
  groups,
  sort,
  onSorting,
  children,
}: {
  groups: SidebarGroup[];
  sort: SidebarSort;
  onSorting: OnSorting;
  children: (group: SidebarGroup, list: RowList) => React.ReactNode;
}) {
  const ids = React.useMemo(() => groups.map((g) => g.id), [groups]);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const sortable = useSortable({ ids, mode: "list", onCommit: sort.onReorder, label: (id) => byId.get(id)?.title ?? id });
  useTellSorting(onSorting, sortable.dragging);
  const list = useRowList(sortable);
  return (
    <>
      {sortable.order.map((id) => {
        const group = byId.get(id);
        return group ? children(group, list) : null;
      })}
      <p className="sr-only" aria-live="polite">
        {sortable.announcement}
      </p>
    </>
  );
}

/** Gasho: the place of a group's heading among the items dragged as one list (MovableGroupItems). */
const HEADING = "\u001eheading\u001e";
const headingOf = (id: string) => (id.startsWith(HEADING) ? id.slice(HEADING.length) : undefined);

/** Gasho: what MovableGroupItems gives to draw the groups with: the items each shows, and its heading's element. */
type MovableItems = { list: RowList; items: (group: string) => SidebarItem[]; heading: (group: string) => (el: HTMLElement | null) => void };

/**
 * Gasho: the items of a section's groups as one list, with the groups' headings fixed in it (`itemMove`): an item
 * dragged past a heading goes into that heading's group.
 */
function MovableGroupItems({
  groups,
  move,
  onSorting,
  children,
}: {
  groups: SidebarGroup[];
  move: (move: SidebarMove) => void;
  onSorting: OnSorting;
  children: (movable: MovableItems) => React.ReactNode;
}) {
  const ids = React.useMemo(() => groups.flatMap((g) => [HEADING + g.id, ...g.items.map((i) => i.id)]), [groups]);
  const byId = new Map(groups.flatMap((g) => g.items.map((i) => [i.id, i] as const)));
  const home = new Map(groups.flatMap((g) => g.items.map((i) => [i.id, g.id] as const)));
  const titles = new Map(groups.map((g) => [g.id, g.title]));
  const fixed = (id: string) => headingOf(id) !== undefined;
  const sortable = useSortable({
    ids,
    mode: "list",
    fixed,
    onCommit: (next) => {
      const drop = groupDrop(
        groups.map((g) => ({ id: g.id, items: g.items.map((i) => i.id) })),
        itemsByGroup(next, headingOf, (id) => home.get(id)),
      );
      if (drop?.kind === "move") move(drop);
      else if (drop?.kind === "reorder") groups.find((g) => g.id === drop.group)?.sort?.onReorder(drop.ids);
    },
    label: (id) => byId.get(id)?.label ?? id,
    describe: (id, order) => {
      const at = order.indexOf(id);
      let start = at;
      while (start > 0 && !fixed(order[start - 1]!)) start--;
      let end = at;
      while (end < order.length - 1 && !fixed(order[end + 1]!)) end++;
      const group = start > 0 ? headingOf(order[start - 1]!) : home.get(id);
      const title = (group !== undefined && titles.get(group)) || "";
      return `「${byId.get(id)?.label ?? id}」を「${title}」の ${at - start + 1} 番目に移動しました（全 ${end - start + 1} 件）`;
    },
  });
  useTellSorting(onSorting, sortable.dragging);
  const list = useRowList(sortable);
  const shown = itemsByGroup(sortable.order, headingOf, (id) => home.get(id));
  return (
    <>
      {children({
        list,
        items: (group) => (shown.get(group) ?? []).flatMap((id) => byId.get(id) ?? []),
        heading: (group) => sortable.item(HEADING + group).ref,
      })}
      <p className="sr-only" aria-live="polite">
        {sortable.announcement}
      </p>
    </>
  );
}

/** Gasho: the part of the panel that stays (`fixed`), or the list that scrolls under it. */
type Part = "fixed" | "list";
/** Gasho: the height the list keeps at least (px), for about 4 rows, or else the panel scrolls as one. */
const LIST_MIN = 144;

type PanelProps = Pick<SidebarProps, "sections" | "activeId" | "onActiveChange" | "header" | "subheader" | "footer" | "onPointerInside"> & {
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
};

function Panel({
  sections,
  activeId,
  onActiveChange,
  header,
  subheader,
  footer,
  onPointerInside,
  collapsed,
  onToggle,
  onNavigate,
}: PanelProps) {
  const uid = React.useId();
  // Gasho: the part that stays and the list under it each have a hover highlight, which goes with what it is under:
  // the list's scrolls with the list, and is hidden with the item that scrolls out of it.
  const [hoverBoxes, setHoverBoxes] = React.useState<Partial<Record<Part, { y: number; h: number }>>>({});
  const [hovering, setHovering] = React.useState<Part | null>(null);
  const [tip, setTip] = React.useState<{ label: string; x: number; y: number } | null>(null);
  // Gasho: a tooltip shows also while open (`tip`): one of the icon-only sidebar goes once it opens, and back.
  React.useEffect(() => setTip(null), [collapsed]);
  const showTip = React.useCallback((label: string | null, el?: HTMLElement) => {
    if (label === null || !el) return setTip(null);
    const r = el.getBoundingClientRect();
    setTip({ label, x: r.right + 10, y: r.top + r.height / 2 });
  }, []);
  const [open, setOpen] = React.useState<Set<string>>(
    () =>
      new Set(
        sections
          .flatMap((s) => s.items)
          .filter((i) => i.children?.some((c) => c.id === activeId))
          .map((i) => i.id)
      )
  );
  // Gasho: what the rows take from the panel (see renderItem), and the version of where they are (layoutOf).
  const live = React.useRef<RowLive>(null!);
  const shared = React.useMemo<RowShared>(() => ({ uid, live, setOpen, setHovering, setTip }), [uid]);
  const layout = useSameString(layoutOf(sections, open, collapsed));

  // Gasho: while an item or a group is dragged to another place, the hover highlight and the tooltip stay away. A
  // group's items are a list of their own inside it, so the lists being dragged are counted.
  const sorting = React.useRef(new Set<string>());
  const onSorting = React.useCallback<OnSorting>((list, dragging) => {
    if (!dragging) {
      sorting.current.delete(list);
      return;
    }
    sorting.current.add(list);
    setHovering(null);
    setTip(null);
  }, []);
  const nav = React.useRef<HTMLElement>(null);
  const fixedPart = React.useRef<HTMLDivElement>(null);
  const listPart = React.useRef<HTMLDivElement>(null);
  // Gasho: the part that stays leaves the list less than LIST_MIN (a phone held sideways, or many pages of plugins):
  // the two scroll together as one, as they all did before, and none of it is out of reach.
  const [together, setTogether] = React.useState(false);
  React.useEffect(() => {
    const box = nav.current;
    const top = fixedPart.current;
    if (!box || !top) return;
    const observer = new ResizeObserver(() => setTogether(box.clientHeight - top.offsetHeight < LIST_MIN));
    observer.observe(box);
    observer.observe(top);
    return () => observer.disconnect();
  }, []);
  // Gasho: the list is scrolled down, and some of its items are under the part that stays. Read again when the list
  // stops or starts scrolling by itself, as its scrollTop changes then without a scroll event.
  const [scrolled, setScrolled] = React.useState(false);
  React.useLayoutEffect(() => setScrolled((listPart.current?.scrollTop ?? 0) > 2), [together]);
  // Gasho: an item made active from elsewhere than the list (⌥⌘↓, or a worktree opened from ⌘K) comes into its view.
  React.useEffect(() => {
    listPart.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // Gasho: the mouse is over the list, and the last mouse event that reached the list through React's tree (a row's
  // menu, drawn outside the list, is in it). The list's onMouseLeave did not come once a category's "＋" failed to
  // start a session and the dialog it opened was closed, and the list stayed held with the mouse outside it: a
  // mouseover outside the list ends it too.
  const inside = React.useRef(false);
  const reached = React.useRef<Event | null>(null);
  const pointerInside = React.useRef(onPointerInside);
  React.useEffect(() => {
    pointerInside.current = onPointerInside;
  });
  const leave = React.useCallback(() => {
    inside.current = false;
    setHovering(null);
    setTip(null);
    pointerInside.current?.(false);
  }, []);
  React.useEffect(() => {
    const over = (e: MouseEvent) => {
      if (inside.current && reached.current !== e) leave();
    };
    document.addEventListener("mouseover", over);
    return () => document.removeEventListener("mouseover", over);
  }, [leave]);

  const enter = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string, openTip?: string) => {
    if (sorting.current.size > 0) return;
    const el = e.currentTarget;
    const part: Part = listPart.current?.contains(el) ? "list" : "fixed";
    // Gasho: measured from its part, not from offsetTop, as a draggable item is positioned itself.
    const box = (part === "list" ? listPart : fixedPart).current;
    const y = box ? el.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientTop + box.scrollTop : el.offsetTop;
    setHoverBoxes((b) => ({ ...b, [part]: { y, h: el.offsetHeight } }));
    setHovering(part);
    // Gasho: while open, not for a tap's focus on a touch screen, which navigates and closes the drawer.
    const shown = collapsed ? label : e.type === "focus" && !el.matches(":focus-visible") ? undefined : openTip;
    if (shown) {
      const r = el.getBoundingClientRect();
      setTip({ label: shown, x: r.right + 10, y: r.top + r.height / 2 });
    } else setTip(null);
  };

  // Gasho: each row is drawn by SidebarRow, which is drawn again only when what it shows changes (its item's `rowKey`),
  // or its place or state in the sidebar does (`version`, for the slides of framer-motion). What it does when pressed
  // is taken from here (`live`), from the latest items.
  live.current = { items: itemsById(sections), groups: groupsById(sections), onActiveChange, onNavigate, onToggle, enter };
  const renderItem = (item: SidebarItem, list?: RowList, still = false, version = layout) => {
    const p = list?.sortable.item(item.id);
    return (
      <SidebarRow
        key={item.id}
        item={item}
        active={concerns(item, activeId) ? activeId : ""}
        opened={openedIn(item, open)}
        collapsed={collapsed}
        version={list ? `${version}\n${list.order}` : version}
        still={still}
        shared={shared}
        sortable={
          list && p
            ? { latest: list.latest, ref: p.ref, layout: p.layout, transition: p.transition, style: p.style, lifted: list.sortable.dragging && list.sortable.active === item.id }
            : undefined
        }
      />
    );
  };

  // Gasho: a group of items under its heading. Pressing the heading folds it; with `sort` (the section's `groupSort`),
  // the heading also drags the whole group: itself with a mouse, its handle on a touch screen, Alt+↑/↓ on the keyboard.
  // With `movable` (the section's `itemMove`), its items are those of one list of all the groups' items.
  const renderGroup = (group: SidebarGroup, groups?: RowList, movable?: MovableItems) => {
    const sort = groups?.sortable;
    // Its rows slide when the groups change places too.
    const version = groups ? `${layout}\n${groups.order}` : layout;
    // While the group is lifted or settles into its place, its items keep still in it.
    const still = Boolean(sort && sort.active === group.id);
    const lifted = Boolean(sort?.dragging && sort.active === group.id);
    // Drawn again only when what it shows changes (its `headingKey`), as a row is.
    let heading: React.ReactNode = <GroupHeading group={group} collapsed={collapsed} sort={groups?.latest} shared={shared} />;
    if (movable) heading = <div ref={movable.heading(group.id)}>{heading}</div>;
    const items = movable ? (
      movable.items(group.id).map((item) => renderItem(item, movable.list, still, version))
    ) : group.sort && group.items.length > 1 ? (
        <SortableItems items={group.items} sort={group.sort} onSorting={onSorting} still={still}>
          {(item, list, still) => renderItem(item, list, still, version)}
        </SortableItems>
      ) : (
        group.items.map((item) => renderItem(item, undefined, false, version))
      );
    if (!sort) {
      return (
        <div key={group.id} className="space-y-0.5">
          {heading}
          {items}
        </div>
      );
    }
    const p = sort.item(group.id);
    return (
      <motion.div
        key={group.id}
        ref={p.ref}
        layout={p.layout}
        // Measured for a slide only when the groups or their rows change places (or its items move between groups).
        layoutDependency={`${version}\n${movable?.list.order ?? ""}\n${p.layout}`}
        transition={p.transition}
        style={p.style}
        className={cn(
          "relative space-y-0.5 rounded-lg",
          lifted && "bg-white shadow-lg ring-1 ring-black/[0.06] dark:bg-neutral-900 dark:ring-white/10"
        )}
      >
        {heading}
        {items}
      </motion.div>
    );
  };

  const renderGroups = (section: SidebarSection, movable?: MovableItems) =>
    section.groupSort ? (
      <SortableGroups groups={section.groups ?? []} sort={section.groupSort} onSorting={onSorting}>
        {(group, groups) => renderGroup(group, groups, movable)}
      </SortableGroups>
    ) : (
      (section.groups ?? []).map((group) => renderGroup(group, undefined, movable))
    );

  // Gasho: a section's title, with its buttons and notice, apart from its items: the last section's stays above them.
  const renderTitle = (section: SidebarSection) => (
    <>
      {section.title &&
        (collapsed ? (
          <div className="mx-2.5 my-2 h-px bg-neutral-200 dark:bg-neutral-800" />
        ) : (
          <div className="flex items-center gap-1 pb-1 pl-2.5 pr-1 pt-4">
            {section.onTitleClick ? (
              <button
                type="button"
                onClick={() => {
                  section.onTitleClick?.();
                  onNavigate?.();
                }}
                aria-current={section.titleCurrent ? "page" : undefined}
                className={cn(
                  "min-w-0 flex-1 truncate rounded text-left text-xs outline-none transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:hover:text-white",
                  section.titleCurrent ? "text-neutral-900 dark:text-white" : "text-neutral-400 dark:text-neutral-500"
                )}
              >
                {section.title}
              </button>
            ) : (
              <p className="min-w-0 flex-1 truncate text-xs text-neutral-400 dark:text-neutral-500">{section.title}</p>
            )}
            {section.tools}
            {/* Changes the list in place: the drawer stays open to show it. */}
            {section.secondaryAction && <SectionAction action={section.secondaryAction} />}
            {section.action && <SectionAction action={section.action} onNavigate={onNavigate} />}
            {/* At the row's right end, after the buttons, as the native app's (Gasho.GPUI). */}
            {section.onFoldedChange && (
              <button
                type="button"
                onClick={() => section.onFoldedChange?.(!section.folded)}
                aria-expanded={!section.folded}
                aria-label={`${section.title} を${section.folded ? "開く" : "畳む"}`}
                title={section.folded ? "開く" : "畳む"}
                className="grid size-5 shrink-0 place-items-center rounded-md text-neutral-400 outline-none transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <ChevronRight className={cn("size-3.5 transition-transform duration-200", !section.folded && "rotate-90")} />
              </button>
            )}
          </div>
        ))}
      {!collapsed && section.notice && <p className="px-2.5 pb-1 text-[11px] leading-4 text-amber-500 dark:text-amber-400">{section.notice}</p>}
      {/* Icon only: the action takes a row of its own under the divider, named by the tooltip. */}
      {collapsed && section.action && (
        <button
          type="button"
          onClick={section.action.onClick}
          onMouseEnter={(e) => enter(e, section.action!.label)}
          onFocus={(e) => enter(e, section.action!.label)}
          aria-label={section.action.label}
          className="relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-neutral-500 outline-none transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-400 dark:hover:text-white"
        >
          <span className="relative grid size-5 shrink-0 place-items-center [&>svg]:size-[18px]">{section.action.icon}</span>
        </button>
      )}
    </>
  );

  // Gasho: folded, the full sidebar shows the section's title alone.
  const renderItems = (section: SidebarSection) =>
    section.folded && section.onFoldedChange && !collapsed ? null : (
      <>
        {section.body !== undefined && !collapsed ? (
          section.body
        ) : section.sort ? (
          <SortableItems items={section.items} sort={section.sort} onSorting={onSorting}>
            {(item, list, still) => renderItem(item, list, still)}
          </SortableItems>
        ) : (
          section.items.map((item) => renderItem(item))
        )}
        {section.groups &&
          (section.itemMove ? (
            <MovableGroupItems groups={section.groups} move={section.itemMove} onSorting={onSorting}>
              {(movable) => renderGroups(section, movable)}
            </MovableGroupItems>
          ) : (
            renderGroups(section)
          ))}
      </>
    );

  const highlight = (part: Part) => {
    const box = hoverBoxes[part];
    return (
      box && (
        <motion.span
          aria-hidden
          initial={false}
          animate={{ y: box.y, height: box.h, opacity: hovering === part ? 1 : 0 }}
          transition={{ y: spring, height: spring, opacity: { duration: 0.15 } }}
          className="pointer-events-none absolute inset-x-2 top-0 rounded-lg bg-neutral-100 dark:bg-neutral-900"
        />
      )
    );
  };

  const last = sections[sections.length - 1];
  // Gasho: the same while it does not change, so that the header and the footer that read it (the logo, the アカウント
  // button) are not drawn again each time the sidebar is.
  const context = React.useMemo(() => ({ collapsed, tip: showTip }), [collapsed, showTip]);

  return (
    <SidebarContext.Provider value={context}>
      <div className="flex h-full flex-col">
        {header && (
          // Gasho: px-2 as the list's, for a header that is a row of its own (the logo, lined up with the items' icons).
          <div
            className={cn(
              "flex h-14 shrink-0 items-center overflow-hidden px-2 transition-all",
              collapsed && "[&>div>*:not(:first-child)]:hidden [&>div]:gap-0 [&>*:not(:first-child)]:hidden"
            )}
          >
            {header}
          </div>
        )}
        {subheader && !collapsed && <div className="shrink-0 px-2 pb-1">{subheader}</div>}

        {/* Gasho: the part that stays, and the list under it, which alone scrolls (or, `together`, the nav scrolls them
            as one). layoutScroll on both, for the items that slide to new places inside them, also while they scroll. */}
        <motion.nav
          ref={nav}
          layoutScroll
          aria-label="メニュー"
          onMouseOver={(e) => {
            reached.current = e.nativeEvent;
            if (inside.current) return;
            inside.current = true;
            onPointerInside?.(true);
          }}
          onMouseLeave={leave}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            ref={fixedPart}
            className={cn(
              "relative z-10 shrink-0 space-y-1 px-2 pt-2 transition-shadow",
              scrolled &&
                !together &&
                "shadow-[0_1px_0_rgba(0,0,0,0.06),0_8px_16px_-12px_rgba(0,0,0,0.25)] dark:shadow-[0_1px_0_rgba(255,255,255,0.07),0_8px_16px_-12px_rgba(0,0,0,0.25)]"
            )}
          >
            {highlight("fixed")}
            {sections.slice(0, -1).map((section, i) => (
              <div key={i} className="space-y-0.5">
                {renderTitle(section)}
                {renderItems(section)}
              </div>
            ))}
            {last && <div className="space-y-0.5">{renderTitle(last)}</div>}
          </div>
          <motion.div
            ref={listPart}
            layoutScroll
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}
            className={cn(
              "relative space-y-0.5 px-2 pt-0.5 pb-2",
              together ? "shrink-0" : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            )}
          >
            {highlight("list")}
            {last && renderItems(last)}
          </motion.div>
        </motion.nav>

        {/* Gasho: the sidebar opens and closes with ⌘B, ⌘K's palette and a phone's header; its foot holds the footer
            (the アカウント button) alone. */}
        {footer && <div className="shrink-0 space-y-1 border-t border-neutral-200 p-2 dark:border-neutral-800">{footer}</div>}
      </div>

      <AnimatePresence>
        {tip && (
          <div
            key="tip"
            role="tooltip"
            className="pointer-events-none fixed z-[60] -translate-y-1/2"
            style={{ left: tip.x, top: tip.y }}
          >
            <motion.div
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
              className="whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium text-white shadow-lg dark:bg-white dark:text-neutral-900"
            >
              {tip.label}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </SidebarContext.Provider>
  );
}

/* ───────────────────────── Gasho: the rows ───────────────────────── */

/** Gasho: what a row's handlers take from its panel's latest drawing (Panel's `live`). */
type RowLive = {
  /** The items of the sidebar, nested ones too, by their ids. */
  items: Map<string, SidebarItem>;
  /** The groups of the sections, by their ids. */
  groups: Map<string, SidebarGroup>;
  onActiveChange: (id: string) => void;
  onNavigate?: () => void;
  onToggle?: () => void;
  enter: (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string, openTip?: string) => void;
};

/** Gasho: what the rows of a panel share, the same for the panel's life. */
type RowShared = {
  uid: string;
  live: React.RefObject<RowLive>;
  setOpen: React.Dispatch<React.SetStateAction<Set<string>>>;
  setHovering: (part: Part | null) => void;
  setTip: (tip: null) => void;
};

/** Gasho: a row that can be put in another order: what its list's `item` gives for it, and the list's latest. */
type RowSort = SortableItem & { latest: React.RefObject<Sortable>; lifted: boolean };

type SidebarRowProps = {
  item: SidebarItem;
  /** The active item's id when it is this item, one of its children or an item nested under it; else "". */
  active: string;
  /** The ids of this item and of those nested under it whose children are open, one a line. */
  opened: string;
  collapsed: boolean;
  /**
   * Where the rows are (layoutOf, and the order of the list they are in): when it changes, every row is drawn again,
   * and those that can be put in another order are measured, to slide to their new places (`layoutDependency`).
   */
  version: string;
  /** The group it is in is being dragged: it does not slide in it. */
  still: boolean;
  shared: RowShared;
  sortable?: RowSort;
};

/** Gasho: the items of the sections, their groups and those nested under them, by their ids. */
function itemsById(sections: SidebarSection[]): Map<string, SidebarItem> {
  const byId = new Map<string, SidebarItem>();
  const add = (item: SidebarItem) => {
    byId.set(item.id, item);
    item.nest?.items.forEach(add);
  };
  for (const s of sections) {
    s.items.forEach(add);
    for (const g of s.groups ?? []) g.items.forEach(add);
  }
  return byId;
}

/** Gasho: the groups of the sections, by their ids. */
function groupsById(sections: SidebarSection[]): Map<string, SidebarGroup> {
  return new Map(sections.flatMap((s) => (s.groups ?? []).map((g) => [g.id, g] as const)));
}

/**
 * Gasho: a group's heading (Panel's renderGroup), drawn again only when what it shows changes (its group's
 * `headingKey`, or the group itself when it has none), or the sidebar is folded to its icons or opened. What it does
 * when pressed is taken from the latest group, and the latest of the list of groups (`sort`), as a row's is.
 */
const GroupHeading = React.memo(
  function GroupHeading({ group, collapsed, sort, shared }: { group: SidebarGroup; collapsed: boolean; sort?: React.RefObject<Sortable>; shared: RowShared }) {
    const { live } = shared;
    const latest = () => live.current.groups.get(group.id) ?? group;
    const tipLabel = [group.title, group.description, group.badge].filter((x) => x !== undefined && x !== "").join(" · ");
    const enter = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => live.current.enter(e, tipLabel);
    const moveByKey = (e: React.KeyboardEvent) => {
      if (!sort || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      sort.current.moveTo(group.id, sort.current.order.indexOf(group.id) + (e.key === "ArrowUp" ? -1 : 1));
    };
    const fold = (folded: boolean) => latest().onFoldedChange(folded);
    const action = group.action && { ...group.action, onClick: () => latest().action?.onClick() };
    const wrapHeading = (button: React.ReactElement) => (group.wrap ? group.wrap(button) : button);
    if (!collapsed) {
      return (
        <div
          data-sort-row={sort ? "" : undefined}
          onPointerDown={(e) => {
            // React passes up the presses in the action's menu too, though the menu is drawn outside the heading.
            if (!e.currentTarget.contains(e.target as Node)) return;
            if (sort && e.pointerType === "mouse" && !(e.target as Element).closest("[data-group-action]")) sort.current.start(group.id, e);
          }}
          className="flex items-center gap-0.5 pt-2"
        >
          {wrapHeading(
          <button
            type="button"
            onClick={() => fold(!latest().folded)}
            onKeyDown={moveByKey}
            onMouseEnter={enter}
            onFocus={enter}
            aria-expanded={!group.folded}
            title={group.hint}
            className="relative flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md pl-1.5 pr-1.5 text-left text-xs text-neutral-500 outline-none transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-400 dark:hover:text-white"
          >
            <ChevronRight className={cn("size-3.5 shrink-0 transition-transform duration-200", !group.folded && "rotate-90")} />
            <span className="min-w-0 truncate font-medium">{group.title}</span>
            {group.description && <span className="min-w-0 shrink-[2] truncate text-neutral-400 dark:text-neutral-500">{group.description}</span>}
            {group.badge !== undefined && (
              <span className="ml-auto shrink-0 rounded-md bg-neutral-200/70 px-1.5 text-[11px] tabular-nums text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                {group.badge}
              </span>
            )}
          </button>,
          )}
          {action && (
            <span data-group-action className="contents">
              <SectionAction action={action} />
            </span>
          )}
          {sort && (
            <span
              data-sort-handle
              aria-hidden
              onPointerDown={(e) => sort.current.start(group.id, e)}
              className="hidden h-7 w-7 shrink-0 cursor-grab touch-none select-none place-items-center text-neutral-400 [-webkit-touch-callout:none] pointer-coarse:grid dark:text-neutral-500"
            >
              <GripVertical className="size-4" />
            </span>
          )}
        </div>
      );
    }
    if (group.folded) {
      // Icon only, folded: one item for the group, which opens the sidebar with the group unfolded.
      return (
        <button
          type="button"
          onClick={() => {
            fold(false);
            live.current.onToggle?.();
          }}
          onMouseEnter={enter}
          onFocus={enter}
          aria-label={tipLabel}
          aria-expanded={false}
          className="relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-neutral-500 outline-none transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-400 dark:hover:text-white"
        >
          <span className="relative grid size-5 shrink-0 place-items-center [&>svg]:size-[18px]">{group.icon}</span>
        </button>
      );
    }
    return <div className="mx-2.5 my-2 h-px bg-neutral-200 dark:bg-neutral-800" />;
  },
  (a, b) =>
    (a.group === b.group || (a.group.headingKey !== undefined && a.group.id === b.group.id && a.group.headingKey === b.group.headingKey)) &&
    a.collapsed === b.collapsed &&
    a.sort === b.sort &&
    a.shared === b.shared,
);

/** Gasho: whether `id` is the item's, one of its children's or one nested under it. */
function concerns(item: SidebarItem, id: string): boolean {
  return item.id === id || !!item.children?.some((c) => c.id === id) || !!item.nest?.items.some((c) => concerns(c, id));
}

/** Gasho: the ids of the item and of those nested under it whose children are open, one a line. */
function openedIn(item: SidebarItem, open: ReadonlySet<string>): string {
  const ids: string[] = [];
  const add = (i: SidebarItem) => {
    if (open.has(i.id)) ids.push(i.id);
    i.nest?.items.forEach(add);
  };
  add(item);
  return ids.join("\n");
}

/**
 * Gasho: what changes where the rows are: the sidebar folded to its icons, the items in their order, each with what
 * makes it taller (a second line, its children open, items nested under it, folded or not), and the sections and
 * groups they are in (with a section's notice, and its body in place of its items, which take the room above the rest).
 * A row is measured for a slide only when this changes (`layoutDependency`), so a change of what one shows alone
 * draws it alone and moves none.
 */
export function layoutOf(sections: SidebarSection[], open: ReadonlySet<string>, collapsed: boolean): string {
  const lines = [collapsed ? "collapsed" : "open"];
  const add = (item: SidebarItem, depth: number) => {
    const nest = item.nest;
    lines.push(`${" ".repeat(depth)}${item.id}${item.description ? " +line" : ""}${open.has(item.id) ? " +open" : ""}${nest ? (nest.folded ? " +folded" : " +nest") : ""}`);
    nest?.items.forEach((c) => add(c, depth + 1));
  };
  for (const s of sections) {
    lines.push(`§${s.title ? " title" : ""}${s.notice ? ` notice ${typeof s.notice === "string" ? s.notice : "…"}` : ""}${s.body !== undefined ? " body" : ""}${s.action ? " action" : ""}`);
    s.items.forEach((i) => add(i, 1));
    for (const g of s.groups ?? []) {
      lines.push(`# ${g.id}${g.folded ? " +folded" : ""}`);
      g.items.forEach((i) => add(i, 1));
    }
  }
  return lines.join("\n");
}

const sameItem = (a: SidebarItem, b: SidebarItem): boolean =>
  a === b ||
  (a.rowKey !== undefined &&
    a.id === b.id &&
    a.rowKey === b.rowKey &&
    (a.nest === b.nest ||
      (!!a.nest && !!b.nest && a.nest.folded === b.nest.folded && a.nest.items.length === b.nest.items.length && a.nest.items.every((x, i) => sameItem(x, b.nest!.items[i]!)))));

const sameSort = (a: RowSort | undefined, b: RowSort | undefined): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.latest === b.latest &&
    a.ref === b.ref &&
    a.layout === b.layout &&
    a.transition === b.transition &&
    a.lifted === b.lifted &&
    a.style.x === b.style.x &&
    a.style.y === b.style.y &&
    a.style.zIndex === b.style.zIndex);

/**
 * Gasho: one row of the sidebar (and those nested under it), drawn again only when what it shows changes (its item's
 * `rowKey`, or the item itself when it has none), or its place or state in the sidebar does.
 */
const SidebarRow = React.memo(
  function SidebarRow({ item, active, opened, collapsed, version, still, shared, sortable }: SidebarRowProps) {
    const { uid, live, setOpen, setHovering, setTip } = shared;
    const hasChildren = !!item.children?.length;
    const isOpen = hasChildren && !collapsed && opened.split("\n").includes(item.id);
    const childActive = !!item.children?.some((c) => c.id === active);
    const isActive = !hasChildren && active === item.id;
    const tipLabel = item.description ? `${item.label} · ${item.description}` : item.label;
    // The row may have been drawn with an item older than the sidebar's, the same on screen: what it does is the latest's.
    const latest = () => live.current.items.get(item.id) ?? item;
    const enter = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => live.current.enter(e, tipLabel, item.tip);

    const onClick = (e: React.MouseEvent) => {
      const now = latest();
      const { onActiveChange, onNavigate, onToggle } = live.current;
      if (now.opensMenu) return;
      if (e.shiftKey && now.onShiftClick) now.onShiftClick();
      else if (!hasChildren) {
        onActiveChange(item.id);
        onNavigate?.();
      } else if (collapsed) {
        onToggle?.();
        setOpen((p) => new Set(p).add(item.id));
      } else {
        setOpen((p) => {
          const n = new Set(p);
          if (n.has(item.id)) n.delete(item.id);
          else n.add(item.id);
          return n;
        });
      }
    };

    const button = (
      <button
        type="button"
        onClick={onClick}
        // Gasho: Shift and a press would select the text from the last press to this one.
        onMouseDown={(e) => {
          if (e.shiftKey && latest().onShiftClick) e.preventDefault();
        }}
        onMouseEnter={enter}
        onFocus={enter}
        onBlur={() => setTip(null)}
        aria-label={collapsed ? `${tipLabel}${item.selected ? "（選択中）" : ""}` : undefined}
        aria-description={!collapsed ? item.tip : undefined}
        aria-expanded={hasChildren ? isOpen : undefined}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "relative flex w-full items-center gap-3 rounded-lg px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
          item.description ? "min-h-9 py-1" : "h-9",
          isActive || childActive
            ? "text-neutral-900 dark:text-white"
            : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white",
          // Gasho: its menu is open (a Radix trigger's data-state).
          item.opensMenu && "data-[state=open]:bg-neutral-100 data-[state=open]:text-neutral-900 dark:data-[state=open]:bg-neutral-900 dark:data-[state=open]:text-white"
        )}
      >
        {isActive && (
          <motion.span
            layoutId={`${uid}-active`}
            transition={spring}
            className="absolute inset-0 rounded-lg bg-neutral-200/70 dark:bg-neutral-800"
          />
        )}
        {item.selected && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-lg bg-neutral-900/[0.04] ring-1 ring-inset ring-neutral-900/25 dark:bg-white/[0.045] dark:ring-white/25"
          />
        )}
        {/* A tile is wider than an icon, into the padding: the label stays where the other items' labels are. */}
        <span
          className={cn(
            "relative grid shrink-0 place-items-center",
            item.tile ? cn("-mx-1 size-7 rounded-lg text-white [&>svg]:size-4", item.tile) : "size-5 [&>svg]:size-[18px]"
          )}
        >
          {item.icon}
        </span>
        <motion.span
          initial={false}
          animate={{ opacity: collapsed ? 0 : 1 }}
          transition={{ duration: 0.15 }}
          className="relative min-w-0 flex-1 whitespace-nowrap text-left"
        >
          <span className="block truncate">
            {item.label}
            {item.selected && <span className="sr-only">（選択中）</span>}
          </span>
          {item.description && (
            <span className="block truncate text-[11px] leading-4 text-neutral-400 dark:text-neutral-500">{item.description}</span>
          )}
        </motion.span>
        {!collapsed && item.mark && <span className="relative grid shrink-0 place-items-center">{item.mark}</span>}
        {!collapsed && item.badge !== undefined && (
          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="relative rounded-md bg-neutral-200/70 px-1.5 text-[11px] tabular-nums text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
          >
            {item.badge}
          </motion.span>
        )}
        {!collapsed && hasChildren && (
          <ChevronRight
            className={cn(
              "relative size-3.5 shrink-0 text-neutral-400 transition-transform duration-200",
              isOpen && "rotate-90"
            )}
          />
        )}
      </button>
    );

    const children = (
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            className="overflow-hidden"
          >
            <div className="ml-[19px] mt-0.5 space-y-0.5 border-l border-neutral-200 py-0.5 pl-3 dark:border-neutral-800">
              {item.children!.map((c) => {
                const isChild = c.id === active;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      live.current.onActiveChange(c.id);
                      live.current.onNavigate?.();
                    }}
                    onMouseEnter={() => {
                      setHovering(null);
                      setTip(null);
                    }}
                    aria-current={isChild ? "page" : undefined}
                    className={cn(
                      "relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                      isChild
                        ? "text-neutral-900 dark:text-white"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                    )}
                  >
                    {isChild && (
                      <motion.span
                        layoutId={`${uid}-dot`}
                        transition={spring}
                        className="absolute -left-[15.5px] top-[13px] size-1.5 rounded-full bg-neutral-900 dark:bg-white"
                      />
                    )}
                    <span className="flex-1 truncate text-left">{c.label}</span>
                    {c.badge !== undefined && (
                      <span className="text-[11px] tabular-nums text-neutral-400">{c.badge}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );

    // Gasho: the items nested under it, and the mark at its left that folds them (not in the icon-only sidebar).
    const nest = item.nest;
    const nested = nest && nest.items.length > 0 && (
      <div
        role="group"
        aria-label={`「${item.label}」の下`}
        className={cn(
          "space-y-0.5",
          collapsed ? "pt-0.5" : "ml-[19px] mt-0.5 border-l border-neutral-200 pl-1 dark:border-neutral-800"
        )}
      >
        {nest.items.map((c) => (
          <SidebarRow
            key={c.id}
            item={c}
            active={concerns(c, active) ? active : ""}
            opened={opened}
            collapsed={collapsed}
            version={version}
            still={false}
            shared={shared}
          />
        ))}
      </div>
    );
    const foldNest = nest && !collapsed && (
      <button
        type="button"
        onClick={() => {
          const now = latest().nest;
          now?.onFoldedChange(!now.folded);
        }}
        aria-expanded={!nest.folded}
        aria-label={`「${item.label}」の下を${nest.folded ? "開く" : "畳む"}`}
        title={nest.folded ? "開く" : "畳む"}
        className="absolute -left-1 top-1/2 z-[1] grid h-6 w-4 -translate-y-1/2 place-items-center rounded text-neutral-400 outline-none transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-500 dark:hover:text-white"
      >
        <ChevronRight className={cn("size-3 transition-transform duration-200", !nest.folded && "rotate-90")} />
      </button>
    );

    // Gasho: a session's context menu opens from its button.
    const wrapped = item.wrap ? item.wrap(button) : button;
    const shown = foldNest ? (
      <div className="relative">
        {wrapped}
        {foldNest}
      </div>
    ) : (
      wrapped
    );

    if (!sortable) {
      return (
        <div>
          {shown}
          {children}
          {nested}
        </div>
      );
    }

    // Gasho: an item that can be put in another order. With a mouse, the item itself is dragged (a click still opens
    // it); on a touch screen, the handle at its right is (touching the item still scrolls the list, and a long press
    // still opens its menu). Alt+↑/↓ moves it too. The list's latest does it, as the row is not drawn for each change.
    const sort = sortable.latest;
    return (
      <motion.div
        ref={sortable.ref}
        layout={still ? false : sortable.layout}
        // Measured for a slide only when the rows change places, or this one starts or stops following the pointer.
        layoutDependency={`${version}\n${still}\n${sortable.layout}`}
        transition={sortable.transition}
        style={sortable.style}
        data-sort-row
        onPointerDown={(e) => {
          if (e.pointerType === "mouse") sort.current.start(item.id, e);
        }}
        onKeyDown={(e) => {
          if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          sort.current.moveTo(item.id, sort.current.order.indexOf(item.id) + (e.key === "ArrowUp" ? -1 : 1));
        }}
        className={cn(
          "relative rounded-lg",
          sortable.lifted && "bg-white shadow-lg ring-1 ring-black/[0.06] dark:bg-neutral-900 dark:ring-white/10"
        )}
      >
        <div className="flex items-center">
          <div className="min-w-0 flex-1">{shown}</div>
          {!collapsed && (
            <span
              data-sort-handle
              aria-hidden
              onPointerDown={(e) => sort.current.start(item.id, e)}
              className="hidden h-9 w-7 shrink-0 cursor-grab touch-none select-none place-items-center text-neutral-400 [-webkit-touch-callout:none] pointer-coarse:grid dark:text-neutral-500"
            >
              <GripVertical className="size-4" />
            </span>
          )}
        </div>
        {children}
        {nested}
      </motion.div>
    );
  },
  (a, b) =>
    sameItem(a.item, b.item) &&
    a.active === b.active &&
    a.opened === b.opened &&
    a.collapsed === b.collapsed &&
    a.version === b.version &&
    a.still === b.still &&
    a.shared === b.shared &&
    sameSort(a.sortable, b.sortable)
);
