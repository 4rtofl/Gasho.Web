// Conversation view. Reads older pages by itself as the reader scrolls up, keeping what is on screen in place, and
// follows new entries only while the reader is at the bottom. The footer (the chat box) floats over the bottom of the
// conversation: it stays at the bottom of the screen, and the conversation scrolls behind it, blurred.
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, ArrowDown, ChevronRight, FoldVertical, Image as ImageIcon, LoaderCircle, Wrench } from "lucide-react";
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentKind, BackgroundTask, SessionAwaiting, TranscriptBlock, TranscriptEntry } from "@gasho/protocol";
import { AgentMark } from "@/components/agent-mark";
import { AttachmentChip, FileChip } from "@/components/attachments";
import { BackgroundList } from "@/components/background-tasks";
import { ErrorBoundary, RowError } from "@/components/error-boundary";
import { MarkdownText, UserMarkdown } from "@/components/markdown";
import { type MediaSource, SentFiles, SentFilesSource } from "@/components/sent-files";
import { type ActivityStatus, AgentActivity, AgentActivityDetail, AgentActivityItem } from "@/components/ui/agent-activity";
import { AIAgentActivity, type AgentActivityItemData, type ActivityStatus as StepStatus, getActivityIcon } from "@/components/ui/ai-agent-activity";
import { ProgressRing, Stepper, type StepperStep } from "@/components/ui/stepper";
import { ReplyImage } from "@/components/reply-image";
import { PAST_TURN, VisualTurn } from "@/components/reply-visuals/env";
import { ReplyVisuals, useVisualTurn, VisualTurnOf } from "@/components/reply-visuals/turn";
import { AIResponse, AIResponseActions, AIResponseHeader, InlineImage, MarkdownBlocks } from "@/components/ui/ai-response";
import { type NavSectionItem, ScrollProgressNav } from "@/components/ui/scroll-progress-nav";
import { SmoothAccordionItem } from "@/components/ui/smooth-accordion";
import { ANSWER_ATTR, useAnswerSelection, type TrackedSelection } from "@/lib/answer-selection";
import { chatTextStyle, useChatTextSize } from "@/lib/chat-text";
import { clockTime } from "@/lib/format";
import type { PendingMessage } from "@/lib/pending";
import { isShellInput } from "@/lib/shell";
import { loadTranscript, type TranscriptState } from "@/lib/store";
import {
  activityBody,
  entriesOf,
  lastSaid,
  firstPlainLine,
  saidAfterCalls,
  pageSteps,
  promptText,
  callsOf,
  replyCalls,
  replyMarkdown,
  type ReplySegment,
  replySegments,
  replyStatus,
  type ReplyStatus,
  type ReplyStep,
  replySteps,
  workingBody,
  workingSteps,
} from "@/lib/reply-turns";
import { sameItem, transcriptItems, type ToolUse, type TranscriptItem } from "@/lib/transcript-items";
import type { LoadedEntry } from "@/lib/transcript-page";
import { SKILL_TOOL, skillCall, skillLine, skillResultText } from "@/lib/turns";
import { carriedInto, isSetStepsCall, refusedIn, type TurnCalls, type WorkStep, waitingSteps, workSteps } from "@/lib/work-steps";
import { CardWithSteps, waitingLabel } from "@/components/waiting-steps";
import { cn } from "@/lib/utils";

export function toolSummary(input: string): string {
  try {
    const o = JSON.parse(input) as Record<string, unknown>;
    const pick = o.command ?? o.file_path ?? o.path ?? o.pattern ?? o.url ?? o.query ?? o.description ?? o.prompt;
    if (typeof pick === "string") return pick;
  } catch {
    // inputs longer than the daemon's limit are cut and no longer parse
  }
  return input;
}

function pretty(input: string): string {
  try {
    return JSON.stringify(JSON.parse(input), null, 2);
  } catch {
    return input;
  }
}

/** The blur behind the chat box starts 2.5rem above it and is at full strength 1rem into it. */
const BLUR_MASK = "linear-gradient(to bottom, transparent, black 3.5rem)";

type ToolResult = Extract<TranscriptBlock, { type: "tool_result" }>;

interface ToolResultsOf {
  of: (id: string | undefined) => ToolResult | undefined;
  called: (id: string | undefined) => boolean;
  state: (id: string | undefined) => ActivityStatus;
}

/**
 * The results of the tool calls in the loaded part of the conversation, by the id of the call. A result is shown
 * inside its call's fold; one whose call is not loaded (an older page) is shown on its own. The result of a call that
 * sent files is shown only when it is an error, with the files.
 */
const ToolResults = createContext<ToolResultsOf>({
  of: () => undefined,
  called: () => false,
  state: () => "stopped",
});

/**
 * …and the state of each call. One without its result is running while the session is at its work (`working`) and
 * neither Claude nor the person wrote after it: Claude writes nothing while it waits for a result, so a call that a
 * reply or the person's words (or the mark of an interruption) came after has stopped without one (it was interrupted,
 * or the session ended), as all of them have once the work is over. Claude Code's notes (system entries: a notice that
 * background work ended, a command's note) are written while a call waits too, and do not end it.
 */
function toolResultsOf(entries: readonly TranscriptEntry[], working = false): ToolResultsOf {
  const calls = new Set<string>();
  const results = new Map<string, ToolResult>();
  let open = new Set<string>();
  for (const e of entries) {
    if (!e.isSidechain && e.role !== "system" && e.blocks.some((b) => b.type === "text" || b.type === "image")) open = new Set();
    for (const b of e.blocks) {
      if (b.type === "tool_use" && b.id) {
        calls.add(b.id);
        open.add(b.id);
      } else if (b.type === "tool_result" && b.toolUseId) results.set(b.toolUseId, b);
    }
  }
  return {
    of: (id) => (id ? results.get(id) : undefined),
    called: (id) => Boolean(id && calls.has(id)),
    state: (id) => {
      const r = id ? results.get(id) : undefined;
      if (r) return r.isError ? "error" : "success";
      return working && id && open.has(id) ? "running" : "stopped";
    },
  };
}

/**
 * Whether a call of a skill (SKILL_TOOL) shows the skill and its arguments in place of its input's JSON: on the pages of
 * the Beta feature skill-tags (TranscriptEntries' `skills`).
 */
const SkillCalls = createContext(false);

/**
 * Whether the rows are in a card of Claude's replies (the Beta feature ai-response-cards): Claude's text is drawn by the
 * card's parser, and Claude's own tool calls are left to the card's summary.
 */
const InCard = createContext(false);

const FOLD_BOX = "rounded-lg border border-border/60 bg-surface/60 text-xs";
const FOLD_SUMMARY =
  "flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden";

/** A labelled part of a fold: a call's input, or its result. */
interface FoldPart {
  label: string;
  text: string;
  tone?: "error";
}

/** A fold of the conversation (a tool call), closed by default. Its parts are labelled, each scrolls on its own. */
function Fold({ summary, parts }: { summary: ReactNode; parts: FoldPart[] }) {
  return (
    <details className={cn("group", FOLD_BOX)}>
      <summary className={FOLD_SUMMARY}>
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      {parts.map((p) => (
        <div key={p.label} className="border-t border-border/60">
          <div className={cn("px-3 pt-2 text-[length:calc(10.5px*var(--chat-scale,1))] text-muted-foreground", p.tone === "error" && "text-red-400")}>{p.label}</div>
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all px-3 pt-1 pb-2 font-mono text-[length:calc(11px*var(--chat-scale,1))] leading-relaxed text-foreground/80">
            {p.text}
          </pre>
        </div>
      ))}
    </details>
  );
}

/** What a result says about itself in a fold: "結果（1,234 文字）" or "エラー（…）". */
function resultLabel(r: ToolResult): string {
  return `${r.isError ? "エラー" : "結果"}（${r.content.length.toLocaleString()} 文字）`;
}

/**
 * A call's tool and what it worked on, on one line of a fold. A long name (an MCP tool's,
 * mcp__claude-in-chrome__list_connected_browsers) would push the line past a phone's width, so both are cut with "…":
 * what it worked on first (it takes only the room the name leaves), then the name, once nothing of the other is left.
 * A shrink that only outweighs the name's still takes a part of a pixel from the name, which then ends in "…".
 */
function ToolLabel({ call }: { call: ToolUse }) {
  const skill = useContext(SkillCalls) ? skillLine(call) : undefined;
  return (
    <>
      <span className="min-w-0 truncate font-mono font-medium text-foreground/90">{call.name}</span>
      <span className="min-w-0 flex-1 truncate font-mono">{skill ?? call.summary ?? toolSummary(call.input)}</span>
    </>
  );
}

/**
 * What a call's fold shows: its input, and its result once it has come. A skill's (with `skills`): its arguments, and
 * that it began.
 */
function callParts(call: ToolUse, result: ToolResult | undefined, skills = false): FoldPart[] {
  const skill = skills && call.name === SKILL_TOOL ? skillCall(call.input) : undefined;
  if (skill) {
    return [
      { label: "引数", text: skill.args || "（なし）" },
      !result
        ? { label: "結果", text: "（まだありません）" }
        : result.isError
          ? { label: resultLabel(result), text: result.content || "（出力なし）", tone: "error" as const }
          : { label: "結果", text: skillResultText(result.content) || "（出力なし）" },
    ];
  }
  return [
    { label: "入力", text: pretty(call.input) },
    result
      ? { label: resultLabel(result), text: result.content || "（出力なし）", ...(result.isError ? { tone: "error" as const } : {}) }
      : { label: "結果", text: "（まだありません）" },
  ];
}

