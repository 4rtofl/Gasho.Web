// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The session screen (4rtofl/Gasho.Epic#312), of Claude Code, Codex and Antigravity alike: the conversation a turn at a
// time. A page is one instruction of the person's and the agent's last answer to it (with its answer before each place
// a Stop hook kept it going); what came between is folded, counted. A row of ticks at the top of the chat box flips through
// the turns (the newest on the right), and a list looks one up.
// The pages follow the turns gasho-daemon lists (lib/turns.ts); a page whose entries are not loaded loads older pages.
// An instruction sent while the agent is stopped is the newest page at once, until its turn comes (lib/pending's sentPage).
// The conversation of a Reaction (4rtofl/Gasho.Epic#823) has its runs among the turns, by time, as pages of their own
// (`posts`): blue among the ticks.
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, List, LoaderCircle } from "lucide-react";
import { Fragment, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MachineHookEvent, MachineInfo, SessionInfo, TranscriptTurn } from "@gasho/protocol";
import type { CardKeys } from "@/components/permission-card";
import { type MediaSource, SentFilesSource } from "@/components/sent-files";
import { TypedSkill, UsedSkills } from "@/components/skill-tags";
import { VisualTurnOf } from "@/components/reply-visuals/turn";
import { AnswerText, PageReplyCard, type ReplyCards, SentFilesView, SentText, TranscriptEntries, useAwaiting } from "@/components/transcript";
import { canDo, sessionAgent } from "@/lib/agents";
import type { LoadedEntry } from "@/lib/transcript-page";
import { promptText, replyStatus } from "@/lib/reply-turns";
import { useAnswerSelection, type TrackedSelection } from "@/lib/answer-selection";
import { chatTextStyle, useChatTextSize } from "@/lib/chat-text";
import { promptDraft } from "@/lib/drafts";
import { clockTime } from "@/lib/format";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { type PendingMessage, sentPage, usePending } from "@/lib/pending";
import { isShellInput } from "@/lib/shell";
import { loadSkills, useSkills } from "@/lib/skills";
import { loadTranscript, type TranscriptState, transcriptKey, useAppSelector } from "@/lib/store";
import {
  answeredLines,
  gapBefore,
  headingOf,
  listed,
  MAX_TICKS,
  minutesOf,
  type PageParts,
  pageParts,
  type SkillIndex,
  skillIndex,
  skillUses,
  tickWidth,
  TURN_COLORS,
  TURN_LABELS,
  turnEntries,
  turnState,
  type TurnState,
  typedSkill,
  withoutMarkLine,
} from "@/lib/turns";
import { interleave } from "@/lib/reactions";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

/** A post among the pages (4rtofl/Gasho.Epic#823): a run of a Reaction, in the conversation that defines it. */
export interface PagePost {
  id: string;
  /** When it was posted (ms): where it goes among the turns. */
  at: number;
  /** When its work ended (ms), for its tick's preview. */
  endAt?: number;
  /** Its work goes on: its tick pulses as a turn's at work. */
  working: boolean;
  /** Its heading, in its tick's preview and in the list of the pages. */
  heading: string;
  /** What it was for (its event), under the heading. */
  note: string;
  /** Its page; `n`: its number among the pages. */
  render: (n: number) => ReactNode;
}

/** What the uuid of a post's place among the turns begins with: its tick's preview says no 「あなた」. */
const POST_UUID = "post:";

/** A post as a turn, for the ticks and the list. */
const postTurn = (p: PagePost): TranscriptTurn => ({
  index: -1,
  uuid: `${POST_UUID}${p.id}`,
  ts: new Date(p.at).toISOString(),
  ...(p.endAt !== undefined ? { endTs: new Date(p.endAt).toISOString() } : {}),
  prompt: p.note,
  title: { text: p.heading, state: "done", by: "haiku" },
});

const NO_POSTS: readonly PagePost[] = [];

/** What the chat box shows and does for the pages (see Composer). */
export interface Paging {
  /** The row of ticks, and the list of the turns while it is open: at the top of the chat box. */
  top: ReactNode;
  placeholder: string;
  /** Put before a card's heading: which turn asks, while another one is shown. */
  prefix: string;
  /** The cards' keys (PermissionRequests): Esc answers a card only on the latest page, and not right after moving to it. */
  keys: CardKeys;
  /** The number the next instruction of its own gets. */
  nextNumber: number;
  /** The agent is stopped: an instruction sent now begins a turn, shown at once as the newest page (PendingMessage.page). */
  newPage: boolean;
  /** An instruction was sent: the latest page is shown. */
  onSent: () => void;
}

/** Esc this soon after it moved to the latest page stops nothing: the person pressed it to move. */
const MOVED_MS = 500;
/** How far a finger goes sideways to flip a page on a phone. */
const SWIPE_PX = 60;

/**
 * How far the pages' box goes on under the top of the chat box: its corners' radius (rounded-[24px]), so that outside
 * their curve the page shows, not the screen's ground (4rtofl/Gasho.Web#363). Only while the chat box is at the top of
 * the footer: what comes above it there (a notice with no ground of its own) is not put over the page.
 */
const UNDER_CHAT_BOX = 24;

const editable = (t: EventTarget | null): t is HTMLElement =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select") !== null);

/**
 * A key pressed in a dialog or menu opened over the screen (the ⌘K palette, a session's menu) is that one's: Esc closes
 * it, and the page shown stays.
 */
const overScreen = (t: EventTarget | null, screen: HTMLElement | null): boolean => {
  const layer = t instanceof Element ? t.closest('[role="dialog"], [role="alertdialog"], [role="menu"]') : null;
  return layer !== null && !(screen?.contains(layer) ?? false);
};

/**
 * A key the part with the focus says it takes (aria-keyshortcuts: the image's preview of the file panel, its ← → to the
 * images before and after it; the edge of a pane, its ← → to its width) is that part's: the page shown stays
 * (4rtofl/Gasho.Epic#758, #1003).
 */
const takenBy = (t: EventTarget | null, key: string): boolean => t instanceof Element && t.closest(`[aria-keyshortcuts~="${key}"]`) !== null;

