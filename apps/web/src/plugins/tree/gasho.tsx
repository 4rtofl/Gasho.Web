// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho's own parts: the terminal, the conversation and the chat box of a session, and the groups and the items of
// Gasho's lists.
import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import type { PluginDropped } from "@gasho/protocol";
import { useAppSelector } from "@/lib/store";
import { typingIn } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { MessageInput, Transcript } from "../conversation";
import { Terminal } from "../terminal";
import { ToneIcon } from "./icons";
import { useFills } from "./layout";
import { BUTTON_BASE, BUTTON_ON, BUTTON_STYLE } from "./looks";
import { Nodes, type Parts } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { Pressable, usePress } from "./press";
import { Failure, NONE, useLook, useScope, useSend, useTold } from "./scope";

function TerminalPart({ node }: { node: TreeNode<"terminal"> }) {
  const { session, onExit } = node.val;
  const { send, error } = useSend({ tells: true });
  const fills = useFills(node);
  return (
    <div data-part="terminal" className={cn("h-72 min-h-0", fills, fills && "flex h-auto flex-col")}>
      <Terminal
        machine={session.machine}
        sessionId={session.sessionId}
        className={fills ? "min-h-0 flex-1" : "h-full"}
        onExit={(end) => {
          // With an error, it is the connection that ended, or the working server's: the terminal says so.
          if (onExit !== undefined && end.error === undefined) void send({ action: onExit, ...keyOf(node), value: NONE });
        }}
      />
      <Failure error={error} />
    </div>
  );
}

function TranscriptPart({ node }: { node: TreeNode<"transcript"> }) {
  const fills = useFills(node);
  return (
    <div data-part="transcript" className={cn("h-96 min-h-0", fills, fills && "flex h-auto flex-col")}>
      <Transcript machine={node.val.machine} sessionId={node.val.sessionId} {...(fills ? { className: "h-auto flex-1" } : {})} />
    </div>
  );
}

function MessageInputPart({ node }: { node: TreeNode<"message-input"> }) {
  const { session, placeholder, pickers, autofocus, onSent } = node.val;
  const { send, error } = useSend({ tells: true });
  // What is sent while the plugin is told of one before is told after it, all at once.
  const messages = useRef(0);
  const tell = useTold(async (_message: number) => {
    if (onSent !== undefined) await send({ action: onSent, ...keyOf(node), value: NONE });
  });
  // Only when it appears, and not from another field the person types in.
  const [focus] = useState(() => autofocus && !typingIn(document.activeElement));
  const { revision } = useScope();
  return (
    // As wide as the conversation gets (components/transcript.tsx), and under its middle; over what a column says of all
    // that is in it.
    <div data-part="message-input" className={revision >= 2 ? "mx-auto w-full max-w-3xl!" : undefined}>
      <MessageInput
        machine={session.machine}
        sessionId={session.sessionId}
        {...(placeholder !== undefined ? { placeholder } : {})}
        pickers={pickers}
        autoFocus={focus}
        onSent={(r) => {
          if (r.ok) tell(++messages.current);
        }}
      />
      <Failure error={error} />
    </div>
  );
}

// ---- in the lists of Gasho's own ----

const REF = "application/x-gasho-ref";

const dragRef = (dropped: PluginDropped) => (e: DragEvent) => {
  e.dataTransfer.setData(REF, JSON.stringify(dropped));
  e.dataTransfer.effectAllowed = "move";
};

/** What was dropped, when it is a session or a worktree. */
function droppedIn(e: DragEvent): PluginDropped | undefined {
  try {
    const d = JSON.parse(e.dataTransfer.getData(REF)) as { tag?: string; val?: Record<string, unknown> };
    const { machine, sessionId, path } = d.val ?? {};
    if (typeof machine !== "string") return undefined;
    if (d.tag === "session" && typeof sessionId === "string") return { tag: "session", val: { machine, sessionId } };
    if (d.tag === "worktree" && typeof path === "string") return { tag: "worktree", val: { machine, path } };
  } catch {
    // Something else was dropped.
  }
  return undefined;
}

