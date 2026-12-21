// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree of a plugin's view (plugin API 2, interface `parts` revision 1, 4rtofl/Gasho.Web#385), drawn with Gasho's
// own parts in the look of the plugins' screens of plugin API 1 (the SDK's Popover, Markdown, Terminal, Transcript,
// MessageInput). The screen runs no code of the plugin: what the person presses, sends, moves or drops goes to the
// plugin's handle as a ui-event (`onEvent`); switching tabs, opening a disclosure or a group and typing stay in the
// screen. What the person typed, the tab picked and what is open are kept by the node's key (by its place when it has
// none) across renders, as long as the plugin keeps the value it gave the same. A part of a newer revision shows as one
// this screen cannot draw, and the rest of the tree is drawn.
import { AlertDialog, DropdownMenu } from "radix-ui";
import { ChevronDown, ChevronRight, LoaderCircle } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from "react";
import type { PluginEventValue, PluginFieldValue, PluginPart, PluginTree, PluginUiEvent } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL, MENU, MENU_ITEM } from "@/components/dialog-styles";
import { GitHubMarkdown } from "@/components/markdown";
import { Switch } from "@/components/ui/switch";
import { relativeTime } from "@/lib/format";
import { useAppSelector } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { MessageInput, Transcript } from "../conversation";
import { Terminal } from "../terminal";
import { TreeIcon } from "./icons";
import { childrenOf, knownPart, PART_TAGS, REVISION, treeProblem } from "./schema";

export { PART_TAGS, REVISION };

/** What a node of a part of a newer revision shows. */
export const UNKNOWN_PART = "この部品は、この版の Gasho では出せません";

/** How long a field with on-change waits after the last key before it sends its text. */
const TYPING_MS = 500;

export interface TreeViewProps {
  tree: PluginTree;
  /** Sends what the person did to the view's handle; a rejection is shown by what was pressed. */
  onEvent: (event: PluginUiEvent) => void | Promise<void>;
  className?: string;
}

/** What a node keeps across renders: the value it was given (`base`) and what the person made of it. */
interface Kept {
  base: unknown;
  value: unknown;
}

interface TreeScope {
  tree: PluginTree;
  send: (event: PluginUiEvent) => Promise<void>;
  kept: Map<string, Kept>;
}

const Scope = createContext<TreeScope | undefined>(undefined);

function useScope(): TreeScope {
  const s = useContext(Scope);
  if (!s) throw new Error("a part of a plugin's tree is drawn outside it");
  return s;
}

/** Where a node keeps what it keeps: its key, else its place in the tree. */
const keptId = (tree: PluginTree, id: number) => tree.nodes[id]?.key ?? `#${id}`;

/** The key an event from node `id` carries: none for a node without one. */
const keyOf = (tree: PluginTree, id: number): { key?: string } => {
  const key = tree.nodes[id]?.key;
  return key !== undefined ? { key } : {};
};

/**
 * The value of a node the person may change (a field's text, a tab, whether a disclosure is open): `base` as the
 * plugin gives it, until the person changes it; a new `base` from the plugin takes the place of what they made of it.
 */
function useKept<T>(id: number, base: T): [T, (value: T) => void] {
  const { tree, kept } = useScope();
  const at = keptId(tree, id);
  const [, redraw] = useState(0);
  const cur = kept.get(at);
  const value = cur && Object.is(cur.base, base) ? (cur.value as T) : base;
  const set = useCallback(
    (v: T) => {
      kept.set(at, { base, value: v });
      redraw((n) => n + 1);
    },
    [kept, at, base],
  );
  return [value, set];
}

