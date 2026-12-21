// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// From easyui.site (AIResponse). Gasho shows Claude's replies in it (4rtofl/Gasho.Epic#361),
// and draws code with CodeBlock and links with safeHref. Gasho changed: the user-visible strings are in Japanese, the
// colors are the theme's (they follow the light and dark themes), the Markdown parser draws what react-markdown with
// GitHub's extensions drew, no model is named by default, the good / poor buttons show only with onFeedback, and the
// header's timestamp shows on a phone too (the pages put when the turn ended and how long it took there).

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
// Gasho: a fenced code block goes through FenceView, which draws a gasho-ui block of a reply as a figure (reply-visuals).
import { FenceView } from "@/components/reply-visuals/fence-view";

/* -------------------------------------------------------------------------- */
/*  AIResponse — a streaming-ready AI message: markdown, code, sources, tools, */
/*  actions. One file · deps: react 19, framer-motion, tailwindcss.            */
/*  No lucide, no lib/utils. Gasho: colors from its theme tokens.            */
/*                                                                             */
/*  SECURITY: model output is untrusted. Every link (markdown links AND       */
/*  source URLs) goes through safeHref(): only http, https and mailto (and     */
/*  same-site relative paths) are ever rendered as links. javascript:, data:,  */
/*  vbscript:, file:, blob:, obfuscated variants (java\tscript:) and URLs with */
/*  embedded credentials are blocked and shown as plain text.                  */
/* -------------------------------------------------------------------------- */

/* ========================================================================== */
/*  Security                                                                  */
/* ========================================================================== */

const ALLOWED_PROTOCOLS = ["http:", "https:", "mailto:"];
const RELATIVE_BASE = "https://relative.invalid";

/**
 * Returns a safe href, or null if the URL must not become a link.
 * Uses the same URL parser the browser uses, so obfuscation tricks
 * (case, tabs/newlines, leading spaces, backslashes) can't slip through.
 */
export function safeHref(raw: string | null | undefined, allowed: string[] = ALLOWED_PROTOCOLS): string | null {
  if (!raw) return null;
  const value = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, RELATIVE_BASE);
  } catch {
    return null;
  }

  // Relative reference: "/docs", "./x", "#section", "?q=1"
  if (url.origin === RELATIVE_BASE) return value;

  if (!allowed.includes(url.protocol)) return null;
  if (url.username || url.password) return null; // https://trusted.com@evil.com tricks
  return url.href; // normalized, never the raw string
}

function hostOf(href: string): string {
  try {
    const u = new URL(href, RELATIVE_BASE);
    if (u.origin === RELATIVE_BASE) return "";
    if (u.protocol === "mailto:") return "email";
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const isExternal = (href: string) => {
  try {
    return new URL(href, RELATIVE_BASE).origin !== RELATIVE_BASE;
  } catch {
    return false;
  }
};

const safeColor = (c?: string) =>
  c && /^(#[0-9a-f]{3,8}|(rgb|hsl|oklch)a?\([0-9.,%\s/a-z-]+\)|[a-z]{3,20})$/i.test(c.trim()) ? c.trim() : undefined;

/* ========================================================================== */
/*  Types + context                                                           */
/* ========================================================================== */

export type AIResponseStatus = "idle" | "generating" | "streaming" | "complete" | "error" | "cancelled";

export interface AIResponseSource {
  id: string | number;
  title: string;
  url?: string;
  snippet?: string;
  sourceType?: "doc" | "github" | "web" | "api" | string;
}

export interface AIResponseContextValue {
  content: string;
  status: AIResponseStatus;
  modelName?: string;
  /** Gasho: what a pointer on the model's name tells (「CVP（Defense Access）」). */
  modelTitle?: string;
  sources: AIResponseSource[];
  copied: boolean;
  copyContent: () => void;
  onRegenerate?: () => void;
  onFeedback?: (type: "like" | "dislike") => void;
  feedback?: "like" | "dislike" | null;
  accentColor?: string;
}

const AIResponseContext = createContext<AIResponseContextValue | null>(null);

export function useAIResponseContext() {
  const ctx = useContext(AIResponseContext);
  if (!ctx) throw new Error("AIResponse compound components must be used within <AIResponse>");
  return ctx;
}

/* ========================================================================== */
/*  Small utilities                                                           */
/* ========================================================================== */

const SPRING = { type: "spring", duration: 0.4, bounce: 0 } as const;
const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.readOnly = true;
    ta.setAttribute("aria-hidden", "true");
    Object.assign(ta.style, { position: "fixed", left: "-9999px", top: "0" });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    if (await copyText(text)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    }
  }, []);
  return { copied, copy };
}

/* ---------------------------------- Icons ---------------------------------- */

const PATHS = {
  copy: "M9 9h10v10H9zM5 15V5h10",
  check: "M5 12.5l4.5 4.5L19 7.5",
  retry: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  up: "M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z",
  external: "M7 17 17 7M8 7h9v9",
  chevron: "m6 9 6 6 6-6",
  tool: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4Z",
  alert: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8v5M12 16.5v.01",
};

