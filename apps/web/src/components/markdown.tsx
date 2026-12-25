// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Renders Claude's Markdown, and the user's: CommonMark + GitHub extensions (tables, task lists, strikethrough, autolinks).
// A single newline is a line break, as in chat apps and GitHub comments; Claude often writes one item per line.
// Raw HTML is never rendered. Links go through easyui.site's safeHref; images are shown as links so that
// opening a conversation never loads anything from other servers, but for Claude's (ReplyImage). A fenced code block
// goes through FenceView: in Claude's replies (ReplyVisuals, components/transcript.tsx), a gasho-ui block is a figure;
// everywhere else it is code.
// GitHubMarkdown, which plugins draw GitHub's bodies with, also renders the HTML GitHub shows and loads images, or the
// plugin's copies of them, and lets its task lists' checkboxes be pressed when the plugin says what a press does.
import { Children, createContext, isValidElement, memo, useContext, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components, type ExtraProps, type Options } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { ReplyImage } from "@/components/reply-image";
import { FenceView } from "@/components/reply-visuals/fence-view";
import { safeHref } from "@/components/ui/ai-response";
import { useFailedImage } from "@/lib/failed-image";
import { GITHUB_HTML, localImageSrc, webImageSrc } from "@/lib/github-html";
import { rehypeTaskItems, withTask } from "@/lib/task-list";

