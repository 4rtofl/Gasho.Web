// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The lists: rows, row, table, board.
import { useId, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { changeStored, useStored } from "@/lib/stored";
import { cn } from "@/lib/utils";
import { ToneIcon } from "./icons";
import { useFills } from "./layout";
import { itemOf, OVER_ROW, PRESSED_OVER } from "./looks";
import { Nodes, NodeView, type Parts } from "./node";
import { keyOf, type NodeVals, type TreeNode } from "./nodes";
import { Opened } from "./opened";
import { Pressable, usePress } from "./press";
import { Failure, useScope, useSend } from "./scope";
import { useScrolled } from "./scrolled";

function RowsPart({ node }: { node: TreeNode<"rows"> }) {
  const item = cn("min-w-0", itemOf(node.val.length));
  return (
    <ul data-part="rows" role="list" className="flex flex-col">
      {node.val.map((n) => (
        <li key={n.slot} className={item}>
          <NodeView node={n} />
        </li>
      ))}
    </ul>
  );
}

const ROW = "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm";

/**
 * The colours of a row, by its own press alone (a row in its children has its own): on all of it, or, in revision 1, on
 * what has the title.
 */
const LIT = "has-[>div>[aria-current=true]]:bg-surface-raised hover:has-[>div>[data-overlay]:hover]:bg-surface-hover";

function RowPart({ node }: { node: TreeNode<"row"> }) {
  const v = node.val;
  const whole = useScope().revision >= 2;
  const presser = usePress(node, v.menu ? undefined : v.press);
  const body = (
    <>
      <ToneIcon icon={v.icon} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={v.wrap ? "break-words" : "truncate"}>{v.title}</span>
        {v.subtitle !== undefined && <span className={cn("text-xs text-muted-foreground", v.wrap ? "break-words" : "truncate")}>{v.subtitle}</span>}
      </span>
    </>
  );
  // The press reaches over all of the row, under what is pressed in it.
  const over = v.menu !== undefined || v.press !== undefined;
  const pressed = cn(ROW, !whole && "hover:bg-surface-hover", "outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", OVER_ROW);
  const own = { title: v.tooltip, "data-overlay": "" as const, "aria-current": v.selected ? ("true" as const) : undefined };
  let head: ReactNode;
  if (v.menu) {
    head = (
      <Opened node={v.menu}>
        {(props) => (
          <button type="button" {...props} {...own} className={pressed}>
            {body}
          </button>
        )}
      </Opened>
    );
  } else if (v.press) {
    head = (
      <Pressable presser={presser} press={v.press} label={v.title} className={pressed} on={whole ? undefined : "bg-surface-raised"} {...own}>
        {body}
      </Pressable>
    );
  } else {
    head = (
      <div title={v.tooltip} className={ROW}>
        {body}
      </div>
    );
  }
  const line = (
    <div className={cn("flex min-w-0 items-center gap-2 rounded-lg", !whole && v.selected && "bg-surface-raised")}>
      {head}
      {v.trailing.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 pr-2">
          <Nodes nodes={v.trailing} />
        </div>
      )}
    </div>
  );
  // What is under the title starts where it does.
  const under = v.icon !== undefined ? "pr-2 pl-8" : "px-2";
  return (
    <div data-part="row" {...(over ? { "data-over": "" } : {})} className={cn("flex flex-col", over && cn(PRESSED_OVER, "rounded-lg"), whole && cn("rounded-lg", LIT, v.selected && "bg-surface-raised"))}>
      {line}
      {v.meta.length > 0 && (
        <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5 pb-1.5", under)}>
          <Nodes nodes={v.meta} />
        </div>
      )}
      {v.children.length > 0 && (
        <div className={cn("flex min-w-0 flex-col gap-1.5 pb-1.5", under)}>
          <Nodes nodes={v.children} />
        </div>
      )}
      <Failure error={presser.error} />
      {presser.question}
    </div>
  );
}

