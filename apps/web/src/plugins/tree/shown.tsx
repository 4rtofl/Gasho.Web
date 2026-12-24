// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts that show something: text, markdown, code, diff, image, badge, icon, time, progress, empty, callout.
import { LoaderCircle, X } from "lucide-react";
import { memo, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { PluginBadge2, PluginPress, PluginTime2 } from "@gasho/protocol";
import { GitHubMarkdown } from "@/components/markdown";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { lengthOf, useClock } from "./clock";
import { knownIcon, ToneIcon, TreeIcon } from "./icons";
import { imageSrc } from "./images";
import { TONE_BAR, TONE_BOX, TONE_SOFT, TONE_TEXT } from "./looks";
import { Nodes, type Parts } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { Pressable, usePress, usePresser } from "./press";
import { Failure, NONE, useInput, useLook, useScope, useSend } from "./scope";

const TEXT_STYLE: Record<string, string> = {
  normal: "text-sm",
  muted: "text-sm text-muted-foreground",
  strong: "text-sm font-semibold",
  small: "text-xs text-muted-foreground",
  heading: "text-base font-semibold tracking-tight",
  mono: "font-mono text-xs",
};

function TextPart({ node }: { node: TreeNode<"text"> }) {
  const v = node.val;
  const Tag = v.style === "heading" ? "h3" : "p";
  return (
    <Tag
      data-part="text"
      className={cn(
        "leading-relaxed break-words whitespace-pre-wrap",
        TEXT_STYLE[v.style],
        TONE_TEXT[v.tone],
        v.maxLines !== undefined && "line-clamp-(--lines)",
        v.selectable && "select-text",
      )}
      style={v.maxLines !== undefined ? ({ "--lines": String(v.maxLines) } as CSSProperties) : undefined}
    >
      {v.text}
    </Tag>
  );
}

/** Read again only when something of it changed. */
const Body = memo(GitHubMarkdown);

/** A URL as it is compared: Markdown writes some of its letters in another way than the text has them. */
function sameUrl(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

const byUrl = <T,>(pairs: readonly [string, T][]) => new Map(pairs.map(([url, v]) => [sameUrl(url), v]));

function MarkdownPart({ node }: { node: TreeNode<"markdown"> }) {
  const v = node.val;
  const { state, offline } = useScope();
  const text = useInput<string>(node);
  const tasks = useSend();
  const presses = useMemo(() => v.links.map(([, press]) => press), [v.links]);
  const presser = usePresser(node, presses);
  const { run } = presser;
  const onTask = offline ? undefined : v.onTask;
  const onTaskToggle = useMemo(() => {
    if (onTask === undefined) return undefined;
    return async ({ index, checked, text: next }: { index: number; checked: boolean; text: string }) => {
      if (tasks.going()) return;
      state.setInput(node, next);
      if ((await tasks.send({ action: onTask, ...keyOf(node), value: { tag: "task", val: { index, checked } } })) === false) state.setInput(node, undefined);
    };
  }, [onTask, tasks.going, tasks.send, state, node]);
  const inPlace = useMemo(() => {
    const images = byUrl(v.images);
    const links = byUrl(v.links);
    if (images.size === 0 && links.size === 0) return undefined;
    return {
      image: (src: string) => imageSrc(images.get(sameUrl(src)), state.host.plugin),
      link: (href: string, children: ReactNode) => {
        const press: PluginPress | undefined = links.get(sameUrl(href));
        if (!press) return undefined;
        return (
          <Pressable presser={{ run, busy: false }} press={press} label="" className="break-words underline decoration-neutral-500 underline-offset-2 hover:decoration-current" on="font-medium">
            {children}
          </Pressable>
        );
      },
    };
  }, [v.images, v.links, state, run]);
  return (
    <div data-part="markdown" className="min-w-0">
      <Body text={text} {...(onTaskToggle ? { onTaskToggle } : {})} {...(inPlace ? { inPlace } : {})} />
      <Failure error={tasks.error ?? presser.error} />
      {presser.question}
    </div>
  );
}

function CodePart({ node }: { node: TreeNode<"code"> }) {
  const v = node.val;
  const [open, setOpen] = useLook(node, false);
  const lines = useMemo(() => v.text.split("\n"), [v.text]);
  const most = v.maxLines ?? lines.length;
  const folded = !open && lines.length > most;
  const from = folded && v.fromEnd ? lines.length - most : 0;
  const shown = folded ? lines.slice(from, from + most) : lines;
  const tones = useMemo(() => new Map(v.tones), [v.tones]);
  const more = folded && (
    <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
      {`${v.fromEnd ? "前の" : "残り"} ${lines.length - most} 行を表示`}
    </button>
  );
  return (
    <div data-part="code" className="min-w-0">
      {v.fromEnd && more && <div className="mb-1">{more}</div>}
      <pre className="overflow-x-auto rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs leading-relaxed">
        <code {...(v.language !== undefined ? { "data-language": v.language } : {})}>
          {tones.size === 0
            ? shown.join("\n")
            : shown.map((line, i) => {
                const tone = tones.get(from + i);
                const end = i < shown.length - 1 ? "\n" : "";
                if (tone === undefined || tone === "neutral") return line + end;
                return (
                  <span key={i} data-tone={tone} className={cn("-mx-3 inline-block min-w-[calc(100%+1.5rem)] px-3", TONE_SOFT[tone])}>
                    {line + end}
                  </span>
                );
              })}
        </code>
      </pre>
      {!v.fromEnd && more}
    </div>
  );
}

function DiffPart({ node }: { node: TreeNode<"diff"> }) {
  const lines = useMemo(() => node.val.split("\n"), [node.val]);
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

function ImagePart({ node }: { node: TreeNode<"image"> }) {
  const v = node.val;
  const { state } = useScope();
  const presser = usePress(node, v.press);
  const [failed, setFailed] = useState<string>();
  const src = imageSrc(v.src, state.host.plugin);
  const attributes = v.press ? {} : { "data-part": "image" };
  const picture =
    src === undefined || failed === src ? (
      <span {...attributes} className="text-xs text-muted-foreground">
        {v.alt}
      </span>
    ) : (
      <img
        {...attributes}
        src={src}
        alt={v.alt}
        loading="lazy"
        onError={() => setFailed(src)}
        className={cn("h-auto max-w-full", v.round ? "aspect-square rounded-full object-cover" : "rounded-lg")}
        style={v.maxWidth !== undefined ? { maxWidth: `${v.maxWidth}px` } : undefined}
      />
    );
  if (!v.press) return picture;
  return (
    <span data-part="image" className="inline-flex max-w-full flex-col items-start">
      <Pressable presser={presser} press={v.press} label={v.alt} className={cn("max-w-full outline-none focus-visible:ring-2 focus-visible:ring-ring", v.round ? "rounded-full" : "rounded-lg")}>
        {picture}
      </Pressable>
      <Failure error={presser.error} />
      {presser.question}
    </span>
  );
}

/** A small round picture before a word (a badge's, an option's); nothing when it cannot be loaded. */
export function SmallPicture({ src, className }: { src: string | undefined; className?: string }) {
  const { state } = useScope();
  const [failed, setFailed] = useState<string>();
  const url = imageSrc(src, state.host.plugin);
  if (url === undefined || failed === url) return null;
  return <img src={url} alt="" loading="lazy" onError={() => setFailed(url)} className={cn("size-3.5 shrink-0 rounded-full object-cover", className)} />;
}

/** "#d73a4a", as three numbers from 0 to 255; undefined for any other text. */
function rgbOf(color: string | undefined): [number, number, number] | undefined {
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? "")?.[1];
  return hex === undefined ? undefined : [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** A colour of a label with that of the text that reads better on it (their contrast by WCAG); undefined for none. */
export function onColor(color: string | undefined): { backgroundColor: string; color: string } | undefined {
  const rgb = rgbOf(color);
  if (!rgb) return undefined;
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { backgroundColor: color!, color: 1.05 / (light + 0.05) >= (light + 0.05) / 0.05 ? "#ffffff" : "#000000" };
}

function BadgePart({ node }: { node: TreeNode<"badge"> }) {
  const v: PluginBadge2 = node.val;
  const { offline } = useScope();
  const presser = usePress(node, v.press);
  const removing = useSend();
  const words = (
    <>
      <TreeIcon name={v.icon} className="size-3 shrink-0" />
      <SmallPicture src={v.image} className="size-3" />
      {v.label}
    </>
  );
  return (
    <>
      <span
        data-part="badge"
        title={v.press ? undefined : v.tooltip}
        style={onColor(v.color)}
        className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-none font-medium tabular-nums", TONE_SOFT[v.tone])}
      >
        {v.press ? (
          <Pressable
            presser={presser}
            press={v.press}
            label={v.label}
            title={v.tooltip}
            className="inline-flex items-center gap-1 rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {words}
          </Pressable>
        ) : (
          words
        )}
        {v.onRemove !== undefined && (
          <button
            type="button"
            aria-label={`${v.label} を外す`}
            title={`${v.label} を外す`}
            disabled={removing.busy || offline}
            onClick={() => void removing.send({ action: v.onRemove!, ...keyOf(node), value: NONE })}
            className="-mr-1 grid size-4 place-items-center rounded opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <X aria-hidden className="size-3" />
          </button>
        )}
      </span>
      <Failure error={presser.error ?? removing.error} />
      {presser.question}
    </>
  );
}

const IconPart = ({ node }: { node: TreeNode<"icon"> }) => <ToneIcon icon={node.val} part="icon" />;

function TimePart({ node }: { node: TreeNode<"time"> }) {
  const { at, format } = node.val;
  const now = useClock(format === "remaining" || format === "elapsed" ? "second" : "half-minute");
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return (
    <time data-part="time" dateTime={d.toISOString()} title={d.toLocaleString("ja-JP")} className="text-xs text-muted-foreground tabular-nums">
      {timeText(d, format, now)}
    </time>
  );
}

function timeText(d: Date, format: PluginTime2["format"], now: number): string {
  switch (format) {
    case "date":
      return d.toLocaleDateString("ja-JP");
    case "date-time":
      return d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
    case "time-of-day":
      return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
    case "remaining":
      // "0:00" only once it is over.
      return lengthOf(Math.ceil((d.getTime() - now) / 1000) * 1000);
    case "elapsed":
      return lengthOf(now - d.getTime());
    default:
      return relativeTime(d.getTime(), now);
  }
}

function ProgressPart({ node }: { node: TreeNode<"progress"> }) {
  const { label, value, tone } = node.val;
  if (value === undefined) {
    return (
      <div data-part="progress" role="status" className={cn("flex items-center gap-1.5 px-2 py-1 text-muted-foreground", TONE_TEXT[tone])}>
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
        <div className={cn("h-full rounded-full transition-[width]", TONE_BAR[tone] ?? TONE_BAR.neutral)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function EmptyPart({ node }: { node: TreeNode<"empty"> }) {
  const v = node.val;
  return (
    <div data-part="empty" className="flex flex-col items-center gap-1 px-3 py-6 text-center">
      <ToneIcon icon={v.icon} className="mb-1 size-6 shrink-0" />
      <p className="font-medium">{v.title}</p>
      {v.body !== undefined && <p className="text-xs text-muted-foreground">{v.body}</p>}
      {v.actions.length > 0 && (
        <div className={cn("mt-2", v.actions.length > 1 && "flex flex-wrap justify-center gap-1.5")}>
          <Nodes nodes={v.actions} />
        </div>
      )}
    </div>
  );
}

const CALLOUT_ICON: Record<string, string> = { neutral: "info", accent: "info", success: "circle-check", warning: "triangle-alert", danger: "circle-alert", merged: "git-merge" };

function CalloutPart({ node }: { node: TreeNode<"callout"> }) {
  const v = node.val;
  const icon = v.icon ?? { name: CALLOUT_ICON[v.tone] ?? "info", tone: v.tone };
  const words = (
    <>
      {v.title !== undefined && <p className={cn("text-sm font-medium", TONE_TEXT[v.tone])}>{v.title}</p>}
      {v.body !== undefined && <p className="text-sm whitespace-pre-wrap">{v.body}</p>}
      <Nodes nodes={v.children} />
      {v.actions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          <Nodes nodes={v.actions} />
        </div>
      )}
    </>
  );
  const withIcon = knownIcon(icon.name);
  return (
    <div data-part="callout" role="note" className={cn("flex gap-1 rounded-xl border px-3 py-2", withIcon ? "gap-2" : "flex-col", TONE_BOX[v.tone])}>
      {withIcon ? (
        <>
          <ToneIcon icon={icon} className="mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">{words}</div>
        </>
      ) : (
        words
      )}
    </div>
  );
}

export const shownParts: Parts = {
  text: TextPart,
  markdown: MarkdownPart,
  code: CodePart,
  diff: DiffPart,
  image: ImagePart,
  badge: BadgePart,
  icon: IconPart,
  time: TimePart,
  progress: ProgressPart,
  empty: EmptyPart,
  callout: CalloutPart,
};