function Pre({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
    const lang = /language-([\w+#.-]+)/.exec(child.props.className ?? "")?.[1] ?? "text";
    const code = String(child.props.children ?? "").replace(/\n$/, "");
    return <FenceView language={lang} code={code} />;
  }
  return <pre className="my-3 overflow-x-auto">{children}</pre>;
}

function ImageLink({ src, alt }: ComponentProps<"img">) {
  const safe = safeHref(typeof src === "string" ? src : undefined);
  const label = `画像：${alt || safe || ""}`;
  return safe ? (
    <a href={safe} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}

/** The plugin's copies of a body's images, by their addresses in the body (GitHubMarkdown's `images`). */
const ImageCopies = createContext<Readonly<Record<string, string>> | undefined>(undefined);

/** What a view of a plugin puts in place of the images and the links of a body (plugins/tree's markdown). */
export interface BodyInPlace {
  /** The address to load in place of the image at `src`, checked by the caller; undefined: as the text has it. */
  image?: (src: string) => string | undefined;
  /** What shows in place of the link to `href`; undefined: the link. */
  link?: (href: string, children: ReactNode) => ReactNode | undefined;
}

const BodyParts = createContext<BodyInPlace | undefined>(undefined);

/**
 * An image of a GitHub body, from the plugin's copy of it when there is one; a link to its address, as in the
 * conversation, when it is not on the web or does not load.
 */
function WebImage({ src, alt, width, height }: ComponentProps<"img">) {
  const copies = useContext(ImageCopies);
  const shown = useContext(BodyParts)?.image?.(typeof src === "string" ? src : "");
  const url = shown ?? localImageSrc(typeof src === "string" ? copies?.[src] : undefined) ?? webImageSrc(src);
  const [failed, onError] = useFailedImage(url);
  // One shown in place of another that does not load: its words, and no link to what it is not.
  if (shown !== undefined && failed) return <span className="text-muted-foreground">{alt}</span>;
  if (!url || failed) return <ImageLink src={src} alt={alt} />;
  return (
    <img
      src={url}
      alt={alt ?? ""}
      width={width}
      height={height}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={onError}
      className="inline-block h-auto max-w-full rounded-md align-middle"
    />
  );
}

/** A press of a checkbox of a task list in a GitHubMarkdown (onTaskToggle). */
export interface TaskToggle {
  /** Which item: 0 for the first one in the text, as onTaskToggle counts them. */
  index: number;
  /** Whether it is checked now. */
  checked: boolean;
  /** The text with that item's "[ ]" made "[x]", or its "[x]" ("[X]") made "[ ]": nothing else in it changes. */
  text: string;
}

/** The text of a GitHubMarkdown and what a press of a checkbox of its task lists does, when they may be pressed. */
const TaskToggles = createContext<{ text: string; onToggle: (toggle: TaskToggle) => void } | undefined>(undefined);

/** A checkbox of a task list; pressable inside a GitHubMarkdown given onTaskToggle, once rehypeTaskItems found its item. */
function TaskCheckbox({ node, checked }: ComponentProps<"input"> & ExtraProps) {
  const tasks = useContext(TaskToggles);
  const index = node?.properties.dataTaskIndex;
  const at = node?.properties.dataTaskAt;
  if (!tasks || typeof index !== "number" || typeof at !== "number") {
    return <input type="checkbox" checked={!!checked} disabled readOnly className="mr-1.5 align-middle" />;
  }
  return (
    <input
      type="checkbox"
      checked={!!checked}
      onChange={() => tasks.onToggle({ index, checked: !checked, text: withTask(tasks.text, at, !checked) })}
      className="mr-1.5 cursor-pointer align-middle"
    />
  );
}

const components: Components = {
  pre: Pre,
  code: ({ children }) => (
    <code className="rounded-md bg-surface-raised px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">{children}</code>
  ),
  a: ({ href, children }) => {
    const safe = safeHref(href);
    if (!safe) return <span className="underline decoration-dotted decoration-neutral-500 underline-offset-2">{children}</span>;
    return (
      <a
        href={safe}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="break-words underline decoration-neutral-500 underline-offset-2 hover:decoration-current"
      >
        {children}
      </a>
    );
  },
  img: ImageLink,
  h1: ({ children }) => <h1 className="mt-5 mb-2 text-lg font-semibold">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-5 mb-2 text-base font-semibold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-4 mb-1.5 text-sm font-semibold">{children}</h3>,
  h4: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-semibold">{children}</h4>,
  h5: ({ children }) => <h5 className="mt-3 mb-1 text-sm font-medium">{children}</h5>,
  h6: ({ children }) => <h6 className="mt-3 mb-1 text-sm font-medium text-muted-foreground">{children}</h6>,
  p: ({ children }) => <p className="my-2">{children}</p>,
  ul: ({ children, className }) => (
    <ul className={className?.includes("contains-task-list") ? "my-2 space-y-1 pl-1" : "my-2 list-disc space-y-1 pl-5"}>{children}</ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="my-2 list-decimal space-y-1 pl-5 marker:text-muted-foreground">
      {children}
    </ol>
  ),
  li: ({ children, className }) => (
    <li className={className?.includes("task-list-item") ? "list-none [&>p]:my-0" : "[&>p]:my-1 [&>ul]:my-1 [&>ol]:my-1"}>{children}</li>
  ),
  input: ({ checked }) => <input type="checkbox" checked={!!checked} disabled readOnly className="mr-1.5 align-middle" />,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
  hr: () => <hr className="my-4 border-border" />,
  del: ({ children }) => <del className="text-muted-foreground">{children}</del>,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-left text-[length:calc(13px*var(--chat-scale,1))]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-surface-raised">{children}</thead>,
  th: ({ children, style }) => (
    <th style={style} className="border-b border-border px-2.5 py-1.5 font-medium whitespace-nowrap">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border-b border-border/60 px-2.5 py-1.5 align-top">
      {children}
    </td>
  ),
};

/** An image of Claude's Markdown: a picture, or a link to it when it cannot be shown. */
function ClaudeImage({ src, alt }: ComponentProps<"img">) {
  return <ReplyImage src={typeof src === "string" ? src : undefined} alt={alt} fallback={<ImageLink src={src} alt={alt} />} />;
}

const claudeComponents: Components = { ...components, img: ClaudeImage };

type Anchor = Extract<NonNullable<Components["a"]>, (...args: never[]) => unknown>;

/** A link of a GitHub body, or what shows in its place. */
function BodyLink(props: Parameters<Anchor>[0]) {
  const parts = useContext(BodyParts);
  const inPlace = props.href !== undefined ? parts?.link?.(props.href, props.children) : undefined;
  return inPlace ?? (components.a as (p: typeof props) => ReactNode)(props);
}

const githubComponents: Components = {
  ...components,
  a: BodyLink,
  img: WebImage,
  input: TaskCheckbox,
  details: ({ children, open }) => <details open={open} className="my-2 rounded-lg border border-border px-3 py-1.5">{children}</details>,
  summary: ({ children }) => <summary className="cursor-pointer font-medium marker:text-muted-foreground">{children}</summary>,
  kbd: ({ children }) => (
    <kbd className="rounded border border-border bg-surface-raised px-1 py-0.5 font-mono text-[0.8em]">{children}</kbd>
  ),
};

const BODY = "min-w-0 break-words text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0";

/**
 * Parsed again only when its text changes: react-markdown parses it on every draw. `claude`: Claude's text in the
 * conversation, whose images show as pictures.
 */
export const MarkdownText = memo(function MarkdownText({ text, claude = false }: { text: string; claude?: boolean }) {
  return (
    <div className={BODY}>
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={claude ? claudeComponents : components} skipHtml>
        {text}
      </Markdown>
    </div>
  );
});

/**
 * What the user typed, as Markdown like Claude's text. Raw HTML is shown as typed (`<div>`, `<Foo>`): without skipHtml,
 * react-markdown turns it into text. Parsed again only when its text changes, as MarkdownText.
 */
export const UserMarkdown = memo(function UserMarkdown({ text }: { text: string }) {
  return (
    <div className={BODY}>
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
        {text}
      </Markdown>
    </div>
  );
});

const GITHUB_TASKS: NonNullable<Options["rehypePlugins"]> = [...GITHUB_HTML, rehypeTaskItems];

interface GitHubMarkdownProps {
  text: string;
  /**
   * Copies of the body's images that the plugin read itself, by their addresses in the body (the src of an <img>, or the
   * address of a Markdown image), each a data: URL of an image (data:image/…) or a blob: URL. An image with a copy is
   * shown from it, and as a link to its address when the copy does not load; a copy of any other kind is not used. The
   * others load from their addresses: an image GitHub shows only to people signed in (pasted in a private repository)
   * needs a copy.
   */
  images?: Readonly<Record<string, string>>;
  /**
   * Makes the checkboxes of the text's task lists ("- [ ] …", "1. [x] …") pressable, and is called when one is pressed.
   * Without it they cannot be pressed. A checkbox shows what `text` says: it changes once the new text is drawn. Only the
   * items GitHub makes checkboxes of are counted, in the order they are written in `text` (an item before the items nested
   * in it): a "[ ]" in a code block, or in a line that is HTML, is not one. An item whose "[ ]" is not on the line of its
   * bullet ("-", "1.") cannot be pressed and is not counted.
   */
  onTaskToggle?: (toggle: TaskToggle) => void;
  inPlace?: BodyInPlace;
}

/** The body of an issue, a pull request or a comment on GitHub (plugins' Markdown). */
export function GitHubMarkdown({ text, images, onTaskToggle, inPlace }: GitHubMarkdownProps) {
  return (
    // An <img> on a line of its own is not in a paragraph; the margin keeps screenshots one under another apart.
    <div className={`${BODY} [&>img]:my-2`}>
      <ImageCopies.Provider value={images}>
        <BodyParts.Provider value={inPlace}>
          <TaskToggles.Provider value={onTaskToggle && { text, onToggle: onTaskToggle }}>
            <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} rehypePlugins={onTaskToggle ? GITHUB_TASKS : GITHUB_HTML} components={githubComponents}>
              {text}
            </Markdown>
          </TaskToggles.Provider>
        </BodyParts.Provider>
      </ImageCopies.Provider>
    </div>
  );
}