function Ico({ d, className = "h-3.5 w-3.5", sw = 1.7 }: { d: string; className?: string; sw?: number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/* ---------------------------------- Styles --------------------------------- */

const muted = "text-muted-foreground";
const hair = "ring-1 ring-border";
const wash = "bg-foreground/[0.03]";
const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring";
const iconBtn = `grid h-8 min-w-8 place-items-center rounded-lg text-muted-foreground transition-[color,background-color,transform] duration-150 active:scale-[0.94] [-webkit-tap-highlight-color:transparent] max-sm:h-10 max-sm:min-w-10 [@media(hover:hover)]:hover:bg-surface-hover [@media(hover:hover)]:hover:text-foreground ${focus}`;

/* ========================================================================== */
/*  Markdown (small, streaming-friendly, never touches innerHTML)             */
/* ========================================================================== */

/*
 * Gasho: what Claude writes is CommonMark with GitHub's extensions, and the conversation showed it with react-markdown
 * (remark-gfm, remark-breaks). The parser draws the same: headings 1–6, a single newline as a line break, nested lists
 * and task lists, an ordered list's first number, quotes holding blocks, a table's column alignment, ~~strikethrough~~,
 * _emphasis_, escaped characters, <autolinks> and bare URLs. An image is a link to it (nothing is loaded from other
 * servers), and raw HTML is shown as typed text, never drawn.
 */

type Align = "left" | "center" | "right" | undefined;

interface ListItem {
  /** A task list's item: whether its box is checked. */
  checked?: boolean;
  blocks: Block[];
}

type Block =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "paragraph"; lines: string[] }
  /** `open`: its closing fence is not there (yet): the text ended inside it. */
  | { type: "code"; lang: string; code: string; open: boolean }
  | { type: "list"; ordered: boolean; start?: number; items: ListItem[] }
  | { type: "quote"; blocks: Block[] }
  | { type: "table"; headers: string[]; aligns: Align[]; rows: string[][] }
  | { type: "hr" };

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/,
  heading: /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/,
  item: /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/,
  quote: /^ {0,3}>\s?(.*)$/,
  hr: /^ {0,3}([-*_])(\s*\1){2,}\s*$/,
  tableDiv: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
  task: /^\[([ xX])\]\s+(.*)$/s,
};

/** The cells of a table's row: split at | that is not escaped (\|) nor in `code`. */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let code = false;
  const l = line.trim().replace(/^\|/, "");
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (c === "\\" && l[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (c === "`") {
      code = !code;
      cell += c;
    } else if (c === "|" && !code) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  if (cell.trim() || !/\|\s*$/.test(l)) cells.push(cell.trim());
  return cells;
}

function alignOf(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(":");
  const right = c.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : undefined;
}

const indentOf = (l: string) => l.length - l.trimStart().length;
const isTable = (lines: string[], i: number) => lines[i].includes("|") && i + 1 < lines.length && RE.tableDiv.test(lines[i + 1]) && lines[i + 1].includes("-");

function parseLines(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;

  const startsBlock = (idx: number) => {
    const l = lines[idx];
    return RE.fence.test(l) || RE.heading.test(l) || RE.hr.test(l) || RE.item.test(l) || RE.quote.test(l) || isTable(lines, idx);
  };

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(RE.fence);
    if (fence) {
      const mark = fence[1];
      const indent = indentOf(line);
      const code: string[] = [];
      i++;
      // Closed by a fence of the same character, at least as long (it may be missing while streaming).
      while (i < lines.length && !(lines[i].trim().startsWith(mark) && new RegExp(`^\\s*${mark[0] === "`" ? "`" : "~"}{${mark.length},}\\s*$`).test(lines[i]))) {
        const l = lines[i++];
        code.push(l.slice(Math.min(indent, indentOf(l))));
      }
      const open = i >= lines.length;
      i++;
      out.push({ type: "code", lang: fence[2] || "text", code: code.join("\n"), open });
      continue;
    }

    if (isTable(lines, i)) {
      const headers = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map(alignOf);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
      out.push({ type: "table", headers, aligns, rows });
      continue;
    }

    const h = line.match(RE.heading);
    if (h) {
      out.push({ type: "heading", level: h[1].length as 1 | 2 | 3 | 4 | 5 | 6, text: h[2] ?? "" });
      i++;
      continue;
    }

    if (RE.hr.test(line)) {
      out.push({ type: "hr" });
      i++;
      continue;
    }

    if (RE.quote.test(line)) {
      const q: string[] = [];
      // A line that follows without ">" goes on the quote's paragraph (a lazy continuation).
      while (i < lines.length && (RE.quote.test(lines[i]) || (q.length && lines[i].trim() && !startsBlock(i)))) {
        const m = lines[i].match(RE.quote);
        q.push(m ? m[1] : lines[i]);
        i++;
      }
      out.push({ type: "quote", blocks: parseLines(q) });
      continue;
    }

    const first = line.match(RE.item);
    if (first) {
      const ordered = /\d/.test(first[2]);
      const base = first[1].length;
      const items: { checked?: boolean; lines: string[] }[] = [];
      let content = base + first[2].length + 1;
      while (i < lines.length) {
        const l = lines[i];
        const m = l.match(RE.item);
        if (m && m[1].length < content && m[1].length >= base - 1 && /\d/.test(m[2]) === ordered && m[1].length <= base + 1) {
          const text = m[3] ?? "";
          const task = text.match(RE.task);
          items.push(task ? { checked: task[1] !== " ", lines: [task[2]] } : { lines: [text] });
          content = m[1].length + m[2].length + 1;
          i++;
          continue;
        }
        if (!l.trim()) {
          // A blank line goes on only when what follows belongs to the list.
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          const next = lines[j];
          const nm = next?.match(RE.item);
          if (next === undefined || !(indentOf(next) >= content || (nm && nm[1].length <= base + 1 && /\d/.test(nm[2]) === ordered))) break;
          items[items.length - 1].lines.push("");
          i++;
          continue;
        }
        const cur = items[items.length - 1];
        if (indentOf(l) >= content || (indentOf(l) > base && m)) {
          // A nested block (a list, code): its indent taken off.
          cur.lines.push(l.slice(Math.min(content, indentOf(l))));
          i++;
          continue;
        }
        // A lazy continuation of the item's paragraph.
        if (cur.lines[cur.lines.length - 1]?.trim() && !startsBlock(i)) {
          cur.lines.push(l.trim());
          i++;
          continue;
        }
        break;
      }
      const start = ordered ? Number.parseInt(first[2], 10) : undefined;
      out.push({
        type: "list",
        ordered,
        ...(start !== undefined && start !== 1 ? { start } : {}),
        items: items.map((it) => ({ ...(it.checked !== undefined ? { checked: it.checked } : {}), blocks: parseLines(it.lines) })),
      });
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !(para.length && startsBlock(i))) para.push(lines[i++].trim());
    out.push({ type: "paragraph", lines: para });
  }
  return out;
}

