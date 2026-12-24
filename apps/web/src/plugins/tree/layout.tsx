// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts that lay out the others: stack, split, scroll, section, card, divider.
import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ALIGN, FILL, GAP, OVERLAY, PRESSED_OVER, TITLE, TITLE_TRAILING, TONE_BOX } from "./looks";
import { ToneIcon } from "./icons";
import { Nodes, NodeView, type Parts } from "./node";
import type { TreeNode } from "./nodes";
import { Opened } from "./opened";
import { Pressable, usePress } from "./press";
import { Failure, useScope } from "./scope";
import { useScrolled } from "./scrolled";

/** Inside the parts of a split one above the other, which scroll together: nothing in them takes the height that is left. */
const Together = createContext(false);

/**
 * In a page of the layout "full", whose margins are the page's own (parts.tsx TreePage). A split that is the whole tree
 * has them instead, and says so to the page (data-margins): in each of its parts while they are beside each other, and
 * around it while not. "under": something is over the view, which is then not as high as the page.
 */
export const FullPage = createContext<"page" | "under" | undefined>(undefined);

/** The class of a node that takes the height that is left, or undefined. */
export function useFills(node: TreeNode): string | undefined {
  const together = useContext(Together);
  return node.fills && !together ? FILL : undefined;
}

// A field takes the width that the others leave, and what a select picks is said by what is beside it.
const ROW_2 = "[&>[data-part=field]]:min-w-40 [&>[data-part=field]]:flex-1 [&>[data-part=select]>div>label]:sr-only";

// Nothing in a column is wider than it. What is a place for others, or for a text, is as wide as it whatever the `align`;
// a stack in it is so only at the start, where its `spread` needs the room.
const COLUMN_2 =
  "[&>*]:max-w-full [&>:is([data-part=section],[data-part=split],[data-part=scroll],[data-part=card],[data-part=divider],[data-part=markdown],[data-part=code],[data-part=diff],[data-part=progress],[data-part=empty],[data-part=callout],[data-part=tabs],[data-part=disclosure],[data-part=form],[data-part=field],[data-part=rows],[data-part=table],[data-part=board],[data-part=terminal],[data-part=transcript],[data-part=message-input])]:self-stretch";
const COLUMN_2_START = "[&>[data-part=stack]]:self-stretch";

function StackPart({ node }: { node: TreeNode<"stack"> }) {
  const v = node.val;
  const { revision } = useScope();
  const row = v.direction === "row";
  return (
    <div
      data-part="stack"
      className={cn(
        "flex min-w-0",
        row ? "flex-row flex-wrap" : "flex-col",
        GAP[v.gap],
        ALIGN[v.align],
        v.spread && "justify-between",
        v.spread && !row && "h-full",
        revision >= 2 && (row ? ROW_2 : cn(COLUMN_2, v.align === "start" && COLUMN_2_START)),
        useFills(node),
      )}
    >
      <Nodes nodes={v.children} />
    </div>
  );
}

/** The width of the side of a split, and the least its main part has beside it, when the plugin gives none. */
const SIDE = 288;
const MAIN_LEAST = 352;

function SplitPart({ node }: { node: TreeNode<"split"> }) {
  const v = node.val;
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const together = useContext(Together);
  const side = v.sideWidth ?? SIDE;
  const narrow = width !== undefined && width > 0 && width < side + (v.mainWidth ?? MAIN_LEAST);
  const fills = node.fills && !together;
  const both = !narrow || v.narrow === "side-above" || v.narrow === "side-below";
  const stacked = narrow && both;
  const sideFirst = narrow ? v.narrow === "side-above" : v.sideFirst;
  const { state } = useScope();
  const page = useContext(FullPage);
  const margins = page !== undefined && state.tree?.root?.id === node.id;
  const paneMargins = (second: boolean) => margins && !narrow && cn("p-4", second && "border-l border-border");
  const mainScroll = useScrolled(`${node.id} main`);
  const sideScroll = useScrolled(`${node.id} side`);
  const pane = cn("flex min-w-0 flex-col", fills && !stacked && "min-h-0 overflow-y-auto");
  const main = (!narrow || v.narrow !== "side-only") && (
    <div key="main" data-pane="main" ref={mainScroll.ref} onScroll={mainScroll.onScroll} className={cn(pane, !stacked && "flex-1", paneMargins(sideFirst))}>
      <NodeView node={v.main} />
    </div>
  );
  const aside = (!narrow || v.narrow !== "main-only") && (
    <div key="side" data-pane="side" ref={sideScroll.ref} onScroll={sideScroll.onScroll} className={cn(pane, narrow ? !stacked && "flex-1" : "shrink-0", paneMargins(!sideFirst))} style={narrow ? undefined : { width: `${side}px` }}>
      <NodeView node={v.side} />
    </div>
  );
  return (
    <div
      ref={ref}
      data-part="split"
      data-narrow={narrow ? v.narrow : undefined}
      {...(margins ? { "data-margins": "" } : {})}
      className={cn("flex w-full min-w-0 gap-4", stacked && "flex-col", fills && FILL, fills && stacked && "overflow-y-auto", margins && (narrow ? "p-4 md:p-6" : cn("gap-0", !fills && page === "page" && "min-h-[100cqh]")))}
    >
      <Together.Provider value={together || stacked}>{sideFirst ? [aside, main] : [main, aside]}</Together.Provider>
    </div>
  );
}