/** A tool call and, once it has come, its result, in one fold. */
function ToolFold({ block }: { block: ToolUse }) {
  const result = useContext(ToolResults).of(block.id);
  const skills = useContext(SkillCalls);
  return (
    <Fold
      summary={
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Wrench className={cn("size-3.5 shrink-0", result?.isError && "text-red-400")} />
          <ToolLabel call={block} />
          {result?.isError && <span className="ml-auto shrink-0 text-red-400">エラー</span>}
        </span>
      }
      parts={callParts(block, result, skills)}
    />
  );
}

/**
 * Tool calls that came in a row, in one fold: how many, the latest call (the one running, while the agent works)
 * and how many failed. Opened, it lists the calls on a timeline, each with an icon of its state (running, done, failed,
 * or stopped without its result), and opened to show its input and result. The group is named so that its open state
 * does not reach the steps inside it.
 */
function ToolsFold({ calls }: { calls: ToolUse[] }) {
  const results = useContext(ToolResults);
  const errors = calls.filter((c) => results.of(c.id)?.isError).length;
  const latest = calls.at(-1);
  return (
    <details className={cn("group/tools", FOLD_BOX)}>
      <summary className={FOLD_SUMMARY}>
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open/tools:rotate-90" />
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Wrench className={cn("size-3.5 shrink-0", errors > 0 && "text-red-400")} />
          <span className="shrink-0 tabular-nums">ツール {calls.length} 回</span>
          {latest && (
            <span className="flex min-w-0 items-center gap-2 group-open/tools:hidden">
              <ToolLabel call={latest} />
            </span>
          )}
          {errors > 0 && <span className="ml-auto shrink-0 text-red-400">エラー {errors} 回</span>}
        </span>
      </summary>
      <ToolTimeline calls={calls} className="border-t border-border/60" />
    </details>
  );
}

/** Tool calls on a timeline (4rtofl/Gasho.Epic#255), each with an icon of its state, opened to show its input and result. */
function ToolTimeline({ calls, className }: { calls: ToolUse[]; className?: string }) {
  const results = useContext(ToolResults);
  const skills = useContext(SkillCalls);
  return (
    <AgentActivity className={className}>
      {calls.map((c, i) => (
        <AgentActivityItem key={c.id ?? i} status={results.state(c.id)} title={<ToolLabel call={c} />}>
          {callParts(c, results.of(c.id), skills).map((p) => (
            <AgentActivityDetail key={p.label} label={p.label} tone={p.tone}>
              {p.text}
            </AgentActivityDetail>
          ))}
        </AgentActivityItem>
      ))}
    </AgentActivity>
  );
}

/** A file sent from Gasho: the daemon saved it and mentioned it on a line of its own as @path. */
const ATTACHMENT_LINE = /^@(\S*\/gasho\/attachments\/[^/\s]+\/(\S+))$/;

/** The name of a file sent from Gasho, without what the daemon put before it to keep the names apart. */
const attachmentName = (saved: string): string => saved.replace(/^\d{8}T\d{6}-\d+-/, "");

/**
 * What the user typed, with the files sent from Gasho shown as chips. The rest is Markdown like Claude's text, or, with
 * `markdown` false, as typed.
 */
function UserText({ text, markdown }: { text: string; markdown: boolean }) {
  const parts: ({ kind: "text"; text: string } | { kind: "file"; name: string; path: string })[] = [];
  for (const line of text.split("\n")) {
    const m = ATTACHMENT_LINE.exec(line.trim());
    const last = parts.at(-1);
    if (m?.[1] && m[2]) parts.push({ kind: "file", path: m[1], name: attachmentName(m[2]) });
    else if (last?.kind === "text") last.text += `\n${line}`;
    else parts.push({ kind: "text", text: line });
  }
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "file" ? (
          <AttachmentChip key={i} name={p.name} path={p.path} />
        ) : !p.text.trim() ? null : markdown ? (
          <UserMarkdown key={i} text={p.text} />
        ) : (
          <p key={i} className="whitespace-pre-wrap break-words leading-relaxed">
            {p.text.replace(/^\n+|\n+$/g, "")}
          </p>
        ),
      )}
    </>
  );
}

/**
 * Claude's text and the user's are Markdown (`markdown`); the rest (a system entry's) is shown as typed. Claude's is an
 * answer the plugins' parts can be shown by (P22).
 */
function BlockView({ block, markdown = false }: { block: TranscriptBlock; markdown?: "claude" | "user" | false }) {
  const inCard = useContext(InCard);
  switch (block.type) {
    case "text":
      return markdown === "claude" ? (
        <div {...{ [ANSWER_ATTR]: "" }}>
          <ReplyVisuals>
            {inCard ? (
              <InlineImage.Provider value={ReplyImage}>
                <MarkdownBlocks text={block.text} />
              </InlineImage.Provider>
            ) : (
              <MarkdownText text={block.text} claude />
            )}
          </ReplyVisuals>
        </div>
      ) : (
        <UserText text={block.text} markdown={markdown === "user"} />
      );
    case "tool_use":
      return block.sent ? <SentFilesView block={block} /> : <ToolFold block={block} />;
    case "tool_result":
      // Shown inside its call's fold; on its own only while the call is not loaded.
      return <OrphanResult block={block} />;
    case "image":
      return (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <ImageIcon className="size-3.5" />
          画像
        </span>
      );
  }
}

/** Files Claude sent (a call of SendUserFile), with why the call failed, when it did (its result says so). */
export function SentFilesView({ block }: { block: ToolUse }) {
  const result = useContext(ToolResults).of(block.id);
  if (!block.sent) return null;
  return <SentFiles sent={block.sent} error={result?.isError ? result.content || "（理由は記録されていません）" : undefined} />;
}

/** A result whose call is not in the loaded part of the conversation, in the same kind of fold as a call. */
function OrphanResult({ block }: { block: ToolResult }) {
  const results = useContext(ToolResults);
  if (results.called(block.toolUseId)) return null;
  return (
    <Fold
      summary={
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Wrench className={cn("size-3.5 shrink-0", block.isError && "text-red-400")} />
          <span className={cn("truncate", block.isError && "text-red-400")}>{resultLabel(block)}</span>
        </span>
      }
      parts={[{ label: resultLabel(block), text: block.content || "（出力なし）", ...(block.isError ? { tone: "error" as const } : {}) }]}
    />
  );
}

/**
 * Whether an entry is what the person sent, shown in a bubble of their own: not the results of Claude's tool calls,
 * nor what Claude told a subagent (a user's entry of its sidechain).
 */
function sentByPerson(entry: LoadedEntry): boolean {
  return entry.role === "user" && !entry.isSidechain && !entry.blocks.every((b) => b.type === "tool_result");
}

/** The entry of a row that is a message the person sent (a shell command is not one: Claude does not answer it). */
function sentEntry(item: TranscriptItem): LoadedEntry | undefined {
  if (item.kind !== "entry") return undefined;
  const e = item.entry;
  return !e.unreadable && !e.interrupted && sentByPerson(e) ? e : undefined;
}

/** What the person sent, on one line: the text, with the files sent from Gasho by their names. */
function sentLine(entry: LoadedEntry): string {
  const parts: string[] = [];
  for (const b of entry.blocks) {
    if (b.type === "image") parts.push("画像");
    if (b.type !== "text") continue;
    for (const line of b.text.split("\n")) {
      const m = ATTACHMENT_LINE.exec(line.trim());
      parts.push(m?.[2] ? attachmentName(m[2]) : line);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** An entry of the conversation. Entries that would show nothing are left out beforehand (see transcriptItems). */
function EntryView({ entry }: { entry: LoadedEntry }) {
  const inCard = useContext(InCard);
  if (entry.unreadable) return <RowError />;
  const time = clockTime(entry.ts);
  if (entry.interrupted) {
    return (
      <div className="flex items-center gap-2 text-xs text-amber-400">
        <AlertTriangle className="size-3.5" />
        割り込まれました {time && <span className="text-muted-foreground">{time}</span>}
      </div>
    );
  }
  if (entry.role === "system") {
    return <div className="text-xs italic text-muted-foreground">{entry.blocks.map((b, i) => <BlockView key={i} block={b} />)}</div>;
  }
  const onlyResults = entry.blocks.every((b) => b.type === "tool_result");
  // What Claude told a subagent comes as a user's entry of its sidechain: it goes with the subagent's, labelled so.
  if (sentByPerson(entry)) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] space-y-2 rounded-2xl rounded-br-md bg-primary/10 px-3.5 py-2.5 text-sm">
          {entry.blocks.map((b, i) => (
            <BlockView key={i} block={b} markdown="user" />
          ))}
          {time && <div className="text-right text-[length:calc(10px*var(--chat-scale,1))] text-muted-foreground">{time}</div>}
        </div>
      </div>
    );
  }
  // In a card, Claude's own tool calls are in its summary.
  const blocks = inCard && !entry.isSidechain ? entry.blocks.filter((b) => !(b.type === "tool_use" && !b.sent)) : entry.blocks;
  return (
    <div className={cn("space-y-2 text-sm", onlyResults && "pl-5")}>
      {entry.isSidechain && <SidechainLabel />}
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} markdown={entry.role === "assistant" ? "claude" : "user"} />
      ))}
    </div>
  );
}

function SidechainLabel() {
  return <div className="text-[length:calc(10px*var(--chat-scale,1))] uppercase tracking-wide text-muted-foreground">サブエージェント</div>;
}

/**
 * A message sent from here that the conversation does not show yet (see lib/pending), in the place and look of the
 * user's own entries, with how far it has got instead of the time.
 */