/**
 * A finger that starts at `t` can flip the page in `box`: not over the screen (an image opened large is drawn outside
 * the box, and React tells the box its touches all the same), nor on what scrolls sideways itself, such as long code.
 */
const flipsFrom = (t: EventTarget, box: HTMLElement): boolean => {
  if (!(t instanceof Element) || !box.contains(t)) return false;
  for (let el: Element | null = t; el && el !== box; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return false;
  }
  return true;
};

/** The list of the chat box's skills or emoji is open: Esc closes it first. */
const suggestionsOpen = (): boolean => document.querySelector('[role="listbox"][aria-label="スキル"], [role="listbox"][aria-label="絵文字"]') !== null;

export function SessionPages({
  machine,
  session: s,
  state,
  source,
  composer,
  fallback,
  end,
  selection: shownBySelection,
  cards,
  cardEnd,
  posts = NO_POSTS,
  focusPost,
  empty,
  firstPlaceholder,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  state: TranscriptState | undefined;
  source: MediaSource;
  /**
   * How the page is shown in a card of the agent's reply (4rtofl/Gasho.Epic#361): its heading, what the agent does
   * while it works (AI Agent Activity), and its answer.
   */
  cards: ReplyCards;
  /** At the bottom of the latest page's card (the plugins' parts there, P24); below the page without one. */
  cardEnd?: ReactNode;
  /** The chat box, with what it shows for the pages. */
  composer: (paging: Paging) => ReactNode;
  /**
   * The conversation as a whole, without the pages, for a gasho-daemon or Gasho server that gives no turns: one of
   * before the pages, and for a session of Codex or Antigravity, a gasho-daemon of before 4rtofl/Gasho.Daemon#264.
   */
  fallback: ReactNode;
  /** What comes at the end of the latest page (the plugins' parts at the end of the conversation). */
  end?: ReactNode;
  selection?: (selection: TrackedSelection, close: () => void) => ReactNode;
  /** Pages of their own among the turns, by time (a Reaction's runs, 4rtofl/Gasho.Epic#823). */
  posts?: readonly PagePost[];
  /** The post whose page shows, when it changes (one opened from the records). */
  focusPost?: string;
  /** What shows while there is no page, in place of 「まだ会話がありません」. */
  empty?: ReactNode;
  /** The chat box's placeholder while there is no page. */
  firstPlaceholder?: string;
}) {
  const key = transcriptKey(machine.id, s.sessionId);
  const operations = useAppSelector((st) => st.operations);
  const desktop = useMediaQuery(DESKTOP);
  const reduce = useReducedMotion();
  const [textSize] = useChatTextSize();
  const listedTurns = state?.turns;
  const sent = usePending(key);
  const page = listedTurns ? sentPage(sent, listedTurns) : undefined;
  const turns = useMemo(() => (listedTurns && page ? [...listedTurns, sentTurn(page)] : listedTurns), [listedTurns, page]);
  const lastTurn = (turns?.length ?? 0) - 1;
  // The pages: the turns, and the posts among them by time. `pageTurns`: each as a turn, for the ticks and the list.
  const order = useMemo(() => (turns ? interleave(turns.map((t) => timeOf(t.ts)), posts.map((p) => p.at)) : undefined), [turns, posts]);
  const pageTurns = useMemo(() => order?.map((o) => (o.kind === "turn" ? turns![o.i]! : postTurn(posts[o.i]!))), [order, turns, posts]);
  const last = (order?.length ?? 0) - 1;
  // The page of the turn `i`.
  const pageOfTurn = (i: number): number => order?.findIndex((o) => o.kind === "turn" && o.i === i) ?? -1;
  // The page shown: undefined follows the latest turn.
  const [at, setAt] = useState<number>();
  const [dir, setDir] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const moved = useRef(0);
  // An instruction just sent as a page of its own: that page is shown, as the next page is, from its top.
  const [shownSent, setShownSent] = useState<string>();
  if (page && page.id !== shownSent) {
    setShownSent(page.id);
    setAt(undefined);
    setDir(1);
    setListOpen(false);
  }
  // A post asked for shows once its page is known, and again whenever another is asked for.
  const [focused, setFocused] = useState<string>();
  if (focusPost && focusPost !== focused && order) {
    const j = order.findIndex((o) => o.kind === "post" && posts[o.i]!.id === focusPost);
    if (j >= 0) {
      setFocused(focusPost);
      setAt(j === last ? undefined : j);
      setDir(0);
      setListOpen(false);
    }
  }
  const cur = at === undefined || at > last ? last : Math.max(0, at);
  const latest = cur === last;
  const shownPage = order?.[cur];
  // The turn of the page shown (none for a post), and whether it is the latest turn.
  const curTurn = shownPage?.kind === "turn" ? shownPage.i : undefined;
  const latestTurn = curTurn !== undefined && curTurn === lastTurn;
  const post = shownPage?.kind === "post" ? posts[shownPage.i] : undefined;
  // The latest turn and what it was when the person left it: the pill says when it has ended since.
  const [away, setAway] = useState<{ uuid: string; state: TurnState }>();
  const article = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [selection, closeSelection] = useAnswerSelection(article, shownBySelection !== undefined);
  // Asked for with its turns, the conversation came without: an older gasho-daemon or Gasho server, which lists none.
  const asWhole = state !== undefined && !state.loading && state.askedTurns === true && !state.turns;
  // How far the pages' box goes on under the chat box (--under-chat-box, UNDER_CHAT_BOX): the footer is pulled up over
  // it, and the page's column has as much more padding at its bottom, so that its end stays 32px above the chat box.
  // How tall the pages' box is above the chat box, as Transcript says of its own: the steps beside a reply's card that
  // stick at its top end over the chat box (components/waiting-steps.tsx). And how wide the room is that the box
  // keeps for its scrollbar at its left and at its right (--gutter-left, --gutter-right): the page's column takes it out
  // of its padding, to have the edges of the chat box under the box, which has no scrollbar (4rtofl/Gasho.Epic#1055).
  // Measured on each side, from where the box's content starts and ends: a browser without scrollbar-gutter (WebKit)
  // keeps no room at the left, and its scrollbar takes room at the right only.
  useLayoutEffect(() => {
    const el = article.current;
    const foot = footer.current;
    if (!el || !foot) return;
    const measure = () => {
      const box = foot.querySelector("[data-chat-box]");
      const atTop = box !== null && Math.abs(box.getBoundingClientRect().top - foot.getBoundingClientRect().top) < 1;
      const under = atTop ? UNDER_CHAT_BOX : 0;
      root.current?.style.setProperty("--under-chat-box", `${under}px`);
      el.style.setProperty("--transcript-height", `${el.clientHeight - under}px`);
      const inner = el.firstElementChild;
      if (!inner) return;
      const [room, content] = [el.getBoundingClientRect(), inner.getBoundingClientRect()];
      el.style.setProperty("--gutter-left", `${Math.max(0, content.left - room.left)}px`);
      el.style.setProperty("--gutter-right", `${Math.max(0, room.right - content.right)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(foot);
    return () => observer.disconnect();
  }, [asWhole]);

  // The page of an instruction just sent is at work from the start.
  const paged = page !== undefined;
  const turnStates = useMemo(
    () => (turns ?? []).map((t, i): TurnState => (paged && i === lastTurn ? "work" : turnState(t, i === lastTurn, s.status))),
    [turns, lastTurn, s.status, paged],
  );
  const states = useMemo(
    () => (order ?? []).map((o): TurnState => (o.kind === "turn" ? turnStates[o.i]! : posts[o.i]!.working ? "work" : "post")),
    [order, turnStates, posts],
  );
  useLayoutEffect(() => {
    if (!shownSent) return;
    moved.current = Date.now();
    article.current?.scrollTo({ top: 0 });
  }, [shownSent]);
  // On the pages, a reply is regenerated from the latest page once its turn is over: the message begins a turn.
  const pageCards = useMemo<ReplyCards>(() => {
    const regenerate = cards.onRegenerate;
    return regenerate ? { ...cards, onRegenerate: (text) => regenerate(text, true) } : cards;
  }, [cards]);
  // The skills' tags: the skills are read as the pages open and as a turn begins.
  const listsSkills = canDo(machine, s, "skills") && machine.canListSkills === true;
  useEffect(() => {
    if (listsSkills && machine.connected) loadSkills(machine.id, s.sessionId);
  }, [listsSkills, machine.connected, machine.id, s.sessionId, lastTurn]);
  const skillList = useSkills(machine.id, s.sessionId).list;
  const skills = useMemo(() => (listsSkills && skillList ? skillIndex(skillList) : undefined), [listsSkills, skillList]);
  const go = (i: number) => {
    if (!pageTurns || pageTurns.length === 0) return;
    const j = Math.max(0, Math.min(last, i));
    if (j === cur) return;
    setDir(j < cur ? -1 : 1);
    if (latest && j !== last) setAway({ uuid: pageTurns[last]!.uuid, state: states[last]! });
    setAt(j === last ? undefined : j);
    setListOpen(false);
    if (j === last) moved.current = Date.now();
    article.current?.scrollTo({ top: 0 });
  };
  const goRef = useRef(go);
  goRef.current = go;
  const now = useRef({ cur, latest, listOpen });
  now.current = { cur, latest, listOpen };

  // A conversation read without its turns has none: read again with them.
  useEffect(() => {
    if (state && !state.loading && !state.askedTurns && machine.connected) loadTranscript(machine.id, s.sessionId);
  }, [state, machine.connected, machine.id, s.sessionId]);
  const entries = turns && curTurn !== undefined ? turnEntries(turns, curTurn, state?.entries ?? [], state?.start ?? 0) : [];
  // The latest page goes on with the steps of the pages before (4rtofl/Gasho.Epic#702): their entries, as far as they
  // are loaded.
  const loadedEntries = state?.entries;
  const loadedStart = state?.start ?? 0;
  const earlier = useMemo(
    () => (latestTurn && turns && curTurn !== undefined ? pagesBefore(turns, curTurn, loadedEntries ?? [], loadedStart) : undefined),
    [latestTurn, turns, curTurn, loadedEntries, loadedStart],
  );
  // The page's entries are older than what is loaded: the pages before are read, back to them.
  const from = entries === undefined && curTurn !== undefined ? turns?.[curTurn]?.index : undefined;
  useEffect(() => {
    if (from !== undefined && state && !state.loading && !state.error) loadTranscript(machine.id, s.sessionId, true, from);
  }, [from, state, machine.id, s.sessionId]);

  // ←→ flip the pages (in the chat box while it is empty); Esc closes the list, then goes to the latest page, and
  // only then stops the agent or refuses what it asks (the chat box's and the cards' own Esc).
  useEffect(() => {
    const stop = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (overScreen(e.target, root.current)) return;
      const { cur, latest, listOpen } = now.current;
      if (e.key === "Escape") {
        if (suggestionsOpen()) return;
        if (listOpen) {
          setListOpen(false);
          stop(e);
        } else if (!latest) {
          goRef.current(Number.MAX_SAFE_INTEGER);
          stop(e);
        } else if (Date.now() - moved.current < MOVED_MS) {
          stop(e);
        }
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (takenBy(e.target, e.key)) return;
      if (editable(e.target)) {
        const box = footer.current?.contains(e.target) && e.target.closest(".cm-editor");
        const draft = promptDraft(key).get();
        if (!box || draft.text || draft.attachments.length > 0) return;
      }
      goRef.current(cur + (e.key === "ArrowLeft" ? -1 : 1));
      stop(e);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [key]);

  const keys = useMemo<CardKeys>(() => ({ escape: () => now.current.latest && Date.now() - moved.current >= MOVED_MS }), []);
  // Where the one finger on the page started, to flip it as it goes sideways: none once there are two, or where it
  // flips nothing (flipsFrom).
  const touch = useRef<{ x: number; y: number }>(undefined);

  if (asWhole) return <>{fallback}</>;

  const total = order?.length ?? 0;
  const turn = curTurn !== undefined ? turns?.[curTurn] : undefined;
  // The latest turn's state is the session's; the latest page may be a post after it.
  const liveState = turnStates[lastTurn];
  const liveTurnPage = pageOfTurn(lastTurn) + 1;
  const queuedNext = (s.queuedInputs ?? []).filter((w) => w.next).length;
  const working = liveState === "work" || liveState === "wait";
  // Claude Code and Antigravity take what is sent while they work into that work; Codex keeps it until the work is
  // done, and sends it then as the next turn (SessionInfo.queuedInputs, next).
  const afterWork = sessionAgent(s) === "codex";
  const placeholder = working
    ? afterWork
      ? latest
        ? "作業のあとに送る指示"
        : `送ると作業のあとに ${total + queuedNext + 1} 件目になります`
      : latest
        ? "割り込んで指示する"
        : `送ると ${liveTurnPage} 件目の作業に届きます`
    : total === 0 && firstPlaceholder
      ? firstPlaceholder
      : latest || total === 0
        ? "続けて指示する"
        : `送ると ${total + 1} 件目になり、最新へ移ります`;
  const top =
    pageTurns && pageTurns.length > 0 ? (
      <PageControls
        turns={pageTurns}
        states={states}
        cur={cur}
        queuedNext={queuedNext}
        desktop={desktop}
        listOpen={listOpen}
        onList={(open) => setListOpen(open)}
        onGo={go}
      />
    ) : null;
  const paging: Paging = {
    top,
    placeholder,
    prefix: latestTurn || !turns ? "" : `${liveTurnPage} 件目 · `,
    keys,
    nextNumber: total + 1,
    newPage: turns !== undefined && !working,
    onSent: () => go(Number.MAX_SAFE_INTEGER),
  };
  const pill = !latest && pageTurns ? pillLabel(pageTurns, last, states[last], away) : undefined;

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      <div
        ref={article}
        // relative: an absolutely placed element with no placed parent of its own (a figure's sr-only table, a plugin's
        // sr-only status line) is placed in here. Otherwise it is placed in the screen's main box, where the page would
        // be unscrolled, and makes that box scroll below the conversation.
        // @container/chat: the steps beside the reply's card take the room at the right of the column when there is
        // enough (components/waiting-steps.tsx).
        // The room of the scrollbar on both sides, whether the page scrolls or not: the column stays in the middle, over
        // the chat box, and does not move as the pages are turned.
        // scroll-pb: what is scrolled into view comes above the chat box, which is over the bottom of the box.
        className="@container/chat relative min-h-0 flex-1 scroll-pb-(--under-chat-box) overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable_both-edges]"
        onTouchStart={(e) => {
          const t = e.touches.length === 1 && flipsFrom(e.target, e.currentTarget) ? e.touches[0] : undefined;
          touch.current = t ? { x: t.clientX, y: t.clientY } : undefined;
        }}
        // A second finger outside the page (on the chat box) starts no touch here: the first one's moves tell of it.
        onTouchMove={(e) => {
          if (e.touches.length > 1) touch.current = undefined;
        }}
        onTouchCancel={() => {
          touch.current = undefined;
        }}
        onTouchEnd={(e) => {
          const from = touch.current;
          const t = e.changedTouches[0];
          touch.current = undefined;
          if (!from || !t) return;
          const dx = t.clientX - from.x;
          if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 2 * Math.abs(t.clientY - from.y)) go(cur + (dx > 0 ? -1 : 1));
        }}
      >
        {/* The shape of the chat box's below: the padding outside the column of 768px, less the scrollbar's room on
            each side. */}
        <div className="pr-[max(0px,calc(1rem_-_var(--gutter-right,0px)))] pl-[max(0px,calc(1rem_-_var(--gutter-left,0px)))] md:pr-[max(0px,calc(1.5rem_-_var(--gutter-right,0px)))] md:pl-[max(0px,calc(1.5rem_-_var(--gutter-left,0px)))]">
          <div className="chat-text mx-auto w-full max-w-3xl pt-6 pb-[calc(2rem_+_var(--under-chat-box,0px))]" style={chatTextStyle(textSize)}>
            {!state || (!turns && (state.loading || !state.error)) ? (
              <p className="text-center text-sm text-muted-foreground">
                {!state && source.online === false ? "working server がオフラインなので、会話を読めません。つながったら読み込みます。" : "読み込み中…"}
              </p>
            ) : state.error && !turns ? (
              <p className="text-center text-sm break-words text-red-400">会話を読み込めませんでした：{state.error}</p>
            ) : !turn && !post ? (
              (empty ?? <p className="text-center text-sm text-muted-foreground">まだ会話がありません</p>)
            ) : (
              // By its place, not its turn: the page of an instruction just sent turns into its turn's without moving.
              <motion.article
                key={cur}
                initial={reduce || dir === 0 ? false : { opacity: 0, x: dir * 24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                {/* The figures of its replies (reply-visuals): those of a turn seen at its work come in with motion. */}
                <VisualTurnOf generating={states[cur] === "work" || states[cur] === "wait"}>
                  {post ? (
                    post.render(cur + 1)
                  ) : page && latestTurn ? (
                    <SentPage n={cur + 1} turn={turn!} message={page} />
                  ) : (
                    <PageView
                      machine={machine}
                      session={s}
                      turns={turns!}
                      i={curTurn!}
                      n={cur + 1}
                      numberOf={(i) => pageOfTurn(i) + 1}
                      state={states[cur]!}
                      entries={entries}
                      start={turn!.index}
                      source={source}
                      operations={operations}
                      onGo={(i) => go(pageOfTurn(i))}
                      skills={skills}
                      cards={pageCards}
                      latest={latestTurn}
                      earlier={earlier}
                      cardEnd={latestTurn ? cardEnd : undefined}
                      error={state.error}
                      onRetry={() => from !== undefined && loadTranscript(machine.id, s.sessionId, true, from)}
                    />
                  )}
                </VisualTurnOf>
                {latest && end}
              </motion.article>
            )}
            {selection && shownBySelection?.(selection, closeSelection)}
          </div>
        </div>
      </div>
      {/* Over the bottom of the pages' box (--under-chat-box): around the chat box, the pointer goes to the page under it
          (pass-to-page, index.css). */}
      <div ref={footer} className="pass-to-page relative -mt-(--under-chat-box) shrink-0 px-4 pb-2 md:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          {pill && (
            <button
              type="button"
              onClick={() => go(Number.MAX_SAFE_INTEGER)}
              className="absolute bottom-full left-1/2 z-10 mb-2 inline-flex min-h-9 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface-raised px-3.5 text-[13px] text-foreground/85 shadow-lg hover:text-foreground"
            >
              {pill}
              <ChevronRight className="size-3.5" />
            </button>
          )}
          {composer(paging)}
        </div>
      </div>
    </div>
  );
}

/** An instruction just sent, as the turn it begins: the ticks and the list show it with the turns. */
function sentTurn(p: PendingMessage): TranscriptTurn {
  return { index: p.after, uuid: p.id, ts: new Date(p.at).toISOString(), prompt: p.text || p.files.join("、") };
}

/** The page of an instruction just sent, until its turn comes and takes its place. */
function SentPage({ n, turn, message: p }: { n: number; turn: TranscriptTurn; message: PendingMessage }) {
  return (
    <div className="text-[length:calc(16px*var(--chat-scale,1))] leading-[1.8] text-foreground/90">
      <div className="mb-1 flex flex-wrap items-center gap-2.5">
        <span className="text-[13px] text-muted-foreground">
          {n} 件目 · あなた · {clockTime(turn.ts)}
        </span>
      </div>
      <div className="mb-6 text-[15px] text-foreground/70">
        {p.text && <p className="whitespace-pre-wrap">{p.text}</p>}
        {p.files.length > 0 && <p className="text-[13px] text-muted-foreground">{p.files.join("、")}</p>}
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
        {p.state === "sending" ? "送っています…" : isShellInput(p.text) ? "実行中…" : "作業を始めています…"}
      </p>
    </div>
  );
}

/** What the pill above the chat box says while an earlier page is shown. */
function pillLabel(turns: readonly TranscriptTurn[], last: number, state: TurnState | undefined, away: { uuid: string; state: TurnState } | undefined): string {
  const n = last + 1;
  if (state === "work") return `${n} 件目を作業中 · 見る`;
  if (state === "wait") return `${n} 件目で確認を待っています · 見る`;
  // It ended since the person left it.
  const ended = away && (away.uuid !== turns[last]?.uuid || away.state === "work" || away.state === "wait");
  if (ended) return state === "ask" ? `${n} 件目で確認 · 見る` : `${n} 件目が完了 · 見る`;
  return `最新（${n} 件目）に戻る`;
}

/** How many pages before the latest one its steps are carried from, at most (a chain of waits). */
const CARRIED_PAGES = 8;

/** The entries of the pages before the page `i`, oldest first: those loaded, back to the first that is not. */
function pagesBefore(turns: readonly TranscriptTurn[], i: number, entries: readonly LoadedEntry[], start: number): LoadedEntry[][] {
  const out: LoadedEntry[][] = [];
  for (let k = i - 1; k >= 0 && k >= i - CARRIED_PAGES; k--) {
    const page = turnEntries(turns, k, entries, start);
    if (!page) break;
    out.unshift(page);
  }
  return out;
}

/** One turn's page. */
function PageView({
  machine,
  session: s,
  turns,
  i,
  n,
  numberOf,
  state,
  entries,
  start,
  source,
  operations,
  onGo,
  skills,
  cards,
  latest,
  earlier,
  cardEnd,
  error,
  onRetry,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  turns: readonly TranscriptTurn[];
  /** The turn's index among the turns; `n`: its page's number, and `numberOf` another turn's (posts are among them). */
  i: number;
  n: number;
  numberOf: (i: number) => number;
  state: TurnState;
  entries: ReturnType<typeof turnEntries>;
  start: number;
  source: MediaSource;
  operations: readonly MachineHookEvent[];
  onGo: (i: number) => void;
  /** The session's skills, read: the skills used show as tags. */
  skills?: SkillIndex;
  /** The answer is in a card of the agent's reply, which also says the page's state. */
  cards: ReplyCards;
  /** The page is the latest turn's: its card offers to regenerate. */
  latest: boolean;
  /** The entries of the pages before, oldest first, whose steps the latest page goes on with (PageReplyCard). */
  earlier?: readonly (readonly LoadedEntry[])[];
  /** At the bottom of the page's card; at the bottom of the page when it has none. */
  cardEnd?: ReactNode;
  /** Why the conversation could not be read: while the page's entries are not loaded, said in place of 「読み込み中…」. */
  error?: string;
  /** Reads the page's entries again. */
  onRetry: () => void;
}) {
  const turn = turns[i]!;
  const next = turns[i + 1];
  const before = turns[i - 1];
  // A skill typed after "/" is the page's instruction; a command not listed as a skill ("/model") shows as it is.
  const typed = useMemo(() => {
    const first = skills && entries?.find((e) => e.uuid === turn.uuid);
    return first ? typedSkill(first, skills) : undefined;
  }, [skills, entries, turn.uuid]);
  const parts = useMemo(() => (entries ? pageParts(entries, turn.uuid, typed !== undefined) : undefined), [entries, turn.uuid, typed]);
  const stopAnswers = useMemo(() => parts?.stops.flatMap((stop) => (stop.answer ? [stop.answer] : [])), [parts]);
  const uses = useMemo(() => (skills && entries ? skillUses(entries, skills) : []), [skills, entries]);
  const answered = useMemo(
    () => answeredLines(operations, machine.id, s.sessionId, timeOf(turn.ts), timeOf(next?.ts)),
    [operations, machine.id, s.sessionId, turn.ts, next?.ts],
  );
  const live = state === "work" || state === "wait";
  // What the agent waits for to go on (4rtofl/Gasho.Epic#548): the page shows its activity, not its answer.
  const awaiting = useAwaiting(latest);
  // A slash or shell command shows its entries as they are.
  const asIs = parts && !parts.prompt;

  return (
    <div className="text-[length:calc(16px*var(--chat-scale,1))] leading-[1.8] text-foreground/90">
      <div className="mb-1 flex flex-wrap items-center gap-2.5">
        <span className="text-[13px] text-muted-foreground">
          {n} 件目 · あなた{turn.ts ? ` · ${clockTime(turn.ts)}` : ""}
        </span>
        {before && turnState(before, false, undefined) === "ask" && (
          <button type="button" onClick={() => onGo(i - 1)} className="min-h-7 text-[13px] text-sky-300 hover:underline">
            {numberOf(i - 1)} 件目の確認への答え
          </button>
        )}
      </div>
      {!asIs && (
        <div className="mb-6 text-[15px] text-foreground/70">
          {typed ? (
            <TypedSkill use={typed} />
          ) : parts?.prompt ? (
            <SentText entry={parts.prompt} source={source} />
          ) : (
            <p className="whitespace-pre-wrap">{turn.prompt}</p>
          )}
        </div>
      )}
      {parts?.added.map((e) => (
        <div key={e.uuid} className="-mt-3 mb-6 text-[15px] text-foreground/70">
          <p className="text-xs text-muted-foreground">追加{e.ts ? ` · ${clockTime(e.ts)} に届きました` : ""}</p>
          <SentText entry={e} source={source} />
        </div>
      ))}
      {answered.length > 0 && (
        <ul className="-mt-3 mb-6 space-y-0.5 text-xs text-muted-foreground">
          {answered.map((a, k) => (
            <li key={k}>
              {clockTime(new Date(a.at).toISOString())} {a.text}
            </li>
          ))}
        </ul>
      )}
      {parts && !asIs ? (
        <>
          <PageReplyCard
            cards={cards}
            entries={entries!}
            // Shown whole in the body once the turn is done; while the agent works, they are steps.
            answers={live ? undefined : stopAnswers}
            status={live ? "generating" : replyStatus(entries!, false)}
            statusLabel={TURN_LABELS[state] || undefined}
            timestamp={turn.endTs ? `${clockTime(turn.endTs)}${minutesOf(turn) !== undefined ? ` · ${minutesOf(turn)} 分` : ""}` : undefined}
            heading={turn.title && <CardHeading turn={turn} />}
            // A message the person wrote (not a skill or a command typed), sent again from the latest page.
            prompt={latest && !live && parts.prompt?.role === "user" ? promptText(parts.prompt) : undefined}
            end={cardEnd}
            latest={latest}
            before={earlier}
          >
            {state === "wait" ? (
              <WaitingView session={s} />
            ) : (
              !live && <PageAnswers parts={parts} first={turn.title?.by === "mark" ? withoutMarkLine : undefined} source={source} />
            )}
          </PageReplyCard>
          {uses.length > 0 && !live && !awaiting && <UsedSkills uses={uses} />}
          {state === "ask" && next && <AnswerLink next={next} i={i} n={numberOf(i + 1)} onGo={onGo} />}
        </>
      ) : (
        <>
          {!parts && error ? (
            <p className="flex flex-wrap items-center gap-3 text-[13px]">
              <span className="min-w-0 break-words text-red-400">会話を読み込めませんでした：{error}</span>
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
              >
                もう一度
              </button>
            </p>
          ) : !parts ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              読み込み中…
            </p>
          ) : (
            <div className="flex flex-col gap-4 text-sm">
              <TranscriptEntries entries={entries!} start={start} working={live} source={source} skills />
            </div>
          )}
          {cardEnd}
        </>
      )}
    </div>
  );
}

/**
 * A page's answers, whole: the agent's answer before each place a Stop hook kept it going, then its last, with the files
 * the agent sent in the turn before it and after it (as the conversation shows them, read from `source`'s session).
 * `first`: what the last answer's first text shows in place of itself (the title was taken from that answer).
 */
function PageAnswers({ parts, first, source }: { parts: PageParts; first?: (text: string) => string; source: MediaSource }) {
  return (
    <SentFilesSource.Provider value={source}>
      {parts.stops.map((stop, k) => (
        <Fragment key={k}>
          {stop.answer && (
            <div className="space-y-2 text-sm">
              <AnswerText entry={stop.answer} />
            </div>
          )}
          <p className="my-4 text-xs text-muted-foreground">Stop の hook で続けました</p>
        </Fragment>
      ))}
      {parts.sent.map((call, k) => (
        <div key={`sent${k}`} className="my-3">
          <SentFilesView block={call} />
        </div>
      ))}
      {parts.answer && (
        // Another answer that takes its place is drawn anew, so that the pictures it shows are read again (ReplyImage).
        <div key={parts.answer.uuid} className="space-y-2 text-sm">
          <AnswerText entry={parts.answer} first={first} />
        </div>
      )}
      {parts.sentAfter.map((call, k) => (
        <div key={`after${k}`} className="my-3">
          <SentFilesView block={call} />
        </div>
      ))}
    </SentFilesSource.Provider>
  );
}

/** A page's heading in its card: bold, under the header. */
function CardHeading({ turn }: { turn: TranscriptTurn }) {
  return (
    <h1 className="mt-2.5 text-[length:calc(18px*var(--chat-scale,1))] leading-snug font-semibold text-foreground">
      {turn.title?.by === "haiku" && (
        <span aria-label="Haiku が付けた見出し" title="Haiku が付けた見出し" className="mr-1.5 text-[0.7em] text-muted-foreground">
          ✦
        </span>
      )}
      {turn.title?.text}
    </h1>
  );
}

/** The button to the page that answers what this one asks. */
function AnswerLink({ next, i, n, onGo }: { next: TranscriptTurn; i: number; n: number; onGo: (i: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onGo(i + 1)}
      className="mt-4 inline-flex min-h-11 max-w-full items-center gap-2 rounded-[10px] border border-sky-900 bg-sky-950/60 px-3.5 text-sm text-sky-200 hover:bg-sky-950"
    >
      <span className="truncate">
        この確認への答え: 「{next.prompt}」（{n} 件目）
      </span>
      <ChevronRight className="size-3.5 shrink-0" />
    </button>
  );
}

const timeOf = (ts: string | undefined): number | undefined => {
  const t = ts ? Date.parse(ts) : Number.NaN;
  return Number.isFinite(t) ? t : undefined;
};

/** The latest page while the agent waits for the person's answer, which the chat box takes. */
function WaitingView({ session: s }: { session: SessionInfo }) {
  const now = useNow(1_000);
  const since = s.permissionRequests?.[0]?.at;
  const waited = since === undefined ? undefined : Math.max(0, Math.floor((now - since) / 1000));
  return (
    <div className="rounded-xl border border-sky-900/60 bg-surface px-4 py-3.5">
      <p className="text-[13px] font-medium text-sky-300">
        確認を待っています{waited !== undefined ? ` · ${Math.floor(waited / 60)}:${String(waited % 60).padStart(2, "0")}` : ""}
      </p>
      <p className="mt-0.5 text-sm text-foreground/80">入力欄で答えてください</p>
    </div>
  );
}

/** The ticks, the page's number, ‹ › and the list, at the top of the chat box. */
function PageControls({
  turns,
  states,
  cur,
  queuedNext,
  desktop,
  listOpen,
  onList,
  onGo,
}: {
  turns: readonly TranscriptTurn[];
  states: readonly TurnState[];
  cur: number;
  queuedNext: number;
  desktop: boolean;
  listOpen: boolean;
  onList: (open: boolean) => void;
  onGo: (i: number) => void;
}) {
  const last = turns.length - 1;
  const arrow = "grid h-11 w-9 shrink-0 place-items-center text-foreground/75 hover:text-foreground disabled:opacity-30";
  return (
    <>
      {listOpen && desktop && <TurnList turns={turns} states={states} cur={cur} onPick={onGo} onClose={() => onList(false)} />}
      <AnimatePresence>
        {listOpen && !desktop && (
          <PhoneSheet onClose={() => onList(false)}>
            <TurnList turns={turns} states={states} cur={cur} onPick={onGo} onClose={() => onList(false)} />
          </PhoneSheet>
        )}
      </AnimatePresence>
      <div className="flex items-center gap-0.5 border-b border-white/[0.06] px-1.5">
        <button type="button" aria-label="前のやりとり" disabled={cur === 0} onClick={() => onGo(cur - 1)} className={arrow}>
          <ChevronLeft className="size-[18px]" />
        </button>
        {desktop ? (
          <Ticks turns={turns} states={states} cur={cur} queuedNext={queuedNext} onGo={onGo} onMore={() => onList(true)} />
        ) : (
          <PhoneBar states={states} cur={cur} />
        )}
        <span className="min-w-14 shrink-0 text-center text-[13px] text-foreground/80 tabular-nums">
          {cur + 1} / {turns.length}
        </span>
        <button type="button" aria-label="次のやりとり" disabled={cur === last} onClick={() => onGo(cur + 1)} className={arrow}>
          <ChevronRight className="size-[18px]" />
        </button>
        <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />
        <button
          type="button"
          aria-expanded={listOpen}
          onClick={() => onList(!listOpen)}
          className={cn("inline-flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-[13px]", listOpen ? "text-foreground" : "text-foreground/75 hover:text-foreground")}
        >
          <List className="size-4" />
          一覧
        </button>
      </div>
    </>
  );
}

/** The turns' ticks, the newest on the right; the turn's number, state and instruction show on hover. */
function Ticks({
  turns,
  states,
  cur,
  queuedNext,
  onGo,
  onMore,
}: {
  turns: readonly TranscriptTurn[];
  states: readonly TurnState[];
  cur: number;
  queuedNext: number;
  onGo: (i: number) => void;
  onMore: () => void;
}) {
  const [hover, setHover] = useState<{ i: number; at: DOMRect }>();
  const from = Math.max(0, turns.length - MAX_TICKS);
  const w = tickWidth(turns.length - from + queuedNext);
  const shown = turns.slice(from);
  // The turn under the pointer can go away: that of an instruction that was not sent, or waits. Its place is forgotten,
  // or the next turn there would show its own: the browser may not tell that the pointer left a tick already gone.
  const hovered = hover && turns[hover.i];
  if (hover && !hovered) setHover(undefined);
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end overflow-hidden" onMouseLeave={() => setHover(undefined)}>
      {from > 0 && (
        <button type="button" onClick={onMore} className="mr-auto shrink-0 px-1.5 text-xs text-muted-foreground hover:text-foreground">
          前の {from} 件
        </button>
      )}
      {shown.map((t, k) => {
        const i = from + k;
        const st = states[i]!;
        const gap = k > 0 && gapBefore(turns, i);
        return (
          <span key={t.uuid} className="flex shrink-0 items-center">
            {gap && <span aria-hidden className={w >= 8 ? "w-3" : "w-2"} />}
            <button
              type="button"
              aria-label={`${i + 1} 件目: ${headingOf(t)}`}
              aria-current={i === cur ? "true" : undefined}
              onClick={() => onGo(i)}
              onMouseEnter={(e) => setHover({ i, at: e.currentTarget.getBoundingClientRect() })}
              className="inline-flex h-11 items-center justify-center p-0"
              style={{ width: w }}
            >
              <TickMark state={st} current={i === cur} width={w} />
            </button>
          </span>
        );
      })}
      {Array.from({ length: queuedNext }, (_, k) => (
        <span key={`q${k}`} aria-hidden className="inline-flex h-11 shrink-0 items-center justify-center" style={{ width: w }}>
          <span className="block h-[13px] rounded-[2px] border-[1.5px] border-dashed border-neutral-400" style={{ width: Math.min(7, Math.max(3, w - 4)) }} />
        </span>
      ))}
      {hovered && <TickPreview turn={hovered} n={hover.i + 1} state={states[hover.i]!} at={hover.at} />}
    </div>
  );
}

/**
 * A turn's tick: a bar of its state's color, for a turn that asks too (a dot is wider than a tick's place among many
 * turns, 4rtofl/Gasho.Epic#883); the page shown is taller, ringed.
 */
function TickMark({ state, current, width }: { state: TurnState; current: boolean; width: number }) {
  return (
    <span
      className={cn("block", (state === "work" || state === "wait") && !current && "animate-pulse")}
      style={{
        width: Math.max(2, Math.min(6, width - 4)),
        height: current ? 24 : 14,
        borderRadius: 2,
        background: TURN_COLORS[state],
        opacity: current ? 1 : 0.7,
        boxShadow: current ? "0 0 0 2px var(--color-surface, #121214), 0 0 0 3px #ededed" : undefined,
      }}
    />
  );
}

/**
 * What a tick's turn is, above it while the pointer is on it; on the page's body, as the chat box cuts off what goes
 * out of it.
 */
function TickPreview({ turn, n, state, at }: { turn: TranscriptTurn; n: number; state: TurnState; at: DOMRect }) {
  const left = Math.max(8, Math.min(at.left + at.width / 2 - 140, window.innerWidth - 288));
  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 520, damping: 36 }}
      className="pointer-events-none fixed z-50 w-[280px] rounded-xl border border-white/10 bg-neutral-900 px-3.5 py-3 shadow-xl"
      style={{ left, bottom: window.innerHeight - at.top + 8 }}
    >
      <p className="mb-1 text-xs" style={{ color: TURN_COLORS[state] }}>
        {n} 件目{TURN_LABELS[state] ? ` · ${TURN_LABELS[state]}` : ""} · {clockTime(turn.ts)} → {turn.endTs ? clockTime(turn.endTs) : "…"}
      </p>
      <p className="mb-1 text-sm leading-normal font-medium text-foreground">{headingOf(turn)}</p>
      <p className="line-clamp-2 text-xs leading-normal text-muted-foreground">{turn.uuid.startsWith(POST_UUID) ? turn.prompt : `あなた: ${turn.prompt}`}</p>
    </motion.div>,
    document.body,
  );
}

/** A phone's row: a thin bar of the turns' states, the page shown brighter. */
function PhoneBar({ states, cur }: { states: readonly TurnState[]; cur: number }) {
  const from = Math.max(0, states.length - MAX_TICKS);
  return (
    <div aria-hidden className="flex h-1 min-w-0 flex-1 gap-px overflow-hidden rounded-full">
      {states.slice(from).map((st, k) => (
        <span key={k} className="h-full min-w-px flex-1" style={{ background: TURN_COLORS[st], opacity: from + k === cur ? 1 : 0.35 }} />
      ))}
    </div>
  );
}

/** A phone's list of the turns, from the bottom of the screen; dragged down, it closes. */
function PhoneSheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <>
      <motion.div
        aria-hidden
        className="fixed inset-0 z-40 bg-black/50"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-label="やりとりの一覧"
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[75vh] flex-col rounded-t-2xl border-t border-white/10 bg-surface pb-[env(safe-area-inset-bottom)]"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 420, damping: 40 }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 80) onClose();
        }}
      >
        <span aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-white/20" />
        {children}
      </motion.div>
    </>
  );
}

/** The list of the turns, newest first, narrowed by what is typed in its box. */
function TurnList({
  turns,
  states,
  cur,
  onPick,
  onClose,
}: {
  turns: readonly TranscriptTurn[];
  states: readonly TurnState[];
  cur: number;
  onPick: (i: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => listed(turns, query), [turns, query]);
  const input = useRef<HTMLInputElement>(null);
  useFocusOnOpen(input);
  return (
    <div className="flex max-h-[360px] min-h-0 flex-col border-b border-white/[0.06]">
      <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-2">
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && rows[0] !== undefined) onPick(rows[0]);
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          aria-label="指示と 1 行目から絞り込む"
          placeholder="指示と 1 行目から絞り込む"
          className="h-10 min-w-0 flex-1 rounded-[10px] border border-white/10 bg-background px-3 text-sm outline-none focus:border-white/25"
        />
        <span className="shrink-0 text-xs text-muted-foreground">{query.trim() ? `${rows.length} 件` : `全 ${turns.length} 件・新しい順`}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {rows.map((i) => {
          const t = turns[i]!;
          const st = states[i]!;
          const gap = !query.trim() && i < turns.length - 1 && gapBefore(turns, i + 1);
          return (
            <div key={t.uuid}>
              {gap && (
                <p className="mx-3 mt-2 mb-1 text-xs text-muted-foreground">
                  — {clockTime(t.endTs ?? t.ts)} から {clockTime(turns[i + 1]!.ts)} まで空いています
                </p>
              )}
              <button
                type="button"
                onClick={() => onPick(i)}
                aria-current={i === cur ? "true" : undefined}
                className={cn("flex min-h-12 w-full items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left", i === cur ? "bg-white/[0.06]" : "hover:bg-white/[0.04]")}
              >
                <span className="w-6 shrink-0 text-right font-mono text-xs text-muted-foreground">{i + 1}</span>
                <span className="flex w-3 shrink-0 justify-center">
                  <TickMark state={st} current={false} width={8} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn("truncate text-sm", t.title ? "text-foreground" : "text-foreground/60")}>{headingOf(t)}</span>
                  <span className="truncate text-xs text-muted-foreground">{t.prompt}</span>
                </span>
                {st !== "done" && TURN_LABELS[st] && (
                  <span className="shrink-0 rounded-full px-2 py-px text-xs" style={{ color: TURN_COLORS[st], background: `${TURN_COLORS[st]}1f` }}>
                    {TURN_LABELS[st]}
                  </span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground">{clockTime(t.ts)}</span>
              </button>
            </div>
          );
        })}
        {rows.length === 0 && <p className="mx-3 my-4 text-[13px] text-muted-foreground">当てはまるやりとりはありません</p>}
      </div>
    </div>
  );
}

/** The list's box has the focus as the list opens, on a computer (a phone's keyboard would cover the list). */
function useFocusOnOpen(input: RefObject<HTMLInputElement | null>) {
  const desktop = useMediaQuery(DESKTOP);
  useEffect(() => {
    if (desktop) input.current?.focus({ preventScroll: true });
  }, [desktop, input]);
}