function ScrollPart({ node }: { node: TreeNode<"scroll"> }) {
  const { maxHeight, followEnd, child } = node.val;
  const { ref, onScroll } = useScrolled(node.id, followEnd);
  return (
    <div
      ref={ref}
      data-part="scroll"
      onScroll={onScroll}
      className={cn("min-h-0 overflow-y-auto", useFills(node))}
      style={maxHeight !== undefined ? { maxHeight: `${maxHeight}px` } : undefined}
    >
      <NodeView node={child} />
    </div>
  );
}

function SectionPart({ node }: { node: TreeNode<"section"> }) {
  const v = node.val;
  const headingId = useId();
  const { revision } = useScope();
  const heading = (
    <h3 id={headingId} className={cn("text-sm font-semibold tracking-tight", v.icon && "flex min-w-0 items-center gap-1.5")}>
      <ToneIcon icon={v.icon} />
      {v.title}
    </h3>
  );
  // In revision 1, the trailing things stay beside the title however little room it has.
  const wraps = revision >= 2 && v.trailing.length > 0;
  return (
    <section data-part="section" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <div className={cn("flex items-center justify-between", wraps ? "flex-wrap gap-x-2 gap-y-1" : "gap-2")}>
        {wraps ? (
          <div className={TITLE.around}>
            <div className={TITLE.words}>{heading}</div>
          </div>
        ) : (
          heading
        )}
        {v.trailing.length > 0 && (
          <div className={wraps ? TITLE_TRAILING : "flex shrink-0 items-center gap-1.5"}>
            <Nodes nodes={v.trailing} />
          </div>
        )}
      </div>
      <Nodes nodes={v.children} />
    </section>
  );
}

function CardPart({ node }: { node: TreeNode<"card"> }) {
  const v = node.val;
  const presser = usePress(node, v.menu ? undefined : v.press);
  const contentId = useId();
  const pressed = v.press !== undefined || v.menu !== undefined;
  const over = {
    title: v.tooltip,
    "aria-labelledby": contentId,
    "data-overlay": "" as const,
    ...(v.selected ? { "aria-current": "true" as const } : {}),
  };
  return (
    <div
      data-part="card"
      {...(pressed ? { "data-over": "" } : {})}
      title={pressed ? undefined : v.tooltip}
      className={cn(
        "min-w-0 rounded-xl border p-3",
        v.tone === "neutral" ? "border-border bg-surface" : TONE_BOX[v.tone],
        pressed && cn(PRESSED_OVER, "transition-colors hover:border-border-hover"),
        v.selected && "border-border-hover ring-1 ring-border-hover",
      )}
    >
      {v.menu ? (
        <Opened node={v.menu}>{(props) => <button type="button" {...props} {...over} className={OVERLAY} />}</Opened>
      ) : (
        v.press && <Pressable presser={presser} press={v.press} label="" className={OVERLAY} on="ring-1 ring-ring" {...over} />
      )}
      <div id={contentId} className="flex min-w-0 flex-col gap-2">
        <Nodes nodes={v.children} />
      </div>
      <Failure error={presser.error} />
      {presser.question}
    </div>
  );
}

const DividerPart = () => <hr data-part="divider" className="my-1 border-border" />;

export const layoutParts: Parts = { stack: StackPart, split: SplitPart, scroll: ScrollPart, section: SectionPart, card: CardPart, divider: DividerPart };