function PendingView({ message: p }: { message: PendingMessage }) {
  // A shell command is recorded only once it has ended: typed into the session, it is running.
  const shell = isShellInput(p.text);
  if (shell) {
    return (
      <ShellCard
        command={p.text.slice(1)}
        footer={p.state === "queued" ? "送信待ち（作業が終わったら実行します）" : p.state === "sent" ? "実行中…" : "送信中…"}
      />
    );
  }
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] space-y-2 rounded-2xl rounded-br-md bg-primary/10 px-3.5 py-2.5 text-sm">
        {p.text && <UserMarkdown text={p.text} />}
        {p.files.map((name, i) => (
          <FileChip key={i} name={name} />
        ))}
        <div className="text-right text-[length:calc(10px*var(--chat-scale,1))] text-muted-foreground">
          {p.state === "queued"
            ? "送信待ち（作業が終わったら送ります）"
            : p.whileWorking
              ? "送信待ち（今の手順が終わったら届きます）"
              : "送信中…"}
        </div>
      </div>
    </div>
  );
}

/**
 * A command run in Claude Code's shell mode ("!"), on the user's side like what they typed, and what it printed under
 * it, as in a terminal. A command that fails prints into its stderr part, shown in red.
 */
function ShellCard({ command, output, footer }: { command?: string; output?: { stdout: string; stderr: string }; footer?: ReactNode }) {
  const stdout = output?.stdout.replace(/\n+$/, "") ?? "";
  const stderr = output?.stderr.replace(/\n+$/, "") ?? "";
  return (
    <div className="flex justify-end">
      <div className="w-full max-w-[85%] overflow-hidden rounded-2xl rounded-br-md bg-primary/10 text-sm">
        {command !== undefined && (
          <div className="flex items-start gap-2 px-3.5 py-2.5 font-mono text-[length:calc(13px*var(--chat-scale,1))] leading-relaxed">
            <span className="select-none font-semibold text-amber-400" aria-label="シェルのコマンド">
              !
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{command}</span>
          </div>
        )}
        {output && (
          <pre
            className={cn(
              "max-h-80 overflow-auto bg-black/25 px-3.5 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words",
              command !== undefined && "border-t border-white/[0.06]",
            )}
          >
            {stdout}
            {stdout && stderr ? "\n" : ""}
            {stderr && <span className="text-red-300">{stderr}</span>}
            {!stdout && !stderr && <span className="text-muted-foreground">（出力なし）</span>}
          </pre>
        )}
        {footer && <div className="px-3.5 pt-1 pb-2 text-right text-[length:calc(10px*var(--chat-scale,1))] text-muted-foreground">{footer}</div>}
      </div>
    </div>
  );
}

/** A shell-mode command from the conversation, with the time it was run. */
function ShellView({ item }: { item: Extract<TranscriptItem, { kind: "shell" }> }) {
  return <ShellCard command={item.command} output={item.output} footer={clockTime(item.ts) || undefined} />;
}

/**
 * Where Claude Code summarized the conversation to free its context, as a line across the conversation: from here on,
 * Claude knows what came before only from the summary. The summary is folded under the line (Claude Code, too, shows
 * it only when asked); while it is not loaded, the line is all there is.
 */
function CompactionView({ item }: { item: Extract<TranscriptItem, { kind: "compaction" }> }) {
  const time = clockTime(item.ts);
  const line = (foldable: boolean) => (
    <>
      <span className="h-px flex-1 bg-border/60" />
      <span className="flex shrink-0 items-center gap-1.5">
        <FoldVertical className="size-3.5" />
        会話を要約しました
        {time && <span className="tabular-nums">{time}</span>}
        {foldable && <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />}
      </span>
      <span className="h-px flex-1 bg-border/60" />
    </>
  );
  if (!item.summary) return <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground">{line(false)}</div>;
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-1 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        {line(true)}
      </summary>
      <div className={cn(FOLD_BOX, "mt-2 max-h-96 overflow-auto px-3.5 py-2.5 text-foreground/80")}>
        <MarkdownText text={item.summary} />
      </div>
    </details>
  );
}

/**
 * A row of the conversation, marked as one for keepAnchor (`data-row`), and, when it is a message the person sent, by
 * its key for the pill above the conversation (`data-sent`). A row that throws while drawing says so in its
 * place, and the others are drawn. It is drawn again only when it shows something else (sameItem): a long conversation
 * would otherwise be drawn whole, its Markdown parsed again, on every message from the Gasho server. The results of its
 * calls come through ToolResults, which draws again the parts that read it.
 */
const Row = memo(
  function Row({ item }: { item: TranscriptItem }) {
    return (
      <div data-row="" data-sent={sentEntry(item) ? item.key : undefined} className={item.kind === "tools" ? "space-y-2 text-sm" : undefined}>
        <ErrorBoundary fallback={() => <RowError />}>
          <RowView item={item} />
        </ErrorBoundary>
      </div>
    );
  },
  (prev, next) => sameItem(prev.item, next.item),
);

/**
 * The rows of the conversation. `liveFrom`: where the latest turn starts, when the rows are not in turns' cards: its
 * replies are being written while `generating`, and their figures (reply-visuals) come in with motion once it has been
 * seen at its work. The other turns' are drawn as they are.
 */
const Rows = memo(function Rows({ items, liveFrom, generating = false }: { items: TranscriptItem[]; liveFrom?: number; generating?: boolean }) {
  const live = useVisualTurn(generating);
  if (liveFrom === undefined) return items.map((item) => <Row key={item.key} item={item} />);
  return items.map((item, i) => (
    <VisualTurn.Provider key={item.key} value={i >= liveFrom ? live : PAST_TURN}>
      <Row item={item} />
    </VisualTurn.Provider>
  ));
});

function RowView({ item }: { item: TranscriptItem }) {
  if (item.kind === "entry") return <EntryView entry={item.entry} />;
  if (item.kind === "shell") return <ShellView item={item} />;
  if (item.kind === "compaction") return <CompactionView item={item} />;
  return (
    <>
      {item.isSidechain && <SidechainLabel />}
      <ToolsFold calls={item.calls} />
    </>
  );
}

/**
 * Claude's replies as cards, a turn to a card (the Beta feature ai-response-cards, 4rtofl/Gasho.Epic#361). `model`: the
 * session's model, named in the cards' headers. `speaker`: who answers ("Claude"). `onRegenerate`: sends a message
 * again to the session, resolving to why it could not be sent (`page`: it begins a turn the pages show at once, see
 * lib/pending's PendingMessage.page); without it, no card offers to regenerate.
 */
export interface ReplyCards {
  model?: string;
  speaker: string;
  onRegenerate?: (text: string, page?: boolean) => Promise<string | undefined>;
  /** The agent that answers: the icon in the cards' headers, with `activity`. */
  agent?: AgentKind;
  /**
   * The Beta feature activity-while-working (4rtofl/Gasho.Epic#548): while the agent works on a turn, or has said it
   * waits to go on (SessionInfo.awaiting), only its activity shows, in the conversation itself; once the turn is done,
   * only the card of its answer, with the work that runs on.
   */
  activity?: boolean;
  /**
   * With `activity`, the Beta feature work-steps (4rtofl/Gasho.Epic#702): while the agent works on a turn in which it
   * wrote its steps with set_steps, the activity is those steps on easyui's Stepper.
   */
  steps?: boolean;
}

/**
 * What of the session the latest turn shows with `activity` (ReplyCards): what the agent waits for, and the work running
 * in the background, which can be stopped from there. The same object while none of it changes.
 */
export interface LiveTurnInfo {
  machineId: string;
  connected: boolean;
  sessionId: string;
  awaiting?: SessionAwaiting;
  background: readonly BackgroundTask[];
}

export const LiveTurn = createContext<LiveTurnInfo | undefined>(undefined);

/** What the latest turn's agent waits for, with `activity`: undefined for another turn, or without it. */
export function useAwaiting(cards: ReplyCards | undefined, latest: boolean): SessionAwaiting | undefined {
  const live = useContext(LiveTurn);
  return cards?.activity && latest ? live?.awaiting : undefined;
}

/**
 * Whether a turn shows as the agent's activity (with `activity`): while it works on it, or once it is over but the
 * agent said it waits to go on. A turn stopped or failed shows its card.
 */
export const showsWorking = (cards: ReplyCards, status: ReplyStatus, awaiting: SessionAwaiting | undefined): boolean =>
  cards.activity === true && (status === "generating" || (awaiting !== undefined && status === "complete"));

/**
 * Whether a turn's card may show the steps beside it (with `steps`, the Beta feature work-steps, 4rtofl/Gasho.Epic#734):
 * once the turn is over while the agent waits to go on. Those steps (waitingSteps: those it wrote with set_steps, over
 * the ones carried from the turns before, when not all are done) then show beside its card, not its activity.
 */
const waitsWithSteps = (cards: ReplyCards, status: ReplyStatus, awaiting: SessionAwaiting | undefined): boolean =>
  cards.activity === true && cards.steps === true && awaiting !== undefined && status === "complete";

/** How many of a turn's latest steps its activity shows at first: a long turn's earlier steps show on a press. */
const STEPS_SHOWN = 40;

/** A tool call's state, as the activity says it: one that will not get its result is easyui's cancelled. */
const STEP_STATUS: Record<ActivityStatus, StepStatus> = { running: "running", success: "success", error: "error", stopped: "cancelled" };

