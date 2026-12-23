// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The permission requests a session is waiting on (Claude Code's PermissionRequest hook), answered from here. Claude
// Code shows its own dialog meanwhile; a request answered there leaves this list on its own.
// Claude's questions (AskUserQuestion) and a plan to approve (ExitPlanMode) have cards of their own: Claude Code takes
// them only with the answers, or the plan, so that "allow" alone would leave its dialog open.
// A question that can no longer be answered from here (its hook timed out, or never reached gasho-daemon) is shown
// with the way to answer it in the session's terminal instead; answered there, it leaves the list as the others do.
// A question of a session's screen tools (one with `screen`, Senju, 4rtofl/Gasho.Epic#782) has a card of its own too: which
// Senju and what for, and the answers this once, for the rest of the session (or, while another session operates the
// Senju, moving it to this one) and refusing it with words for the agent (ScreenCard).
import { Check, ChevronRight, ClipboardList, ExternalLink, MessageCircleQuestion, MonitorSmartphone, PenLine, ShieldAlert, SquareTerminal } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { AgentKind, AskedQuestion, MachineInfo, PermissionRequestInfo, QuestionAnswer, ScreenAsk, SessionCommand, SessionInfo } from "@gasho/protocol";
import { CommandLine } from "@/components/command-line";
import { MarkdownText } from "@/components/markdown";
import { PANEL_COUNT, PANEL_HEAD, PANEL_ROW, PANEL_ROW_NOTE, PANEL_ROW_TITLE, PANEL_TILE, PANEL_TITLE, Panel, STOP } from "@/components/panel";
import { AGENT_SPEAKER, sessionAgent } from "@/lib/agents";
import { type AnswerDraft, type Choice, useAnswerDraft } from "@/lib/drafts";
import { LEVEL_TEXT, screenSessionName } from "@/lib/senju";
import { sendCommand, transcriptKey, useAppSelector } from "@/lib/store";
import { composing } from "@/lib/text-input";
import { cn } from "@/lib/utils";

/**
 * The cards of the requests. `keys`: they are answered with keys too (the chat box of the pages,
 * where the first card takes the place of the box): the first one's 1, 2 and 3 allow, allow from now on and refuse a
 * permission, and Esc refuses it (a question: stops without answering; a plan: stops) while `keys.escape` says so.
 * `prefix`: put before each card's heading (which turn asks, when another one is shown).
 */
export function PermissionRequests({
  machine,
  session,
  keys,
  prefix = "",
}: {
  machine: MachineInfo;
  session: SessionInfo;
  keys?: CardKeys;
  prefix?: string;
}) {
  const requests = session.permissionRequests ?? [];
  if (requests.length === 0) return null;
  const agent = sessionAgent(session);
  // Shrinks, and scrolls, when the cards and the chat box would be taller than the conversation's box (a phone on its
  // side, several requests at once); the chat box keeps its height. The questions and the plan scroll in their cards
  // and, at their end, this list scrolls on: they can be taller than it.
  return (
    <div className={cn("min-h-0 space-y-2 overflow-y-auto", !keys && "mb-2")}>
      {requests.map((r, i) => {
        const own = { keys: i === 0 ? keys : undefined, prefix };
        return unanswerable(r) ? (
          <TerminalAnswerCard key={r.id} session={session} request={r} reason={r.unanswerable} agent={agent} prefix={prefix} />
        ) : r.questions ? (
          <QuestionCard key={r.id} machine={machine} sessionId={session.sessionId} request={r} questions={r.questions} agent={agent} {...own} />
        ) : r.screen ? (
          <ScreenCard key={r.id} machine={machine} sessionId={session.sessionId} request={r} screen={r.screen} agent={agent} {...own} />
        ) : r.plan !== undefined ? (
          <PlanCard key={r.id} machine={machine} sessionId={session.sessionId} request={r} plan={r.plan} {...own} />
        ) : (
          <PermissionCard key={r.id} machine={machine} sessionId={session.sessionId} request={r} agent={agent} {...own} />
        );
      })}
    </div>
  );
}