function GroupPart({ node }: { node: TreeNode<"group"> }) {
  const v = node.val;
  const { send, error } = useSend();
  const [collapsed, setCollapsed] = useLook(node, v.collapsed);
  const [over, setOver] = useState(false);
  const titleId = useId();
  const { onDrop } = v;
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
        const dropped = onDrop !== undefined ? droppedIn(e) : undefined;
        if (dropped) void send({ action: onDrop!, ...keyOf(node), value: { tag: "drop", val: dropped } });
      }}
      className={cn("flex min-w-0 flex-col rounded-lg", over && "bg-surface-raised")}
    >
      <button type="button" aria-expanded={!collapsed} title={v.tooltip} onClick={() => setCollapsed(!collapsed)} className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <Chevron className="size-3.5 shrink-0" aria-hidden />
        <ToneIcon icon={v.icon} plain className="size-3.5 shrink-0" />
        <span id={titleId} className="truncate">
          {v.title}
        </span>
        {v.subtitle && <span className="shrink-[2] truncate font-normal opacity-70">{v.subtitle}</span>}
      </button>
      {!collapsed && (
        <div className="flex min-w-0 flex-col">
          <Nodes nodes={v.children} />
        </div>
      )}
      <Failure error={error} />
    </div>
  );
}

const ITEM = "truncate rounded-lg px-2 py-1 text-sm hover:bg-surface-hover";

function SessionItem({ node }: { node: TreeNode<"session-item"> }) {
  const { machine, sessionId } = node.val;
  const name = useAppSelector((st) => {
    const s = st.machines.find((m) => m.id === machine)?.sessions.find((x) => x.sessionId === sessionId);
    return s?.name ?? s?.cwd.split("/").pop();
  });
  return (
    <div data-part="session-item" draggable onDragStart={dragRef({ tag: "session", val: { machine, sessionId } })} className={ITEM}>
      {name ?? sessionId.slice(0, 8)}
    </div>
  );
}

function WorktreeItem({ node }: { node: TreeNode<"worktree-item"> }) {
  const { machine, path } = node.val;
  return (
    <div data-part="worktree-item" draggable title={path} onDragStart={dragRef({ tag: "worktree", val: { machine, path } })} className={ITEM}>
      {path.split("/").filter(Boolean).pop() ?? path}
    </div>
  );
}

/** A tab beside the sessions of the worktree the view shows for; words alone in a view of no worktree. */
function WorktreeTab({ node }: { node: TreeNode<"worktree-tab"> }) {
  const v = node.val;
  const { machine, worktree } = useScope().state.host;
  const open =
    machine !== undefined && worktree !== undefined ? ({ tag: "open", val: { tag: "worktree-view", val: { worktree: { machine, path: worktree }, view: v.view, params: v.params } } } as const) : undefined;
  const presser = usePress(node, open);
  const words = (
    <>
      <ToneIcon icon={v.icon} plain className="size-3.5 shrink-0" />
      <span className="truncate">{v.label}</span>
      {v.badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{v.badge}</span>}
    </>
  );
  const look = cn(BUTTON_BASE, BUTTON_STYLE.ghost, "min-w-0");
  if (!open) {
    return (
      <span data-part="worktree-tab" title={v.tooltip} className={look}>
        {words}
      </span>
    );
  }
  return (
    <Pressable data-part="worktree-tab" presser={presser} press={open} label={v.label} title={v.tooltip} className={look} on={BUTTON_ON.ghost}>
      {words}
    </Pressable>
  );
}

export const gashoParts: Parts = {
  terminal: TerminalPart,
  transcript: TranscriptPart,
  "message-input": MessageInputPart,
  group: GroupPart,
  "session-item": SessionItem,
  "worktree-item": WorktreeItem,
  "worktree-tab": WorktreeTab,
};