/** The first line of a text, for a step's title. */
const firstLine = (text: string): string => text.trim().split("\n", 1)[0]!.replace(/^#+\s*/, "");

/** A step of a turn as the activity shows it: its state, its title, and (opened) its parts. */
function activityOf(step: ReplyStep, results: ToolResultsOf): AgentActivityItemData {
  if (step.kind === "text") {
    return {
      id: step.key,
      type: "thinking",
      status: "success",
      title: <span className="min-w-0 truncate">{firstLine(step.text)}</span>,
      details: () => [{ label: "途中の発言", text: step.text }],
    };
  }
  const { call } = step;
  const skill = call.name === SKILL_TOOL ? skillLine(call) : undefined;
  return {
    id: step.key,
    type: skill ? "skill" : "tool_execution",
    status: STEP_STATUS[results.state(call.id)],
    title: skill ? (
      <>
        <span className="shrink-0 text-muted-foreground">スキル</span>
        <span className="min-w-0 flex-1 truncate font-mono">{skill}</span>
      </>
    ) : (
      <ToolLabel call={call} />
    ),
    details: () => callParts(call, results.of(call.id), true),
  };
}

/**
 * What Claude did in a turn, in its card (4rtofl/Gasho.Epic#471): the steps on easyui's AI Agent Activity, oldest first,
 * the one running marked. Open while Claude works on the turn; once it is done, it closes where it is (the card's body
 * then shows the answer), and opens again on a press. A turn with no step, done, has none.
 */
function TurnActivity({ steps, generating }: { steps: ReplyStep[]; generating: boolean }) {
  const results = useContext(ToolResults);
  const [open, setOpen] = useState(generating);
  const [was, setWas] = useState(generating);
  if (was !== generating) {
    setWas(generating);
    setOpen(generating);
  }
  const activities = useMemo(() => steps.map((s) => activityOf(s, results)), [steps, results]);
  if (steps.length === 0 && !generating) return null;
  return <AIAgentActivity activities={activities} isRunning={generating} open={open} onOpenChange={setOpen} limit={STEPS_SHOWN} className="mt-3" />;
}

/**
 * 「いまの様子」 of the activity while the agent works: what it waits for and what it does then (with what it wrote after
 * its last call, folded under its first line), or what it said last.
 */
function NowNote({
  generating,
  awaiting,
  said,
  shown,
  toldOpen,
  setToldOpen,
}: {
  generating: boolean;
  awaiting?: SessionAwaiting;
  said?: string;
  shown: readonly ReplyStep[];
  toldOpen: boolean;
  setToldOpen: (open: boolean) => void;
}) {
  // While it waits, what it wrote after its last call, whole: it may be what it wants the person to read. Folded at
  // first, under its first line, so that what it waits for and the activity stay in sight; open or folded for the turn
  // (`toldOpen`, kept by the activity).
  const told = useMemo(() => (awaiting ? saidAfterCalls(shown).join("\n\n") : ""), [awaiting, shown]);
  const toldTitle = useMemo(() => firstPlainLine(told), [told]);
  return (
    <section aria-label="いまの様子" className="flex min-w-0 items-start gap-2.5 rounded-xl bg-foreground/[0.04] px-3.5 py-3">
      {generating ? (
        <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-sky-400 motion-reduce:animate-none" />
      ) : (
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-sky-400" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[11px] font-medium tracking-wide text-muted-foreground">いまの様子</span>
        {awaiting ? (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[length:calc(14px*var(--chat-scale,1))] leading-relaxed">
              <dt className="text-muted-foreground">待っているもの</dt>
              <dd className="min-w-0 break-words text-foreground">{awaiting.for}</dd>
              <dt className="text-muted-foreground">終わったら</dt>
              <dd className="min-w-0 break-words text-foreground">{awaiting.then}</dd>
            </dl>
            {told && (
              <div data-awaiting-said="" className="mt-2 border-t border-border/60 pt-1.5">
                <SmoothAccordionItem
                  bare
                  title={toldTitle || "書いた文"}
                  open={toldOpen}
                  onOpenChange={setToldOpen}
                  titleClassName="text-[length:calc(14px*var(--chat-scale,1))] font-normal leading-relaxed"
                >
                  <div {...{ [ANSWER_ATTR]: "" }}>
                    <ReplyVisuals>
                      <MarkdownBlocks text={told} className="text-[length:calc(14px*var(--chat-scale,1))] text-foreground" />
                    </ReplyVisuals>
                  </div>
                </SmoothAccordionItem>
              </div>
            )}
          </>
        ) : (
          <p className="line-clamp-4 text-[length:calc(14px*var(--chat-scale,1))] leading-relaxed break-words whitespace-pre-wrap text-foreground">{said}</p>
        )}
      </div>
    </section>
  );
}

/** A step's calls as its row says them: 「ツール 3 件」, and 「 · エラー 1 件」 in red when some failed. */
function StepCount({ calls, errors }: { calls: number; errors: number }) {
  return (
    <span className="text-xs leading-relaxed text-muted-foreground tabular-nums">
      ツール {calls} 件{errors > 0 && <span className="text-red-600 dark:text-red-400"> · エラー {errors} 件</span>}
    </span>
  );
}

/** What a call worked on, for its row in a step: a skill's name, else the call's summary. */
function callTarget(call: ToolUse): { tool: string; target: string } {
  const skill = call.name === SKILL_TOOL ? skillLine(call) : undefined;
  return skill ? { tool: "スキル", target: skill } : { tool: call.name, target: call.summary ?? toolSummary(call.input) };
}

/**
 * A call in a step's list: its state's icon and its ring (in the middle of the line), then the tool and what it worked
 * on (monospaced), on the line their letters sit on.
 */
function WorkCallRow({ call, status }: { call: ToolUse; status: StepStatus }) {
  const { tool, target } = callTarget(call);
  return (
    <li data-work-call={status} className={cn("flex min-w-0 items-baseline gap-2 px-2.5 py-1.5 text-[length:calc(13px*var(--chat-scale,1))] leading-[18px]", status === "running" ? "text-foreground" : "text-muted-foreground")}>
      <span
        role="img"
        aria-label={STEP_STATUS_WORDS[status]}
        title={STEP_STATUS_WORDS[status]}
        className={cn(
          "grid size-[18px] shrink-0 place-items-center self-center rounded-full",
          status === "running" ? "border border-border ring-2 ring-emerald-500/20" : status === "success" ? "bg-emerald-500/15" : status === "error" ? "bg-red-500/20" : "border border-border/80",
        )}
      >
        {getActivityIcon("tool_execution", status)}
      </span>
      <span className="max-w-[45%] shrink-0 truncate">{tool}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[length:calc(12px*var(--chat-scale,1))]">{target}</span>
    </li>
  );
}

const STEP_STATUS_WORDS: Record<StepStatus, string> = { pending: "待機中", running: "実行中", success: "成功", error: "エラー", cancelled: "止まりました" };

/**
 * The steps the agent wrote with set_steps, on easyui's Stepper (the Beta feature work-steps, 4rtofl/Gasho.Epic#702):
 * 「作業の工程」 and how many are done (and how many calls failed, in red), then the steps. Each step's calls are closed at
 * first and open on a press of its row, and stay as they are once it is done; the step now says, while closed, the ring
 * (while a call runs), how many calls it made and the latest of them.
 */
function WorkStepsView({ steps }: { steps: readonly WorkStep[] }) {
  const results = useContext(ToolResults);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const done = steps.filter((s) => s.status === "completed").length;
  const errors = steps.reduce((n, s) => n + s.calls.filter((c) => results.state(c.id) === "error").length, 0);
  const items = steps.map((s, i): StepperStep => {
    const key = `${i}:${s.title}`;
    const isOpen = open[key] === true;
    const state = s.status === "completed" ? "complete" : s.status === "in_progress" ? "current" : "upcoming";
    const stateOf = (c: ToolUse) => STEP_STATUS[results.state(c.id)];
    const failed = s.calls.filter((c) => results.state(c.id) === "error").length;
    const latest = s.calls.at(-1);
    let description: ReactNode;
    if (state === "complete") description = <StepCount calls={s.calls.length} errors={failed} />;
    else if (state === "current" && latest && !isOpen) {
      const { tool, target } = callTarget(latest);
      description = (
        <span data-step-now="" className="mt-1.5 flex min-w-0 items-baseline gap-1.5 text-xs leading-relaxed text-muted-foreground">
          {stateOf(latest) === "running" && <ProgressRing className="self-center" />}
          <span className="shrink-0 tabular-nums">ツール {s.calls.length} 件 ·</span>
          <span className="max-w-[40%] shrink-0 truncate">{tool}</span>
          <span className="min-w-0 truncate font-mono">{target}</span>
        </span>
      );
    }
    return {
      key,
      title: s.title,
      state,
      description,
      content:
        s.calls.length > 0 ? (
          <ol aria-label={`${s.title}のツール`} className="flex flex-col rounded-[10px] border border-border bg-surface py-1.5">
            {s.calls.map((c, j) => (
              <WorkCallRow key={c.id ?? j} call={c} status={stateOf(c)} />
            ))}
          </ol>
        ) : undefined,
      open: isOpen,
      onOpenChange: (o) => setOpen((was) => ({ ...was, [key]: o })),
    };
  });
  return (
    <section aria-label="作業の工程" data-work-steps="" className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5">
        <span className="text-[length:calc(13px*var(--chat-scale,1))] font-medium text-foreground">作業の工程</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {steps.length} 件中 {done} 件完了
        </span>
        {errors > 0 && <span className="text-xs text-red-600 dark:text-red-400">エラー {errors} 件</span>}
      </div>
      <Stepper steps={items} label="作業の工程" className="px-0.5" />
    </section>
  );
}

/**
 * What the agent does in a turn while it works on it (the Beta feature activity-while-working, 4rtofl/Gasho.Epic#548),
 * in the conversation itself, with no card: 「いまの様子」 (what it waits for, or what it said last), the steps on easyui's
 * AI Agent Activity with no frame (the one running and the one before it, the ones before above them on a press of
 * 「ほか N 件の作業」; its header does not open it), and the work it runs in the background, each with its stop button. Its
 * calls of `gasho-daemon session wait` are neither shown nor counted. With `stepsOn` (the Beta feature work-steps), a
 * turn in which the agent wrote its steps with set_steps (or that goes on with `carried`, those of the turn before)
 * shows them on the Stepper in place of the activity, and 「いまの様子」 only while the agent waits; its calls of set_steps
 * are neither shown nor counted.
 */
function WorkingActivity({
  steps,
  generating,
  awaiting,
  stepsOn = false,
  carried,
}: {
  steps: ReplyStep[];
  generating: boolean;
  awaiting?: SessionAwaiting;
  stepsOn?: boolean;
  carried?: readonly WorkStep[];
}) {
  const results = useContext(ToolResults);
  const live = useContext(LiveTurn);
  const shown = useMemo(() => workingSteps(steps).filter((s) => !stepsOn || s.kind !== "call" || !isSetStepsCall(s.call)), [steps, stepsOn]);
  const plan = useMemo(() => {
    if (!stepsOn) return undefined;
    const calls = workingSteps(steps).flatMap((s) => (s.kind === "call" ? [s.call] : []));
    return workSteps(calls, (c) => results.state(c.id) === "error", carried);
  }, [stepsOn, steps, results, carried]);
  const activities = useMemo(() => (plan ? [] : shown.map((s) => activityOf(s, results))), [plan, shown, results]);
  const said = awaiting || plan ? undefined : lastSaid(shown);
  const [toldOpen, setToldOpen] = useState(false);
  return (
    <section aria-label="作業中" data-working-activity="" className="flex flex-col gap-3">
      {(awaiting || said) && <NowNote generating={generating} awaiting={awaiting} said={said} shown={shown} toldOpen={toldOpen} setToldOpen={setToldOpen} />}
      {plan ? (
        <WorkStepsView steps={plan} />
      ) : (
        <AIAgentActivity bare title="Activity" activities={activities} isRunning={generating} statusLabel={awaiting ? "待機中" : undefined} peek={2} />
      )}
      {live && (
        <BackgroundList machineId={live.machineId} connected={live.connected} sessionId={live.sessionId} tasks={live.background} title="バックグラウンドで実行中" />
      )}
    </section>
  );
}

/**
 * A turn while the agent works on it (showsWorking): its activity, then the rows of its body that are not steps
 * (`children`), then `end` (the plugins' parts of the latest turn).
 */
function WorkingTurn({
  steps,
  generating,
  awaiting,
  stepsOn,
  carried,
  end,
  children,
}: {
  steps: ReplyStep[];
  generating: boolean;
  awaiting?: SessionAwaiting;
  /** The Beta feature work-steps (ReplyCards' `steps`), and the steps of the turn before this one goes on with. */
  stepsOn?: boolean;
  carried?: readonly WorkStep[];
  end?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <WorkingActivity steps={steps} generating={generating} awaiting={awaiting} stepsOn={stepsOn} carried={carried} />
      {children}
      {end !== undefined && (
        <div data-reply-card-end="" className="flex flex-col gap-3 empty:hidden">
          {end}
        </div>
      )}
    </div>
  );
}

/**
 * A card of Claude's reply: the header with the session's model, the turn's state and `timestamp`, `heading` (the
 * page's, in bold), the activity of its `steps`, `children` (its body), copy (the Markdown of Claude's texts) and
 * regenerate (`prompt` sent again, when given), and `end` at its bottom (the plugins' parts of the latest card, P24). A
 * failure to regenerate is said under the buttons.
 */
export function ReplyCard({
  cards,
  status,
  statusLabel,
  timestamp,
  heading,
  steps,
  copyText,
  prompt,
  end,
  latest = false,
  children,
}: {
  cards: ReplyCards;
  status: ReplyStatus;
  /** The latest turn's card: with `activity` (ReplyCards), it shows the work that runs on once the turn is done. */
  latest?: boolean;
  /** What the header says in place of the status's own words. */
  statusLabel?: string;
  /** When the turn ended and how long it took ("15:07 · 40 分"), at the right of the header. */
  timestamp?: string;
  heading?: ReactNode;
  steps: ReplyStep[];
  copyText: () => string;
  prompt?: string;
  end?: ReactNode;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const live = useContext(LiveTurn);
  const still = cards.activity && latest && status !== "generating" ? live : undefined;
  const send = cards.onRegenerate;
  const regenerate =
    send && prompt !== undefined
      ? () => {
          if (sending) return;
          setError(undefined);
          setSending(true);
          void send(prompt)
            .then(setError, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setSending(false));
        }
      : undefined;
  return (
    <AIResponse status={sending ? "generating" : status} modelName={cards.model} copyText={copyText} onRegenerate={regenerate} className="p-3.5 sm:p-4">
      <AIResponseHeader
        title={cards.speaker}
        statusLabel={statusLabel}
        timestamp={timestamp}
        icon={cards.activity && cards.agent ? <AgentMark agent={cards.agent} className="size-[18px]" /> : undefined}
      />
      {heading}
      {!cards.activity && <TurnActivity steps={steps} generating={status === "generating"} />}
      <InCard.Provider value={true}>{children !== undefined && children !== false && <div className="mt-3 flex flex-col gap-4">{children}</div>}</InCard.Provider>
      {still && (
        <BackgroundList machineId={still.machineId} connected={still.connected} sessionId={still.sessionId} tasks={still.background} title="動き続けているもの" className="mt-3" />
      )}
      <AIResponseActions className="pt-2" />
      {error && <p className="mt-1 text-xs break-words text-red-400">再生成できませんでした：{error}</p>}
      {end !== undefined && (
        <div data-reply-card-end="" className="mt-2 flex flex-col gap-3 border-t border-border/60 pt-3 empty:hidden">
          {end}
        </div>
      )}
    </AIResponse>
  );
}

/**
 * A page's card (the pages of the Beta feature session-paging): the turn's `entries`, whose steps its activity shows
 * (all of them while Claude works, `status` generating; the answer's texts are the body once it is done) and whose
 * texts it copies; its body is `children` (the page's answer). `answers`: other entries of Claude's the body shows whole
 * (its answers before a Stop hook kept it going), which are not steps.
 */
export function PageReplyCard({
  cards,
  entries,
  answers,
  status,
  statusLabel,
  timestamp,
  heading,
  prompt,
  end,
  latest = false,
  before,
  children,
}: {
  cards: ReplyCards;
  entries: readonly LoadedEntry[];
  answers?: readonly LoadedEntry[];
  /**
   * With `steps` (ReplyCards), the entries of the pages before, oldest first, as far as they are loaded: the latest
   * page goes on with the steps of the one before when it waited with steps not done.
   */
  before?: readonly (readonly LoadedEntry[])[];
  /** The latest page's card: see ReplyCard. */
  latest?: boolean;
  status: ReplyStatus;
  statusLabel?: string;
  timestamp?: string;
  heading?: ReactNode;
  prompt?: string;
  end?: ReactNode;
  children?: ReactNode;
}) {
  const generating = status === "generating";
  const awaiting = useAwaiting(cards, latest);
  const stepsOn = cards.activity === true && cards.steps === true;
  const waitOn = waitsWithSteps(cards, status, awaiting);
  const carried = useMemo(
    () =>
      // While it works, and once it is over while it waits (waitsWithSteps): both go on with the steps before.
      stepsOn && showsWorking(cards, status, awaiting) && before
        ? carriedInto(before.map((es): TurnCalls => ({ calls: callsOf(es), refused: refusedIn(es) })))
        : undefined,
    [stepsOn, cards, status, awaiting, before],
  );
  const waiting = useMemo(() => (waitOn ? waitingSteps(callsOf(entries), refusedIn(entries), carried) : undefined), [waitOn, entries, carried]);
  const working = showsWorking(cards, status, awaiting) && !waiting;
  const toolResults = useMemo(() => toolResultsOf(entries, generating), [entries, generating]);
  const steps = useMemo(
    () => pageSteps(answers?.length && !working ? entries.filter((e) => !answers.includes(e)) : entries, generating || working),
    [entries, answers, generating, working],
  );
  const copyText = useCallback(() => replyMarkdown(entries), [entries]);
  const card = (
    <ReplyCard
      cards={cards}
      status={status}
      latest={latest}
      statusLabel={waiting && awaiting ? waitingLabel(awaiting) : statusLabel}
      timestamp={waiting ? undefined : timestamp}
      heading={heading}
      steps={steps}
      copyText={copyText}
      prompt={prompt}
      end={end}
    >
      {children}
    </ReplyCard>
  );
  return (
    <ToolResults.Provider value={toolResults}>
      <VisualTurnOf generating={generating}>
        {working ? (
          // While Claude works, `children` is what it waits on (a permission); once it is over, its answer, not shown.
          <WorkingTurn steps={steps} generating={generating} awaiting={awaiting} stepsOn={stepsOn} carried={carried} end={end}>
            {generating && children}
          </WorkingTurn>
        ) : waiting && awaiting ? (
          <CardWithSteps steps={waiting} awaiting={awaiting}>
            {card}
          </CardWithSteps>
        ) : (
          card
        )}
      </VisualTurnOf>
    </ToolResults.Provider>
  );
}

/** Whether two turns show the same: the same message, and the same rows (sameItem). */
function sameTurn(a: Extract<ReplySegment, { kind: "turn" }>, b: Extract<ReplySegment, { kind: "turn" }>): boolean {
  return a.key === b.key && a.prompt === b.prompt && a.items.length === b.items.length && a.items.every((x, i) => sameItem(x, b.items[i]!));
}

/**
 * A turn's card. Drawn again only when its rows, its state, or what it offers change: the cards of a long conversation
 * are not drawn again on every message from the Gasho server, only the latest one, and in it only its changed rows
 * (Row). Its activity reads ToolResults, as the folds do. `end`: the plugins' parts at its bottom (the latest card's).
 */
const TurnCard = memo(
  function TurnCard({
    turn,
    status,
    cards,
    latest,
    carried,
    end,
  }: {
    turn: Extract<ReplySegment, { kind: "turn" }>;
    status: ReplyStatus;
    cards: ReplyCards;
    latest: boolean;
    carried?: readonly WorkStep[];
    end?: ReactNode;
  }) {
    const awaiting = useAwaiting(cards, latest);
    const waitOn = waitsWithSteps(cards, status, awaiting);
    const waiting = useMemo(
      () => (waitOn ? waitingSteps(replyCalls(turn.items), refusedIn(entriesOf(turn.items)), carried) : undefined),
      [waitOn, turn.items, carried],
    );
    const working = showsWorking(cards, status, awaiting) && !waiting;
    const body = useMemo(() => (working ? workingBody(turn.items) : activityBody(turn.items, waiting !== undefined)), [turn.items, working, waiting]);
    const steps = useMemo(() => replySteps(turn.items, working), [turn.items, working]);
    const copyText = useCallback(() => replyMarkdown(entriesOf(turn.items)), [turn.items]);
    // Only the latest turn regenerates, and not while Claude works on it.
    const prompt = latest && status !== "generating" ? promptText(turn.prompt) : undefined;
    return (
      <ErrorBoundary fallback={() => <RowError />}>
        <VisualTurnOf generating={status === "generating"}>
          {working ? (
            <WorkingTurn steps={steps} generating={status === "generating"} awaiting={awaiting} stepsOn={cards.activity === true && cards.steps === true} carried={carried} end={end}>
              {body.length > 0 && <Rows items={body} />}
            </WorkingTurn>
          ) : waiting && awaiting ? (
            <CardWithSteps steps={waiting} awaiting={awaiting}>
              <ReplyCard cards={cards} status={status} latest={latest} statusLabel={waitingLabel(awaiting)} steps={steps} copyText={copyText} prompt={prompt} end={end}>
                {body.length > 0 && <Rows items={body} />}
              </ReplyCard>
            </CardWithSteps>
          ) : (
            <ReplyCard cards={cards} status={status} latest={latest} steps={steps} copyText={copyText} prompt={prompt} end={end}>
              {body.length > 0 && <Rows items={body} />}
            </ReplyCard>
          )}
        </VisualTurnOf>
      </ErrorBoundary>
    );
  },
  (prev, next) =>
    prev.status === next.status &&
    prev.cards === next.cards &&
    prev.latest === next.latest &&
    prev.end === next.end &&
    prev.carried === next.carried &&
    sameTurn(prev.turn, next.turn),
);

/** Whether the latest of the segments shows as a card: a turn with rows, or one Claude works on. */
export function latestCardShown(segments: readonly ReplySegment[], working: boolean): boolean {
  const last = segments.at(-1);
  return last?.kind === "turn" && (last.items.length > 0 || working);
}

/**
 * The rows of the conversation with Claude's replies in cards. `working`: the session is at its work; the latest turn
 * is being generated (with nothing of it yet, its card shows only then). `end`: at the bottom of the latest card.
 */
const TurnRows = memo(function TurnRows({ segments, cards, working, end }: { segments: ReplySegment[]; cards: ReplyCards; working: boolean; end?: ReactNode }) {
  const lastAt = segments.length - 1;
  const carried = useCarried(segments, cards);
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === "row") return <Row key={seg.item.key} item={seg.item} />;
        const latest = i === lastAt;
        if (seg.items.length === 0 && !(latest && working)) return null;
        return (
          <TurnCardOf
            key={seg.key}
            turn={seg}
            cards={cards}
            latest={latest}
            generating={latest && working}
            carried={latest ? carried : undefined}
            end={latest ? end : undefined}
          />
        );
      })}
    </>
  );
});