/** See PermissionRequests. */
export interface CardKeys {
  escape: () => boolean;
}

/**
 * Whether a key goes to a field being written in, not to the card. A question's option (a radio button or a checkbox,
 * which has the focus as the card shows) is none: Esc there still stops without answering.
 */
const typing = (e: globalThis.KeyboardEvent): boolean =>
  e.target instanceof HTMLElement &&
  (e.target.isContentEditable || e.target.closest('textarea, select, input:not([type="radio"]):not([type="checkbox"])') !== null);

/** The card's keys while it is shown: `on` gets each key pressed, outside a field, without a modifier. */
function useCardKeys(keys: CardKeys | undefined, on: (key: string, e: globalThis.KeyboardEvent) => boolean) {
  const handler = useRef(on);
  handler.current = on;
  useEffect(() => {
    if (!keys) return;
    const listener = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      if (e.key === "Escape" && !keys.escape()) return;
      if (handler.current(e.key, e)) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [keys]);
}

/**
 * Why a request can no longer be answered from Gasho, when it cannot: any word gasho-hub passes on, those of a later
 * one too (the card then says only that it is to be answered in the terminal).
 */
function unanswerable(r: PermissionRequestInfo): r is PermissionRequestInfo & { unanswerable: string } {
  const why: unknown = r.unanswerable;
  return typeof why === "string" && why !== "";
}

/** What the card says of a question that can no longer be answered from Gasho, by why. */
export function unanswerableText(reason: string): string {
  switch (reason) {
    case "expired":
      return "質問の待ち時間が切れたため、Gasho からは答えられなくなりました。端末で答えてください。";
    case "undelivered":
      return "この質問は Gasho に届かなかったため、Gasho からは答えられません。端末で答えてください。";
    default:
      return "この質問は Gasho から答えられなくなりました。端末で答えてください。";
  }
}

/** The command that shows a session's terminal on its working server: `gasho-daemon attach` lists them without a name. */
export const attachCommand = (terminal: string | undefined) => (terminal ? `gasho-daemon attach ${terminal}` : "gasho-daemon attach");

/**
 * A question to answer in the session's terminal: what it asks, read only, and how to open the terminal (the command
 * that attaches to it on the working server) or the official app. Nothing is answered from here.
 */
function TerminalAnswerCard({
  session,
  request: r,
  reason,
  agent = "claude",
  prefix = "",
}: {
  session: SessionInfo;
  request: PermissionRequestInfo;
  reason: string;
  agent?: AgentKind;
  prefix?: string;
}) {
  const terminal = session.terminal;
  return (
    <div className={cn(CARD, "border-amber-500/40")}>
      <div className="flex items-center gap-2 px-3 pt-2.5 text-xs text-amber-300">
        <MessageCircleQuestion className="size-4 shrink-0 text-amber-400" />
        {prefix}
        {r.toolName === "AskUserQuestion" || r.questions ? `${AGENT_SPEAKER[agent]} からの質問` : r.toolName}
        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium">端末で答える</span>
      </div>
      <p className="px-3 pt-1 text-xs text-foreground">{unanswerableText(reason)}</p>
      {r.questions && r.questions.length > 0 && (
        <div className="mx-3 mt-2 max-h-[30vh] space-y-3 overflow-y-auto rounded-lg border border-border bg-black/20 px-3 py-2">
          {r.questions.map((q, i) => (
            <div key={i} className="min-w-0">
              {q.header && <span className="mb-1 inline-block rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-300">{q.header}</span>}
              <p className="whitespace-pre-wrap break-words font-medium text-foreground">{q.question}</p>
              {q.options.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                  {q.options.map((o, k) => (
                    <li key={k} className="break-words">
                      {o.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="px-3 pt-2.5 pb-2.5 text-xs text-muted-foreground">
        <p className="flex items-center gap-1.5">
          <SquareTerminal className="size-3.5 shrink-0" />
          {terminal
            ? "working server で次のコマンドを実行すると、このセッションの端末が開きます（Ctrl+] で抜けます）。"
            : "working server で次のコマンドを実行すると、セッションの端末の一覧が出ます。"}
        </p>
        <CommandLine command={attachCommand(terminal)} />
        {!terminal && (
          <p className="mt-1.5 break-all">
            一覧からこのセッションのフォルダー（{session.cwd}）の名前を選び、<code className="font-mono">gasho-daemon attach &lt;名前&gt;</code> で開いてください（Ctrl+] で抜けます）。
          </p>
        )}
        {session.bridgeSessionId && (
          <a
            href={`https://claude.ai/code/${session.bridgeSessionId}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline"
          >
            <ExternalLink className="size-3.5" />
            公式アプリで開く
          </a>
        )}
      </div>
    </div>
  );
}

const CARD = "rounded-xl border bg-neutral-900/90 text-sm shadow-lg backdrop-blur-xl";
const BUTTON = "rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50";
const PRIMARY = cn(BUTTON, "bg-primary text-primary-foreground hover:bg-primary/90");
const SECONDARY = cn(BUTTON, "bg-white/[0.08] text-foreground hover:bg-white/[0.14]");
const QUIET = cn(BUTTON, "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground");
const FIELD =
  "w-full resize-y rounded-lg border border-border bg-black/30 px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-border-hover focus:outline-none disabled:opacity-50";

type Answer = Omit<Extract<SessionCommand, { type: "permission.answer" }>, "type" | "sessionId" | "permissionId">;

/** A text box's onKeyDown: ⌘/Ctrl+Enter sends what is written, as in the chat box; Enter alone adds a line. */
const sendOnModEnter = (submit: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || composing(e)) return;
  e.preventDefault();
  submit();
};

/**
 * Sends an answer to a request. `sending`: which of the card's answers is on its way (its button says so). `sent`: one
 * was taken, and the card waits to leave (a question answered as a message leaves once its dialog has closed); it can
 * be answered again if it is still there after a while. `draft` and `write`: what is written in the card, which outlives
 * it (lib/drafts.ts).
 */
function useAnswer(machine: MachineInfo, sessionId: string, request: PermissionRequestInfo) {
  const [sending, setSending] = useState<string>();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [draft, write] = useAnswerDraft(transcriptKey(machine.id, sessionId), request);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 15_000);
    return () => clearTimeout(t);
  }, [sent]);
  const send = async (which: string, answer: Answer) => {
    setSending(which);
    setError(undefined);
    write((a) => ({ ...a, sending: true }));
    let taken = false;
    try {
      const res = await sendCommand(machine.id, { type: "permission.answer", sessionId, permissionId: request.id, ...answer });
      taken = res.ok;
      // Once answered, the request leaves the session's list and this card with it.
      if (res.ok) setSent(true);
      else setError(res.error ?? "答えられませんでした。");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(undefined);
      write((a) => ({ ...a, sending: false, ...(taken ? { sent: true } : {}) }));
    }
  };
  return { sending, sent, error, send, draft, write, disabled: !machine.connected || sending !== undefined || sent };
}

interface CardProps {
  machine: MachineInfo;
  sessionId: string;
  request: PermissionRequestInfo;
  agent?: AgentKind;
  keys?: CardKeys;
  prefix?: string;
}

function PermissionCard({ machine, sessionId, request: r, agent = "claude", keys, prefix = "" }: CardProps) {
  const { sending, error, send, disabled } = useAnswer(machine, sessionId, r);
  // A question or a plan from a gasho-daemon that cannot pass the answer on: "allow" would spend the request.
  const unanswerable = r.toolName === "AskUserQuestion" || r.toolName === "ExitPlanMode";
  useCardKeys(keys, (key) => {
    const decision =
      key === "1" && !unanswerable ? "allow" : key === "2" && !unanswerable && r.always ? "always" : key === "3" || key === "Escape" ? "deny" : undefined;
    if (!decision) return false;
    if (!disabled) void send(decision, { decision });
    return true;
  });

  return (
    <div className={cn(CARD, "border-amber-500/40")}>
      <div className="flex items-start gap-2 px-3 pt-2.5">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-amber-300">
            {prefix}
            {r.toolName === "AskUserQuestion" ? `${AGENT_SPEAKER[agent]} からの質問` : r.toolName === "ExitPlanMode" ? "計画の承認" : "権限の確認"}
          </div>
          {/* A long name (an MCP tool's) is cut with "…" as in the conversation's folds (ToolLabel), not past a phone's width. */}
          <div className="mt-0.5 flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate font-mono font-medium text-foreground" title={r.toolName}>
              {r.toolName}
            </span>
            {r.summary && <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{r.summary}</span>}
          </div>
        </div>
      </div>
      <details className="group px-3 pt-1">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
          入力
        </summary>
        <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-black/30 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-foreground/80">
          {r.input}
        </pre>
      </details>
      {unanswerable && (
        <p className="px-3 pt-2 text-xs text-muted-foreground">
          この working server の gasho-daemon は古いため、Gasho からは答えられません。端末か公式アプリで答えてください。
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2 pb-2.5">
        {!unanswerable && (
          <button type="button" disabled={disabled} onClick={() => void send("allow", { decision: "allow" })} className={PRIMARY}>
            {sending === "allow" ? "送信中…" : "許可"}
          </button>
        )}
        {!unanswerable && r.always && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void send("always", { decision: "always" })}
            title={`今後は確認せずに許可します：${r.always}`}
            className={cn(SECONDARY, "max-w-full truncate")}
          >
            {sending === "always" ? "送信中…" : `今後も許可（${r.always}）`}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => void send("deny", { decision: "deny" })}
          title={agent === "claude" ? "Claude は作業を止めて、次の指示を待ちます" : `${AGENT_SPEAKER[agent]} に拒否を伝えます。${AGENT_SPEAKER[agent]} は、拒否されたことを受けて応答します`}
          className={cn(BUTTON, "text-red-400 hover:bg-red-500/10")}
        >
          {sending === "deny" ? "送信中…" : r.toolName === "AskUserQuestion" ? "答えずに止める" : "拒否"}
        </button>
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    </div>
  );
}

/**
 * A question of a session's screen tools (PermissionRequestInfo.screen): the Senju and the level, answered this once
 * (allow), for the rest of the session (always, which `always` says in Gasho's words), or refused (deny) with words
 * for the agent if any. While another session operates the Senju (`holder`), "allow" is not offered: "always" moves
 * the grant to operate to this session.
 */
function ScreenCard({ machine, sessionId, request: r, screen, agent = "claude", keys, prefix = "" }: CardProps & { screen: ScreenAsk }) {
  const { sending, error, send, disabled, draft, write } = useAnswer(machine, sessionId, r);
  const machines = useAppSelector((s) => s.machines);
  const refusing = draft.open === true;
  const reason = draft.words ?? "";
  // The field takes the focus as 断る opens it, not as the card is drawn again with it open (back on this session, or
  // with 指示を書く, whose words go to the chat box).
  const opened = useRef(false);
  const holder = screen.holder;
  const level = LEVEL_TEXT[screen.level] ?? screen.level;
  useCardKeys(keys, (key) => {
    if (refusing) return false;
    const decision = key === "1" && !holder ? "allow" : key === "2" ? "always" : key === "3" || key === "Escape" ? "deny" : undefined;
    if (!decision) return false;
    if (!disabled) void send(decision, { decision });
    return true;
  });
  const refuse = () => {
    if (disabled) return;
    const message = reason.trim();
    void send("deny", { decision: "deny", ...(message ? { message } : {}) });
  };
  const speaker = AGENT_SPEAKER[agent];

  return (
    <div className={cn(CARD, "border-amber-500/40")} aria-label="画面の許可">
      <div className="flex items-start gap-2 px-3 pt-2.5">
        <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-amber-300">
            {prefix}
            画面の許可
          </div>
          <p className="mt-0.5 min-w-0 break-words font-medium text-foreground">
            {screen.deviceName} の画面を{level}
          </p>
          {holder ? (
            <p className="mt-1 text-xs text-muted-foreground">
              今は「{screenSessionName(holder, machines)}」が操作しています。このセッションに移すと、あちらは操作できなくなります。
            </p>
          ) : (
            screen.level === "operate" && <p className="mt-1 text-xs text-muted-foreground">操作するには、見るのも含みます。</p>
          )}
        </div>
      </div>
      {refusing ? (
        <div className="px-3 pt-2.5 pb-2.5">
          <textarea
            rows={2}
            autoFocus={opened.current}
            value={reason}
            disabled={disabled}
            aria-label={`${speaker} に伝えること`}
            placeholder={`断る理由や、代わりにしてほしいことを ${speaker} に伝えます（書かなくても断れます）`}
            onChange={(e) => {
              const words = e.currentTarget.value;
              write(() => ({ open: true, words }));
            }}
            onKeyDown={sendOnModEnter(refuse)}
            className={FIELD}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled} onClick={refuse} className={cn(BUTTON, "bg-red-500/15 text-red-300 hover:bg-red-500/25")}>
              {sending === "deny" ? "送信中…" : "断る"}
            </button>
            <button type="button" disabled={disabled} onClick={() => write((a) => ({ ...a, open: false }))} className={QUIET}>
              戻る
            </button>
            {error && <span className="text-xs text-red-400">{error}</span>}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2.5 pb-2.5">
          {!holder && (
            <button type="button" disabled={disabled} onClick={() => void send("allow", { decision: "allow" })} title="この 1 回だけ許します" className={PRIMARY}>
              {sending === "allow" ? "送信中…" : "今回だけ"}
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => void send("always", { decision: "always" })}
            title={r.always ?? (holder ? "操作する許可を、このセッションに移します" : `このセッションのあいだ、画面を${level}`)}
            className={holder ? PRIMARY : SECONDARY}
          >
            {sending === "always" ? "送信中…" : holder ? "このセッションに移す" : "このセッションのあいだ"}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              opened.current = true;
              write((a) => ({ ...a, open: true }));
            }}
            title={`断ります。このセッションでは聞き直しません。添えた文は ${speaker} に伝わります`}
            className={cn(BUTTON, "text-red-400 hover:bg-red-500/10")}
          >
            断る
          </button>
          {error && <span className="text-xs text-red-400">{error}</span>}
        </div>
      )}
    </div>
  );
}

const NOT_CHOSEN: Choice = { picked: [], other: false, text: "" };

/** The answer to send for a question; undefined while it has none. */
function answerOf(c: Choice): QuestionAnswer | undefined {
  const text = c.other ? c.text.trim() : "";
  if (c.picked.length === 0 && !text) return undefined;
  return { picked: c.picked, ...(text ? { text } : {}) };
}

/** Claude's questions, each with its options and room to answer in one's own words, as in the terminal. Its look is that of the panel of the work running in the background (BackgroundTasks). */
function QuestionCard({ machine, sessionId, request: r, questions, agent = "claude", keys, prefix = "" }: CardProps & { questions: AskedQuestion[] }) {
  const { sending, sent, error, send, disabled, draft, write } = useAnswer(machine, sessionId, r);
  useCardKeys(keys, (key) => {
    if (key !== "Escape") return false;
    if (!disabled) void send("stop", { decision: "deny" });
    return true;
  });
  // Answered with the keys: ↑↓ move among the first question's options, and Enter sends.
  const options = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (keys) options.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [keys]);
  const choicesOf = (a: AnswerDraft) => questions.map((_, i) => a.choices?.[i] ?? NOT_CHOSEN);
  const choices = choicesOf(draft);
  const answers = choices.map(answerOf);
  const complete = answers.every((a) => a !== undefined);
  const answered = answers.filter((a) => a !== undefined).length;
  const update = (i: number, change: (c: Choice) => Choice) => write((a) => ({ choices: choicesOf(a).map((c, j) => (j === i ? change(c) : c)) }));
  const answer = () => {
    if (!disabled && complete) void send("answer", { decision: "allow", answers: answers.filter((a) => a !== undefined) });
  };
  const title = `${prefix}${AGENT_SPEAKER[agent]} からの質問`;

  return (
    <Panel aria-label={title}>
      <div className={PANEL_HEAD}>
        <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0 text-sky-400" />
        <h2 className={PANEL_TITLE}>{title}</h2>
        <span aria-label={`${questions.length} 問`} className={PANEL_COUNT}>
          {questions.length}
        </span>
      </div>
      {r.answerAsMessage && (
        <p className="px-3.5 pb-1 text-[12px] text-neutral-500">
          この質問には、Gasho から直接は答えられません。答えると、端末の質問を閉じてから、答えを次の発言として Claude に送ります。
        </p>
      )}
      <div
        ref={options}
        className="max-h-[45vh] min-h-0 space-y-2 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
        onKeyDown={(e) => {
          // Enter on an option sends the answers, as the button does.
          if (keys && e.key === "Enter" && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            answer();
          }
        }}
      >
        {questions.map((q, i) => (
          <QuestionField
            key={i}
            question={q}
            choice={choices[i] ?? NOT_CHOSEN}
            onChange={(change) => update(i, change)}
            onSubmit={answer}
            disabled={disabled}
          />
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.06] py-1.5 pr-1.5 pl-3.5">
        <span className={cn("min-w-0 flex-1 truncate text-[12px]", error ? "text-red-400" : sent ? "text-sky-300" : "text-neutral-500")} title={error}>
          {error ?? (sent ? "送りました" : `${answered} / ${questions.length} 問に答えました`)}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void send("stop", { decision: "deny" })}
          title={agent === "claude" ? "質問に答えずに、Claude の作業を止めます。Claude は次の指示を待ちます" : `質問に答えずに、${AGENT_SPEAKER[agent]} に返します`}
          className={cn(STOP, "text-neutral-500")}
        >
          {sending === "stop" ? "送信中…" : "答えずに止める"}
        </button>
        <button
          type="button"
          disabled={disabled || !complete}
          title={complete ? undefined : "すべての質問に答えてください"}
          onClick={answer}
          className="h-8 shrink-0 rounded-lg bg-neutral-100 px-3 text-[12.5px] font-medium text-neutral-900 outline-none transition-colors duration-150 hover:bg-white focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-40 disabled:hover:bg-neutral-100"
        >
          {sending === "answer" ? "送信中…" : "回答する"}
        </button>
      </div>
    </Panel>
  );
}

/** A question's tile: quiet, or sky with a ✓ when what it stands for is chosen. */
const tile = (on: boolean) => (on ? "bg-sky-500/15 text-sky-300 ring-sky-400/30" : "bg-white/[0.05] text-neutral-400 ring-white/[0.06]");
/**
 * An option's row, which holds its radio button or checkbox: laid over the whole row, unseen (the tile shows what it
 * says, and a ring the focus on it), so that a click anywhere on the row is on it.
 */
const OPTION_ROW = cn(
  PANEL_ROW,
  "relative outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white/30",
);
/** A radio button or a checkbox laid, unseen, over the row or the tile that shows it. */
const UNSEEN = "absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-[inherit] opacity-0 disabled:cursor-default";

/**
 * One question, in rows as the background work's: each option with its number in a tile (round for a question that
 * takes one, square for one that takes several), a ✓ when chosen; and a row to answer in one's own words.
 */
function QuestionField({
  question: q,
  choice,
  onChange,
  onSubmit,
  disabled,
}: {
  question: AskedQuestion;
  choice: Choice;
  onChange: (change: (c: Choice) => Choice) => void;
  /** Sends the card's answers, if every question has one. */
  onSubmit: () => void;
  disabled: boolean;
}) {
  const name = useId();
  const multi = q.multiSelect === true;
  const type = multi ? "checkbox" : "radio";
  // One option, or the answer written, for a question that takes one; any of them for one that takes several.
  const pick = (k: number) =>
    onChange((c) =>
      multi
        ? { ...c, picked: c.picked.includes(k) ? c.picked.filter((x) => x !== k) : [...c.picked, k].sort((a, b) => a - b) }
        : { ...c, picked: [k], other: false },
    );
  const chooseOther = (on: boolean) => onChange((c) => ({ ...c, other: on, picked: on && !multi ? [] : c.picked }));
  const single = !multi && choice.picked.length === 1 ? choice.picked[0] : undefined;
  const preview = single === undefined ? undefined : q.options[single]?.preview;

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="w-full px-2 pt-2 pb-1">
        {q.header && <span className="inline-block rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-300">{q.header}</span>}
        <span className="mt-1 block whitespace-pre-wrap break-words text-[13.5px] font-medium text-neutral-100">{q.question}</span>
        {multi && <span className="block text-[11.5px] text-neutral-500">いくつでも選べます</span>}
      </legend>
      <ul>
        {q.options.map((o, k) => {
          const on = choice.picked.includes(k);
          return (
            <li key={k}>
              {/* The title and the description wrap, unlike the background work's: a long one is still read on a phone. */}
              <label className={cn(OPTION_ROW, on ? "bg-white/[0.06]" : "[@media(hover:hover)]:hover:bg-white/[0.04]")}>
                <input type={type} name={name} checked={on} onChange={() => pick(k)} className={UNSEEN} />
                <span aria-hidden className={cn(PANEL_TILE, multi ? "rounded-lg" : "rounded-full", "text-[12px] font-medium tabular-nums", tile(on))}>
                  {on ? <Check className="size-4" /> : k + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn(PANEL_ROW_TITLE, "break-words")}>{o.label}</span>
                  {o.description && <span className={cn(PANEL_ROW_NOTE, "whitespace-pre-wrap break-words")}>{o.description}</span>}
                </span>
              </label>
            </li>
          );
        })}
        <li className={cn(PANEL_ROW, "items-start", choice.other && "bg-white/[0.06]")}>
          <label className={cn(PANEL_TILE, "relative has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white/30", tile(choice.other))}>
            <input
              type={type}
              name={name}
              checked={choice.other}
              aria-label="その他（自分の言葉で答える）"
              onChange={(e) => chooseOther(multi ? e.currentTarget.checked : true)}
              className={UNSEEN}
            />
            <PenLine aria-hidden className="size-4" />
          </label>
          {/* One line, growing with what is written (where the browser can); writing in it chooses it. */}
          <textarea
            rows={1}
            value={choice.text}
            aria-label={`${q.header ?? q.question}：自分の言葉で答える`}
            placeholder="その他（自分の言葉で答える）"
            onChange={(e) => {
              const text = e.currentTarget.value;
              onChange((c) => ({ ...c, text, ...(text.trim() ? { other: true, picked: multi ? c.picked : [] } : {}) }));
            }}
            onKeyDown={sendOnModEnter(onSubmit)}
            className="max-h-40 min-h-8 min-w-0 flex-1 resize-none rounded-lg bg-black/30 px-2.5 py-1.5 text-[13.5px] text-neutral-100 ring-1 ring-white/[0.08] outline-none [field-sizing:content] placeholder:text-neutral-500 focus:ring-white/20 disabled:opacity-50"
          />
        </li>
      </ul>
      {preview && (
        <pre className="mx-2 mt-1 max-h-60 overflow-auto rounded-md bg-black/30 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-neutral-300">{preview}</pre>
      )}
    </fieldset>
  );
}

/** A plan to approve, with the ways on that the terminal offers. */
function PlanCard({ machine, sessionId, request: r, plan, keys, prefix = "" }: CardProps & { plan: string }) {
  const { sending, error, send, disabled, draft, write } = useAnswer(machine, sessionId, r);
  const revising = draft.open === true;
  const feedback = draft.words ?? "";
  useCardKeys(keys, (key) => {
    if (key !== "Escape" || revising) return false;
    if (!disabled) void send("stop", { decision: "deny" });
    return true;
  });
  // As ScreenCard's.
  const opened = useRef(false);
  // Back from the field, the button that opened it has the focus: the field and 戻る that had it are gone.
  const reviseButton = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (revising || !back.current) return;
    back.current = false;
    reviseButton.current?.focus();
  }, [revising]);
  const revise = () => {
    if (!disabled && feedback.trim()) void send("revise", { decision: "deny", message: feedback.trim() });
  };

  return (
    <div className={cn(CARD, "border-violet-500/40")}>
      <div className="flex items-center gap-2 px-3 pt-2.5 text-xs text-violet-300">
        <ClipboardList className="size-4 shrink-0 text-violet-400" />
        {prefix}
        計画の承認
      </div>
      <p className="px-3 pt-1 text-xs text-muted-foreground">Claude が計画を立てました。この計画で進めますか？</p>
      <div className="mx-3 mt-2 max-h-[40vh] overflow-y-auto rounded-lg border border-border bg-black/20 px-3 py-2">
        <MarkdownText text={plan} />
      </div>
      {revising ? (
        <div className="px-3 pt-2.5 pb-2.5">
          <textarea
            rows={3}
            autoFocus={opened.current}
            value={feedback}
            disabled={disabled}
            aria-label="計画の直してほしいところ"
            placeholder="直してほしいところを書いてください。Claude は計画を立て直します"
            onChange={(e) => {
              const words = e.currentTarget.value;
              write(() => ({ open: true, words }));
            }}
            onKeyDown={sendOnModEnter(revise)}
            className={FIELD}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled || !feedback.trim()} onClick={revise} className={PRIMARY}>
              {sending === "revise" ? "送信中…" : "送る"}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                back.current = true;
                write((a) => ({ ...a, open: false }));
              }}
              className={QUIET}
            >
              戻る
            </button>
            {error && <span className="text-xs text-red-400">{error}</span>}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2.5 pb-2.5">
          <button type="button" disabled={disabled} onClick={() => void send("auto", { decision: "allow", mode: "auto" })} className={PRIMARY}>
            {sending === "auto" ? "送信中…" : "はい、auto モードで進める"}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void send("default", { decision: "allow", mode: "default" })}
            title="ファイルの編集のたびに、権限の確認を出します"
            className={SECONDARY}
          >
            {sending === "default" ? "送信中…" : "はい、編集はその都度承認する"}
          </button>
          <button
            ref={reviseButton}
            type="button"
            disabled={disabled}
            onClick={() => {
              opened.current = true;
              write((a) => ({ ...a, open: true }));
            }}
            className={SECONDARY}
          >
            直してほしいところを伝える
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void send("stop", { decision: "deny" })}
            title="計画を承認せずに、Claude の作業を止めます。Claude は次の指示を待ちます"
            className={QUIET}
          >
            {sending === "stop" ? "送信中…" : "止める"}
          </button>
          {error && <span className="text-xs text-red-400">{error}</span>}
        </div>
      )}
    </div>
  );
}