export function parseMarkdown(raw: string): Block[] {
  return parseLines(raw.replace(/\r\n?/g, "\n").split("\n"));
}

const INLINE = new RegExp(
  [
    String.raw`\\[!-/:-@[-\x60{-~]`, // an escaped character
    String.raw`(\x60+)[^\x60\n](?:[\s\S]*?[^\x60])?\1(?!\x60)`, // `code`, ``co`de``
    String.raw`!\[[^\]\n]*\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)`, // ![image](src)
    String.raw`\[[^\]\n]+\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)`, // [link](href)
    String.raw`<(?:https?:\/\/|mailto:)[^>\s]+>`, // <https://…>
    String.raw`https?:\/\/[^\s<]*[^\s<.,:;"')\]!?*_~]`, // a bare URL
    String.raw`\*\*(?=\S)[^\n]*?\S\*\*`, // **strong**
    String.raw`(?<![\w_])__(?=\S)[^\n]*?\S__(?![\w_])`, // __strong__
    String.raw`~~(?=\S)[^\n]*?\S~~`, // ~~strikethrough~~
    String.raw`\*(?=[^\s*])[^*\n]*?[^\s*]\*|\*[^\s*]\*`, // *em*
    String.raw`(?<![\w_])_(?=[^\s_])[^_\n]*?[^\s_]_(?![\w_])|(?<![\w_])_[^\s_]_(?![\w_])`, // _em_
  ].join("|"),
  "g",
);

const linkParts = (t: string) => t.match(/^!?\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))*)/);