/** How many turns before the latest one its steps are carried from, at most (a chain of waits). */
const CARRIED_TURNS = 8;

/**
 * The steps the latest turn goes on with (the Beta feature work-steps): those of the turns before it, when the one just
 * before waited with steps not done. The same object while the turns before do not change.
 */
function useCarried(segments: readonly ReplySegment[], cards: ReplyCards): readonly WorkStep[] | undefined {
  const on = cards.activity === true && cards.steps === true;
  const turns = useMemo(() => {
    if (!on || segments.at(-1)?.kind !== "turn") return [];
    return segments
      .slice(0, -1)
      .filter((s): s is Extract<ReplySegment, { kind: "turn" }> => s.kind === "turn")
      .slice(-CARRIED_TURNS);
  }, [on, segments]);
  const key = turns.map((t) => `${t.key}:${t.items.length}`).join(",");
  // By the turns before (`key`): not put together again on every row of the latest turn.
  return useMemo(() => carriedInto(turns.map((t): TurnCalls => ({ calls: replyCalls(t.items), refused: refusedIn(entriesOf(t.items)) }))), [key]);
}

/** A turn's card, with its state read from its entries. */
function TurnCardOf({
  turn,
  cards,
  latest,
  generating,
  carried,
  end,
}: {
  turn: Extract<ReplySegment, { kind: "turn" }>;
  cards: ReplyCards;
  latest: boolean;
  generating: boolean;
  carried?: readonly WorkStep[];
  end?: ReactNode;
}) {
  const status = useMemo(() => replyStatus(entriesOf(turn.items), generating), [turn.items, generating]);
  return <TurnCard turn={turn} status={status} cards={cards} latest={latest} carried={carried} end={end} />;
}

