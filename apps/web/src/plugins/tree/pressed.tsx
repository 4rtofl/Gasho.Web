// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts that are pressed, and those that open: button, link, menu, popover, tabs, disclosure, dialog.
import { Dialog, DropdownMenu } from "radix-ui";
import { motion } from "framer-motion";
import { Check, ChevronDown, ChevronRight, LoaderCircle, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { composing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { useGuard } from "./guard";
import { knownIcon, ToneIcon, TreeIcon } from "./icons";
import { useFills } from "./layout";
import { BUTTON_BASE, BUTTON_ON, BUTTON_STYLE, EVEN, TITLE, TITLE_TRAILING } from "./looks";
import { Nodes, NodeView, type Parts } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { MenuWindow, Opener, PopoverWindow, useMenu } from "./opened";
import { Pressable, useDestination, usePress } from "./press";
import { Failure, NONE, useBack, useLook, useScope, useSend, useTold } from "./scope";
import { SmallPicture } from "./shown";
import { useShortcut } from "./shortcut";

const Spinner = () => <LoaderCircle data-icon="loader-circle" aria-hidden className="size-3.5 shrink-0 animate-spin" />;

function ButtonPart({ node }: { node: TreeNode<"button"> }) {
  const v = node.val;
  const { offline } = useScope();
  const presser = usePress(node, v.press);
  const to = useDestination(v.press);
  const ref = useRef<HTMLElement>(null);
  const alone = v.label === "";
  const danger = v.style === "danger";
  const ready = !v.disabled && !v.busy && !presser.busy && !offline;
  const held = useShortcut(ref, v.shortcut, JSON.stringify([v.label, v.press]), ready, () => presser.run({ press: v.press, confirm: v.confirm, label: v.label, danger }));
  // A name this screen has no icon for: what the button is, in words.
  const words = alone && !(v.icon !== undefined && knownIcon(v.icon)) ? (v.tooltip ?? v.icon) : v.label;
  return (
    <span data-part="button" className="inline-flex flex-col items-start">
      <Pressable
        ref={ref}
        presser={presser}
        press={v.press}
        confirm={v.confirm}
        label={v.label || v.tooltip || ""}
        danger={danger}
        disabled={v.disabled || v.busy}
        title={v.tooltip}
        aria-label={alone ? (v.tooltip ?? v.icon) : undefined}
        aria-pressed={v.pressed}
        aria-busy={v.busy || presser.busy ? true : undefined}
        aria-keyshortcuts={v.shortcut?.key}
        on={BUTTON_ON[v.style]}
        className={cn(BUTTON_BASE, BUTTON_STYLE[v.style], v.pressed && BUTTON_ON[v.style], held && "relative overflow-hidden", v.press.tag === "open" && !to && "pointer-events-none opacity-50")}
      >
        {v.busy || presser.slow ? <Spinner /> : presser.copied ? <Check aria-hidden className="size-3.5 shrink-0" /> : <TreeIcon name={v.icon} />}
        {words}
        {v.badge !== undefined && <span className="rounded bg-foreground/10 px-1 text-[10px] tabular-nums">{v.badge}</span>}
        {held && (
          <motion.span
            data-holding=""
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-current"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: (v.shortcut?.holdMs ?? 0) / 1000, ease: "linear" }}
          />
        )}
      </Pressable>
      {presser.copied && (
        <span role="status" className="sr-only">
          コピーしました
        </span>
      )}
      <Failure error={presser.error} />
      {presser.question}
    </span>
  );
}

const LINK = "text-sm underline underline-offset-2 hover:text-foreground";

function LinkPart({ node }: { node: TreeNode<"link"> }) {
  const v = node.val;
  const presser = usePress(node, v.press);
  const to = useDestination(v.press);
  const opens = v.press.tag === "open";
  const className = cn(opens && !to ? "text-sm" : LINK, v.icon !== undefined && "inline-flex items-center gap-1");
  const words = (
    <>
      <TreeIcon name={v.icon} />
      {v.label}
    </>
  );
  if (opens) {
    return (
      <Pressable data-part="link" presser={presser} press={v.press} label={v.label} className={className} on="font-medium text-foreground">
        {words}
      </Pressable>
    );
  }
  return (
    <span data-part="link" className="inline-flex flex-col items-start">
      <Pressable presser={presser} press={v.press} label={v.label} className={cn(className, "text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50")}>
        {words}
      </Pressable>
      {presser.copied && (
        <span role="status" className="text-xs text-muted-foreground">
          コピーしました
        </span>
      )}
      <Failure error={presser.error} />
      {presser.question}
    </span>
  );
}

function MenuPart({ node }: { node: TreeNode<"menu"> }) {
  const v = node.val;
  const presser = useMenu(node);
  const [open, setOpen] = useState(false);
  return (
    <span data-part="menu" className="inline-flex flex-col items-start">
      <DropdownMenu.Root modal={false} open={open && !v.disabled} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild disabled={presser.busy}>
          <Opener look={v} fallback="メニュー" slow={presser.slow} />
        </DropdownMenu.Trigger>
        <MenuWindow align="end" node={node} presser={presser} close={() => setOpen(false)} />
      </DropdownMenu.Root>
      <Failure error={presser.error} />
      {presser.question}
    </span>
  );
}

function PopoverPart({ node }: { node: TreeNode<"popover"> }) {
  const v = node.val;
  const [open, setOpen] = useState(false);
  const opening = useSend({ tells: true });
  return (
    <span data-part="popover" className="inline-flex flex-col items-start">
      <PopoverWindow node={node} open={open} setOpen={setOpen} opening={opening.send} align="end">
        <Opener look={v} fallback="くわしく" open={open} />
      </PopoverWindow>
      <Failure error={opening.error} />
    </span>
  );
}

// ---- tabs and disclosures ----

function TabsPart({ node }: { node: TreeNode<"tabs"> }) {
  const v = node.val;
  const { state, offline } = useScope();
  const { send, error } = useSend({ tells: true });
  const [selected, setSelected] = useLook(node, v.selected);
  const tell = useTold(async (id: string) => {
    if (v.onChange === undefined || offline) return;
    state.sentLook(node.id, id);
    await send({ action: v.onChange, ...keyOf(node), value: { tag: "text", val: id } });
  });
  useBack(() => {
    if (selected !== v.selected) tell(selected);
  });
  const shown = v.tabs.find((t) => t.id === selected) ?? v.tabs[0];
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const fills = useFills(node);
  const pick = (id: string) => {
    if (id === shown?.id) return;
    setSelected(id);
    tell(id);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = v.tabs.findIndex((t) => t.id === shown?.id);
    const to = { ArrowRight: (at + 1) % v.tabs.length, ArrowLeft: (at - 1 + v.tabs.length) % v.tabs.length, Home: 0, End: v.tabs.length - 1 }[e.key];
    if (to === undefined || at < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    pick(v.tabs[to]!.id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  return (
    <div data-part="tabs" className={cn("flex min-w-0 flex-col gap-2", fills)}>
      <div ref={list} role="tablist" onKeyDown={onKeyDown} className={cn("flex gap-1 overflow-x-auto border-b border-border", fills && "shrink-0")}>
        {v.tabs.map((t) => {
          const on = t.id === shown?.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${base}-${t.id}`}
              aria-selected={on}
              aria-controls={on ? `${base} panel` : undefined}
              tabIndex={on ? 0 : -1}
              onClick={() => pick(t.id)}
              className={cn(
                "relative flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-xs transition-colors",
                "after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full",
                on ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ToneIcon icon={t.icon} plain className="size-3.5 shrink-0" />
              {t.label}
              {t.badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{t.badge}</span>}
            </button>
          );
        })}
      </div>
      <Failure error={error} />
      {shown && (
        <div role="tabpanel" id={`${base} panel`} aria-labelledby={`${base}-${shown.id}`} className={cn("min-w-0", fills && "flex min-h-0 flex-1 flex-col overflow-y-auto")}>
          {shown.child ? (
            <NodeView key={`${shown.id} ${shown.child.slot}`} node={shown.child} />
          ) : (
            <div role="status" aria-label="読んでいます" className="flex justify-center py-4 text-muted-foreground">
              <Spinner />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DisclosurePart({ node }: { node: TreeNode<"disclosure"> }) {
  const v = node.val;
  const { state, revision, offline } = useScope();
  const { send, error } = useSend({ tells: true });
  const [open, setOpen] = useLook(node, v.open);
  const tell = useTold(async (is: boolean) => {
    if (v.onToggle === undefined || offline) return;
    state.sentLook(node.id, is);
    await send({ action: v.onToggle, ...keyOf(node), value: { tag: "flag", val: is } });
  });
  useBack(() => {
    if (open !== v.open) tell(open);
  });
  const inside = useId();
  // In revision 1, the trailing things stay beside the summary however little room it has.
  const wraps = revision >= 2;
  const Chevron = open ? ChevronDown : ChevronRight;
  const summary = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? inside : undefined}
      onClick={() => {
        setOpen(!open);
        tell(!open);
      }}
      className={cn("inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground", v.trailing.length > 0 && "min-w-0 text-left")}
    >
      <Chevron className="size-3.5" aria-hidden />
      <ToneIcon icon={v.icon} className="size-3.5 shrink-0" />
      <SmallPicture src={v.image} />
      {v.summary}
    </button>
  );
  return (
    <div data-part="disclosure" className="flex min-w-0 flex-col gap-1">
      {v.trailing.length === 0 ? (
        summary
      ) : (
        <div className={cn("flex min-w-0 items-center justify-between", wraps ? "flex-wrap gap-x-2 gap-y-1" : "gap-2")}>
          {wraps ? (
            <div className={TITLE.around}>
              <div className={cn("flex", TITLE.words)}>{summary}</div>
            </div>
          ) : (
            summary
          )}
          <div className={wraps ? TITLE_TRAILING : "flex shrink-0 items-center gap-1.5"}>
            <Nodes nodes={v.trailing} />
          </div>
        </div>
      )}
      <Failure error={error} />
      {open && (
        <div id={inside} className="flex min-w-0 flex-col gap-1 pl-4.5">
          <Nodes nodes={v.children} />
        </div>
      )}
    </div>
  );
}

// ---- dialogs ----

/** The views that have a dialog, in the order they asked: the first one's shows. */
let waiting: readonly object[] = [];
const turns = new Set<() => void>();
const onTurn = (l: () => void) => {
  turns.add(l);
  return () => void turns.delete(l);
};
function setWaiting(next: readonly object[]): void {
  waiting = next;
  for (const l of [...turns]) l();
}

/** The dialog of a view, once those of the views that asked before it are gone; TreeView draws it, not its place. */
export function ViewDialog({ node }: { node: TreeNode<"dialog"> | undefined }) {
  const [me] = useState(() => ({}));
  const asks = node !== undefined;
  useEffect(() => {
    if (!asks) return;
    setWaiting([...waiting, me]);
    return () => setWaiting(waiting.filter((w) => w !== me));
  }, [asks, me]);
  const turn = useSyncExternalStore(onTurn, () => waiting[0] === me);
  return node && turn ? <OpenDialog node={node} /> : null;
}

function OpenDialog({ node }: { node: TreeNode<"dialog"> }) {
  const v = node.val;
  const guard = useGuard(node.id);
  const closing = useSend();
  const content = useRef<HTMLDivElement>(null);
  const close = () => {
    if (v.onClose !== undefined && !guard.shut()) void closing.send({ action: v.onClose, ...keyOf(node), value: NONE });
  };
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content
          // Another dialog in its place: its focus and what it holds start anew.
          key={node.id}
          ref={content}
          data-part="dialog"
          aria-describedby={undefined}
          {...guard.props}
          onOpenAutoFocus={(e) => {
            // To what is typed in, else to the dialog itself: never to a button that does something.
            e.preventDefault();
            const el = content.current;
            (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>('[data-part="field"] :is(input, textarea):not(:disabled)') ?? el)?.focus();
          }}
          onEscapeKeyDown={(e) => {
            // Closed by the plugin, which leaves it out of the tree.
            e.preventDefault();
            if (!e.repeat && !composing({ nativeEvent: e, keyCode: e.keyCode })) close();
          }}
          onInteractOutside={(e) => {
            e.preventDefault();
            if (e.type === "dismissableLayer.pointerDownOutside") close();
          }}
          className={cn(DIALOG_PANEL, EVEN, "flex flex-col gap-3 overflow-hidden", v.wide && "w-[min(64rem,calc(100vw-2rem))]")}
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="min-w-0 text-base font-semibold tracking-tight">{v.title}</Dialog.Title>
            {v.onClose !== undefined && (
              <button
                type="button"
                aria-label="閉じる"
                title="閉じる（Esc）"
                disabled={closing.busy}
                onClick={close}
                className="-mt-1 -mr-1.5 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden className="size-4" />
              </button>
            )}
          </div>
          {v.children.length > 0 && (
            <div className="-mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1 text-sm">
              <Nodes nodes={v.children} />
            </div>
          )}
          <Failure error={closing.error} />
          {v.actions.length > 0 && (
            <div className="flex shrink-0 flex-wrap justify-end gap-2">
              <Nodes nodes={v.actions} />
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const pressedParts: Parts = {
  button: ButtonPart,
  link: LinkPart,
  menu: MenuPart,
  popover: PopoverPart,
  tabs: TabsPart,
  disclosure: DisclosurePart,
  // Shown over the app by the view (ViewDialog), wherever it is in the tree.
  dialog: () => null,
};
