// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a button opens beside it: the entries of a menu, and the small window of a popover. The button is their own, or
// all of the card or the row that has them in place of a press (WIT parts-2.card.menu): it then opens with a click,
// and not where a finger comes down, which may be the start of a swipe.
import { DropdownMenu, Popover } from "radix-ui";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { useMemo, useRef, useState, type ButtonHTMLAttributes, type PointerEvent, type ReactElement, type Ref } from "react";
import type { PluginMenuEntry, PluginMenuItem2, PluginPress } from "@gasho/protocol";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { keepOpenWhileComposing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { knownIcon, TreeIcon } from "./icons";
import { BUTTON_BASE, BUTTON_ON, BUTTON_STYLE, EVEN, ICON_OPENER, TONE_TEXT, WINDOW } from "./looks";
import { Nodes } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { forBrowser, useDestination, usePresser, type Presser } from "./press";
import { Failure, NONE, useScope, useSend, Within } from "./scope";

/** What the element that opens something is given: a click opens it, and closes it when it was open. */
export interface OpenerProps extends Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "onPointerDown"> {
  ref?: Ref<HTMLButtonElement>;
}

/** The look a button that opens something has in common with those of the others. */
export interface OpenerLook {
  label: string;
  icon?: string;
  style: string;
  tooltip?: string;
  disabled: boolean;
}

/**
 * The button of a menu, a popover or a picker. `fallback`: what it is called with neither a label nor a tooltip. One with
 * a label has a mark at its end, by which it is told from a button that does something at once (not in revision 1).
 */
export function Opener({ look, fallback, open, slow, ref, ...props }: { look: OpenerLook; fallback: string; open?: boolean; slow?: boolean; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { label, icon, style, tooltip } = look;
  const { revision } = useScope();
  const alone = label === "";
  const says = look.disabled && tooltip !== undefined;
  // An icon this screen does not know: the words in its place.
  const words = alone && icon !== undefined && !knownIcon(icon) ? tooltip : undefined;
  return (
    <button
      ref={ref}
      type="button"
      {...props}
      disabled={(look.disabled && !says) || props.disabled}
      {...(says ? { "aria-disabled": true, onClick: undefined, onPointerDown: undefined, onKeyDown: undefined } : {})}
      aria-label={alone ? (tooltip ?? icon ?? fallback) : undefined}
      title={tooltip}
      className={cn(BUTTON_BASE, alone && style === "ghost" && !words ? ICON_OPENER : BUTTON_STYLE[style], open && BUTTON_ON[style], says && "cursor-not-allowed opacity-50")}
    >
      {slow ? <LoaderCircle data-icon="loader-circle" aria-hidden className="size-3.5 shrink-0 animate-spin" /> : <TreeIcon name={icon ?? (alone ? "ellipsis" : undefined)} />}
      {words ?? label}
      {!alone && revision >= 2 && <ChevronDown data-opens="" aria-hidden className="size-3.5 shrink-0 opacity-70" />}
    </button>
  );
}

/** Whether something is open, and what opens it with a click: `down` tells whether it was open when the press began. */
function useClickOpen(disabled: boolean) {
  const [wanted, setOpen] = useState(false);
  const open = wanted && !disabled;
  const down = useRef(false);
  const props: OpenerProps = {
    onPointerDown: (e: PointerEvent) => {
      down.current = open;
      // Not Radix's own, which opens a menu here already.
      e.preventDefault();
    },
    onClick: () => {
      if (!disabled) setOpen(!down.current && !open);
      down.current = false;
    },
  };
  return { open, setOpen, props };
}

/** A menu or a popover (the node of `card.menu`, `row.menu`) that `children` opens when it is clicked. */
export function Opened({ node, children }: { node: TreeNode; children: (props: OpenerProps) => ReactElement }) {
  if (node.is("menu")) return <OpenedMenu node={node}>{children}</OpenedMenu>;
  if (node.is("popover")) return <OpenedWindow node={node}>{children}</OpenedWindow>;
  return children({});
}

function OpenedMenu({ node, children }: { node: TreeNode<"menu">; children: (props: OpenerProps) => ReactElement }) {
  const { open, setOpen, props } = useClickOpen(node.val.disabled);
  const menu = useMenu(node);
  return (
    <>
      <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild {...props}>
          {children({})}
        </DropdownMenu.Trigger>
        <MenuWindow align="start" node={node} presser={menu} close={() => setOpen(false)} />
      </DropdownMenu.Root>
      <Failure error={menu.error} />
      {menu.question}
    </>
  );
}

function OpenedWindow({ node, children }: { node: TreeNode<"popover">; children: (props: OpenerProps) => ReactElement }) {
  const [open, setOpen] = useState(false);
  const opening = useSend({ tells: true });
  return (
    <>
      <PopoverWindow node={node} open={open} setOpen={setOpen} opening={opening.send} align="start">
        {children({})}
      </PopoverWindow>
      <Failure error={opening.error} />
    </>
  );
}

// ---- a menu ----

/** What the items of a menu do. */
export function useMenu(node: TreeNode<"menu">): Presser {
  const { entries } = node.val;
  const presses = useMemo(() => entries.flatMap((e): PluginPress[] => (e.tag === "item" ? [e.val.press] : [])), [entries]);
  return usePresser(node, presses);
}

export function MenuWindow({ node, presser, close, align }: { node: TreeNode<"menu">; presser: Presser; close: () => void; align: "start" | "end" }) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content align={align} sideOffset={6} collisionPadding={12} className={cn(MENU, "max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto")}>
        {node.val.entries.map((entry, i) => (
          <Entry key={i} entry={entry} presser={presser} close={close} />
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

function Entry({ entry, presser, close }: { entry: PluginMenuEntry; presser: Presser; close: () => void }) {
  switch (entry.tag) {
    case "item":
      return <Item item={entry.val} presser={presser} close={close} />;
    case "heading":
      return <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{entry.val}</DropdownMenu.Label>;
    case "text":
      return <div className={cn("px-2.5 py-1.5 text-xs whitespace-pre-wrap", entry.val.tone === "neutral" ? "text-muted-foreground" : TONE_TEXT[entry.val.tone])}>{entry.val.text}</div>;
    case "divider":
      return <DropdownMenu.Separator className="my-1.5 h-px bg-border" />;
    default:
      return null;
  }
}

function Item({ item, presser, close }: { item: PluginMenuItem2; presser: Presser; close: () => void }) {
  const { offline } = useScope();
  const disabled = item.disabled || offline;
  const to = useDestination(item.press);
  const run = () => presser.run({ press: item.press, confirm: item.confirm, label: item.label, danger: item.danger });
  const className = cn(MENU_ITEM, item.danger && "text-red-600 dark:text-red-400", item.hint !== undefined && "data-[disabled]:opacity-100");
  const off = item.disabled && item.hint !== undefined && "opacity-40";
  const words = (
    <>
      <TreeIcon name={item.icon} className={cn("size-3.5 shrink-0", off)} />
      {item.hint === undefined ? (
        item.label
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn(off)}>{item.label}</span>
          <span className="text-xs text-muted-foreground">{item.hint}</span>
        </span>
      )}
    </>
  );
  if (item.checked !== undefined) {
    return (
      <DropdownMenu.CheckboxItem checked={item.checked} disabled={disabled} onSelect={run} className={className}>
        <span className="grid size-4 shrink-0 place-items-center">
          <DropdownMenu.ItemIndicator>
            <Check aria-hidden className="size-4" />
          </DropdownMenu.ItemIndicator>
        </span>
        {words}
      </DropdownMenu.CheckboxItem>
    );
  }
  if (to && !disabled) {
    return (
      <DropdownMenu.Item asChild className={className}>
        <a
          href={to.href}
          {...(to.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          {...(to.current ? { "aria-current": "true" } : {})}
          onClick={(e) => {
            if (forBrowser(e)) return;
            e.preventDefault();
            close();
            run();
          }}
        >
          {words}
        </a>
      </DropdownMenu.Item>
    );
  }
  return (
    <DropdownMenu.Item disabled={disabled || item.press.tag === "open"} onSelect={run} className={className}>
      {words}
    </DropdownMenu.Item>
  );
}

// ---- a popover ----

/** The window of a popover, beside `children` (the button that opens it). */
export function PopoverWindow({
  node,
  open,
  setOpen,
  opening,
  align,
  children,
}: {
  node: TreeNode<"popover">;
  open: boolean;
  setOpen: (open: boolean) => void;
  opening: (event: { action: string; key?: string; value: typeof NONE }) => Promise<unknown>;
  align: "start" | "end";
  children: ReactElement;
}) {
  const { onOpen, stayOpen, label, tooltip } = node.val;
  const within = useMemo(() => ({ done: () => !stayOpen && setOpen(false) }), [stayOpen, setOpen]);
  const change = (next: boolean) => {
    setOpen(next);
    if (next && onOpen !== undefined) void opening({ action: onOpen, ...keyOf(node), value: NONE });
  };
  return (
    <Popover.Root open={open && !node.val.disabled} onOpenChange={change}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          aria-label={label || tooltip || "くわしく"}
          data-tree-window=""
          onEscapeKeyDown={keepOpenWhileComposing}
          className={cn(WINDOW, EVEN, "flex max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-24px)] flex-col gap-2 overflow-y-auto p-3")}
        >
          <Within.Provider value={within}>
            <Nodes nodes={node.val.children} />
          </Within.Provider>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