function Link({ href, children }: { href: string | undefined; children: React.ReactNode }) {
  const safe = safeHref(href);
  if (!safe) {
    // Unsafe or unparseable → plain text, never a link
    return (
      <span className="underline decoration-dotted decoration-muted-foreground underline-offset-4" title="安全のためリンクを無効にしました">
        {children}
      </span>
    );
  }
  const external = isExternal(safe);
  const host = hostOf(safe);
  return (
    <a
      href={safe}
      title={host ? `${host} — ${safe}` : safe}
      {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow ugc", referrerPolicy: "no-referrer" as const } : {})}
      className={`break-words underline decoration-muted-foreground underline-offset-[3px] transition-[text-decoration-color] duration-150 [@media(hover:hover)]:hover:decoration-current ${focus} rounded-sm`}
    >
      {children}
    </a>
  );
}

/**
 * How the page draws an image of the Markdown (Gasho: 4rtofl/Gasho.Epic#576): given the link it is without it,
 * as `fallback`. Without one, an image is a link to it, so that opening a conversation loads nothing from other servers.
 */
export const InlineImage = createContext<React.ComponentType<{ src?: string; alt: string; fallback: React.ReactNode }> | null>(null);

function MarkdownImage({ src, alt }: { src: string | undefined; alt: string }) {
  const Draw = useContext(InlineImage);
  const link = <Link href={src}>画像：{alt || safeHref(src) || ""}</Link>;
  return Draw ? <Draw src={src} alt={alt} fallback={link} /> : link;
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  // A fresh regex per call: renderInline recurses, and a shared /g regex would
  // have its lastIndex clobbered by the nested call (infinite loop).
  const re = new RegExp(INLINE.source, "g");
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const t = m[0];
    const k = m.index;
    if (t.startsWith("\\")) {
      nodes.push(t.slice(1));
    } else if (t.startsWith("`")) {
      const ticks = m[1].length;
      const inner = t.slice(ticks, -ticks);
      nodes.push(
        <code key={k} className="rounded-md bg-surface-raised px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
          {/^ .* $/.test(inner) && inner.trim() ? inner.slice(1, -1) : inner}
        </code>,
      );
    } else if (t.startsWith("![")) {
      // An image is a link to it, unless the page draws it (InlineImage).
      const parts = linkParts(t);
      const alt = parts?.[1] ?? "";
      nodes.push(<MarkdownImage key={k} src={parts?.[2]} alt={alt} />);
    } else if (t.startsWith("[")) {
      const parts = linkParts(t);
      if (parts) nodes.push(<Link key={k} href={parts[2]}>{renderInline(parts[1])}</Link>);
      else nodes.push(t);
    } else if (t.startsWith("<")) {
      const href = t.slice(1, -1);
      nodes.push(<Link key={k} href={href}>{href}</Link>);
    } else if (/^https?:/.test(t)) {
      nodes.push(<Link key={k} href={t}>{t}</Link>);
    } else if (t.startsWith("**") || t.startsWith("__")) {
      nodes.push(<strong key={k} className="font-semibold text-foreground">{renderInline(t.slice(2, -2))}</strong>);
    } else if (t.startsWith("~~")) {
      nodes.push(<del key={k} className="text-muted-foreground">{renderInline(t.slice(2, -2))}</del>);
    } else {
      nodes.push(<em key={k}>{renderInline(t.slice(1, -1))}</em>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** A paragraph's lines, each newline a line break (as remark-breaks). */
function renderLines(lines: string[]): React.ReactNode[] {
  return lines.flatMap((l, i) => (i === 0 ? renderInline(l) : [<br key={`br${i}`} />, ...renderInline(l)]));
}

function Caret() {
  const reduce = useReducedMotion();
  return (
    <motion.span
      aria-hidden
      className="ml-[3px] inline-block h-[1.05em] w-[2px] translate-y-[0.2em] rounded-full bg-current"
      animate={reduce ? { opacity: 0.7 } : { opacity: [1, 0.15, 1] }}
      transition={reduce ? undefined : { repeat: Infinity, duration: 1.1, ease: "easeInOut" }}
    />
  );
}

const HEADING = {
  1: "mt-5 mb-2 text-lg font-semibold",
  2: "mt-5 mb-2 text-base font-semibold",
  3: "mt-4 mb-1.5 text-sm font-semibold",
  4: "mt-3 mb-1 text-sm font-semibold",
  5: "mt-3 mb-1 text-sm font-medium",
  6: "mt-3 mb-1 text-sm font-medium text-muted-foreground",
} as const;

/** Blocks, drawn. `tight`: a list item's, whose paragraphs take no room around them. */
function Blocks({ blocks, tight = false, caret }: { blocks: Block[]; tight?: boolean; caret?: React.ReactNode }) {
  const lastIdx = blocks.length - 1;
  return (
    <>
      {blocks.map((b, idx) => {
        const key = `${idx}-${b.type}`;
        const end = idx === lastIdx ? caret : null;
        switch (b.type) {
          case "heading": {
            const Tag = `h${b.level}` as const;
            return (
              <Tag key={key} className={HEADING[b.level]}>
                {renderInline(b.text)}
                {end}
              </Tag>
            );
          }
          case "paragraph":
            return tight ? (
              <div key={key}>
                {renderLines(b.lines)}
                {end}
              </div>
            ) : (
              <p key={key} className="my-2">
                {renderLines(b.lines)}
                {end}
              </p>
            );
          case "code":
            return <FenceView key={key} language={b.lang} code={b.code} open={b.open} />;
          case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            const tasks = !b.ordered && b.items.some((it) => it.checked !== undefined);
            return (
              <Tag
                key={key}
                start={b.start}
                className={cx(
                  "my-2 space-y-1",
                  tasks ? "pl-1" : "pl-5",
                  b.ordered ? "list-decimal marker:text-muted-foreground marker:tabular-nums" : !tasks && "list-disc",
                )}
              >
                {b.items.map((it, j) => (
                  <li key={j} className={cx("break-words [&>ol]:my-1 [&>ul]:my-1", it.checked !== undefined && "list-none")}>
                    {it.checked !== undefined && (
                      <input type="checkbox" checked={it.checked} disabled readOnly aria-label={it.checked ? "済み" : "未完了"} className="mr-1.5 align-middle" />
                    )}
                    {it.checked !== undefined && it.blocks[0]?.type === "paragraph" ? (
                      <>
                        {renderLines(it.blocks[0].lines)}
                        <Blocks blocks={it.blocks.slice(1)} tight caret={j === b.items.length - 1 ? end : null} />
                      </>
                    ) : (
                      <Blocks blocks={it.blocks} tight caret={j === b.items.length - 1 ? end : null} />
                    )}
                  </li>
                ))}
              </Tag>
            );
          }
          case "quote":
            return (
              <blockquote key={key} className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
                <Blocks blocks={b.blocks} caret={end} />
              </blockquote>
            );
          case "hr":
            return <hr key={key} className="my-4 border-border" />;
          case "table":
            return (
              <div key={key} className="my-3 overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left text-[length:calc(13px*var(--chat-scale,1))]">
                  <thead className="bg-surface-raised">
                    <tr>
                      {b.headers.map((h, j) => (
                        <th key={j} scope="col" style={b.aligns[j] ? { textAlign: b.aligns[j] } : undefined} className="border-b border-border px-2.5 py-1.5 font-medium whitespace-nowrap">
                          {renderInline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r}>
                        {b.headers.map((_, c) => (
                          <td key={c} style={b.aligns[c] ? { textAlign: b.aligns[c] } : undefined} className="border-b border-border/60 px-2.5 py-1.5 align-top">
                            {renderInline(row[c] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

/* ========================================================================== */
/*  CodeBlock                                                                 */
/* ========================================================================== */

export interface CodeBlockProps {
  language?: string;
  code: string;
  filename?: string;
  className?: string;
}

export const CodeBlock: React.FC<CodeBlockProps> = ({ language = "text", code, filename, className }) => {
  const { copied, copy } = useCopy();
  return (
    <figure className={cx("my-4 overflow-hidden rounded-xl", wash, hair, className)}>
      <figcaption className="flex h-9 items-center justify-between pl-3.5 pr-1.5">
        {/* Sizes follow the conversation's text size where it is in one (see .chat-text in index.css). */}
        <span className={`truncate font-mono text-[length:calc(11px*var(--chat-scale,1))] ${muted}`}>{filename || language}</span>
        <button
          type="button"
          onClick={() => copy(code)}
          aria-label={copied ? "コードをコピーしました" : "コードをコピー"}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[length:calc(11.5px*var(--chat-scale,1))] text-muted-foreground transition-colors duration-150 [@media(hover:hover)]:hover:text-foreground ${focus}`}
        >
          <Ico d={copied ? PATHS.check : PATHS.copy} className={cx("h-3 w-3", copied && "text-emerald-500")} sw={copied ? 2.2 : 1.7} />
          <span className={copied ? "text-emerald-500" : ""}>{copied ? "コピーしました" : "コピー"}</span>
        </button>
      </figcaption>
      <pre
        tabIndex={0}
        aria-label={`${filename || language} のコード`}
        className="overflow-x-auto px-3.5 pb-3.5 pt-0.5 font-mono text-[length:calc(12.5px*var(--chat-scale,1))] leading-[1.7] text-foreground/90 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <code>{code}</code>
      </pre>
    </figure>
  );
};

/* ========================================================================== */
/*  Header                                                                    */
/* ========================================================================== */

export interface AIResponseHeaderProps {
  title?: string;
  modelBadge?: string;
  timestamp?: string;
  icon?: React.ReactNode;
  /** Gasho: what the status says in place of the status's own words (the pages' 「確認」 and 「途中」). */
  statusLabel?: React.ReactNode;
  className?: string;
}

function Orb({ active, accent }: { active: boolean; accent?: string }) {
  const reduce = useReducedMotion();
  const bg = accent
    ? `conic-gradient(from 200deg, ${accent}, color-mix(in srgb, ${accent} 30%, white), ${accent})`
    : "conic-gradient(from 200deg, #c7d2fe, #fbcfe8, #fde68a, #a7f3d0, #c7d2fe)";
  return (
    <motion.span
      aria-hidden
      className="relative block h-[18px] w-[18px] shrink-0 rounded-full"
      style={{ background: bg, boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.45), 0 1px 4px rgba(120,120,160,0.35)" }}
      animate={active && !reduce ? { rotate: 360 } : { rotate: 0 }}
      transition={active && !reduce ? { repeat: Infinity, duration: 7, ease: "linear" } : { duration: 0.3 }}
    />
  );
}

const Shimmer: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const reduce = useReducedMotion();
  return (
    <motion.span
      className="bg-clip-text text-transparent"
      style={{
        backgroundImage: "linear-gradient(90deg, var(--muted-foreground) 35%, var(--foreground) 50%, var(--muted-foreground) 65%)",
        backgroundSize: "250% 100%",
      }}
      animate={reduce ? undefined : { backgroundPosition: ["120% 0", "-120% 0"] }}
      transition={reduce ? undefined : { repeat: Infinity, duration: 1.8, ease: "linear" }}
    >
      {children}
    </motion.span>
  );
};

/** What the header says of each status. */
export const STATUS_LABELS: Record<AIResponseStatus, string> = {
  idle: "",
  generating: "生成中",
  streaming: "生成中",
  complete: "完了",
  error: "エラー",
  cancelled: "中断",
};

export const AIResponseHeader: React.FC<AIResponseHeaderProps> = ({ title = "アシスタント", modelBadge, timestamp, icon, statusLabel, className }) => {
  const { status, modelName, modelTitle, accentColor } = useAIResponseContext();
  const badge = modelBadge || modelName;
  const badgeTitle = modelBadge ? undefined : modelTitle;
  const busy = status === "streaming" || status === "generating";
  const label = statusLabel ?? STATUS_LABELS[status];

  return (
    <header className={cx("flex items-center justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        {icon ?? <Orb active={busy} accent={accentColor} />}
        <span className="truncate text-[length:calc(13px*var(--chat-scale,1))] font-medium tracking-[-0.01em] text-foreground">{title}</span>
        {badge && (
          <span title={badgeTitle} className={`truncate text-[length:calc(12px*var(--chat-scale,1))] ${muted}`}>
            {badge}
          </span>
        )}
      </div>

      <div className={`flex shrink-0 items-center gap-3 text-[length:calc(12px*var(--chat-scale,1))] ${muted}`} role="status" aria-live="polite">
        {busy ? (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
            <Shimmer>{label}</Shimmer>
          </span>
        ) : status === "error" ? (
          <span className="text-destructive">{label}</span>
        ) : status === "cancelled" ? (
          <span className="text-amber-500">{label}</span>
        ) : (
          label && <span>{label}</span>
        )}
        {timestamp && <span className="whitespace-nowrap tabular-nums">{timestamp}</span>}
      </div>
    </header>
  );
};

/* ========================================================================== */
/*  Content                                                                   */
/* ========================================================================== */

export interface AIResponseContentProps {
  /** Gasho: the Markdown to draw in place of the response's content; drawn as it is, whatever the status. */
  text?: string;
  className?: string;
}

/** Markdown drawn by the parser above; parsed again only when its text changes. */
export const MarkdownBlocks = React.memo(function MarkdownBlocks({ text, streaming = false, className }: { text: string; streaming?: boolean; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const last = blocks[blocks.length - 1]?.type;
  const caret = streaming ? <Caret /> : null;
  return (
    <div aria-live={streaming ? "polite" : undefined} aria-busy={streaming || undefined} className={cx("min-w-0 break-words text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0", className)}>
      <Blocks blocks={blocks} caret={last === "code" || last === "table" || last === "hr" ? null : caret} />
      {streaming && (last === "code" || last === "table" || last === "hr") && <Caret />}
    </div>
  );
});

export const AIResponseContent: React.FC<AIResponseContentProps> = ({ text, className }) => {
  const { content, status, onRegenerate } = useAIResponseContext();
  const reduce = useReducedMotion();

  if (text !== undefined) return <MarkdownBlocks text={text} className={className} />;

  if (status === "generating" && !content) {
    return (
      <div className="space-y-2.5 py-5" role="status" aria-label="返答を生成しています">
        {["w-3/4", "w-11/12", "w-1/2"].map((w, i) => (
          <motion.div
            key={i}
            className={`h-2.5 rounded-full bg-muted ${w}`}
            animate={reduce ? undefined : { opacity: [0.5, 1, 0.5] }}
            transition={reduce ? undefined : { repeat: Infinity, duration: 1.6, delay: i * 0.15, ease: "easeInOut" }}
          />
        ))}
      </div>
    );
  }

  if (status === "error") {
    return (
      <div role="alert" className="my-5 flex items-start gap-3 rounded-xl bg-destructive/[0.06] p-4 ring-1 ring-destructive/20">
        <Ico d={PATHS.alert} className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
          <p className="font-medium text-foreground">返答を最後まで作れませんでした</p>
          <p className={`mt-0.5 break-words ${muted}`}>{content || "接続が切れたか、時間切れになりました。"}</p>
          {onRegenerate && (
            <button type="button" onClick={onRegenerate} className={`mt-2 rounded-md text-[12.5px] font-medium text-foreground underline decoration-border underline-offset-4 ${focus}`}>
              もう一度
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!content) return null;
  return <MarkdownBlocks text={content} streaming={status === "streaming"} className={cx("py-5", className)} />;
};

/* ========================================================================== */
/*  Sources                                                                   */
/* ========================================================================== */

export interface AIResponseSourcesProps {
  sources?: AIResponseSource[];
  title?: string;
  defaultExpanded?: boolean;
  className?: string;
}

export const AIResponseSources: React.FC<AIResponseSourcesProps> = ({ sources: propSources, title = "出典", defaultExpanded = false, className }) => {
  const { sources: ctx } = useAIResponseContext();
  const sources = propSources ?? ctx;
  const [open, setOpen] = useState(defaultExpanded);
  if (!sources?.length) return null;

  return (
    <div className={cx("pt-2", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg pr-2 text-[12.5px] text-muted-foreground transition-colors duration-150 [@media(hover:hover)]:hover:text-foreground ${focus}`}
      >
        <Ico d={PATHS.chevron} className={cx("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} />
        {title}
        <span className="tabular-nums">{sources.length}</span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING} className="overflow-hidden">
            {sources.map((s, i) => {
              const href = safeHref(s.url);
              const host = href ? hostOf(href) : "";
              const inner = (
                <>
                  <span className={`mt-px w-4 shrink-0 text-right text-[11.5px] tabular-nums ${muted}`}>{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">{s.title}</span>
                      {host && <span className={`shrink-0 text-[11.5px] ${muted}`}>{host}</span>}
                    </span>
                    {s.snippet && <span className={`mt-0.5 line-clamp-1 block text-[12px] ${muted}`}>{s.snippet}</span>}
                  </span>
                  {href && isExternal(href) && <Ico d={PATHS.external} className={`mt-0.5 h-3 w-3 shrink-0 ${muted}`} />}
                </>
              );
              const row = "flex items-start gap-3 rounded-xl px-2.5 py-2";
              return (
                <li key={s.id ?? i}>
                  {href ? (
                    <a
                      href={href}
                      title={href}
                      {...(isExternal(href) ? { target: "_blank", rel: "noopener noreferrer nofollow ugc", referrerPolicy: "no-referrer" as const } : {})}
                      className={`${row} transition-colors duration-150 [@media(hover:hover)]:hover:bg-surface-hover ${focus}`}
                    >
                      {inner}
                    </a>
                  ) : (
                    <div className={row} title={s.url ? "安全のためリンクを無効にしました" : undefined}>
                      {inner}
                    </div>
                  )}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
};

/* ========================================================================== */
/*  Tools summary                                                             */
/* ========================================================================== */

export interface AIResponseToolsSummaryProps {
  toolCount: number;
  tools?: Array<{ name: string; status?: "success" | "running" | "error"; duration?: string }>;
  /** Gasho: how many of the calls failed, and whether one runs, said on the button. */
  errors?: number;
  running?: boolean;
  /** Gasho: what the summary shows opened, in place of the list of `tools`; drawn only while it is open. */
  children?: React.ReactNode;
  onToggleDetails?: () => void;
  className?: string;
}

const DOT = { success: "bg-emerald-500", running: "animate-pulse bg-amber-400", error: "bg-destructive" } as const;
const DOT_LABELS = { success: "成功", running: "実行中", error: "エラー" } as const;

export const AIResponseToolsSummary: React.FC<AIResponseToolsSummaryProps> = ({ toolCount, tools = [], errors = 0, running = false, children, onToggleDetails, className }) => {
  const [open, setOpen] = useState(false);
  if (toolCount <= 0) return null;
  const hasDetails = children !== undefined || tools.length > 0;

  return (
    <div className={cx("pt-1", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          onToggleDetails?.();
        }}
        className={`inline-flex min-h-8 items-center gap-2 rounded-full bg-surface pl-3 pr-2.5 text-[length:calc(12.5px*var(--chat-scale,1))] text-muted-foreground ${hair} transition-[color,background-color,transform] duration-150 active:scale-[0.98] [@media(hover:hover)]:hover:text-foreground ${focus}`}
      >
        <Ico d={PATHS.tool} className={cx("h-3 w-3", errors > 0 && "text-destructive")} />
        <span className="tabular-nums">ツールを {toolCount} 回使いました</span>
        {running && (
          <span className="flex items-center gap-1 text-amber-500">
            <span className={cx("h-1.5 w-1.5 rounded-full", DOT.running)} aria-hidden />
            実行中
          </span>
        )}
        {errors > 0 && <span className="tabular-nums text-destructive">エラー {errors} 回</span>}
        <Ico d={PATHS.chevron} className={cx("h-3 w-3 transition-transform duration-200", open && "rotate-180")} />
      </button>

      <AnimatePresence initial={false}>
        {open && hasDetails && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING} className="overflow-hidden">
            {children ?? (
              <ul>
                {tools.map((t, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-1 py-1.5 text-[12.5px]">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", DOT[t.status ?? "success"])} aria-hidden />
                      <span className="truncate font-mono text-foreground/90">{t.name}</span>
                      <span className="sr-only">{DOT_LABELS[t.status ?? "success"]}</span>
                    </span>
                    {t.duration && <span className={`shrink-0 tabular-nums ${muted}`}>{t.duration}</span>}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

/* ========================================================================== */
/*  Actions                                                                   */
/* ========================================================================== */

export interface AIResponseActionsProps {
  className?: string;
  /** Gasho: more buttons after copy and regenerate (a Reaction's post opens its session). */
  children?: React.ReactNode;
}

export const AIResponseActions: React.FC<AIResponseActionsProps> = ({ className, children }) => {
  const { copied, copyContent, onRegenerate, onFeedback, feedback, status } = useAIResponseContext();
  const busy = status === "streaming" || status === "generating";

  return (
    <div className={cx("-ml-2 flex items-center gap-0.5 pt-3", className)}>
      <button type="button" onClick={copyContent} className={iconBtn} aria-label={copied ? "返答をコピーしました" : "返答をコピー"} title="コピー">
        <Ico d={copied ? PATHS.check : PATHS.copy} className={cx("h-[15px] w-[15px]", copied && "text-emerald-500")} sw={copied ? 2.2 : 1.7} />
      </button>

      {onRegenerate && (
        <button type="button" onClick={onRegenerate} disabled={busy} className={`${iconBtn} disabled:pointer-events-none disabled:opacity-30`} aria-label="返答を作り直す" title="再生成">
          <Ico d={PATHS.retry} className={cx("h-[15px] w-[15px]", busy && "animate-spin")} />
        </button>
      )}

      {/* Gasho: the good / poor buttons only when something takes the feedback. */}
      {onFeedback && (
        <>
          <span className="mx-1 h-4 w-px bg-border" aria-hidden />
          <button
            type="button"
            onClick={() => onFeedback("like")}
            aria-pressed={feedback === "like"}
            aria-label="良い返答"
            title="良い返答"
            className={cx(iconBtn, feedback === "like" && "bg-surface-hover !text-foreground")}
          >
            <Ico d={PATHS.up} className="h-[15px] w-[15px]" />
          </button>
          <button
            type="button"
            onClick={() => onFeedback("dislike")}
            aria-pressed={feedback === "dislike"}
            aria-label="良くない返答"
            title="良くない返答"
            className={cx(iconBtn, feedback === "dislike" && "bg-surface-hover !text-foreground")}
          >
            <Ico d={PATHS.up} className="h-[15px] w-[15px] rotate-180" />
          </button>
        </>
      )}
      {children}
    </div>
  );
};

/* ========================================================================== */
/*  Root                                                                      */
/* ========================================================================== */

export interface AIResponseProps {
  /** Markdown text. Safe to stream into: unfinished code fences and lists render fine */
  content?: string;
  status?: AIResponseStatus;
  modelName?: string;
  /** Gasho: what a pointer on the model's name tells. */
  modelTitle?: string;
  sources?: AIResponseSource[];
  /** Any CSS color (validated). Tints the orb */
  accentColor?: string;
  /** Gasho: what the copy button copies, in place of `content`; a function is called only when it is pressed. */
  copyText?: string | (() => string);
  onRegenerate?: () => void;
  /** The good / poor buttons show only with it. */
  onFeedback?: (type: "like" | "dislike") => void;
  className?: string;
  /** Custom composition using the compound parts. Defaults to header + content + sources + actions */
  children?: React.ReactNode;
}

export const AIResponse: React.FC<AIResponseProps> = ({
  content = "",
  status = "complete",
  modelName,
  modelTitle,
  sources = [],
  accentColor,
  copyText,
  onRegenerate,
  onFeedback,
  className,
  children,
}) => {
  const { copied, copy } = useCopy();
  const [feedback, setFeedback] = useState<"like" | "dislike" | null>(null);

  const value: AIResponseContextValue = {
    content,
    status,
    modelName,
    modelTitle,
    sources,
    copied,
    copyContent: () => void copy(typeof copyText === "function" ? copyText() : (copyText ?? content)),
    onRegenerate,
    onFeedback:
      onFeedback &&
      ((type) => {
        setFeedback((prev) => (prev === type ? null : type));
        onFeedback(type);
      }),
    feedback,
    accentColor: safeColor(accentColor),
  };

  return (
    <AIResponseContext.Provider value={value}>
      <article
        aria-label="AI の返答"
        aria-busy={status === "streaming" || status === "generating"}
        className={cx("w-full rounded-[20px] bg-surface p-4 text-foreground/90 antialiased sm:p-6", hair, className)}
      >
        {children ?? (
          <>
            <AIResponseHeader />
            <AIResponseContent />
            {sources.length > 0 && <AIResponseSources />}
            <AIResponseActions />
          </>
        )}
      </article>
    </AIResponseContext.Provider>
  );
};

export default AIResponse;