/**
 * Entries of the conversation as the conversation shows them, for the pages of the Beta feature session-paging (see
 * SessionPages): tool calls in a row put together, a shell command with what it printed. `start`: the index of
 * entries[0]. `working`: the session is at its work (a call without its result shows as running). `skills`: a call of a
 * skill shows the skill and its arguments (the Beta feature skill-tags).
 */
export function TranscriptEntries({
  entries,
  start,
  working = false,
  source,
  skills = false,
}: {
  entries: readonly LoadedEntry[];
  start: number;
  working?: boolean;
  source?: MediaSource;
  skills?: boolean;
}) {
  const toolResults = useMemo(() => toolResultsOf(entries, working), [entries, working]);
  const items = useMemo(() => transcriptItems(entries, start, toolResults.called), [entries, start, toolResults]);
  return (
    <SentFilesSource.Provider value={source}>
      <ToolResults.Provider value={toolResults}>
        <SkillCalls.Provider value={skills}>
          <Rows items={items} />
        </SkillCalls.Provider>
      </ToolResults.Provider>
    </SentFilesSource.Provider>
  );
}

/**
 * The texts of one of Claude's entries, as an answer the plugins' parts can be shown by (P22). `first`: what the first
 * text shows in place of itself (its mark line taken away).
 */
export function AnswerText({ entry, first }: { entry: LoadedEntry; first?: (text: string) => string }) {
  const at = entry.blocks.findIndex((b) => b.type === "text");
  return (
    <>
      {entry.blocks.map((b, i) =>
        b.type !== "text" ? null : <BlockView key={i} block={i === at && first ? { ...b, text: first(b.text) } : b} markdown="claude" />,
      )}
    </>
  );
}

/** What the person sent: their text, with the files sent from Gasho as chips, read from `source`'s session. */
export function SentText({ entry, source }: { entry: LoadedEntry; source?: MediaSource }) {
  return (
    <SentFilesSource.Provider value={source}>
      {entry.blocks.map((b, i) => (
        <BlockView key={i} block={b} markdown="user" />
      ))}
    </SentFilesSource.Provider>
  );
}

/** A short conversation drawn as the session screen draws one, with its text at `textSize` px: the settings screen's sample. */
export function TranscriptSample({ entries, textSize }: { entries: readonly TranscriptEntry[]; textSize: number }) {
  const toolResults = useMemo(() => toolResultsOf(entries), [entries]);
  const items = useMemo(() => transcriptItems(entries, 0, toolResults.called), [entries, toolResults]);
  return (
    <div className="chat-text flex flex-col gap-4" style={chatTextStyle(textSize)}>
      <ToolResults.Provider value={toolResults}>
        <Rows items={items} />
      </ToolResults.Provider>
    </div>
  );
}

/** Older entries are asked for while the reader is within this many screen heights of the top of what is loaded. */
const PREFETCH_SCREENS = 2;
/**
 * A touch scroll, or a scroll to a message picked from the list of those sent, is over once the conversation has not
 * moved for this long: the finger is up and the fling has ended, or the scroll has got there.
 */
const SCROLL_IDLE_MS = 150;
/** A message picked from the list of those sent is scrolled to this far below the top of the conversation's box. */
const SENT_GAP_PX = 16;
/**
 * The answer being read is the one to the last message sent that starts above this line, this far below the top of the
 * conversation's box (where EasyUI's Scroll Progress Navigation reads the section in a scrolling box): a message picked
 * from the list, and put SENT_GAP_PX below the top, is the one read.
 */
const READING_LINE_PX = 120;
const NO_ENTRIES: TranscriptEntry[] = [];

/** The time a message was sent, drawn only while the list of those sent is open. */
function SentTime({ ts }: { ts: string | undefined }) {
  return clockTime(ts) || null;
}

/** A row of the conversation and where it was, from the top of the conversation (not of the screen). */
interface Anchor {
  node: HTMLElement;
  top: number;
}

