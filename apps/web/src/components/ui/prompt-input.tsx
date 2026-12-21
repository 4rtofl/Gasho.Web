// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (PromptInput). Changed for Gasho: user-visible strings are in Japanese, the line under the box
// can be laid out like EasyUI's preview (`showCount`: keyboard hint on the left, character count on the right), and
// what is typed can be kept outside the component (`draft`), so it is still there when the box is shown again. With
// `shell`, a text that starts with "!" is shown as a shell command (Claude Code's shell mode). With `commands`, a text
// that starts with "/" offers Claude Code's skills above the box (Suggestions, from EasyUI's Combobox), and a ":" and
// the start of a name typed after a space offer the emoji of that name in the same way. The keyboard
// hint shows where it fits on the line, not by the window's width (Hint). The Stop button grows a little and darkens
// under the pointer, like the buttons of EasyUI's Small Floating Dock and the primary variant of its Button. The text is
// typed into a CodeMirror editor instead of the textarea, which shows Markdown formatted (lib/markdown-editor): EasyUI
// has no box that does.

import { history, historyKeymap, insertNewline, standardKeymap } from "@codemirror/commands";
import { Annotation, Compartment, EditorState, Prec, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderText } from "@codemirror/view";
import {
  forwardRef,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import type { Gemoji } from "gemoji";
import { emojiQuery, loadEmoji, matchEmoji, type EmojiMatch, type EmojiQuery } from "@/lib/emoji";
import { composedWaits, editorTheme, markdownLooks, whenComposed } from "@/lib/markdown-editor";
import { motionTransitions } from "@/lib/motion-tokens";
import { emptyShellInput, isShellInput } from "@/lib/shell";
import { matchSlash, slashQuery, type SlashCommand, type SlashMatch } from "@/lib/slash";
import { appleKeys, composing, pastedFiles } from "@/lib/text-input";

/* -------------------------------------------------------------------------- */
/*  PromptInput — the chat composer. Pairs with <AIResponse /> to finish the   */
/*  loop: type → send → stream → stop.                                         */
/*                                                                             */
/*  • Auto-growing textarea that glides open and glides shut after sending     */
/*  • Send button morphs into a Stop button while the reply streams            */
/*  • Attachments: button, drag & drop, paste · chips with previews + limits   */
/*  • Model picker (accessible listbox, flips up/down, typeahead)              */
/*  • Enter / ⇧Enter / ⌘↵ / Esc-to-stop · ↑ recalls your last prompts          */
/*  • IME-safe, iOS-zoom-safe, safe-area aware, light + dark                   */
/*                                                                             */
/*  One file · deps: react 19, framer-motion, tailwindcss.                     */
/* -------------------------------------------------------------------------- */

/* ========================================================================== */
/*  Types                                                                     */
/* ========================================================================== */

export interface PromptModel {
  id: string;
  name: string;
  description?: string;
  /** Small pill, e.g. "Fast" or "Reasoning" */
  badge?: string;
  /**
   * Listed under 「その他のモデル」, the list's last item, which opens them in its place (as claude.ai does; the Beta
   * feature model-catalog, 4rtofl/Gasho.Epic#1159).
   */
  more?: boolean;
  /**
   * Gasho: what is shown after the name, in the picker and in its list ("CVP": 「Opus 5.5 CVP」, lib/cvp.ts; none where
   * the name has it already), and what a pointer on the picker tells.
   */
  mark?: { text?: string; title?: string };
}

export interface PromptAttachment {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  /** Object URL for image previews (revoked for you) */
  previewUrl?: string;
}

/**
 * An item of the box's "＋" menu, listed after "ファイルを添付" (4rtofl/Gasho.Epic#849). While the box is given none,
 * the menu's place is the attach button, as before.
 */
export interface PromptMenuItem {
  id: string;
  label: string;
  /** Drawn at the item's left, 18 px (as the box's own icons). */
  icon?: ReactNode;
  /** Why it cannot be chosen now: shown under its label. Absent while it can. */
  disabledReason?: string;
  onSelect: () => void;
}

export interface PromptSubmit {
  text: string;
  files: File[];
  model: PromptModel | null;
}

export interface PromptInputHandle {
  focus: () => void;
  clear: () => void;
  setValue: (value: string) => void;
  attach: (files: File[] | FileList) => void;
}

/** What is in the box (its text and files), and the texts sent from it, newest first (↑ recalls them). */
export interface PromptDraft {
  text: string;
  attachments: PromptAttachment[];
  history: string[];
}

/** Holds a PromptDraft outside the box (see `draft`). */
export interface PromptDraftStore {
  get: () => PromptDraft;
  set: (next: PromptDraft) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPromptDraft(): PromptDraftStore {
  let value: PromptDraft = { text: "", attachments: [], history: [] };
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return;
      value = next;
      for (const l of listeners) l();
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export interface PromptInputProps {
  /**
   * Called when the user sends. Throw / reject to put their message back in the box.
   */
  onSend: (payload: PromptSubmit) => void | Promise<void>;
  /**
   * true while the assistant is replying → the send button becomes Stop while the box is empty (with text, it still
   * sends), and Esc stops
   */
  streaming?: boolean;
  onStop?: () => void;

  models?: PromptModel[];
  /** Controlled model id */
  model?: string;
  defaultModel?: string;
  onModelChange?: (id: string) => void;
  /** The model picked differs from what is in use, and is switched to when sending: the picker shows a dot. */
  modelPending?: boolean;

  placeholder?: string;
  maxLength?: number;
  /** Tallest the textarea grows before it scrolls (px, default 224) */
  maxHeight?: number;

  allowAttachments?: boolean;
  maxFiles?: number;
  maxFileSizeMB?: number;
  /** Same format as <input accept>, e.g. "image/*,.pdf" */
  accept?: string;

  disabled?: boolean;
  autoFocus?: boolean;
  /**
   * true: Enter sends, Shift+Enter adds a line · false: Enter adds a line, which the hint then says too.
   * ⌘/Ctrl+Enter always sends. Default: true on desktop, false on touch devices
   */
  enterToSend?: boolean;
  /**
   * Items of the "＋" menu after "ファイルを添付". With any, the attach button becomes "＋", which opens the menu;
   * without, it stays the attach button.
   */
  menuItems?: PromptMenuItem[];
  /**
   * What the send button does instead of sending at once, as its name (「予約」 while a time to send at is chosen,
   * 4rtofl/Gasho.Epic#849). Not while the box is empty and the reply streams (Stop).
   */
  sendLabel?: string;
  /** Extra buttons next to the model picker */
  actions?: ReactNode;
  /** Footer line under the box. `false` hides it */
  hint?: ReactNode | false;
  /** Pad the bottom for the iPhone home indicator (use when the composer is pinned to the screen bottom) */
  safeArea?: boolean;
  /**
   * Always show the character count under the box, on the right, with the keyboard hint on the left (as in
   * EasyUI's preview). Without it the count appears next to the send button only near the limit.
   */
  showCount?: boolean;
  /**
   * Parts at the right of the line under the box, left of the character count (Gasho's plugins put theirs here, P14).
   * Unlike the keyboard hint, they show on phones too.
   */
  footer?: ReactNode;
  /**
   * Where the box keeps its text, files and sent texts (see createPromptDraft). One that outlives the component finds
   * them again when the box is shown anew (after another screen); its files keep their previews meanwhile. A text put
   * back after a failed send also goes there, even when the box has gone. Without one, the box keeps its own.
   */
  draft?: PromptDraftStore;
  /**
   * Claude Code's shell mode: a text that starts with "!" is a shell command, run where the session runs. The box shows
   * it as one (a "シェル" mark, a fixed-width font, an amber frame), the send button runs it, and it cannot carry files.
   */
  shell?: boolean;
  /**
   * Claude Code's skills and custom commands. While the text is "/" and the start of a name, those it could be are
   * listed above the box; Tab puts the first one's "/<name> " in the box, ↑↓ choose another for Tab or Enter (or a tap
   * puts it), and Esc closes the list.
   */
  commands?: SlashCommand[];
  /** Shown in the list while it has no commands to offer (they are being read, or cannot be). */
  commandsNote?: string;
  /** The list has opened: the moment to read the commands again. */
  onCommandsOpen?: () => void;
  /** Parts at the top of the box, above what is typed (Gasho's row of ticks of a conversation's turns). */
  top?: ReactNode;
  className?: string;
}

/* ========================================================================== */
/*  Helpers                                                                   */
/* ========================================================================== */

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

const DEFAULT_MODELS: PromptModel[] = [
  { id: "fast", name: "Fast", description: "Quick answers for everyday questions", badge: "Fast" },
  { id: "balanced", name: "Balanced", description: "Great quality at a good speed" },
  { id: "reasoning", name: "Reasoning", description: "Thinks longer for hard problems", badge: "Deep" },
];

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function matchesAccept(file: { name: string; type: string }, accept?: string) {
  if (!accept) return true;
  const rules = accept.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return rules.some((r) => (r.startsWith(".") ? name.endsWith(r) : r.endsWith("/*") ? type.startsWith(r.slice(0, -1)) : type === r));
}

type Kind = "image" | "pdf" | "code" | "data" | "archive" | "file";
function kindOf(f: { name: string; type: string }): Kind {
  const n = f.name.toLowerCase();
  if (f.type.startsWith("image/")) return "image";
  if (f.type === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (/\.(zip|tar|gz|rar|7z)$/.test(n)) return "archive";
  if (/\.(csv|xlsx?|json|tsv)$/.test(n)) return "data";
  if (/\.(tsx?|jsx?|py|rb|go|rs|java|c|cpp|cs|php|sh|html|css|md|txt|yml|yaml|sql)$/.test(n) || f.type.startsWith("text/")) return "code";
  return "file";
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/* ---------------------------------- Icons ---------------------------------- */

function Ico({ d, className = "h-[18px] w-[18px]", sw = 1.8 }: { d: string; className?: string; sw?: number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const P = {
  clip: "m21 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9",
  plus: "M12 5v14M5 12h14",
  up: "M12 19V5M5.5 11.5 12 5l6.5 6.5",
  chevron: "m6 9 6 6 6-6",
  chevronRight: "m9 6 6 6-6 6",
  chevronLeft: "m15 6-6 6 6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6 6 18",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5",
  code: "m9 8-4 4 4 4M15 8l4 4-4 4",
  table: "M4 5h16v14H4zM4 10h16M10 5v14",
  archive: "M4 7h16v13H4zM3 4h18v3H3zM10 11h4",
  pdf: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M8.5 15h1.8a1.2 1.2 0 0 0 0-2.4H8.5V17",
};
const KIND_ICON: Record<Kind, string> = { image: P.file, pdf: P.pdf, code: P.code, data: P.table, archive: P.archive, file: P.file };

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/70 dark:focus-visible:ring-white/40";
const softBtn =
  "text-neutral-500 transition-[color,background-color,transform] duration-150 active:scale-[0.94] [-webkit-tap-highlight-color:transparent] [@media(hover:hover)]:hover:bg-black/[0.05] [@media(hover:hover)]:hover:text-neutral-900 dark:[@media(hover:hover)]:hover:bg-white/[0.07] dark:[@media(hover:hover)]:hover:text-neutral-100";

/* ========================================================================== */
/*  Lists opened from a button (the model picker, the "＋" menu)               */
/* ========================================================================== */

type ListPos = { left: number; width: number; maxHeight: number; top?: number; bottom?: number };

/**
 * A list opened from a button and drawn over the page (a portal), kept inside the viewport: its width capped at
 * `maxWidth`, nudged horizontally when the button is near an edge, flipped below the button when there is more room
 * there, and scrolled on short screens. A press outside the button and the list closes it.
 */
function useAnchoredList(maxWidth: number) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(true);
  const [pos, setPos] = useState<ListPos>({ left: 0, width: maxWidth, maxHeight: 360, top: 0 });

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(maxWidth, vw - margin * 2);
    const left = Math.min(Math.max(margin, r.left), Math.max(margin, vw - width - margin));
    const below = vh - r.bottom - margin * 2;
    const above = r.top - margin * 2;
    const up = !(below >= 300 || below > above);
    setDropUp(up);
    setPos(
      up
        ? { left, width, maxHeight: Math.max(120, Math.min(360, above)), bottom: vh - r.top + margin }
        : { left, width, maxHeight: Math.max(120, Math.min(360, below)), top: r.bottom + margin },
    );
  }, [maxWidth]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!wrapRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onReflow = () => place();
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);
    return () => {
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [open, place]);

  return { btnRef, listRef, wrapRef, open, setOpen, dropUp, pos, place };
}

/* ========================================================================== */
/*  Model picker                                                              */
/* ========================================================================== */

/**
 * A row of the model list: a model (its index in `models`), 「その他のモデル」 that opens those marked `more`, or, in
 * their list, 「戻る」.
 */
type ModelRow = { kind: "model"; index: number } | { kind: "more" } | { kind: "back" };

function ModelPicker({
  models,
  value,
  onChange,
  disabled,
  pending = false,
}: {
  models: PromptModel[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  pending?: boolean;
}) {
  const reduce = useReducedMotion();
  const uid = useId();
  const { btnRef, listRef, wrapRef, open, setOpen, dropUp, pos, place } = useAnchoredList(320);
  const typed = useRef({ s: "", t: undefined as ReturnType<typeof setTimeout> | undefined });
  const selected = Math.max(0, models.findIndex((m) => m.id === value));
  const current = models[selected];
  // Which list shows: the first models, or those under 「その他のモデル」.
  const [inMore, setInMore] = useState(false);
  const topRows: ModelRow[] = models.flatMap((m, index) => (m.more ? [] : [{ kind: "model" as const, index }]));
  const moreRows: ModelRow[] = models.flatMap((m, index) => (m.more ? [{ kind: "model" as const, index }] : []));
  if (moreRows.length > 0) topRows.push({ kind: "more" });
  const rows = inMore ? [{ kind: "back" } as ModelRow, ...moreRows] : topRows;
  // Where the model in use is in the first list: its row, or 「その他のモデル」.
  const selectedTop = Math.max(0, current?.more ? topRows.findIndex((r) => r.kind === "more") : topRows.findIndex((r) => r.kind === "model" && r.index === selected));
  const [active, setActive] = useState(selectedTop);
  const rowName = (r: ModelRow) => (r.kind === "model" ? (models[r.index]?.name ?? "") : r.kind === "more" ? "その他のモデル" : "戻る");
  const mark = current?.mark;

  const show = () => {
    place();
    setInMore(false);
    setActive(selectedTop);
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
  };
  const hide = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus({ preventScroll: true });
  };
  const openMore = () => {
    setInMore(true);
    const at = moreRows.findIndex((r) => r.kind === "model" && r.index === selected);
    setActive(at >= 0 ? at + 1 : 1);
    listRef.current?.focus({ preventScroll: true });
  };
  const back = () => {
    setInMore(false);
    setActive(Math.max(0, topRows.findIndex((r) => r.kind === "more")));
    listRef.current?.focus({ preventScroll: true });
  };
  const choose = (i: number) => {
    const r = rows[i];
    if (!r) return;
    if (r.kind === "more") return openMore();
    if (r.kind === "back") return back();
    onChange(models[r.index].id);
    hide();
  };

  useEffect(() => () => clearTimeout(typed.current.t), []);

  const onListKey = (e: ReactKeyboardEvent) => {
    const n = rows.length;
    if (e.key === "ArrowDown") setActive((a) => (a + 1) % n);
    else if (e.key === "ArrowUp") setActive((a) => (a - 1 + n) % n);
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(n - 1);
    else if (e.key === "Enter" || e.key === " ") choose(active);
    else if (e.key === "ArrowRight" && rows[active]?.kind === "more") openMore();
    else if ((e.key === "ArrowLeft" || e.key === "Escape") && inMore) back();
    else if (e.key === "Escape") hide();
    else if (e.key === "Tab") hide(false);
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      // typeahead
      clearTimeout(typed.current.t);
      typed.current.s += e.key.toLowerCase();
      typed.current.t = setTimeout(() => (typed.current.s = ""), 600);
      const hit = rows.findIndex((r) => rowName(r).toLowerCase().startsWith(typed.current.s));
      if (hit >= 0) setActive(hit);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${uid}-list`}
        aria-label={`モデル：${current?.name}${mark?.text ? ` ${mark.text}` : ""}${pending ? "（送るときに切り替えます）" : "（選び直す）"}`}
        title={pending ? "送るときに切り替えます" : mark?.title}
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
        className={`relative inline-flex h-10 items-center gap-1.5 rounded-xl pl-3 pr-2 text-[13px] font-medium sm:h-9 ${softBtn} ${focusRing} disabled:pointer-events-none disabled:opacity-40`}
      >
        <span className="max-w-[7rem] truncate sm:max-w-[9.5rem]">{current?.name}</span>
        {mark?.text && <span className="-ml-0.5 shrink-0">{mark.text}</span>}
        <Ico d={P.chevron} className={cx("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} sw={2} />
        {pending && <span aria-hidden className="absolute top-1.5 right-1 size-1.5 rounded-full bg-amber-400" />}
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={listRef}
                id={`${uid}-list`}
                role="listbox"
                tabIndex={-1}
                aria-label={inMore ? "その他のモデル" : "モデル"}
                aria-activedescendant={`${uid}-${inMore ? "more" : "top"}-${active}`}
                // ← and → open 「その他のモデル」 and go back from it: not the conversation's pages' (session-pages).
                {...(moreRows.length > 0 ? { "aria-keyshortcuts": "ArrowLeft ArrowRight" } : {})}
                onKeyDown={onListKey}
                initial={{ opacity: 0, scale: reduce ? 1 : 0.96, y: reduce ? 0 : dropUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: reduce ? 1 : 0.97, transition: { duration: 0.12 } }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                style={{
                  position: "fixed",
                  left: pos.left,
                  top: pos.top,
                  bottom: pos.bottom,
                  width: pos.width,
                  maxHeight: pos.maxHeight,
                  transformOrigin: dropUp ? "bottom left" : "top left",
                }}
                className="z-[100] overflow-y-auto overscroll-contain rounded-2xl bg-white p-1.5 shadow-xl outline-none ring-1 ring-black/[0.08] dark:bg-popover dark:ring-white/[0.1]"
              >
            {rows.map((r, i) => {
              const m = r.kind === "model" ? models[r.index] : undefined;
              const on = r.kind === "model" && r.index === selected;
              // 「その他のモデル」 says which of its models is in use.
              const note = r.kind === "more" && current?.more ? current.name : m?.description;
              return (
                <div
                  key={m ? m.id : r.kind}
                  id={`${uid}-${inMore ? "more" : "top"}-${i}`}
                  role="option"
                  aria-selected={on}
                  {...(r.kind === "more" ? { "aria-haspopup": "listbox" as const } : {})}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={cx(
                    "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-100",
                    r.kind === "back" ? "min-h-[40px]" : "min-h-[48px]",
                    i === active && "bg-black/[0.05] dark:bg-white/[0.07]",
                  )}
                >
                  {r.kind === "back" && <Ico d={P.chevronLeft} className="h-4 w-4 shrink-0 text-neutral-500" sw={2} />}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span
                        className={cx(
                          "truncate text-[13.5px] font-medium",
                          r.kind === "back" ? "text-neutral-500" : "text-neutral-900 dark:text-neutral-100",
                        )}
                      >
                        {rowName(r)}
                        {m?.mark?.text && ` ${m.mark.text}`}
                      </span>
                      {m?.badge && (
                        <span className="rounded-full bg-black/[0.06] px-1.5 py-px text-[10.5px] font-medium text-neutral-500 dark:bg-white/[0.08]">
                          {m.badge}
                        </span>
                      )}
                    </span>
                    {note && <span className="mt-0.5 block text-[12px] leading-snug text-neutral-500">{note}</span>}
                  </span>
                  {on && <Ico d={P.check} className="h-4 w-4 shrink-0 text-neutral-900 dark:text-neutral-100" sw={2.2} />}
                  {r.kind === "more" && <Ico d={P.chevronRight} className="h-4 w-4 shrink-0 text-neutral-500" sw={2} />}
                </div>
              );
            })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}

/* ========================================================================== */
/*  "＋" menu                                                                  */
/* ========================================================================== */

/**
 * The "＋" button at the left of the toolbar and its menu (4rtofl/Gasho.Epic#849): "ファイルを添付" first, then the
 * items the box is given. Opens and is moved through like the model picker (↑↓, Home, End, Enter, Esc). An item that
 * cannot be chosen says why under its label.
 */
function PlusMenu({ items, disabled }: { items: PromptMenuItem[]; disabled?: boolean }) {
  const reduce = useReducedMotion();
  const uid = useId();
  const { btnRef, listRef, wrapRef, open, setOpen, dropUp, pos, place } = useAnchoredList(280);
  const [active, setActive] = useState(0);

  const show = () => {
    place();
    setActive(0);
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
  };
  const hide = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus({ preventScroll: true });
  };
  const choose = (i: number) => {
    const item = items[i];
    if (!item || item.disabledReason) return;
    hide(false);
    item.onSelect();
  };

  const onListKey = (e: ReactKeyboardEvent) => {
    const n = items.length;
    if (e.key === "ArrowDown") setActive((a) => (a + 1) % n);
    else if (e.key === "ArrowUp") setActive((a) => (a - 1 + n) % n);
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(n - 1);
    else if (e.key === "Enter" || e.key === " ") choose(active);
    else if (e.key === "Escape") hide();
    else if (e.key === "Tab") hide(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${uid}-menu`}
        aria-label="メニュー"
        title="ファイルを添付など"
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl sm:h-9 sm:w-9 ${softBtn} ${focusRing} disabled:pointer-events-none disabled:opacity-40`}
      >
        <Ico d={P.plus} className={cx("h-[18px] w-[18px] transition-transform duration-200", open && "rotate-45")} sw={2} />
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={listRef}
                id={`${uid}-menu`}
                role="menu"
                tabIndex={-1}
                aria-label="メニュー"
                aria-activedescendant={`${uid}-${active}`}
                onKeyDown={onListKey}
                initial={{ opacity: 0, scale: reduce ? 1 : 0.96, y: reduce ? 0 : dropUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: reduce ? 1 : 0.97, transition: { duration: 0.12 } }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                style={{
                  position: "fixed",
                  left: pos.left,
                  top: pos.top,
                  bottom: pos.bottom,
                  width: pos.width,
                  maxHeight: pos.maxHeight,
                  transformOrigin: dropUp ? "bottom left" : "top left",
                }}
                className="z-[100] overflow-y-auto overscroll-contain rounded-2xl bg-white p-1.5 shadow-xl outline-none ring-1 ring-black/[0.08] dark:bg-popover dark:ring-white/[0.1]"
              >
                {items.map((item, i) => (
                  <div
                    key={item.id}
                    id={`${uid}-${i}`}
                    role="menuitem"
                    aria-disabled={item.disabledReason ? true : undefined}
                    onPointerEnter={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={cx(
                      "flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-100",
                      item.disabledReason ? "cursor-default" : "cursor-pointer",
                      i === active && "bg-black/[0.05] dark:bg-white/[0.07]",
                    )}
                  >
                    {item.icon && (
                      <span className={cx("grid size-[18px] shrink-0 place-items-center text-neutral-500", item.disabledReason && "opacity-40")}>
                        {item.icon}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span
                        className={cx(
                          "block truncate text-[13.5px] font-medium text-neutral-900 dark:text-neutral-100",
                          item.disabledReason && "opacity-40",
                        )}
                      >
                        {item.label}
                      </span>
                      {item.disabledReason && <span className="mt-0.5 block text-[12px] leading-snug text-neutral-500">{item.disabledReason}</span>}
                    </span>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}

/* ========================================================================== */
/*  Suggestions ("/" commands, ":" emoji)                                     */
/* ========================================================================== */

const glide = { type: "spring", stiffness: 520, damping: 40, mass: 0.6 } as const;

/** A name with the typed part underlined. */
function Typed({ name, at, typed }: { name: string; at: number; typed: number }) {
  return (
    <>
      {name.slice(0, at)}
      <span className="underline decoration-neutral-400 underline-offset-[3px]">{name.slice(at, at + typed)}</span>
      {name.slice(at + typed)}
    </>
  );
}

/**
 * What is listed above the box while a "/" command's or a ":" emoji's name is typed. EasyUI's Combobox
 * (easyui.site/components/combobox): its panel, with one highlight that glides to the active row and the typed text
 * underlined. Changed for Gasho: the box's text is the search (its keys move the highlight, see PromptInput), a row is
 * one line (`row` draws it), and pressing a row keeps the box's focus (a phone keeps its keyboard).
 */
function Suggestions<T>({
  id,
  label,
  items,
  row,
  active,
  note,
  onHover,
  onPick,
}: {
  id: string;
  label: string;
  /** The same array while the rows stay (the highlight is measured again when it changes). */
  items: readonly T[];
  row: (item: T) => { key: string; content: ReactNode };
  active: number;
  note?: string;
  onHover: (i: number) => void;
  onPick: (item: T) => void;
}) {
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [box, setBox] = useState<{ y: number; h: number } | null>(null);
  // A row the pointer is on is in view already: only the keys scroll the list to the highlight.
  const byPointer = useRef(false);

  useLayoutEffect(() => {
    const el = itemRefs.current[active];
    const scroller = scrollRef.current;
    if (!el || !scroller) {
      setBox(null);
      return;
    }
    setBox({ y: el.offsetTop, h: el.offsetHeight });
    if (byPointer.current) {
      byPointer.current = false;
      return;
    }
    if (el.offsetTop < scroller.scrollTop) scroller.scrollTop = el.offsetTop - 6;
    else if (el.offsetTop + el.offsetHeight > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = el.offsetTop + el.offsetHeight - scroller.clientHeight + 6;
  }, [active, items]);

  return (
    <motion.div
      initial={{ opacity: 0, y: reduce ? 0 : 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: reduce ? 0 : 4, transition: { duration: 0.1 } }}
      transition={{ duration: 0.14, ease: EASE_OUT }}
      className="absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/[0.08] dark:bg-popover dark:ring-white/[0.1]"
    >
      <div ref={scrollRef} className="max-h-64 overflow-y-auto overscroll-contain">
        {items.length > 0 ? (
          <div id={id} role="listbox" aria-label={label} className="relative p-1.5">
            {box && (
              <motion.div
                aria-hidden
                initial={false}
                animate={{ y: box.y, height: box.h }}
                transition={reduce ? { duration: 0 } : glide}
                className="pointer-events-none absolute inset-x-1.5 top-0 rounded-xl bg-black/[0.05] dark:bg-white/[0.07]"
              />
            )}
            {items.map((item, i) => {
              const { key, content } = row(item);
              return (
                <div
                  key={key}
                  id={`${id}-${i}`}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => {
                    if (i === active) return;
                    byPointer.current = true;
                    onHover(i);
                  }}
                  // Keeps the focus in the box, so a phone keeps its keyboard up. On the mousedown: WebKit sends no click
                  // after a touch whose pointerdown is prevented.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(item)}
                  className="relative flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 sm:min-h-[38px]"
                >
                  {content}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-4 py-3 text-[12.5px] text-neutral-500">{note}</p>
        )}
      </div>
    </motion.div>
  );
}

/* ========================================================================== */
/*  PromptInput                                                               */
/* ========================================================================== */

const TEXT = "text-[16px] leading-6 sm:text-[15px]"; // 16px on phones stops iOS zooming into the field
/** Fades the right end of the toolbar while more tools are scrolled out of view there. */
const TOOLS_FADE = "linear-gradient(to right, black calc(100% - 1.5rem), transparent)";

/** A change of the editor's text made from the box's text (a sent text called back, the box emptied), not typed. */
const fromBox = Annotation.define<boolean>();
// Enter is the box's (it sends, or adds a line: see onKey), so that no binding of CodeMirror's adds a line for the Enter
// that ends a Japanese conversion.
const KEYS = keymap.of([...standardKeymap.filter((b) => b.key !== "Enter"), ...historyKeymap]);

export const PromptInput = forwardRef<PromptInputHandle, PromptInputProps>(function PromptInput(
  {
    onSend,
    streaming = false,
    onStop,
    models = DEFAULT_MODELS,
    model,
    defaultModel,
    onModelChange,
    modelPending = false,
    placeholder = "メッセージを入力…",
    maxLength = 8000,
    maxHeight = 224,
    allowAttachments = true,
    maxFiles = 5,
    maxFileSizeMB = 10,
    accept,
    disabled = false,
    autoFocus = false,
    enterToSend,
    menuItems = [],
    sendLabel: sendWordGiven,
    actions,
    hint,
    safeArea = false,
    showCount = false,
    footer,
    draft,
    shell = false,
    top,
    commands,
    commandsNote,
    onCommandsOpen,
    className = "",
  },
  ref,
) {
  const reduce = useReducedMotion();
  const uid = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [parts] = useState(() => ({
    history: new Compartment(),
    looks: new Compartment(),
    attrs: new Compartment(),
    editable: new Compartment(),
    placeholder: new Compartment(),
  }));
  const dragDepth = useRef(0);
  const errTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The text, files and sent texts live in a store (the caller's `draft`, or the box's own), so that a change made
  // after the box has gone (a text put back after a failed send) still reaches it.
  const [ownDraft] = useState(createPromptDraft);
  const store = draft ?? ownDraft;
  const { text, attachments } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const change = useCallback(
    (patch: (d: PromptDraft) => Partial<PromptDraft>) => {
      const cur = store.get();
      const next = { ...cur, ...patch(cur) };
      if (next.text !== cur.text || next.attachments !== cur.attachments || next.history !== cur.history) store.set(next);
    },
    [store],
  );
  const setText = useCallback(
    (v: string | ((prev: string) => string)) => change((d) => ({ text: typeof v === "function" ? v(d.text) : v })),
    [change],
  );
  const setAttachments = useCallback(
    (v: PromptAttachment[] | ((prev: PromptAttachment[]) => PromptAttachment[])) =>
      change((d) => ({ attachments: typeof v === "function" ? v(d.attachments) : v })),
    [change],
  );
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [modelId, setModelId] = useState(defaultModel ?? models[0]?.id ?? "");
  const activeModelId = model ?? modelId;
  const currentModel = models.find((m) => m.id === activeModelId) ?? models[0] ?? null;
  // What is sent is trimmed: " !ls" is a shell command too.
  const shellMode = shell && isShellInput(text.trimStart());

  // Whether tools are hidden past the right end of the toolbar (it scrolls sideways on a phone).
  const toolsRef = useRef<HTMLDivElement>(null);
  const [toolsMore, setToolsMore] = useState(false);
  useEffect(() => {
    const el = toolsRef.current;
    if (!el) return;
    const update = () => setToolsMore(el.scrollWidth - el.scrollLeft - el.clientWidth > 1);
    update();
    const resized = new ResizeObserver(update);
    resized.observe(el);
    const changed = new MutationObserver(update);
    changed.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      resized.disconnect();
      changed.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);

  const [finePointer, setFinePointer] = useState(true);
  const [modKey, setModKey] = useState<string | null>(null);
  useEffect(() => {
    setFinePointer(window.matchMedia("(pointer: fine)").matches);
    setModKey(appleKeys(navigator.userAgent) ? "⌘" : "Ctrl");
  }, []);
  const enter = enterToSend ?? finePointer;

  /* --------------------------------- editor -------------------------------- */
  // What the editor calls: set anew at each render, so that it sees the box as it is now.
  const onKey = useRef<(e: KeyboardEvent, view: EditorView) => boolean>(() => false);
  const onPaste = useRef<(e: ClipboardEvent) => boolean>(() => false);
  const onTyped = useRef<(value: string) => void>(() => {});
  const onFocus = useRef<(focused: boolean) => void>(() => {});
  const onHeight = useRef<(view: EditorView) => void>(() => {});
  const onCaret = useRef<(view: EditorView, typed: boolean) => void>(() => {});
  // Made once: what it shows besides the text is set by the effects below, and its text comes from the store.
  useLayoutEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: store.get().text,
        extensions: [
          parts.history.of(history()),
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (e, v) => onKey.current(e, v),
              paste: (e) => onPaste.current(e),
              // A file dropped is attached (the box's onDrop): CodeMirror would put what is in it into the text.
              drop: (e) => hasFiles(e),
            }),
          ),
          KEYS,
          EditorView.lineWrapping,
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(fromBox))) onTyped.current(u.state.doc.toString());
            if (u.docChanged || u.selectionSet) onCaret.current(u.view, u.docChanged);
            if (u.focusChanged) onFocus.current(u.view.hasFocus);
            if (u.heightChanged || u.geometryChanged) onHeight.current(u.view);
          }),
          editorTheme,
          composedWaits,
          parts.looks.of([]),
          parts.attrs.of([]),
          parts.editable.of([]),
          parts.placeholder.of([]),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  /** Puts `value` in the editor with the cursor at `caret` and nothing to undo, as a textarea does when given a value. */
  const putText = useCallback(
    (value: string, caret: number) => {
      const view = viewRef.current;
      if (!view) return;
      if (view.state.doc.toString() === value) {
        view.dispatch({ selection: { anchor: caret } });
        return;
      }
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        selection: { anchor: caret },
        annotations: fromBox.of(true),
        effects: parts.history.reconfigure([]),
      });
      view.dispatch({ effects: parts.history.reconfigure(history()) });
    },
    [parts],
  );
  /** Changes the text from here (not typed): in the editor at once, and in the store. */
  const replaceText = (value: string, caret: number) => {
    putText(value, caret);
    setText(value);
  };
  // A change of the store from outside the editor (sent, put back after a failed send, setValue): the cursor at the end.
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (view && view.state.doc.toString() !== text) putText(text, text.length);
  }, [text, putText]);

  /* ---------------------- the box as tall as its text ---------------------- */
  // A motion value glides the editor to the height of its text (so it opens *and* closes smoothly), once the editor has
  // measured it.
  const h = useMotionValue(40);
  const [atMax, setAtMax] = useState(false);
  const shownHeight = useRef<number | undefined>(undefined);
  onHeight.current = (view) => {
    const full = view.contentHeight;
    const want = clamp(full, 0, maxHeight);
    setAtMax(full > maxHeight);
    if (shownHeight.current === want) return;
    if (shownHeight.current === undefined) h.set(want);
    else animate(h, want, reduce ? { duration: 0 } : { type: "spring", duration: 0.34, bounce: 0 });
    shownHeight.current = want;
  };
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (view) view.scrollDOM.style.overflowY = atMax ? "auto" : "hidden";
  }, [atMax]);

  /* ------------------------------ attachments ------------------------------ */
  const flashError = useCallback((msg: string) => {
    setError(msg);
    clearTimeout(errTimer.current);
    errTimer.current = setTimeout(() => setError(null), 5000);
  }, []);

  const addFiles = useCallback(
    (incoming: File[] | FileList) => {
      if (!allowAttachments || disabled) return;
      const list = Array.from(incoming);
      if (!list.length) return;
      const problems: string[] = [];
      setAttachments((prev) => {
        const next = [...prev];
        for (const f of list) {
          if (!matchesAccept(f, accept)) problems.push(`${f.name} は、添付できない種類のファイルです`);
          else if (f.size > maxFileSizeMB * 1024 * 1024) problems.push(`${f.name} は ${maxFileSizeMB} MB を超えています`);
          else if (next.some((a) => a.name === f.name && a.size === f.size && a.file.lastModified === f.lastModified)) continue;
          else if (next.length >= maxFiles) problems.push(`添付できるファイルは ${maxFiles} 個までです`);
          else {
            next.push({
              id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
              file: f,
              name: f.name,
              size: f.size,
              type: f.type,
              previewUrl: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined,
            });
          }
        }
        return next;
      });
      if (problems.length) {
        const uniq = Array.from(new Set(problems));
        flashError(uniq[0] + (uniq.length > 1 ? `（ほかに ${uniq.length - 1} 件）` : ""));
      }
    },
    [accept, allowAttachments, disabled, flashError, maxFileSizeMB, maxFiles, setAttachments],
  );

  const removeAttachment = (id: string) =>
    setAttachments((prev) => {
      const gone = prev.find((a) => a.id === id);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      return prev.filter((a) => a.id !== id);
    });

  const live = useRef(attachments);
  live.current = attachments;
  // Files kept in the caller's draft outlive the box, and keep their previews.
  const ownsDraft = useRef(!draft);
  ownsDraft.current = !draft;
  useEffect(
    () => () => {
      if (ownsDraft.current) live.current.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
      clearTimeout(errTimer.current);
    },
    [],
  );

  /* --------------------------- history (↑ / ↓) ---------------------------- */
  // The sent texts themselves are in the draft (PromptDraft.history).
  const histIdx = useRef(-1);
  const unsent = useRef("");

  /* ------------------------------ "/" commands ----------------------------- */
  const slash = commands && !disabled ? slashQuery(text) : undefined;
  // What was typed after the "/" when Esc closed the list: it stays closed until that changes.
  const [closedAt, setClosedAt] = useState<string>();
  useEffect(() => {
    if (slash === undefined) setClosedAt(undefined);
  }, [slash]);
  const slashOpen = slash !== undefined && slash !== closedAt;
  const matches = useMemo(() => (slashOpen && commands ? matchSlash(commands, slash) : []), [commands, slash, slashOpen]);
  // No row is chosen until ↑↓ (or the pointer) choose one, and any change of the text drops the choice: Enter sends what
  // was typed unless a row is chosen, since Claude Code's own commands (/review, /help) are not in the list and the list
  // may still offer rows for them ("impl-review", "anthropic-skills:help"). Tab puts the chosen row, or the first.
  const [picked, setPicked] = useState(-1);
  const [pickedFor, setPickedFor] = useState(slash);
  if (pickedFor !== slash) {
    setPickedFor(slash);
    setPicked(-1);
  }
  const slashActive = Math.min(picked, matches.length - 1);
  // Shown while the box has the focus: a click elsewhere puts the list away until the box is back. A phone may take the
  // focus from the box when a row is tapped, before the row's click: the list stays a moment for the click.
  const [focused, setFocused] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(blurTimer.current), []);
  const slashShown = slashOpen && focused && (matches.length > 0 || Boolean(commandsNote));
  const commandsOpened = useRef(onCommandsOpen);
  commandsOpened.current = onCommandsOpen;
  useEffect(() => {
    if (slashOpen) commandsOpened.current?.();
  }, [slashOpen]);
  const putCommand = (name: string) => {
    const value = `/${name} `;
    histIdx.current = -1;
    replaceText(value, value.length);
    viewRef.current?.focus();
  };

  /* ------------------------------- ":" emoji ------------------------------- */
  // The ":" and name before the cursor, read from the editor as its text or cursor changes. Only a change of the text
  // finds one: a cursor moved into a name, or back to one closed by Esc, would make the next Enter put an emoji in place
  // of the part before it instead of sending. None while a word is being composed (the name is the input method's until
  // it is written), and read again once it is.
  const [emojiTyped, setEmojiTyped] = useState<EmojiQuery>();
  const composedRead = useRef(false);
  onCaret.current = (view, changed) => {
    if (view.compositionStarted) {
      setEmojiTyped(undefined);
      if (!composedRead.current) {
        composedRead.current = true;
        whenComposed(view, () => {
          composedRead.current = false;
          onCaret.current(view, true);
        });
      }
      return;
    }
    const at = view.state.selection.main;
    const typed = at.empty ? emojiQuery(view.state.doc.sliceString(0, at.head)) : undefined;
    setEmojiTyped((was) => (was && typed && was.from === typed.from && was.name === typed.name ? was : changed ? typed : undefined));
  };
  const emojiKey = emojiTyped && `${emojiTyped.from}:${emojiTyped.name}`;
  // Closed by Esc until something else is typed, as the "/" list.
  const [emojiClosed, setEmojiClosed] = useState<string>();
  useEffect(() => {
    if (emojiKey === undefined) setEmojiClosed(undefined);
  }, [emojiKey]);
  // A shell command is not prose.
  const emojiOpen = !disabled && !shellMode && emojiKey !== undefined && emojiKey !== emojiClosed;
  const [emojiList, setEmojiList] = useState<readonly Gemoji[]>();
  useEffect(() => {
    // A list that cannot be read is not shown, and is read again at the next ":".
    if (emojiOpen && !emojiList) loadEmoji().then(setEmojiList, () => {});
  }, [emojiOpen, emojiList]);
  const emojiMatches = useMemo(
    () => (emojiOpen && emojiList && emojiTyped ? matchEmoji(emojiList, emojiTyped.name) : []),
    [emojiOpen, emojiList, emojiTyped],
  );
  // The first row is chosen, unlike the "/" list's: Enter puts it (the ":" with a name is not to be sent as it is), and
  // sends the text only while no emoji has that name.
  const [emojiPicked, setEmojiPicked] = useState(0);
  const [emojiPickedFor, setEmojiPickedFor] = useState(emojiKey);
  if (emojiPickedFor !== emojiKey) {
    setEmojiPickedFor(emojiKey);
    setEmojiPicked(0);
  }
  const emojiActive = Math.min(emojiPicked, emojiMatches.length - 1);
  const emojiShown = focused && emojiMatches.length > 0;
  /** Puts `emoji` in place of the ":" and name before the cursor, as typed (⌘Z takes it back). */
  const putEmoji = (emoji: string) => {
    const view = viewRef.current;
    if (!view) return;
    // From the editor as it is now: keys may have come before the box was drawn again.
    const head = view.state.selection.main.head;
    const typed = emojiQuery(view.state.doc.sliceString(0, head));
    if (!typed) return;
    view.dispatch({
      changes: { from: typed.from, to: head, insert: emoji },
      selection: { anchor: typed.from + emoji.length },
      userEvent: "input.complete",
      scrollIntoView: true,
    });
    view.focus();
  };

  /* -------------------------------- sending -------------------------------- */
  // A shell command needs something after its "!".
  const sendable = (t: string, files: number, asShell: boolean) =>
    !disabled && (asShell ? !emptyShellInput(t.trim()) : t.trim().length > 0 || files > 0) && t.length <= maxLength;
  const canSend = sendable(text, attachments.length, shellMode);

  const submit = useCallback(async () => {
    // From the store, not this render: the editor may hand over the last keys typed at the key that sends.
    const { text, attachments } = store.get();
    const shellMode = shell && isShellInput(text.trimStart());
    if (!sendable(text, attachments.length, shellMode)) return;
    if (shellMode && attachments.length > 0) {
      flashError("シェルのコマンドには、ファイルを添付できません。添付を外してください。");
      return;
    }
    const payload: PromptSubmit = { text: text.trim(), files: attachments.map((a) => a.file), model: currentModel };
    const snapshot = { text, attachments };
    histIdx.current = -1;
    change((d) => ({
      text: "",
      attachments: [],
      ...(payload.text ? { history: [payload.text, ...d.history.filter((t) => t !== payload.text)].slice(0, 30) } : {}),
    }));
    setError(null);
    try {
      await onSend(payload);
      snapshot.attachments.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    } catch {
      // put everything back so nothing the user typed is lost
      setText((t) => t || snapshot.text);
      setAttachments((a) => (a.length ? a : snapshot.attachments));
      flashError("送れませんでした。入力は欄に戻しました。");
    }
  }, [change, currentModel, disabled, flashError, maxLength, onSend, setAttachments, setText, shell, store]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      clear: () => {
        setText("");
        setAttachments([]);
      },
      setValue: (v: string) => setText(v),
      attach: (files) => addFiles(files),
    }),
    [addFiles, setAttachments, setText],
  );
  useEffect(() => {
    if (autoFocus) viewRef.current?.focus();
  }, [autoFocus]);

  /** A key in the editor; true when the box did something with it (CodeMirror then does nothing more). */
  onKey.current = (e, view) => {
    if (composing({ nativeEvent: e, keyCode: e.keyCode })) return false;
    const plain = !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
    if (emojiShown) {
      const n = emojiMatches.length;
      if (e.key === "Escape") {
        setEmojiClosed(emojiKey);
        return true;
      }
      if (plain && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        setEmojiPicked((emojiActive + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
        return true;
      }
      if (plain && (e.key === "Enter" || e.key === "Tab")) {
        putEmoji(emojiMatches[emojiActive].emoji);
        return true;
      }
    }
    if (slashShown && slash !== undefined) {
      const n = matches.length;
      if (e.key === "Escape") {
        setClosedAt(slash);
        // Closes the rows only, and a second Esc stops the reply. A note has nothing to close: the Esc also stops it.
        if (n > 0) return true;
      }
      if (n > 0 && plain && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const down = e.key === "ArrowDown";
        setPicked(slashActive < 0 ? (down ? 0 : n - 1) : (slashActive + (down ? 1 : -1) + n) % n);
        return true;
      }
      const hit = e.key === "Tab" ? matches[Math.max(slashActive, 0)] : e.key === "Enter" ? matches[slashActive] : undefined;
      if (hit && plain) {
        putCommand(hit.command.name);
        return true;
      }
    }
    if (e.key === "Escape" && streaming) {
      onStop?.();
      return true;
    }
    if (e.key === "Enter") {
      const mod = e.metaKey || e.ctrlKey;
      if (mod || (enter && !e.shiftKey && !e.altKey)) {
        void submit();
        return true;
      }
      return insertNewline(view);
    }
    const history = store.get().history;
    const typed = view.state.doc.toString();
    const at = view.state.selection.main;
    if (e.key === "ArrowUp" && history.length && at.empty && at.head === 0 && !e.shiftKey) {
      if (histIdx.current === -1) unsent.current = typed;
      const next = Math.min(histIdx.current + 1, history.length - 1);
      if (next !== histIdx.current || typed !== history[next]) {
        histIdx.current = next;
        // At the start, so that ↑ goes on further back.
        replaceText(history[next], 0);
        return true;
      }
    } else if (e.key === "ArrowDown" && histIdx.current >= 0 && at.from === typed.length && !e.shiftKey) {
      const next = histIdx.current - 1;
      histIdx.current = next;
      const value = next < 0 ? unsent.current : history[next];
      replaceText(value, value.length);
      return true;
    }
    return false;
  };

  onPaste.current = (e) => {
    const files = e.clipboardData ? pastedFiles(e.clipboardData, allowAttachments && !disabled) : [];
    if (!files.length) return false;
    addFiles(files);
    return true;
  };
  onTyped.current = (value) => {
    histIdx.current = -1;
    setText(value);
  };
  onFocus.current = (focused) => {
    clearTimeout(blurTimer.current);
    if (focused) setFocused(true);
    else blurTimer.current = setTimeout(() => setFocused(false), 200);
  };

  // What the editor shows besides the text, as the box's props and state change: once a word being composed is written
  // (the list of "/" commands changes the attributes as a word is composed after the "/").
  const configure = useCallback(
    (spec: TransactionSpec) => {
      const view = viewRef.current;
      if (view) whenComposed(view, () => view.dispatch(spec));
    },
    [],
  );
  useLayoutEffect(() => {
    configure({ effects: parts.looks.reconfigure(shellMode ? [] : markdownLooks) });
  }, [configure, parts, shellMode]);
  useLayoutEffect(() => {
    configure({ effects: parts.editable.reconfigure([EditorView.editable.of(!disabled), EditorState.readOnly.of(disabled)]) });
  }, [configure, parts, disabled]);
  useLayoutEffect(() => {
    configure({ effects: parts.placeholder.reconfigure(placeholder ? placeholderText(placeholder) : []) });
  }, [configure, parts, placeholder]);
  const attrs = JSON.stringify({
    "aria-label": shellMode ? "シェルのコマンド" : "メッセージ",
    "aria-describedby": `${uid}-hint`,
    ...(disabled ? { "aria-disabled": "true" } : {}),
    "aria-autocomplete": "list",
    ...(slashShown && matches.length > 0 ? { "aria-controls": `${uid}-commands` } : {}),
    ...(slashShown && slashActive >= 0 ? { "aria-activedescendant": `${uid}-commands-${slashActive}` } : {}),
    ...(emojiShown ? { "aria-controls": `${uid}-emoji`, "aria-activedescendant": `${uid}-emoji-${emojiActive}` } : {}),
    enterkeyhint: enter ? "send" : "enter",
    // As a textarea has them.
    spellcheck: "true",
    autocorrect: "on",
    autocapitalize: "sentences",
  });
  useLayoutEffect(() => {
    configure({ effects: parts.attrs.reconfigure(EditorView.contentAttributes.of(JSON.parse(attrs))) });
  }, [configure, parts, attrs]);

  /* ----------------------------- drag and drop ----------------------------- */
  const dragProps = allowAttachments
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current++;
          setDragging(true);
        },
        onDragOver: (e: DragEvent) => {
          if (hasFiles(e)) e.preventDefault();
        },
        onDragLeave: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          addFiles(e.dataTransfer.files);
        },
      }
    : {};

  /* --------------------------------- render -------------------------------- */
  const nearLimit = text.length > maxLength * 0.85;
  const over = text.length > maxLength;
  const sendWord = shellMode ? "でシェルのコマンドを実行" : "で送信";
  const hintNode =
    hint === false ? null : hint !== undefined ? hint : modKey === null ? null : enter ? (
      <>
        <Kbd>↵</Kbd> {sendWord}
        <span className="ml-2" />
        <Kbd>⇧</Kbd>
        <Kbd>↵</Kbd> で改行
      </>
    ) : (
      <>
        <Kbd>{modKey}</Kbd> <Kbd>↵</Kbd> {sendWord}
        {enterToSend === false && (
          <>
            <span className="ml-2" />
            <Kbd>↵</Kbd> で改行
          </>
        )}
      </>
    );

  const stopShown = streaming && !text.trim() && attachments.length === 0;
  const sendLabel = stopShown ? "停止" : (sendWordGiven ?? (shellMode ? "実行" : "送信"));
  const sendReady = stopShown || canSend;

  return (
    <div className={cx("relative w-full", className)} style={safeArea ? { paddingBottom: "env(safe-area-inset-bottom)" } : undefined}>
      {/* soft glow while the assistant is replying */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -inset-1 rounded-[28px] blur-xl"
        style={{ background: "conic-gradient(from 180deg at 50% 50%, #6d7cff55, #34d1bf55, #ffb44c44, #ff6b8b44, #6d7cff55)" }}
        initial={false}
        animate={{ opacity: streaming && !reduce ? [0.35, 0.7, 0.35] : 0 }}
        transition={streaming && !reduce ? { repeat: Infinity, duration: 2.4, ease: "easeInOut" } : { duration: 0.3 }}
      />

      <AnimatePresence>
        {slashShown && (
          <Suggestions
            key="commands"
            id={`${uid}-commands`}
            label="スキル"
            items={matches}
            row={({ command, at }: SlashMatch<SlashCommand>) => ({
              key: command.name,
              content: (
                <>
                  <span className="max-w-[60%] shrink-0 truncate font-mono text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
                    /<Typed name={command.name} at={at} typed={slash?.length ?? 0} />
                  </span>
                  {command.description && (
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-neutral-500" title={command.description}>
                      {command.description}
                    </span>
                  )}
                </>
              ),
            })}
            active={slashActive}
            note={commandsNote}
            onHover={setPicked}
            onPick={(m) => putCommand(m.command.name)}
          />
        )}
        {emojiShown && (
          <Suggestions
            key="emoji"
            id={`${uid}-emoji`}
            label="絵文字"
            items={emojiMatches}
            row={({ emoji, name, at }: EmojiMatch) => ({
              key: emoji,
              content: (
                <>
                  <span className="w-6 shrink-0 text-center text-[18px] leading-none">{emoji}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
                    :<Typed name={name} at={at} typed={emojiTyped?.name.length ?? 0} />:
                  </span>
                </>
              ),
            })}
            active={emojiActive}
            onHover={setEmojiPicked}
            onPick={(m) => putEmoji(m.emoji)}
          />
        )}
      </AnimatePresence>

      <div
        {...dragProps}
        // The chat box itself, as the footer of the pages knows it (pass-to-page, index.css).
        data-chat-box=""
        className={cx(
          // The ring is a box-shadow too: a box-shadow in the style would take its place.
          "relative rounded-[24px] bg-white p-2 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_18px_40px_-24px_rgba(0,0,0,0.25)] ring-1 transition-[box-shadow] duration-200 dark:bg-surface",
          shellMode
            ? "ring-amber-500/50 focus-within:ring-amber-500/70 dark:ring-amber-400/40 dark:focus-within:ring-amber-400/60"
            : "ring-black/[0.08] focus-within:ring-black/25 dark:ring-white/[0.09] dark:focus-within:ring-white/25",
          disabled && "opacity-60",
        )}
      >
        {/* What is at the top takes the corners too: WebKit does not clip where a child takes the pointer to the
            rounded corners of an overflow-hidden parent, only where it is drawn (4rtofl/Gasho.Web#363). */}
        {top && <div className="-mx-2 -mt-2 mb-1 overflow-hidden rounded-t-[24px] [&>:first-child]:rounded-t-[inherit]">{top}</div>}
        {/* attachment chips */}
        <AnimatePresence initial={false}>
          {attachments.length > 0 && (
            <motion.ul
              key="chips"
              aria-label="添付ファイル"
              className="flex flex-wrap gap-2 overflow-hidden px-1 pb-1"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={reduce ? { duration: 0 } : { type: "spring", duration: 0.35, bounce: 0 }}
            >
              <AnimatePresence initial={false}>
                {attachments.map((a) => {
                  const kind = kindOf(a);
                  return (
                    <motion.li
                      key={a.id}
                      layout={!reduce}
                      initial={reduce ? false : { opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14 } }}
                      transition={{ type: "spring", duration: 0.3, bounce: 0.1 }}
                      className="group flex h-12 max-w-full items-center gap-2.5 rounded-xl bg-black/[0.04] py-1.5 pl-1.5 pr-1 ring-1 ring-black/[0.05] dark:bg-white/[0.05] dark:ring-white/[0.06]"
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-white text-neutral-500 dark:bg-white/[0.07]">
                        {a.previewUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.previewUrl} alt="" className="h-full w-full object-cover" draggable={false} />
                        ) : (
                          <Ico d={KIND_ICON[kind]} className="h-[18px] w-[18px]" />
                        )}
                      </span>
                      <span className="min-w-0 pr-1 leading-tight">
                        <span className="block max-w-[10.5rem] truncate text-[12.5px] font-medium text-neutral-800 dark:text-neutral-200 sm:max-w-[13rem]">{a.name}</span>
                        <span className="block text-[11.5px] text-neutral-500">{formatBytes(a.size)}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`${a.name} を外す`}
                        onClick={() => removeAttachment(a.id)}
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg sm:h-8 sm:w-8 ${softBtn} ${focusRing}`}
                      >
                        <Ico d={P.x} className="h-3.5 w-3.5" sw={2} />
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </motion.ul>
          )}
        </AnimatePresence>

        {/* the editor (CodeMirror), as tall as its text */}
        <motion.div
          ref={hostRef}
          style={{ height: h }}
          className={cx("overflow-hidden text-neutral-900 dark:text-neutral-100", TEXT, shellMode && "font-mono")}
        />

        {/* toolbar */}
        <div className="mt-1 flex items-center justify-between gap-2">
          {/* Scrolls sideways when the tools do not fit (a phone): nothing is squeezed or pushed under the send button.
              The right edge fades while more tools are hidden there. */}
          <div
            ref={toolsRef}
            className="scrollbar-none -my-0.5 flex min-w-0 items-center gap-0.5 overflow-x-auto py-0.5"
            style={toolsMore ? { maskImage: TOOLS_FADE, WebkitMaskImage: TOOLS_FADE } : undefined}
          >
            {shellMode && (
              <span
                title="「!」で始まる入力は、Claude Code のシェルモードで、そのままシェルのコマンドとして実行します"
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 text-[12.5px] font-medium text-amber-700 dark:text-amber-300"
              >
                <span className="font-mono font-semibold">!</span>
                シェル
              </span>
            )}
            {menuItems.length > 0 && (
              <PlusMenu
                disabled={disabled}
                items={
                  allowAttachments
                    ? [
                        {
                          id: "attach",
                          label: "ファイルを添付",
                          icon: <Ico d={P.clip} />,
                          disabledReason: shellMode
                            ? "シェルのコマンドには添付できません"
                            : attachments.length >= maxFiles
                              ? `添付できるファイルは ${maxFiles} 個までです`
                              : undefined,
                          onSelect: () => fileInput.current?.click(),
                        },
                        ...menuItems,
                      ]
                    : menuItems
                }
              />
            )}
            {allowAttachments && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  accept={accept}
                  onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                {menuItems.length === 0 && (
                <button
                  type="button"
                  disabled={disabled || shellMode || attachments.length >= maxFiles}
                  aria-label="ファイルを添付"
                  title={shellMode ? "シェルのコマンドには添付できません" : "ファイルを添付"}
                  onClick={() => fileInput.current?.click()}
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl sm:h-9 sm:w-9 ${softBtn} ${focusRing} disabled:pointer-events-none disabled:opacity-40`}
                >
                  <Ico d={P.clip} />
                </button>
                )}
              </>
            )}
            {models.length > 0 && (
              <ModelPicker
                models={models}
                value={activeModelId}
                disabled={disabled}
                pending={modelPending}
                onChange={(id) => {
                  setModelId(id);
                  onModelChange?.(id);
                }}
              />
            )}
            {actions}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {nearLimit && !showCount && (
              <span className={cx("text-[11.5px] tabular-nums", over ? "text-rose-500" : "text-neutral-500")} aria-live="polite">
                {text.length}/{maxLength}
              </span>
            )}

            {/* send ⇄ stop. The ring grows with the Stop button, so it stays around it. */}
            <motion.div
              className="relative h-10 w-10 shrink-0"
              whileHover={stopShown && !reduce ? { scale: 1.08 } : undefined}
              transition={motionTransitions.springSnappy}
            >
              {/* Turns the box around the ring, not the circle: framer-motion hands a `transform` string to the
                  browser, which turns an HTML box on the compositor, but computes `rotate` on the main thread every
                  frame. No initial={false}: with it, a screen opened on a busy session would not turn the ring. */}
              <motion.span
                aria-hidden
                className="pointer-events-none absolute -inset-[3px] h-[46px] w-[46px]"
                animate={streaming && !reduce ? { transform: ["rotate(0deg)", "rotate(360deg)"] } : { transform: "rotate(0deg)" }}
                transition={streaming && !reduce ? { repeat: Infinity, duration: 1.1, ease: "linear" } : { duration: 0 }}
              >
                <motion.svg
                  viewBox="0 0 46 46"
                  className="h-[46px] w-[46px] text-neutral-400"
                  initial={false}
                  animate={{ opacity: streaming ? 1 : 0, scale: streaming ? 1 : 0.85 }}
                  transition={{ duration: 0.2 }}
                >
                  <circle cx="23" cy="23" r="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="34 98" />
                </motion.svg>
              </motion.span>

              <motion.button
                type="button"
                aria-label={sendLabel}
                title={stopShown ? "停止（Esc）" : sendLabel}
                disabled={!sendReady}
                onClick={() => (stopShown ? onStop?.() : void submit())}
                initial={false}
                animate={{ borderRadius: stopShown ? 14 : 20 }}
                whileTap={reduce ? undefined : { scale: 0.92 }}
                transition={{ type: "spring", duration: 0.35, bounce: 0.25 }}
                className={cx(
                  "relative grid h-10 w-10 place-items-center overflow-hidden transition-colors duration-200 [-webkit-tap-highlight-color:transparent]",
                  sendReady
                    ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                    : "bg-black/[0.06] text-neutral-400 dark:bg-white/[0.08] dark:text-neutral-500",
                  stopShown && "[@media(hover:hover)]:hover:bg-neutral-700 dark:[@media(hover:hover)]:hover:bg-neutral-200",
                  focusRing,
                  "disabled:cursor-not-allowed",
                )}
              >
                <motion.span
                  className="absolute"
                  initial={false}
                  animate={{ opacity: stopShown ? 0 : 1, scale: stopShown ? 0.4 : 1, y: stopShown ? 8 : 0 }}
                  transition={{ type: "spring", duration: 0.35, bounce: 0.2 }}
                >
                  <Ico d={P.up} className="h-[18px] w-[18px]" sw={2.2} />
                </motion.span>
                <motion.span
                  className="absolute h-3 w-3 rounded-[3px] bg-current"
                  initial={false}
                  animate={{ opacity: stopShown ? 1 : 0, scale: stopShown ? 1 : 0.3 }}
                  transition={{ type: "spring", duration: 0.35, bounce: 0.3 }}
                />
              </motion.button>
            </motion.div>
          </div>
        </div>

        {/* drop zone overlay */}
        <AnimatePresence>
          {dragging && (
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[24px] bg-white/85 ring-2 ring-dashed ring-neutral-400 backdrop-blur-sm dark:bg-black/75 dark:ring-white/40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
            >
              <span className="flex items-center gap-2 text-[13.5px] font-medium text-neutral-700 dark:text-neutral-200">
                <Ico d={P.clip} /> ドロップして添付
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p id={`${uid}-hint`} className="sr-only">
        {enter ? "Enter で送信、Shift＋Enter で改行。" : enterToSend === false ? "Ctrl（⌘）＋Enter で送信、Enter で改行。" : "Ctrl（⌘）＋Enter で送信。"}Esc で返答を止めます。
      </p>
      {showCount ? (
        // EasyUI's preview: the hint (or an error) on the left, the character count on the right.
        <div className="flex min-h-[1.5rem] items-center justify-between gap-3 px-3 pt-2 text-[12px] text-neutral-500">
          <p role="alert" aria-live="polite" className={cx("min-w-0 truncate text-rose-500", !error && "sr-only")}>
            {error}
          </p>
          {!error && hintNode && <Hint>{hintNode}</Hint>}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {footer}
            <span className={cx("tabular-nums", over && "text-rose-500")}>
              {text.length}/{maxLength}
            </span>
          </div>
        </div>
      ) : (
        // Without a hint, an error or a part, the line takes no room (its live region stays, for an error to come).
        <div
          className={cx(
            "flex items-center justify-between gap-3 px-3 text-[12px] text-neutral-500",
            error || hintNode || footer ? "min-h-[1.5rem] pt-2" : "h-0 overflow-hidden",
          )}
        >
          <p role="alert" aria-live="polite" className={cx("min-w-0 truncate", error && "text-rose-500")}>
            {error}
          </p>
          {!error && hintNode && <Hint>{hintNode}</Hint>}
          {footer && <div className="ml-auto flex shrink-0 items-center gap-3">{footer}</div>}
        </div>
      )}
    </div>
  );
});

/**
 * The keyboard hint under the box, where it fits beside what is at the right of the line (the parts of Gasho's
 * plugins, the count) and on one line: one too wide goes onto a second line, which the height leaves out of sight. The
 * empty span first keeps the hint off the first line then (a line's first item stays on it however wide it is).
 * Not on touch screens.
 */
function Hint({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[18px] min-w-0 flex-1 flex-wrap overflow-hidden [@media(pointer:coarse)]:hidden">
      <span className="h-full" />
      <p className="flex items-center gap-1 whitespace-nowrap">{children}</p>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-[5px] bg-black/[0.06] px-1 font-sans text-[10.5px] font-medium text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
      {children}
    </kbd>
  );
}

export default PromptInput;

/* ========================================================================== */
/*  Demo — a tiny chat that streams a reply. Swap the fake streamer for your   */
/*  API, and render the reply with <AIResponse /> to get the full experience.  */
/* ========================================================================== */

interface DemoMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  files?: string[];
}

const REPLY =
  "Sure — here's a quick take. A good composer should feel instant: the box grows as you type, sending is one keystroke, and the moment the assistant starts replying the send button turns into a stop button so you're always in control.\n\nTry attaching a file, switching models, or pressing Escape while this is streaming.";

export function PromptInputDemo() {
  const [messages, setMessages] = useState<DemoMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const nextId = useRef(1);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);

  const stop = useCallback(() => {
    clearInterval(timer.current);
    setStreaming(false);
  }, []);

  const send = useCallback(({ text, files, model }: PromptSubmit) => {
    const id = nextId.current++;
    const replyId = nextId.current++;
    setMessages((m) => [
      ...m,
      { id, role: "user", text, files: files.map((f) => f.name) },
      { id: replyId, role: "assistant", text: "" },
    ]);
    setStreaming(true);
    const full = `[${model?.name ?? "Model"}] ${REPLY}`;
    let i = 0;
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      i = Math.min(full.length, i + 3);
      setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: full.slice(0, i) } : x)));
      if (i >= full.length) {
        clearInterval(timer.current);
        setStreaming(false);
      }
    }, 22);
  }, []);

  return (
    <div className="flex h-dvh flex-col bg-neutral-100 text-neutral-800 antialiased dark:bg-black dark:text-neutral-200">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-6 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-6">
          {messages.length === 0 && (
            <p className="py-24 text-center text-[14px] text-neutral-500">Say something to start. Your message streams back a reply.</p>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-auto flex max-w-[85%] flex-col items-end gap-1.5">
                {!!m.files?.length && (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {m.files.map((f) => (
                      <span key={f} className="rounded-lg bg-black/[0.06] px-2 py-1 text-[12px] text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
                        {f}
                      </span>
                    ))}
                  </div>
                )}
                {m.text && (
                  <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-neutral-900 px-3.5 py-2 text-[14.5px] leading-relaxed text-white dark:bg-white dark:text-neutral-900">
                    {m.text}
                  </p>
                )}
              </div>
            ) : (
              <p key={m.id} className="max-w-[92%] whitespace-pre-wrap break-words text-[14.5px] leading-[1.7]">
                {m.text || <span className="text-neutral-400">Thinking…</span>}
              </p>
            ),
          )}
          <div ref={bottom} />
        </div>
      </div>

      <div className="px-3 pb-3 pt-1 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <PromptInput onSend={send} streaming={streaming} onStop={stop} safeArea autoFocus />
        </div>
      </div>
    </div>
  );
}