/** What a node may send, and whether its event is being handled or failed. */
function useSend(): { send: (event: PluginUiEvent) => Promise<void>; busy: boolean; error?: string } {
  const scope = useScope();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const send = useCallback(
    async (event: PluginUiEvent) => {
      setBusy(true);
      setError(undefined);
      try {
        await scope.send(event);
      } catch (e) {
        if (alive.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [scope],
  );
  return { send, busy, ...(error !== undefined ? { error } : {}) };
}

const NONE: PluginEventValue = { tag: "none" };

/** A plugin's view, from its tree. */
export function TreeView({ tree, onEvent, className }: TreeViewProps) {
  const problem = useMemo(() => treeProblem(tree), [tree]);
  const kept = useRef(new Map<string, Kept>());
  const latest = useRef(onEvent);
  latest.current = onEvent;
  const scope = useMemo<TreeScope>(() => ({ tree, kept: kept.current, send: async (e) => latest.current(e) }), [tree]);
  useEffect(() => {
    if (problem) console.error(`gasho: a plugin's tree cannot be drawn: ${problem}`);
  }, [problem]);
  if (problem) return <p className={cn("text-xs text-red-400", className)}>プラグインの画面を描けませんでした。</p>;
  // A tree with no nodes shows nothing.
  if (tree.nodes.length === 0) return null;
  return (
    <Scope.Provider value={scope}>
      <div data-gasho-tree="" className={cn("min-w-0 text-sm text-foreground", className)}>
        <NodeView id={tree.nodes.length - 1} />
      </div>
    </Scope.Provider>
  );
}

function Nodes({ ids }: { ids: number[] }) {
  return (
    <>
      {ids.map((id) => (
        <NodeView key={id} id={id} />
      ))}
    </>
  );
}

function NodeView({ id }: { id: number }) {
  const { tree } = useScope();
  const node = tree.nodes[id];
  if (!node) return null;
  const part = node.part as PluginPart | { tag: string };
  if (!knownPart(part)) return <Unknown />;
  return <PartView id={id} part={part} />;
}

function Unknown() {
  return (
    <div data-part="unknown" className="rounded-lg border border-dashed border-border px-2.5 py-1.5 text-xs text-muted-foreground">
      {UNKNOWN_PART}
    </div>
  );
}

// ---- the looks: tones, gaps, buttons ----

const TONE_TEXT: Record<string, string> = {
  neutral: "",
  accent: "text-sky-600 dark:text-sky-400",
  success: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
};

const TONE_SOFT: Record<string, string> = {
  neutral: "bg-surface-raised text-muted-foreground",
  accent: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  danger: "bg-red-500/10 text-red-600 dark:text-red-400",
};

const TONE_BOX: Record<string, string> = {
  neutral: "border-border bg-surface-raised/50",
  accent: "border-sky-500/30 bg-sky-500/5",
  success: "border-emerald-500/30 bg-emerald-500/5",
  warning: "border-amber-500/30 bg-amber-500/5",
  danger: "border-red-500/30 bg-red-500/5",
};

const GAP: Record<string, string> = { none: "gap-0", small: "gap-1", medium: "gap-2", large: "gap-4" };
const ALIGN: Record<string, string> = { start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch" };

// As the buttons in the plugins' popups and panels (Word Meaning's, the SDK's PANEL_BUTTON).
const BUTTON_BASE =
  "inline-flex items-center gap-1.5 rounded-md text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
const BUTTON_STYLE: Record<string, string> = {
  primary: "bg-primary px-2.5 py-1 text-primary-foreground hover:opacity-90",
  secondary: "border border-border px-2.5 py-1 hover:border-border-hover hover:bg-surface-raised",
  ghost: "px-2 py-1 hover:bg-accent hover:text-accent-foreground [&>svg]:text-muted-foreground",
  danger: "px-2.5 py-1 text-red-600 hover:bg-red-500/10 dark:text-red-400",
};

const FIELD = "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-border-hover";

function Failure({ error }: { error?: string }) {
  if (error === undefined) return null;
  return <p className="px-1 pt-0.5 text-xs text-red-600 dark:text-red-400">{error}</p>;
}

// ---- the parts ----

function PartView({ id, part }: { id: number; part: PluginPart }) {
  switch (part.tag) {
    case "stack": {
      const v = part.val;
      return (
        <div
          data-part="stack"
          className={cn("flex min-w-0", v.direction === "row" ? "flex-row flex-wrap" : "flex-col", GAP[v.gap], ALIGN[v.align], v.spread && "justify-between", v.spread && v.direction === "column" && "h-full")}
        >
          <Nodes ids={v.children} />
        </div>
      );
    }
    case "scroll":
      return (
        <div data-part="scroll" className="min-h-0 overflow-y-auto" style={part.val.maxHeight !== undefined ? { maxHeight: `${part.val.maxHeight}px` } : undefined}>
          <NodeView id={part.val.child} />
        </div>
      );
    case "section":
      return <SectionPart id={id} part={part.val} />;
    case "divider":
      return <hr data-part="divider" className="my-1 border-border" />;
    case "text":
      return <TextPart part={part.val} />;
    case "markdown":
      return (
        <div data-part="markdown" className="min-w-0">
          <GitHubMarkdown text={part.val} />
        </div>
      );
    case "code":
      return <CodePart id={id} part={part.val} />;
    case "diff":
      return <DiffPart text={part.val} />;
    case "image":
      return <ImagePart part={part.val} />;
    case "badge":
      return (
        <span data-part="badge" className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-none font-medium tabular-nums", TONE_SOFT[part.val.tone])}>
          <TreeIcon name={part.val.icon} className="size-3 shrink-0" />
          {part.val.label}
        </span>
      );
    case "icon":
      return <TreeIcon name={part.val} className="size-4 shrink-0 text-muted-foreground" />;
    case "time":
      return <TimePart at={part.val.at} format={part.val.format} />;
    case "progress":
      return <ProgressPart label={part.val.label} value={part.val.value} />;
    case "empty":
      return (
        <div data-part="empty" className="flex flex-col items-center gap-1 px-3 py-6 text-center">
          <p className="font-medium">{part.val.title}</p>
          {part.val.body !== undefined && <p className="text-xs text-muted-foreground">{part.val.body}</p>}
          {part.val.action !== undefined && (
            <div className="mt-2">
              <NodeView id={part.val.action} />
            </div>
          )}
        </div>
      );
    case "callout":
      return (
        <div data-part="callout" role="note" className={cn("flex flex-col gap-1 rounded-xl border px-3 py-2", TONE_BOX[part.val.tone])}>
          {part.val.title !== undefined && <p className={cn("text-sm font-medium", TONE_TEXT[part.val.tone])}>{part.val.title}</p>}
          <p className="text-sm whitespace-pre-wrap">{part.val.body}</p>
          {part.val.actions.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Nodes ids={part.val.actions} />
            </div>
          )}
        </div>
      );
    case "button":
      return <ButtonPart id={id} part={part.val} />;
    case "link":
      return /^https:\/\//i.test(part.val.url) ? (
        <a data-part="link" href={part.val.url} target="_blank" rel="noopener noreferrer" className="text-sm underline underline-offset-2 hover:text-foreground">
          {part.val.label}
        </a>
      ) : (
        <span data-part="link" className="text-sm">
          {part.val.label}
        </span>
      );
    case "menu":
      return <MenuPart id={id} part={part.val} />;
    case "tabs":
      return <TabsPart id={id} part={part.val} />;
    case "disclosure":
      return <DisclosurePart id={id} part={part.val} />;
    case "form":
      return <FormPart id={id} part={part.val} />;
    case "field":
      return <FieldPart id={id} part={part.val} />;
    case "select":
      return <SelectPart id={id} part={part.val} />;
    case "checkbox":
      return <CheckboxPart id={id} part={part.val} />;
    case "rows":
      return (
        <ul data-part="rows" role="list" className="flex flex-col">
          {part.val.map((c) => (
            <li key={c} className="min-w-0">
              <NodeView id={c} />
            </li>
          ))}
        </ul>
      );
    case "row":
      return <RowPart id={id} part={part.val} />;
    case "table":
      return (
        <div data-part="table" className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                {part.val.columns.map((c, i) => (
                  <th key={i} scope="col" className={cn("px-2 py-1.5 text-xs font-medium text-muted-foreground", c.numeric ? "text-right" : "text-left")}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {part.val.rows.map((row, r) => (
                <tr key={r} className="border-b border-border/60 last:border-0">
                  {row.map((cell, i) => (
                    <td key={i} className={cn("px-2 py-1.5 align-top", part.val.columns[i]?.numeric ? "text-right tabular-nums" : "text-left")}>
                      <NodeView id={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "board":
      return <BoardPart part={part.val} id={id} />;
    case "terminal":
      return (
        <div data-part="terminal" className="h-72 min-h-0">
          <Terminal machine={part.val.machine} sessionId={part.val.sessionId} className="h-full" />
        </div>
      );
    case "transcript":
      return (
        <div data-part="transcript" className="h-96 min-h-0">
          <Transcript machine={part.val.machine} sessionId={part.val.sessionId} />
        </div>
      );
    case "message-input":
      return (
        <div data-part="message-input">
          <MessageInput machine={part.val.session.machine} sessionId={part.val.session.sessionId} {...(part.val.placeholder !== undefined ? { placeholder: part.val.placeholder } : {})} />
        </div>
      );
    case "group":
      return <GroupPart id={id} part={part.val} />;
    case "session-item":
      return <SessionItem machine={part.val.machine} sessionId={part.val.sessionId} />;
    case "worktree-item":
      return <WorktreeItem machine={part.val.machine} path={part.val.path} />;
  }
}

type Val<T extends PluginPart["tag"]> = Extract<PluginPart, { tag: T }> extends { val: infer V } ? V : never;

function SectionPart({ id, part }: { id: number; part: Val<"section"> }) {
  const headingId = useId();
  return (
    <section data-part="section" aria-labelledby={headingId} data-node={id} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold tracking-tight">
          {part.title}
        </h3>
        {part.trailing.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Nodes ids={part.trailing} />
          </div>
        )}
      </div>
      <Nodes ids={part.children} />
    </section>
  );
}

const TEXT_STYLE: Record<string, string> = {
  normal: "text-sm",
  muted: "text-sm text-muted-foreground",
  strong: "text-sm font-semibold",
  small: "text-xs text-muted-foreground",
  heading: "text-base font-semibold tracking-tight",
};

function TextPart({ part }: { part: Val<"text"> }) {
  const style = part.maxLines !== undefined ? ({ "--lines": String(part.maxLines) } as CSSProperties) : undefined;
  const className = cn(
    "leading-relaxed break-words whitespace-pre-wrap",
    TEXT_STYLE[part.style],
    TONE_TEXT[part.tone],
    part.maxLines !== undefined && "line-clamp-(--lines)",
    part.selectable && "select-text",
  );
  if (part.style === "heading") {
    return (
      <h3 data-part="text" className={className} style={style}>
        {part.text}
      </h3>
    );
  }
  return (
    <p data-part="text" className={className} style={style}>
      {part.text}
    </p>
  );
}

function CodePart({ id, part }: { id: number; part: Val<"code"> }) {
  const [open, setOpen] = useKept(id, false);
  const lines = part.text.split("\n");
  const folded = part.maxLines !== undefined && !open && lines.length > part.maxLines;
  const shown = folded ? lines.slice(0, part.maxLines).join("\n") : part.text;
  return (
    <div data-part="code" className="min-w-0">
      <pre className="overflow-x-auto rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs leading-relaxed">
        <code {...(part.language !== undefined ? { "data-language": part.language } : {})}>{shown}</code>
      </pre>
      {folded && (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
          残り {lines.length - (part.maxLines ?? 0)} 行を表示
        </button>
      )}
    </div>
  );
}

function DiffPart({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <pre data-part="diff" className="overflow-x-auto rounded-lg border border-border bg-background py-1 font-mono text-xs leading-relaxed">
      {lines.map((line, i) => {
        const kind = line.startsWith("@@") ? "hunk" : line.startsWith("+") && !line.startsWith("+++") ? "add" : line.startsWith("-") && !line.startsWith("---") ? "remove" : "context";
        return (
          <span
            key={i}
            data-line={kind}
            className={cn(
              "block px-3",
              kind === "add" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
              kind === "remove" && "bg-red-500/10 text-red-700 dark:text-red-300",
              kind === "hunk" && "text-sky-600 dark:text-sky-400",
            )}
          >
            {line}
          </span>
        );
      })}
    </pre>
  );
}

/** An https URL, or a data: URL of an image of a kind any browser draws. */
const IMAGE_SRC = /^(https:\/\/|data:image\/(png|jpeg|gif|webp)[;,])/i;

function ImagePart({ part }: { part: Val<"image"> }) {
  if (!IMAGE_SRC.test(part.src)) {
    return (
      <span data-part="image" className="text-xs text-muted-foreground">
        {part.alt}
      </span>
    );
  }
  return <img data-part="image" src={part.src} alt={part.alt} loading="lazy" className="h-auto max-w-full rounded-lg" style={part.maxWidth !== undefined ? { maxWidth: `${part.maxWidth}px` } : undefined} />;
}

function TimePart({ at, format }: { at: number; format: Val<"time">["format"] }) {
  const now = useNow();
  const d = new Date(at);
  let text: string;
  switch (format) {
    case "relative":
      text = relativeTime(at, now);
      break;
    case "date":
      text = d.toLocaleDateString("ja-JP");
      break;
    case "date-time":
      text = d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
      break;
    case "time-of-day":
      text = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
      break;
  }
  return (
    <time data-part="time" dateTime={d.toISOString()} title={d.toLocaleString("ja-JP")} className="text-xs text-muted-foreground tabular-nums">
      {text}
    </time>
  );
}

function ProgressPart({ label, value }: { label: string | undefined; value: number | undefined }) {
  if (value === undefined) {
    return (
      <div data-part="progress" role="status" className="flex items-center gap-1.5 px-2 py-1 text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
        {label}
      </div>
    );
  }
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div data-part="progress" className="flex flex-col gap-1">
      {label !== undefined && <span className="text-xs text-muted-foreground">{label}</span>}
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 overflow-hidden rounded-full bg-surface-raised">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ButtonPart({ id, part }: { id: number; part: Val<"button"> }) {
  const { tree } = useScope();
  const { send, busy, error } = useSend();
  const [asking, setAsking] = useState(false);
  const fire = () => void send({ action: part.action, ...keyOf(tree, id), value: NONE });
  return (
    <span data-part="button" className="inline-flex flex-col items-start">
      <button
        type="button"
        disabled={part.disabled || busy}
        aria-label={part.label === "" ? part.icon : undefined}
        title={part.label === "" ? part.icon : undefined}
        onClick={() => (part.confirm !== undefined ? setAsking(true) : fire())}
        className={cn(BUTTON_BASE, BUTTON_STYLE[part.style])}
      >
        <TreeIcon name={part.icon} />
        {part.label}
      </button>
      <Failure error={error} />
      {part.confirm !== undefined && (
        <AlertDialog.Root open={asking} onOpenChange={setAsking}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className={DIALOG_OVERLAY} />
            <AlertDialog.Content className={DIALOG_PANEL}>
              <AlertDialog.Title className="text-base font-semibold tracking-tight">{part.label || "確かめる"}</AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">{part.confirm}</AlertDialog.Description>
              <div className="mt-5 flex justify-end gap-2">
                <AlertDialog.Cancel className={BUTTON_SECONDARY}>やめる</AlertDialog.Cancel>
                <AlertDialog.Action className={part.style === "danger" ? cn(BUTTON_PRIMARY, "bg-red-600 text-white") : BUTTON_PRIMARY} onClick={fire}>
                  {part.label || "続ける"}
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}
    </span>
  );
}

function MenuPart({ id, part }: { id: number; part: Val<"menu"> }) {
  const { tree } = useScope();
  const { send, busy, error } = useSend();
  return (
    <span data-part="menu" className="inline-flex flex-col items-start">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          disabled={busy}
          aria-label={part.label === "" ? (part.icon ?? "メニュー") : undefined}
          className={cn(BUTTON_BASE, part.label === "" ? "p-1 hover:bg-surface-raised" : BUTTON_STYLE.secondary)}
        >
          <TreeIcon name={part.icon ?? (part.label === "" ? "ellipsis" : undefined)} />
          {part.label}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12} className={MENU}>
            {part.items.map((item, i) => (
              <DropdownMenu.Item
                key={i}
                disabled={item.disabled}
                onSelect={() => void send({ action: item.action, ...keyOf(tree, id), value: NONE })}
                className={cn(MENU_ITEM, item.danger && "text-red-600 dark:text-red-400")}
              >
                <TreeIcon name={item.icon} />
                {item.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Failure error={error} />
    </span>
  );
}

function TabsPart({ id, part }: { id: number; part: Val<"tabs"> }) {
  const { tree } = useScope();
  const { send } = useSend();
  const [selected, setSelected] = useKept(id, part.selected);
  const shown = part.tabs.find((t) => t.id === selected) ?? part.tabs[0];
  const base = useId();
  return (
    <div data-part="tabs" className="flex min-w-0 flex-col gap-2">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border">
        {part.tabs.map((t) => {
          const on = t.id === shown?.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${base}-${t.id}`}
              aria-selected={on}
              onClick={() => {
                if (on) return;
                setSelected(t.id);
                if (part.onChange !== undefined) void send({ action: part.onChange, ...keyOf(tree, id), value: { tag: "text", val: t.id } });
              }}
              className={cn(
                "relative flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-xs transition-colors",
                "after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full",
                on ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {t.badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{t.badge}</span>}
            </button>
          );
        })}
      </div>
      {shown && (
        <div role="tabpanel" aria-labelledby={`${base}-${shown.id}`} className="min-w-0">
          <NodeView id={shown.child} />
        </div>
      )}
    </div>
  );
}

function DisclosurePart({ id, part }: { id: number; part: Val<"disclosure"> }) {
  const [open, setOpen] = useKept(id, part.open);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div data-part="disclosure" className="flex min-w-0 flex-col gap-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <Chevron className="size-3.5" aria-hidden />
        {part.summary}
      </button>
      {open && (
        <div className="flex min-w-0 flex-col gap-1 pl-4.5">
          <Nodes ids={part.children} />
        </div>
      )}
    </div>
  );
}

// ---- forms ----

/** The controls of a form, under the node `id`, in the order they show: what its event carries. */
function formValues(tree: PluginTree, kept: Map<string, Kept>, id: number): [string, PluginFieldValue][] {
  const out: [string, PluginFieldValue][] = [];
  const walk = (n: number) => {
    const node = tree.nodes[n];
    if (!node || !knownPart(node.part)) return;
    const part = node.part;
    const k = kept.get(keptId(tree, n));
    const value = <T,>(base: T): T => (k && Object.is(k.base, base) ? (k.value as T) : base);
    if (part.tag === "field") out.push([part.val.name, { tag: "text", val: value(part.val.value) }]);
    else if (part.tag === "select") out.push([part.val.name, { tag: "text", val: value(part.val.value) }]);
    else if (part.tag === "checkbox") out.push([part.val.name, { tag: "flag", val: value(part.val.checked) }]);
    // A form in a form sends its own.
    else if (part.tag !== "form") for (const c of childrenOf(part)) walk(c);
  };
  for (const c of childrenOf(tree.nodes[id]!.part as PluginPart)) walk(c);
  return out;
}

function FormPart({ id, part }: { id: number; part: Val<"form"> }) {
  const { tree, kept } = useScope();
  const { send, busy, error } = useSend();
  return (
    <form
      data-part="form"
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        void send({ action: part.action, ...keyOf(tree, id), value: { tag: "form", val: formValues(tree, kept, id) } });
      }}
    >
      <Nodes ids={part.children} />
      <div className="flex flex-col items-start">
        <button type="submit" disabled={busy} className={cn(BUTTON_BASE, BUTTON_STYLE.primary)}>
          {part.submitLabel}
        </button>
        <Failure error={error} />
      </div>
    </form>
  );
}

function Labelled({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function FieldPart({ id, part }: { id: number; part: Val<"field"> }) {
  const { tree } = useScope();
  const { send } = useSend();
  const [text, setText] = useKept(id, part.value);
  const inputId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = (v: string) => {
    setText(v);
    if (part.onChange === undefined) return;
    const action = part.onChange;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send({ action, ...keyOf(tree, id), value: { tag: "text", val: v } }), TYPING_MS);
  };
  const common = { id: inputId, name: part.name, value: text, placeholder: part.placeholder, className: FIELD };
  return (
    <div data-part="field">
      <Labelled id={inputId} label={part.label}>
        {part.kind === "multiline" ? (
          <textarea {...common} rows={3} onChange={(e) => change(e.currentTarget.value)} className={cn(FIELD, "resize-y")} />
        ) : (
          <input {...common} type={part.kind === "number" ? "number" : part.kind === "search" ? "search" : "text"} onChange={(e) => change(e.currentTarget.value)} />
        )}
      </Labelled>
    </div>
  );
}

function SelectPart({ id, part }: { id: number; part: Val<"select"> }) {
  const { tree } = useScope();
  const { send } = useSend();
  const [value, setValue] = useKept(id, part.value);
  const inputId = useId();
  return (
    <div data-part="select">
      <Labelled id={inputId} label={part.label}>
        <select
          id={inputId}
          name={part.name}
          value={value}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setValue(v);
            if (part.onChange !== undefined) void send({ action: part.onChange, ...keyOf(tree, id), value: { tag: "text", val: v } });
          }}
          className={FIELD}
        >
          {part.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Labelled>
    </div>
  );
}

function CheckboxPart({ id, part }: { id: number; part: Val<"checkbox"> }) {
  const { tree } = useScope();
  const { send } = useSend();
  const [checked, setChecked] = useKept(id, part.checked);
  const inputId = useId();
  const change = (v: boolean) => {
    setChecked(v);
    if (part.onChange !== undefined) void send({ action: part.onChange, ...keyOf(tree, id), value: { tag: "flag", val: v } });
  };
  return (
    <div data-part="checkbox" className="flex items-center gap-2">
      {part.switch ? (
        <Switch id={inputId} checked={checked} onCheckedChange={change} />
      ) : (
        <input id={inputId} type="checkbox" name={part.name} checked={checked} onChange={(e) => change(e.currentTarget.checked)} className="size-4 accent-foreground" />
      )}
      <label htmlFor={inputId} className="text-sm">
        {part.label}
      </label>
    </div>
  );
}

// ---- lists ----

function RowPart({ id, part }: { id: number; part: Val<"row"> }) {
  const { tree } = useScope();
  const { send, busy, error } = useSend();
  const body = (
    <>
      <TreeIcon name={part.icon} className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{part.title}</span>
        {part.subtitle !== undefined && <span className="truncate text-xs text-muted-foreground">{part.subtitle}</span>}
      </span>
    </>
  );
  const ROW = "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm";
  return (
    <div data-part="row" className="flex flex-col">
      <div className={cn("flex min-w-0 items-center gap-2 rounded-lg", part.selected && "bg-surface-raised")}>
        {part.action !== undefined ? (
          <button
            type="button"
            disabled={busy}
            aria-current={part.selected ? "true" : undefined}
            onClick={() => part.action !== undefined && void send({ action: part.action, ...keyOf(tree, id), value: NONE })}
            className={cn(ROW, "hover:bg-surface-hover disabled:opacity-50")}
          >
            {body}
          </button>
        ) : (
          <div className={ROW}>{body}</div>
        )}
        {part.trailing.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5 pr-2">
            <Nodes ids={part.trailing} />
          </div>
        )}
      </div>
      <Failure error={error} />
    </div>
  );
}

const CARD = "application/x-gasho-card";
const REF = "application/x-gasho-ref";

function BoardPart({ id, part }: { id: number; part: Val<"board"> }) {
  const { tree } = useScope();
  const { send, error } = useSend();
  const [over, setOver] = useState<string>();
  const onMove = part.onMove;
  const drop = (column: string) => (e: DragEvent) => {
    e.preventDefault();
    setOver(undefined);
    if (onMove === undefined) return;
    let moved: { card: string; from: string } | undefined;
    try {
      moved = JSON.parse(e.dataTransfer.getData(CARD)) as { card: string; from: string };
    } catch {
      return;
    }
    const to = part.columns.find((c) => c.id === column);
    if (!to || typeof moved?.card !== "string") return;
    // At the end of the column it is dropped in.
    const others = to.cards.filter((c) => tree.nodes[c]?.key !== moved.card).length;
    void send({ action: onMove, ...keyOf(tree, id), value: { tag: "move", val: { card: moved.card, fromColumn: moved.from, toColumn: column, index: others } } });
  };
  return (
    <div data-part="board" className="flex flex-col gap-1">
      <div className="flex min-w-0 gap-3 overflow-x-auto pb-1">
        {part.columns.map((col) => {
          const titleId = `${id}-${col.id}`;
          return (
            <section
              key={col.id}
              role="region"
              aria-label={col.title}
              aria-labelledby={undefined}
              data-column={titleId}
              onDragOver={(e) => {
                if (onMove === undefined) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(col.id);
              }}
              onDragLeave={() => setOver((o) => (o === col.id ? undefined : o))}
              onDrop={drop(col.id)}
              className={cn("flex w-64 shrink-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised/40 p-2", over === col.id && "border-border-hover bg-surface-raised")}
            >
              <h4 className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                {col.title}
                <span className="tabular-nums">{col.cards.length}</span>
              </h4>
              {col.cards.map((c) => {
                const key = tree.nodes[c]?.key;
                const movable = onMove !== undefined && key !== undefined;
                return (
                  <div
                    key={c}
                    data-card={key ?? ""}
                    draggable={movable}
                    onDragStart={(e) => {
                      if (!movable) return;
                      e.dataTransfer.setData(CARD, JSON.stringify({ card: key, from: col.id }));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className={cn("rounded-lg border border-border bg-surface p-2", movable && "cursor-grab active:cursor-grabbing")}
                  >
                    <NodeView id={c} />
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <Failure error={error} />
    </div>
  );
}

// ---- the sidebar's lists ----

function GroupPart({ id, part }: { id: number; part: Val<"group"> }) {
  const { tree } = useScope();
  const { send, error } = useSend();
  const [collapsed, setCollapsed] = useKept(id, part.collapsed);
  const [over, setOver] = useState(false);
  const titleId = useId();
  const onDrop = part.onDrop;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <div
      data-part="group"
      role="group"
      aria-labelledby={titleId}
      onDragOver={(e) => {
        if (onDrop === undefined) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (onDrop === undefined) return;
        let dropped: unknown;
        try {
          dropped = JSON.parse(e.dataTransfer.getData(REF));
        } catch {
          return;
        }
        const d = dropped as { tag?: string; val?: Record<string, unknown> };
        if (d.tag === "session" && typeof d.val?.machine === "string" && typeof d.val.sessionId === "string") {
          void send({ action: onDrop, ...keyOf(tree, id), value: { tag: "drop", val: { tag: "session", val: { machine: d.val.machine, sessionId: d.val.sessionId } } } });
        } else if (d.tag === "worktree" && typeof d.val?.machine === "string" && typeof d.val.path === "string") {
          void send({ action: onDrop, ...keyOf(tree, id), value: { tag: "drop", val: { tag: "worktree", val: { machine: d.val.machine, path: d.val.path } } } });
        }
      }}
      className={cn("flex min-w-0 flex-col rounded-lg", over && "bg-surface-raised")}
    >
      <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <Chevron className="size-3.5 shrink-0" aria-hidden />
        <TreeIcon name={part.icon} />
        <span id={titleId} className="truncate">
          {part.title}
        </span>
      </button>
      {!collapsed && (
        <div className="flex min-w-0 flex-col">
          <Nodes ids={part.children} />
        </div>
      )}
      <Failure error={error} />
    </div>
  );
}

function SessionItem({ machine, sessionId }: { machine: string; sessionId: string }) {
  const name = useAppSelector((st) => {
    const s = st.machines.find((m) => m.id === machine)?.sessions.find((x) => x.sessionId === sessionId);
    return s?.name ?? s?.cwd.split("/").pop();
  });
  return (
    <div
      data-part="session-item"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(REF, JSON.stringify({ tag: "session", val: { machine, sessionId } }));
        e.dataTransfer.effectAllowed = "move";
      }}
      className="truncate rounded-lg px-2 py-1 text-sm hover:bg-surface-hover"
    >
      {name ?? sessionId.slice(0, 8)}
    </div>
  );
}

function WorktreeItem({ machine, path }: { machine: string; path: string }) {
  return (
    <div
      data-part="worktree-item"
      draggable
      title={path}
      onDragStart={(e) => {
        e.dataTransfer.setData(REF, JSON.stringify({ tag: "worktree", val: { machine, path } }));
        e.dataTransfer.effectAllowed = "move";
      }}
      className="truncate rounded-lg px-2 py-1 text-sm hover:bg-surface-hover"
    >
      {path.split("/").filter(Boolean).pop() ?? path}
    </div>
  );
}