/**
 * The conversation. Older entries are asked for by themselves as the reader scrolls up, before the top of what is
 * loaded comes into view, and the rows on screen stay where they are when the older ones are put above them. While a
 * touch scroll goes on, a page that arrives waits for it to stop. `pending`: messages sent from here that the
 * conversation does not show yet; they come after its entries. `end`: what comes after them (the plugins' parts at the
 * end of the conversation, P13); it takes no room while it shows nothing. Over the top of the conversation, a pill
 * shows the message sent that the answer being read is to, while that message is out of view, and opens the list of
 * the messages sent that are loaded, to scroll to one. `onLoadOlder` asks for the page before what
 * is loaded. `source`: the session, to read the files Claude sent from; while its working server is offline, a
 * conversation not read yet says why it is not shown. `selection`: what is shown by text selected in one of Claude's
 * answers (the plugins' parts, P22), and the function that ends it; without it, selections are not read. `working`:
 * the session is at its work (Claude works, or waits for an answer); only then is a tool call without its result shown
 * as running. `cards`: Claude's replies are shown in cards, a turn to a card (the Beta feature ai-response-cards); the
 * rows are then found inside the cards too ([data-row], [data-sent] anywhere in the list).
 */
export function Transcript({
  state,
  working = false,
  pending,
  onLoadOlder,
  footer,
  end,
  source,
  selection: shownBySelection,
  cards,
  cardEnd,
}: {
  state: TranscriptState | undefined;
  cards?: ReplyCards;
  /**
   * With `cards`: what comes at the bottom of the latest card (the plugins' parts there, P24); at the end of the
   * conversation, above `end`, when the latest turn has no card.
   */
  cardEnd?: ReactNode;
  working?: boolean;
  pending?: PendingMessage[];
  onLoadOlder: () => void;
  footer?: ReactNode;
  end?: ReactNode;
  source?: MediaSource;
  selection?: (selection: TrackedSelection, close: () => void) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const rowsBox = useRef<HTMLDivElement>(null);
  const footerBox = useRef<HTMLDivElement>(null);
  const endBox = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [following, setFollowing] = useState(true);
  const prev = useRef<{ first?: string; count: number; topRow: boolean }>({ count: 0, topRow: false });
  const atBottom = useRef(true);
  // The conversation's box when it was last scrolled or resized; see onScroll.
  const boxSize = useRef({ width: 0, height: 0 });
  // The rows at the top of the screen, refreshed as the reader scrolls; see keepAnchor.
  const anchors = useRef<Anchor[]>([]);
  const anchorFrame = useRef(0);
  // How the reader scrolls: with a finger (`touch`; then the scroll goes on as a fling after the finger is up) or not,
  // whether a finger is down, whether this page scrolls to a message picked from the list of those sent (`jumping`),
  // and when the conversation last moved.
  const scrolling = useRef({ touch: false, touching: false, jumping: false, at: 0 });
  // A page asked for during a touch scroll or a scroll to a message sent is put on screen once the scroll has stopped:
  // moving the scroll position under a finger, during a fling or during a smooth scroll stops it, or is undone by it
  // (iOS). Until then, the entries before the one that was first (`holdFrom`) stay off screen.
  const [holdFrom, setHoldFrom] = useState<string>();
  const [selection, closeSelection] = useAnswerSelection(rowsBox, shownBySelection !== undefined);
  // The message sent that the answer being read is to (see READING_LINE_PX), and whether it is out of view, when the
  // pill shows it.
  const [reading, setReading] = useState<{ key: string; out: boolean }>();
  const [sentOpen, setSentOpen] = useState(false);

  const all = state?.entries ?? NO_ENTRIES;
  const holdAt = holdFrom ? all.findIndex((e) => e.uuid === holdFrom) : -1;
  const held = holdAt > 0 ? holdAt : 0;
  const entries = useMemo(() => (held > 0 ? all.slice(held) : all), [all, held]);
  const start = (state?.start ?? 0) + held;
  const loading = state?.loading === true;
  const loadingNow = useRef(loading);
  loadingNow.current = loading;
  // Reading went wrong while entries are on screen: an older page, or the conversation read again.
  const failed = Boolean(state?.error) && all.length > 0;
  // The row above the entries, while there are older ones: where they are being read, or why they were not.
  const topRow = start > 0 || failed;

  const toolResults = useMemo(() => toolResultsOf(entries, working), [entries, working]);
  const items = useMemo(() => transcriptItems(entries, start, toolResults.called), [entries, start, toolResults]);
  // With the cards, the rows in turns; the plugins' parts of the latest card go in it when there is one.
  const segments = useMemo(() => (cards ? replySegments(items) : undefined), [cards, items]);
  // Without the cards, where the latest turn starts: at the last message the person sent.
  const latestTurnFrom = useMemo(() => items.findLastIndex((item) => sentEntry(item) !== undefined) + 1, [items]);
  const cardInLatest = segments !== undefined && latestCardShown(segments, working);
  const [textSize] = useChatTextSize();
  // The messages sent, newest first.
  const sent = useMemo<NavSectionItem[]>(
    () =>
      items
        .flatMap((item) => {
          const e = sentEntry(item);
          return e ? [{ id: item.key, label: sentLine(e), aside: <SentTime ts={e.ts} /> }] : [];
        })
        .reverse(),
    [items],
  );
  // Shown while the list is open, too, which a scroll behind it would otherwise take away.
  const pill = reading && (reading.out || sentOpen) ? reading.key : undefined;
  useEffect(() => {
    if (!reading) setSentOpen(false);
  }, [reading]);

  /** Whether the conversation is moving under a finger, in a fling, or to a message sent. */
  const scrollGoesOn = (): boolean => {
    const s = scrolling.current;
    const moving = Date.now() - s.at < SCROLL_IDLE_MS;
    if (!moving) s.jumping = false;
    return (s.touch && s.touching) || ((s.touch || s.jumping) && moving);
  };

  /**
   * Whether the conversation is on its way to a message picked from the list of those sent. Its first frames are still
   * near the bottom, where an entry that comes, or a box that grows, would scroll back there and stop it.
   */
  const jumpGoesOn = (): boolean => scrolling.current.jumping && Date.now() - scrolling.current.at < SCROLL_IDLE_MS;

  /** Finds the message sent that the answer being read is to, and whether it is out of view. */
  const findReading = (): void => {
    const el = scroller.current;
    const box = rowsBox.current;
    if (!el || !box) return;
    const rows = box.querySelectorAll<HTMLElement>("[data-sent]");
    const viewTop = el.getBoundingClientRect().top;
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows.item(mid).getBoundingClientRect().top <= viewTop + READING_LINE_PX) lo = mid + 1;
      else hi = mid;
    }
    const row = lo > 0 ? rows.item(lo - 1) : undefined;
    const found = row?.dataset.sent ? { key: row.dataset.sent, out: row.getBoundingClientRect().bottom < viewTop } : undefined;
    setReading((r) => (r?.key === found?.key && r?.out === found?.out ? r : found));
  };

  /** Scrolls to a message sent, by the key of its row. */
  const scrollToSent = (key: string): void => {
    const el = scroller.current;
    const row = Array.from(rowsBox.current?.querySelectorAll<HTMLElement>("[data-sent]") ?? []).find((r) => r.dataset.sent === key);
    if (!el || !row) return;
    const top = el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - SENT_GAP_PX;
    const to = Math.min(Math.max(0, top), el.scrollHeight - el.clientHeight);
    // On screen at the bottom already: nothing scrolls, and what comes next is followed as before.
    if (Math.abs(to - el.scrollTop) < 1) return;
    scrolling.current.jumping = true;
    scrolling.current.at = Date.now();
    el.scrollTo({ top: to, behavior: reduceMotion ? "auto" : "smooth" });
  };

  /**
   * Remembers the first rows that reach the screen and where they are. Several are kept: the rows at the top of what
   * was loaded can change when older entries come (tool calls joining an older group, a result joining its call).
   */
  const recordAnchor = (): void => {
    const el = scroller.current;
    const box = rowsBox.current;
    if (!el || !box) return;
    const rows = box.querySelectorAll<HTMLElement>("[data-row]");
    const viewTop = el.getBoundingClientRect().top;
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows.item(mid).getBoundingClientRect().bottom <= viewTop) lo = mid + 1;
      else hi = mid;
    }
    const base = viewTop - el.scrollTop;
    const kept: Anchor[] = [];
    for (let i = lo; i < Math.min(rows.length, lo + 6); i++) {
      const node = rows.item(i);
      kept.push({ node, top: node.getBoundingClientRect().top - base });
    }
    anchors.current = kept;
  };

  /** Moves the conversation so that the first remembered row that is still there is back where it was on screen. */
  const keepAnchor = (el: HTMLElement): void => {
    const a = anchors.current.find((x) => x.node.isConnected);
    if (!a) return;
    const base = el.getBoundingClientRect().top - el.scrollTop;
    el.scrollTop += a.node.getBoundingClientRect().top - base - a.top;
  };

  /** Asks for older entries once the reader is near the top of what is loaded, one page at a time. */
  const loadOlderIfNear = (): void => {
    const el = scroller.current;
    if (!el || !state || state.start === 0 || state.loading || state.error || holdFrom !== undefined) return;
    if (el.scrollTop > el.clientHeight * PREFETCH_SCREENS) return;
    const first = all[0]?.uuid;
    if (first && scrollGoesOn()) setHoldFrom(first);
    onLoadOlder();
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const p = prev.current;
    const first = entries[0]?.uuid;
    const changedAbove = first !== p.first || topRow !== p.topRow;
    if (p.count === 0 && entries.length > 0) {
      el.scrollTop = el.scrollHeight; // first load
    } else if (atBottom.current) {
      if (!jumpGoesOn() && (changedAbove || entries.length !== p.count)) el.scrollTop = el.scrollHeight; // stay at the newest entry
    } else if (changedAbove) {
      keepAnchor(el); // older entries were put above what is on screen
    }
    prev.current = { first, count: entries.length, topRow };
    if (!atBottom.current) recordAnchor();
    findReading();
  }, [entries, topRow]);

  // Keep reading older pages while the loaded part does not reach far enough above the screen (a short page, a fast
  // scroll), and once a held page is on screen.
  useEffect(() => {
    loadOlderIfNear();
  }, [state?.start, loading, state?.error, holdFrom, entries]);

  // A held page goes on screen once it has come and the touch scroll has stopped.
  useEffect(() => {
    if (holdFrom === undefined) return;
    const timer = setInterval(() => {
      if (!loadingNow.current && !scrollGoesOn()) setHoldFrom(undefined);
    }, 100);
    return () => clearInterval(timer);
  }, [holdFrom]);

  useEffect(() => () => cancelAnimationFrame(anchorFrame.current), []);

  // A message just sent from here: show it, wherever the conversation was scrolled to.
  const pendingCount = pending?.length ?? 0;
  const prevPending = useRef(pendingCount);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pendingCount > prevPending.current) el.scrollTop = el.scrollHeight;
    prevPending.current = pendingCount;
  }, [pendingCount]);

  // The chat box grows with its text and status line, what comes at the end of the conversation comes and goes, and
  // the conversation's box narrows when a panel opens beside it. While at the bottom, keep the newest entry, and what
  // comes after it, above the chat box.
  const hasFooter = footer !== undefined;
  const hasEnd = end !== undefined || (cards !== undefined && cardEnd !== undefined);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      boxSize.current = { width: el.clientWidth, height: el.clientHeight };
      el.style.setProperty("--transcript-height", `${el.clientHeight}px`);
      if (atBottom.current && !jumpGoesOn()) el.scrollTop = el.scrollHeight;
      findReading();
    });
    for (const box of [el, footerBox.current, endBox.current]) if (box) observer.observe(box);
    return () => observer.disconnect();
  }, [hasFooter, hasEnd]);

  return (
    <div
      ref={scroller}
      // relative: an absolutely placed element with no placed parent of its own (a plugin's sr-only status line at the
      // end of the conversation) is placed in here. Otherwise it is placed in the screen's main box, where the end of
      // the conversation would be unscrolled, and makes that box scroll below the conversation.
      // overflow-x-hidden: a row wider than the box (a long word, a tool's long name) is not to scroll the whole
      // conversation sideways; what scrolls sideways (a code block, a table) does so in a box of its own.
      // @container/chat: the steps beside a reply's card take the room at the right of the column when there is enough
      // (components/waiting-steps.tsx).
      className="@container/chat relative h-full overflow-x-hidden overflow-y-auto"
      // The rows on screen are kept in place here (keepAnchor); the browser's own anchoring would move them twice.
      style={{ overflowAnchor: "none" }}
      onScroll={(e) => {
        const el = e.currentTarget;
        scrolling.current.at = Date.now();
        // A scroll made just before the box was resized (a scroll to the newest entry, then a panel opened) has its
        // event handled after the new layout, where that position may no longer be the bottom. Such an event only
        // tells that the end is in view; the ResizeObserver above keeps the bottom.
        const resized = el.clientWidth !== boxSize.current.width || el.clientHeight !== boxSize.current.height;
        boxSize.current = { width: el.clientWidth, height: el.clientHeight };
        const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        if (near || !resized) atBottom.current = near;
        setFollowing(atBottom.current);
        if (!anchorFrame.current) {
          anchorFrame.current = requestAnimationFrame(() => {
            anchorFrame.current = 0;
            if (!atBottom.current) recordAnchor();
            findReading();
          });
        }
        loadOlderIfNear();
      }}
      onTouchStart={() => {
        scrolling.current.touch = true;
        scrolling.current.touching = true;
        scrolling.current.jumping = false;
      }}
      onTouchEnd={() => {
        scrolling.current.touching = false;
        scrolling.current.at = Date.now();
      }}
      onTouchCancel={() => {
        scrolling.current.touching = false;
        scrolling.current.at = Date.now();
      }}
      onWheel={() => {
        scrolling.current.touch = false;
        scrolling.current.jumping = false;
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") scrolling.current.touch = false;
      }}
    >
      <div className="flex min-h-full flex-col">
        {/* Takes no room: the pill is over the top of the conversation, which does not move for it. */}
        <div className="pointer-events-none sticky top-0 z-20 h-0">
          <AnimatePresence>
            {pill && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="mx-auto flex max-w-3xl justify-center px-4 pt-1.5 md:px-6"
                style={chatTextStyle(textSize)}
              >
                <ScrollProgressNav
                  sections={sent}
                  activeId={pill}
                  onSectionClick={scrollToSent}
                  open={sentOpen}
                  onOpenChange={setSentOpen}
                  title="送った文"
                  // A line of the conversation's text (text-sm), at the size picked for it: the pill hides no more.
                  className="text-[length:calc(14px*var(--chat-scale,1))] leading-[calc(20/14)]"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div
          ref={rowsBox}
          className="chat-text mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 pt-4 pb-12 md:px-6"
          style={chatTextStyle(textSize)}
        >
          {topRow && (
            // Always the same height, so that what is on screen does not move when it changes.
            <div className="flex h-6 shrink-0 items-center justify-center gap-2 text-xs text-muted-foreground">
              {failed ? (
                <>
                  <span className="min-w-0 truncate text-red-400">会話を読み込めませんでした：{state?.error}</span>
                  {start > 0 && (
                    <button
                      type="button"
                      onClick={onLoadOlder}
                      className="shrink-0 rounded-full border border-border px-2.5 py-0.5 hover:text-foreground"
                    >
                      もう一度
                    </button>
                  )}
                </>
              ) : loading || held > 0 ? (
                <>
                  <LoaderCircle className="size-3.5 animate-spin" />
                  前の会話を読み込んでいます…
                </>
              ) : null}
            </div>
          )}
          {state?.error && all.length === 0 && (
            <p className="text-center text-sm break-words text-red-400">
              会話を読み込めませんでした：{state.error}
              {/* The latest page is asked for once, as the session opens or its working server connects. */}
              {source && (
                <button
                  type="button"
                  onClick={() => loadTranscript(source.machine, source.sessionId)}
                  className="ml-2 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  もう一度
                </button>
              )}
            </p>
          )}
          {!state && source?.online === false ? (
            // Not asked for while offline (see SessionView): it is read once the working server connects.
            <p className="text-center text-sm text-muted-foreground">working server がオフラインなので、会話を読めません。つながったら読み込みます。</p>
          ) : !state || (state.loading && entries.length === 0) ? (
            <p className="text-center text-sm text-muted-foreground">読み込み中…</p>
          ) : entries.length === 0 && !state.error ? (
            pendingCount === 0 && <p className="text-center text-sm text-muted-foreground">まだ会話がありません</p>
          ) : (
            <SentFilesSource.Provider value={source}>
              <ToolResults.Provider value={toolResults}>
                {cards && segments ? <TurnRows segments={segments} cards={cards} working={working} end={cardInLatest ? cardEnd : undefined} /> : <Rows items={items} liveFrom={latestTurnFrom} generating={working} />}
              </ToolResults.Provider>
            </SentFilesSource.Provider>
          )}
          {pending?.map((p) => (
            <PendingView key={p.id} message={p} />
          ))}
          {hasEnd && (
            <div ref={endBox} className="flex flex-col gap-4 empty:hidden">
              {cards && !cardInLatest && cardEnd}
              {end}
            </div>
          )}
          {selection && shownBySelection?.(selection, closeSelection)}
        </div>
        {hasFooter && (
          // At most as tall as the conversation's box: a footer taller than it would keep its top out of view (it sticks
          // by its bottom). What the footer lets shrink scrolls in it (the cards above the chat box, see Composer).
          <div
            ref={footerBox}
            className="sticky bottom-0 z-10 flex max-h-(--transcript-height) flex-col px-4 md:px-6"
            // The session's footer below takes the iPhone's home indicator (its safe area): only a small gap here.
            style={{ paddingBottom: "0.5rem" }}
          >
            {/* The conversation behind the chat box: blurred and darkened, fading in from above. The bottom
                padding of the list keeps the newest entry clear of it when scrolled to the end. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 -top-10 bottom-0 bg-linear-to-b from-transparent to-background/85 backdrop-blur-md"
              style={{ maskImage: BLUR_MASK, WebkitMaskImage: BLUR_MASK }}
            />
            <div className="relative mx-auto flex min-h-0 w-full max-w-3xl flex-col">
              <AnimatePresence>
                {!following && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-full mb-3 flex justify-center">
                    <motion.button
                      type="button"
                      aria-label="最新の発言へ"
                      title="最新の発言へ"
                      onClick={() => {
                        const el = scroller.current;
                        el?.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
                      }}
                      initial={{ opacity: 0, scale: 0.8, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.8, y: 6 }}
                      transition={{ duration: 0.16 }}
                      className="pointer-events-auto grid size-10 place-items-center rounded-full bg-neutral-800/70 text-neutral-100 shadow-lg ring-1 ring-white/15 backdrop-blur-xl hover:bg-neutral-700/80"
                    >
                      <ArrowDown className="size-5" />
                    </motion.button>
                  </div>
                )}
              </AnimatePresence>
              {footer}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