function TablePart({ node }: { node: TreeNode<"table"> }) {
  const { columns, rows } = node.val;
  const { revision } = useScope();
  return (
    <div data-part="table" className="min-w-0 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border">
            {columns.map((c, i) => (
              <th key={i} scope="col" className={cn("px-2 py-1.5 text-xs font-medium text-muted-foreground", c.numeric ? "text-right" : "text-left")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, r) => (
            <tr key={cells[0]?.slot ?? r} className="border-b border-border/60 last:border-0">
              {cells.map((cell, i) => (
                <td key={i} className={cn("px-2 py-1.5", revision >= 2 ? "align-middle" : "align-top", columns[i]?.numeric ? "text-right tabular-nums" : "text-left")}>
                  <NodeView key={cell.slot} node={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- board ----

const CARD = "application/x-gasho-card";

/** The width of a column, in pixels: its own when the plugin gives none, and the least and the most it can have. */
const WIDTH = { own: 256, least: 180, most: 720 };
const STEP = 16;

const clampWidth = (w: number) => Math.round(Math.min(WIDTH.most, Math.max(WIDTH.least, w)));

/** The widths the person gave the columns of a board, by their ids. */
type Widths = Readonly<Record<string, number>>;
const NO_WIDTHS: Widths = {};
function parseWidths(saved: unknown): Widths {
  if (typeof saved !== "object" || saved === null) return NO_WIDTHS;
  return Object.fromEntries(Object.entries(saved).flatMap(([id, w]) => (typeof w === "number" && Number.isFinite(w) ? [[id, clampWidth(w)]] : [])));
}

/** What is dragged now: the browser tells its data only once it is dropped. */
let dragged: { board: string; card: string; from: string } | undefined;

interface Spot {
  column: string;
  /** Among the cards of the column without the one that moves. */
  index: number;
  /** The card it goes beside, and on which side of it. */
  beside?: { key: string; after: boolean };
}

type Column = NodeVals["board"]["columns"][number];

/** Where a card let go at `y` in the column goes: before or after the card it is over, else the nearest one. */
function spotAt(column: Column, element: Element, target: EventTarget | null, y: number, card: string): Spot {
  const others = column.cards.filter((c) => c.key !== card);
  const end: Spot = { column: column.id, index: others.length };
  const middleBelow = (el: Element) => {
    const r = el.getBoundingClientRect();
    return y < r.top + r.height / 2;
  };
  const elements = [...element.querySelectorAll("[data-card]")].filter((el) => el.getAttribute("data-card") !== card);
  const under = target instanceof Element ? target.closest("[data-card]") : null;
  const over = under && element.contains(under) && under.getAttribute("data-card") !== card ? under : null;
  const near = over ?? (under ? null : elements.find(middleBelow));
  if (under && !over) {
    // Over itself: where it is.
    const at = column.cards.findIndex((c) => c.key === card);
    return at < 0 ? end : { column: column.id, index: at };
  }
  if (!near) return end;
  const at = others.findIndex((c) => (c.key ?? "") === near.getAttribute("data-card"));
  if (at < 0) return end;
  const after = !middleBelow(near);
  return { column: column.id, index: at + (after ? 1 : 0), beside: { key: others[at]!.key ?? "", after } };
}

function BoardPart({ node }: { node: TreeNode<"board"> }) {
  const v = node.val;
  const { state, offline } = useScope();
  const { send, going, busy, error } = useSend();
  const [over, setOver] = useState<Spot>();
  const [moving, setMoving] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const fills = useFills(node);
  const { plugin, view } = state.host;
  const widthsAt = `gasho.pluginBoard:${JSON.stringify([plugin, view, node.key ?? node.id])}`;
  const widths = useStored(widthsAt, parseWidths);
  const setWidth = (id: string, width: number | undefined) =>
    changeStored(widthsAt, parseWidths, (now) => {
      const { [id]: _, ...rest } = now;
      const next = width === undefined ? rest : { ...rest, [id]: clampWidth(width) };
      return Object.keys(next).length > 0 ? next : undefined;
    });

  // A card moved with the keys keeps the focus where it went: until it is there with it, or the person went elsewhere.
  const follow = useRef<{ card: string; to: string; index: number }>(undefined);
  useLayoutEffect(() => {
    const moved = follow.current;
    if (!moved) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(moved.card)}"]`);
    const at = document.activeElement;
    if (at !== document.body && at !== null) {
      // Drawn again before it moved: it may lose the focus yet, as long as the plugin is at it.
      const there = v.columns.find((c) => c.id === moved.to)?.cards[moved.index]?.key === moved.card;
      if (there || !going() || !el?.contains(at)) follow.current = undefined;
      return;
    }
    follow.current = undefined;
    (el?.matches("[tabindex]") ? el : el?.querySelector<HTMLElement>("a, button"))?.focus();
  }, [node]);

  // Without it, no card is moved.
  const onMove = offline ? undefined : v.onMove;
  const move = async (card: string, from: string, to: string, index: number) => {
    if (onMove === undefined || busy) return;
    const at = v.columns.find((c) => c.id === from)?.cards.findIndex((c) => c.key === card);
    if (from === to && at === index) return;
    setMoving(card);
    await send({ action: onMove, ...keyOf(node), value: { tag: "move", val: { card, fromColumn: from, toColumn: to, index } } });
    setMoving(undefined);
  };
  const byKeys = (e: KeyboardEvent, column: number, card: string) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || !e.currentTarget.contains(e.target as Element)) return;
    const from = v.columns[column]!;
    const at = from.cards.findIndex((c) => c.key === card);
    const beside = { ArrowLeft: v.columns[column - 1], ArrowRight: v.columns[column + 1] }[e.key];
    const spot = e.key === "ArrowUp" ? { to: from, index: at - 1 } : e.key === "ArrowDown" ? { to: from, index: at + 1 } : beside && { to: beside, index: Math.min(at, beside.cards.length) };
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    if (!spot || spot.index < 0 || (spot.to === from && spot.index >= from.cards.length)) return;
    follow.current = { card, to: spot.to.id, index: spot.index };
    void move(card, from.id, spot.to.id, spot.index);
  };
  const spotOf = (column: Column, e: DragEvent, card: string) => spotAt(column, e.currentTarget, e.target, e.clientY, card);
  const drop = (column: Column) => (e: DragEvent) => {
    e.preventDefault();
    setOver(undefined);
    const mine = dragged?.board === node.id ? dragged : undefined;
    dragged = undefined;
    if (mine) void move(mine.card, mine.from, column.id, spotOf(column, e, mine.card).index);
  };

  return (
    <div ref={root} data-part="board" className={cn("flex flex-col gap-1", fills)}>
      <div className={cn("flex min-w-0 gap-3 overflow-x-auto pb-1", fills && "min-h-0 flex-1")}>
        {v.columns.map((col, i) => (
          <BoardColumn
            key={col.id}
            id={`${node.id} ${col.id}`}
            column={col}
            width={widths[col.id]}
            setWidth={(w) => setWidth(col.id, w)}
            fills={fills !== undefined}
            over={over?.column === col.id}
            onDragOver={(e) => {
              if (onMove === undefined || dragged?.board !== node.id) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              const spot = spotOf(col, e, dragged.card);
              setOver((o) => (JSON.stringify(o) === JSON.stringify(spot) ? o : spot));
            }}
            onDragLeave={(e) => {
              if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver((o) => (o?.column === col.id ? undefined : o));
            }}
            onDrop={drop(col)}
          >
            {col.cards.map((c) => {
              const movable = onMove !== undefined && c.key !== undefined;
              const framed = c.is("card");
              // A card that is pressed takes the focus itself.
              const focusable = c.is("card") && (c.val.press !== undefined || c.val.menu !== undefined);
              const beside = over?.column === col.id && over.beside?.key === c.key && c.key !== undefined ? (over.beside!.after ? "after" : "before") : undefined;
              return (
                <div
                  key={c.slot}
                  data-card={c.key ?? ""}
                  data-drop={beside}
                  draggable={movable}
                  tabIndex={movable && !focusable ? 0 : undefined}
                  aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" : undefined}
                  onKeyDown={movable ? (e) => byKeys(e, i, c.key!) : undefined}
                  onDragStart={(e) => {
                    if (!movable) return;
                    dragged = { board: node.id, card: c.key!, from: col.id };
                    e.dataTransfer.setData(CARD, JSON.stringify({ card: c.key, from: col.id }));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    dragged = undefined;
                    setOver(undefined);
                  }}
                  className={cn(
                    framed ? "rounded-xl" : "rounded-lg border border-border bg-surface p-2",
                    movable && "cursor-grab outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
                    moving === c.key && c.key !== undefined && "opacity-60",
                    beside === "before" && "shadow-[0_-2px_0_0_var(--color-ring)]",
                    beside === "after" && "shadow-[0_2px_0_0_var(--color-ring)]",
                    itemOf(col.cards.length),
                  )}
                >
                  <NodeView node={c} />
                </div>
              );
            })}
          </BoardColumn>
        ))}
      </div>
      <Failure error={error} />
    </div>
  );
}

interface ColumnProps {
  id: string;
  column: Column;
  /** What the person made it; undefined: what the plugin gives, or the app's own. */
  width: number | undefined;
  setWidth: (width: number | undefined) => void;
  /** As high as the board, its cards scrolling in it. */
  fills: boolean;
  /** A card is over it. */
  over: boolean;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  children: ReactNode;
}

function BoardColumn({ id, column, width, setWidth, fills, over, children, ...drops }: ColumnProps) {
  const { ref, onScroll } = useScrolled(id);
  const dragging = useRef<{ x: number; width: number }>(undefined);
  const [dragWidth, setDragWidth] = useState<number>();
  const shown = dragWidth ?? width ?? (column.width !== undefined ? clampWidth(column.width) : undefined);
  const now = shown ?? WIDTH.own;
  const hintId = useId();
  const title = (
    <h4 title={column.hint} aria-describedby={column.hint !== undefined ? hintId : undefined} className={cn("flex items-center justify-between px-1 text-xs font-medium text-muted-foreground", column.trailing.length > 0 && "min-w-0 flex-1 gap-1.5")}>
      {column.icon ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <ToneIcon icon={column.icon} className="size-3.5 shrink-0" />
          {column.title}
        </span>
      ) : (
        column.title
      )}
      <span className="tabular-nums">{column.count ?? column.cards.length}</span>
    </h4>
  );
  const edge = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.focus();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragging.current = { x: e.clientX, width: now };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (dragging.current) setDragWidth(clampWidth(dragging.current.width + e.clientX - dragging.current.x));
    },
    onPointerUp: () => {
      if (dragging.current && dragWidth !== undefined) setWidth(dragWidth);
      dragging.current = undefined;
      setDragWidth(undefined);
    },
    onPointerCancel: () => {
      dragging.current = undefined;
      setDragWidth(undefined);
    },
    onDoubleClick: () => setWidth(undefined),
    onKeyDown: (e: KeyboardEvent) => {
      const by = { ArrowRight: STEP, ArrowLeft: -STEP }[e.key];
      if (by === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      setWidth(clampWidth(now + by * (e.shiftKey ? 4 : 1)));
    },
  };
  return (
    <section
      role="region"
      aria-label={column.title}
      data-column={column.id}
      {...drops}
      style={shown !== undefined ? { width: `${shown}px` } : undefined}
      className={cn("relative flex w-64 shrink-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised/40 p-2", over && "border-border-hover bg-surface-raised", fills && "max-h-full min-h-0")}
    >
      {column.trailing.length > 0 ? (
        <div className="flex min-w-0 items-center gap-1.5">
          {title}
          <Nodes nodes={column.trailing} />
        </div>
      ) : (
        title
      )}
      {column.hint !== undefined && (
        <span id={hintId} className="sr-only">
          {column.hint}
        </span>
      )}
      {fills ? (
        <div ref={ref} onScroll={onScroll} className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 py-0.5">
          {children}
        </div>
      ) : (
        children
      )}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`「${column.title}」の幅`}
        aria-valuenow={now}
        aria-valuemin={WIDTH.least}
        aria-valuemax={WIDTH.most}
        tabIndex={0}
        {...edge}
        className="absolute inset-y-2 -right-2 w-2.5 cursor-col-resize touch-none rounded-full outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:rounded-full after:transition-colors hover:after:bg-border-hover focus-visible:after:bg-ring"
      />
    </section>
  );
}

export const listParts: Parts = { rows: RowsPart, row: RowPart, table: TablePart, board: BoardPart };
