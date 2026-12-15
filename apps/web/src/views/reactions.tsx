// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Reactions screen (#/automations, 4rtofl/Gasho.Epic#823, Beta feature reactions): the automations of the working
// servers whose gasho-daemon keeps them as Reactions, in two columns as Just Chat's chat screen. On the left,
// 「新しい Reaction」, 「記録」 and the Reactions under 作りかけ, 有効 and 停止中; on the right, the conversation of the one
// open (its heading with its switch, ▷, ✎ and 🗑, a band of what was decided, and the conversation as a session's screen
// shows it, with its runs posted among the turns), or the records of the runs. The conversation is a Claude Code session
// gasho-daemon keeps for the Reaction (Automation.chatSessionId): one not there yet is asked for (automation.chat).
import { AlertTriangle, ArrowLeft, ArrowUpRight, History, LoaderCircle, Play, Plus, Pencil, SquarePen, Trash2, Zap } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Automation, AutomationRun, MachineInfo } from "@gasho/protocol";
import { AgentMark } from "@/components/agent-mark";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { ReactionGlyph } from "@/components/reactions-sidebar";
import type { PagePost } from "@/components/session-pages";
import { LiveTurn, PageReplyCard, ReplyCard, type LiveTurnInfo, type ReplyCards } from "@/components/transcript";
import { MarkdownBlocks } from "@/components/ui/ai-response";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { AGENT_SPEAKER } from "@/lib/agents";
import { eventText, skipText } from "@/lib/automations";
import { useFocusBack } from "@/lib/focus-back";
import { relativeTime } from "@/lib/format";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { loadRuns, openedNow, seeReactions, useLastOpened, useOpened, useRuns } from "@/lib/reaction-store";
import {
  cannotRunText,
  decidedTexts,
  glyphOf,
  groupReactions,
  isUnread,
  listReactions,
  MAX_REACTION_NAME,
  monthDayTime,
  nameProblem,
  olderMachines,
  postsOf,
  REACTION_EMOJIS,
  reactionKey,
  reactionMachines,
  runWorking,
  type ListedReaction,
} from "@/lib/reactions";
import { modelLabel } from "@/lib/reply-turns";
import { go, type Route } from "@/lib/route";
import { loadTranscript, sendCommand, showTranscript, transcriptKey, useAppSelector } from "@/lib/store";
import { keepOpenWhileComposing } from "@/lib/text-input";
import { turnEntries } from "@/lib/turns";
import { cn } from "@/lib/utils";
import { SessionView } from "@/views/session";

type ReactionsRoute = Extract<Route, { name: "automations" }>;

const ROW = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
const ICON_BUTTON =
  "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4";
const SMALL = "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";
const SMALL_DANGER = "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-red-500/40 px-2 text-xs text-red-400 outline-none hover:bg-red-500/10 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";
const LINK = "underline underline-offset-2 hover:text-foreground";

/** The records of the runs of every working server that keeps Reactions, read once each connects. */
function useAllRuns(machines: readonly MachineInfo[]): ReturnType<typeof useRuns> {
  const runs = useRuns();
  const connected = machines.map((m) => `${m.id}:${m.connected ? 1 : 0}`).join("|");
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const m of machines) {
      if (!m.connected) {
        seen.current.delete(m.id);
        continue;
      }
      // Connected again: what was told while it was not is read again.
      void loadRuns(m.id, seen.current.has(m.id) ? false : runs[m.id]?.read === true);
      seen.current.add(m.id);
    }
    // `connected` stands for the machines' connections.
  }, [connected]);
  return runs;
}

export function ReactionsView({ route }: { route: ReactionsRoute }) {
  const { synced, all } = useAppSelector((s) => ({ synced: s.synced, all: s.machines }));
  const machines = useMemo(() => reactionMachines(all), [all]);
  const list = useMemo(() => listReactions(all), [all]);
  const groups = useMemo(() => groupReactions(list), [list]);
  const older = useMemo(() => olderMachines(all), [all]);
  const runs = useAllRuns(machines);
  const opened = useOpened();
  const last = useLastOpened();
  const desktop = useMediaQuery(DESKTOP);
  const [dialog, setDialog] = useState<{ mode: "new" } | { mode: "edit"; reaction: ListedReaction }>();
  const keys = list.map((r) => r.key).join("\n");
  useEffect(() => {
    if (keys) seeReactions(keys.split("\n"));
  }, [keys]);

  // The conversation asked for; without one, the one opened last (on a computer: a phone shows the list).
  const asked = route.machine && route.id ? list.find((r) => r.machine.id === route.machine && r.automation.id === route.id) : undefined;
  const fallback = desktop && !route.runs && !route.id ? (list.find((r) => r.key === last) ?? groups[0]?.items[0]) : undefined;
  const open = asked ?? fallback;
  const paneShown = route.runs === true || route.id !== undefined;
  const working = (r: ListedReaction) => (runs[r.machine.id]?.runs ?? []).some((x) => x.automationId === r.automation.id && runWorking(x));

  return (
    <div className="flex h-full min-h-0">
      <aside aria-label="Reactions の一覧" className={cn("w-full shrink-0 flex-col border-r border-border bg-surface md:flex md:w-72", paneShown ? "hidden" : "flex")}>
        <div className="p-2">
          <button
            type="button"
            onClick={() => setDialog({ mode: "new" })}
            disabled={machines.every((m) => !m.connected)}
            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-background text-sm text-foreground hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default disabled:opacity-50"
          >
            <SquarePen className="size-4" aria-hidden />
            新しい Reaction
          </button>
        </div>
        <nav aria-label="Reaction" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          <button
            type="button"
            onClick={() => go({ name: "automations", runs: true })}
            aria-current={route.runs ? "page" : undefined}
            className={cn(ROW, route.runs ? "bg-surface-hover font-medium text-foreground" : "text-muted-foreground hover:bg-surface-hover hover:text-foreground")}
          >
            <History className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">記録</span>
          </button>
          {!synced && <p className="px-2 py-3 text-xs text-muted-foreground">読み込み中…</p>}
          {/* On a phone, which has no column on the right to say so (a computer says it there, with its button). */}
          {synced && list.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground md:hidden">Reaction はまだありません</p>}
          {groups.map((g) => (
            <section key={g.group} aria-labelledby={`reactions-${g.group}`} className="mt-2">
              <h3 id={`reactions-${g.group}`} className="px-2 py-1 text-xs font-medium text-muted-foreground">
                {g.title}
              </h3>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((r) => {
                  const current = !route.runs && open?.key === r.key;
                  return (
                    <li key={r.key}>
                      <button
                        type="button"
                        onClick={() => go({ name: "automations", machine: r.machine.id, id: r.automation.id })}
                        aria-current={current ? "page" : undefined}
                        className={cn(ROW, current ? "bg-surface-hover font-medium text-foreground" : "text-muted-foreground hover:bg-surface-hover hover:text-foreground")}
                      >
                        <ReactionGlyph automation={r.automation} />
                        <span className="min-w-0 flex-1 truncate">{r.automation.name}</span>
                        {isUnread(opened[r.key], r.automation) && <span role="img" aria-label="新しい投稿" className="size-1.5 shrink-0 rounded-full bg-sky-400" />}
                        {working(r) && <span role="img" aria-label="作業中" className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {older.length > 0 && (
            <p className="mt-3 flex items-start gap-1.5 px-2 text-xs leading-relaxed text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-hidden />
              <span>
                {older.map((m) => m.name).join("・")} の gasho-daemon は古いので、その自動処理はここに出ません。gasho-daemon を更新すると、Reaction として出ます。
              </span>
            </p>
          )}
        </nav>
      </aside>
      <main className={cn("min-h-0 min-w-0 flex-1 flex-col", paneShown ? "flex" : "hidden md:flex")}>
        {route.runs ? (
          <RunsPane machines={machines} runs={runs} />
        ) : open ? (
          <ReactionChat key={open.key} reaction={open} runs={runs[open.machine.id]?.runs} focusRun={asked ? route.run : undefined} onEdit={() => setDialog({ mode: "edit", reaction: open })} />
        ) : route.id && synced ? (
          <p className="p-6 text-sm text-muted-foreground">この Reaction は見つかりません。削除されたか、その working server がオフラインです。</p>
        ) : !synced ? (
          <p className="p-6 text-sm text-muted-foreground">読み込み中…</p>
        ) : list.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-lg font-semibold">Reaction はまだありません</p>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">絵文字と名前を決めて作り、そのあとの会話で、いつ何をするかを決めます。</p>
            <button
              type="button"
              onClick={() => setDialog({ mode: "new" })}
              disabled={machines.every((m) => !m.connected)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm text-foreground hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
            >
              <Plus className="size-4" aria-hidden />
              新しい Reaction
            </button>
          </div>
        ) : null}
      </main>
      {dialog && (
        <ReactionDialog
          machines={machines.filter((m) => m.connected)}
          editing={dialog.mode === "edit" ? dialog.reaction : undefined}
          onClose={() => setDialog(undefined)}
          onCreated={(machine, id) => {
            setDialog(undefined);
            go({ name: "automations", machine, id });
          }}
        />
      )}
    </div>
  );
}

/** The conversation of a Reaction, with its heading and the band of what was decided. */
function ReactionChat({ reaction: r, runs, focusRun, onEdit }: { reaction: ListedReaction; runs?: AutomationRun[]; focusRun?: string; onEdit: () => void }) {
  const { machine: m, automation: a } = r;
  const [busy, setBusy] = useState<"set" | "run" | "remove">();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  // Opened: what it posted up to now is read, and what it posts while it is open is read as it comes.
  // By the working server's clock too, which may be ahead of this browser's.
  useEffect(() => {
    const read = () => openedNow(r.key, Math.max(Date.now(), a.lastRunAt ?? 0));
    read();
    return read;
  }, [r.key, a.lastRunAt]);

  const posts = useMemo(() => postsOf(runs ?? [], a.id), [runs, a.id]);
  const runningNow = posts.some(runWorking);
  const cannotRun = cannotRunText(a);
  const offline = !m.connected;

  const set = async (enabled: boolean) => {
    setBusy("set");
    setError(undefined);
    const res = await sendCommand(m.id, { type: "automation.set", id: a.id, enabled });
    setBusy(undefined);
    if (!res.ok) setError(res.error ?? "変えられませんでした。");
  };
  const run = async () => {
    setBusy("run");
    setError(undefined);
    const res = await sendCommand(m.id, { type: "automation.run", id: a.id });
    setBusy(undefined);
    if (!res.ok) setError(res.error ?? "動かせませんでした。");
  };
  const remove = async () => {
    setBusy("remove");
    setError(undefined);
    const res = await sendCommand(m.id, { type: "automation.remove", id: a.id });
    setBusy(undefined);
    setConfirming(false);
    if (!res.ok) return setError(res.error ?? "削除できませんでした。");
    go({ name: "automations" });
  };
  const decided = decidedTexts(a);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <button type="button" onClick={() => go({ name: "automations" })} className="text-muted-foreground hover:text-foreground md:hidden" aria-label="Reactions の一覧">
          <ArrowLeft className="size-4" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
            <ReactionGlyph automation={{ ...a, enabled: true }} className="bg-transparent" />
            <span className="truncate">{a.name}</span>
          </h2>
          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
            <AgentMark agent="claude" className="size-3.5" />
            {m.name} · {AGENT_SPEAKER.claude}
          </p>
        </div>
        {confirming ? (
          <div role="group" aria-label="Reaction の削除" className="flex shrink-0 items-center gap-1.5">
            <span className="text-xs text-muted-foreground">会話も消えます。</span>
            <button type="button" className={SMALL_DANGER} onClick={() => void remove()} disabled={busy !== undefined}>
              {busy === "remove" ? "削除しています…" : "削除する"}
            </button>
            <button type="button" className={SMALL} onClick={() => setConfirming(false)} disabled={busy !== undefined}>
              やめる
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">
            <Switch
              checked={a.enabled}
              disabled={a.draft === true || offline || busy !== undefined}
              onCheckedChange={(on) => void set(on)}
              aria-label={`${a.name} を有効にする`}
              title={a.draft ? "いつ何をするかが決まると入れられます" : a.enabled ? "止める" : "動かす"}
              className="mr-1.5"
            />
            {!a.draft && (
              <button
                type="button"
                className={ICON_BUTTON}
                aria-label="今すぐ動かす"
                title={cannotRun ?? (runningNow ? "動いています" : "今すぐ動かす")}
                onClick={() => void run()}
                disabled={cannotRun !== undefined || offline || busy !== undefined || runningNow}
              >
                {busy === "run" ? <LoaderCircle className="animate-spin" /> : <Play />}
              </button>
            )}
            <button type="button" className={ICON_BUTTON} aria-label="名前と絵文字を変える" title="名前と絵文字を変える" onClick={onEdit} disabled={offline || busy !== undefined}>
              <Pencil />
            </button>
            <button type="button" className={ICON_BUTTON} aria-label="削除" title="削除" onClick={() => setConfirming(true)} disabled={offline || busy !== undefined}>
              <Trash2 />
            </button>
          </div>
        )}
      </header>
      <p aria-label="決めたこと" className="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        {decided.map((d, i) => (
          <span key={i} className="min-w-0 break-words">
            {d.label && `${d.label}：`}
            <span className={d.mono ? "font-mono" : undefined}>{d.text}</span>
          </span>
        ))}
      </p>
      {(error || a.error) && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-xs break-words text-red-400">
          {error ?? a.error}
        </p>
      )}
      <div className="min-h-0 flex-1">
        <Conversation reaction={r} posts={posts} focusRun={focusRun} />
      </div>
    </div>
  );
}

/**
 * The conversation's session, as a session's screen shows it, with the runs posted among its pages. One the working
 * server does not list (none yet, or gone as gasho-daemon started again) is asked for once (automation.chat).
 */
function Conversation({ reaction: r, posts, focusRun }: { reaction: ListedReaction; posts: AutomationRun[]; focusRun?: string }) {
  const { machine: m, automation: a } = r;
  const session = a.chatSessionId ? m.sessions.find((s) => s.sessionId === a.chatSessionId && s.managed) : undefined;
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const tried = useRef<string>(undefined);
  const missing = m.connected && !session;
  const ask = async () => {
    tried.current = a.chatSessionId ?? "";
    setAsking(true);
    setError(undefined);
    const res = await sendCommand(m.id, { type: "automation.chat", id: a.id }, 120_000);
    setAsking(false);
    if (!res.ok) setError(res.error ?? "会話を用意できませんでした。");
  };
  useEffect(() => {
    if (!missing || asking || tried.current === (a.chatSessionId ?? "")) return;
    void ask();
  }, [missing, asking, a.chatSessionId]);

  const pagePosts = useMemo(
    (): PagePost[] =>
      posts.map((run) => ({
        id: run.id,
        at: run.at,
        endAt: run.finishedAt,
        working: runWorking(run),
        heading: `${a.name} が動いた`,
        note: `出来事：${eventText(run.event)}`,
        render: (n) => <RunPost n={n} machine={m} name={a.name} run={run} />,
      })),
    [posts, a.name, m],
  );
  const empty = (
    <div className="flex flex-col items-center gap-3 pt-16 pb-6 text-center">
      <span aria-hidden className={cn("grid size-16 place-items-center rounded-full bg-muted text-muted-foreground", glyphOf(a).emoji ? "font-emoji text-3xl" : "text-xl font-medium")}>
        {glyphOf(a).text}
      </span>
      <p className="text-lg font-semibold">{a.name}</p>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        {a.draft
          ? "この会話で、いつ何をするかを決めます。たとえば「4rtofl/Gasho.Epic の PR に変更の要求のレビューが付いたら、その worktree で /auto-review-triage を流して」と書いてください。"
          : "この会話で、出来事・条件・送る文を変えたり、止めたりできます。動いた結果は、ここに投稿されます。"}
      </p>
    </div>
  );

  if (!m.connected) return <Notice>{m.name} はオフラインです。つながると、続きから会話できます。</Notice>;
  if (!session)
    return (
      <Notice>
        {error && !asking ? (
          <>
            <p>会話を用意できませんでした。</p>
            <p role="alert" className="mt-1 break-words text-red-400">
              {error}
            </p>
            <button type="button" className={cn(BUTTON_PRIMARY, "mt-3")} onClick={() => void ask()}>
              もう一度
            </button>
          </>
        ) : (
          <p role="status" className="flex items-center gap-2">
            <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
            会話を用意しています…
          </p>
        )}
      </Notice>
    );
  return (
    <SessionView
      key={session.sessionId}
      machine={m.id}
      sessionId={session.sessionId}
      embed={{ posts: pagePosts, focusPost: focusRun, empty, firstPlaceholder: a.draft ? "いつ何をするかを書く" : undefined }}
    />
  );
}

/** A run posted in the conversation: its heading, its event, and its session's reply (or its work while it works). */
function RunPost({ n, machine: m, name, run }: { n: number; machine: MachineInfo; name: string; run: AutomationRun }) {
  const skipped = skipText(run);
  const session = run.sessionId ? m.sessions.find((s) => s.sessionId === run.sessionId && s.managed) : undefined;
  const cards = useMemo<ReplyCards>(() => ({ model: modelLabel(session?.model), speaker: AGENT_SPEAKER.claude, agent: "claude" }), [session?.model]);
  const minutes = run.finishedAt ? Math.max(1, Math.round((run.finishedAt - run.at) / 60_000)) : undefined;
  return (
    <div className="text-[length:calc(16px*var(--chat-scale,1))] leading-[1.8] text-foreground/90">
      <div className="mb-1 flex flex-wrap items-center gap-2.5">
        <span className="text-[13px] text-muted-foreground">
          {n} 件目 · {name} が動いた · {monthDayTime(run.at)}
        </span>
        {skipped && (
          <Badge tone="warning" dot>
            見送り
          </Badge>
        )}
      </div>
      <p className="mb-6 flex items-start gap-2 text-[15px] text-foreground/70">
        <Zap className="mt-1.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 break-words">
          <span className="text-muted-foreground">出来事：</span>
          {run.event.url ? (
            <a href={run.event.url} target="_blank" rel="noreferrer" className={LINK}>
              {eventText(run.event)}
            </a>
          ) : (
            eventText(run.event)
          )}
        </span>
      </p>
      {runWorking(run) && run.sessionId ? (
        <RunWorking machine={m} sessionId={run.sessionId} cards={cards} />
      ) : (
        <ReplyCard
          cards={cards}
          status="complete"
          statusLabel={skipped ? "見送り" : "完了"}
          timestamp={run.finishedAt ? `${monthDayTime(run.finishedAt).slice(-5)}${minutes !== undefined ? ` · ${minutes} 分` : ""}` : undefined}
          steps={[]}
          copyText={() => run.summary ?? skipped ?? ""}
          actions={
            session ? (
              <button
                type="button"
                onClick={() => go({ name: "session", machine: m.id, sessionId: session.sessionId })}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted-foreground outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                セッションを開く
                <ArrowUpRight className="size-3.5" aria-hidden />
              </button>
            ) : run.sessionId ? (
              <span className="px-2 text-[13px] text-muted-foreground">終了したセッション</span>
            ) : undefined
          }
        >
          {skipped ? (
            <div className="space-y-1 text-sm">
              <p className="flex items-start gap-2 text-amber-400">
                <AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />
                {skipped}
              </p>
              {run.error && <p className="break-words text-muted-foreground">{run.error}</p>}
            </div>
          ) : run.summary ? (
            <MarkdownBlocks text={run.summary} className="text-sm" />
          ) : (
            <p className="text-sm text-muted-foreground">{run.error ?? "返答の文はありません。"}</p>
          )}
        </ReplyCard>
      )}
    </div>
  );
}

/** A run's session at its work: what it does now and its activity, as the latest page of a session shows them. */
function RunWorking({ machine: m, sessionId, cards }: { machine: MachineInfo; sessionId: string; cards: ReplyCards }) {
  const s = m.sessions.find((x) => x.sessionId === sessionId && x.managed);
  const t = useAppSelector((st) => st.transcripts[transcriptKey(m.id, sessionId)]);
  const listed = s !== undefined;
  useEffect(() => (listed ? showTranscript(m.id, sessionId) : undefined), [m.id, sessionId, listed]);
  useEffect(() => {
    if (m.connected && listed) loadTranscript(m.id, sessionId);
  }, [m.id, sessionId, m.connected, listed]);
  const turns = t?.turns;
  const last = turns ? turns.length - 1 : -1;
  const entries = turns && last >= 0 ? turnEntries(turns, last, t.entries, t.start) : undefined;
  const from = turns && last >= 0 && !entries ? turns[last]!.index : undefined;
  useEffect(() => {
    if (from !== undefined && t && !t.loading && !t.error) loadTranscript(m.id, sessionId, true, from);
  }, [from, t, m.id, sessionId]);
  const awaiting = s?.awaiting;
  const background = s?.background;
  const liveKey = JSON.stringify([awaiting, background]);
  const live = useMemo<LiveTurnInfo>(
    () => ({ machineId: m.id, connected: m.connected, sessionId, awaiting, background: background ?? [] }),
    // awaiting and background by their contents (liveKey).
    [liveKey, m.id, m.connected, sessionId],
  );
  if (!entries)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
        {listed ? "読み込み中…" : "作業しています…"}
      </p>
    );
  return (
    <LiveTurn.Provider value={live}>
      <PageReplyCard cards={cards} entries={entries} status="generating" latest />
    </LiveTurn.Provider>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-lg p-6 text-sm text-muted-foreground">{children}</div>;
}

/** A run in the records, its id made one of a kind among the working servers'. */
type RunRow = AutomationRun & { machine: MachineInfo; automation?: Automation; runId: string };

/** What the records say a run came to: why it let the event pass, that it works, or the start of its reply. */
function resultText(r: AutomationRun): string {
  const skipped = skipText(r);
  if (skipped) return skipped;
  if (runWorking(r)) return "動いています";
  const first = r.summary?.trim().split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "");
  return first ?? (r.finishedAt ? "返答の文はありません" : "-");
}

/** The records of the runs of every Reaction, the latest first: a run's event opens its post in the conversation. */
function RunsPane({ machines, runs }: { machines: MachineInfo[]; runs: ReturnType<typeof useRuns> }) {
  const rows = useMemo(
    () =>
      machines.flatMap((m) =>
        (runs[m.id]?.runs ?? []).map((run): RunRow => ({ ...run, id: `${m.id}/${run.id}`, runId: run.id, machine: m, automation: m.automations?.find((a) => a.id === run.automationId) })),
      ),
    [machines, runs],
  );
  const errors = machines.flatMap((m) => (runs[m.id]?.error ? [`${m.name}：${runs[m.id]!.error}`] : []));
  const loading = machines.some((m) => m.connected && !runs[m.id]?.read && !runs[m.id]?.error);
  const openPost = (r: RunRow) =>
    r.automation ? go({ name: "automations", machine: r.machine.id, id: r.automation.id, run: r.runId }) : undefined;
  const columns = useMemo<DataTableColumn<RunRow>[]>(
    () => [
      { key: "at", header: "時刻", width: "110px", accessor: (r) => r.at, cell: (r) => <span title={new Date(r.at).toLocaleString()}>{relativeTime(r.at)}</span> },
      {
        key: "name",
        header: "Reaction",
        primary: true,
        width: "minmax(0, 1.2fr)",
        accessor: (r) => r.automation?.name ?? r.name,
        cell: (r) =>
          r.automation ? (
            <button
              type="button"
              onClick={() => go({ name: "automations", machine: r.machine.id, id: r.automation!.id })}
              className="flex max-w-full items-center gap-1.5 font-medium text-foreground hover:underline hover:underline-offset-2"
            >
              <ReactionGlyph automation={r.automation} />
              <span className="truncate">{r.automation.name}</span>
            </button>
          ) : (
            <span className="text-muted-foreground">{r.name}（削除済み）</span>
          ),
      },
      {
        key: "event",
        header: "出来事",
        width: "minmax(0, 2fr)",
        sortable: false,
        cell: (r) =>
          r.automation ? (
            <button type="button" onClick={() => openPost(r)} className={cn(LINK, "text-left")}>
              {eventText(r.event)}
            </button>
          ) : (
            eventText(r.event)
          ),
      },
      {
        key: "result",
        header: "結果",
        width: "minmax(0, 1.6fr)",
        sortable: false,
        cell: (r) => <span className={cn("text-xs break-words", r.skipped ? "text-amber-400" : "text-foreground/80")}>{resultText(r)}</span>,
      },
    ],
    [],
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <button type="button" onClick={() => go({ name: "automations" })} className="text-muted-foreground hover:text-foreground md:hidden" aria-label="Reactions の一覧">
          <ArrowLeft className="size-4" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">記録</h2>
          <p className="text-xs text-muted-foreground">Reaction が動いたときの記録</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-3 p-4 md:p-6">
          {errors.map((e) => (
            <p key={e} className="text-xs text-red-400">
              {e}
            </p>
          ))}
          {loading && rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">読み込み中…</p>
          ) : (
            <DataTable
              rows={rows}
              columns={columns}
              defaultSort={{ key: "at", dir: "desc" }}
              selectable={false}
              searchPlaceholder="Reaction の名前や出来事で絞る"
              searchText={(r) => `${r.automation?.name ?? r.name} ${eventText(r.event)}`}
              cardBreakpoint={640}
              pageSize={20}
              ariaLabel="Reaction の記録"
              emptyState={<p className="text-sm text-muted-foreground">まだ記録はありません。</p>}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const CELL = "grid h-10 place-items-center rounded-lg outline-none transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring/50";
const COLUMNS = 8;

/**
 * The dialog that makes a Reaction (`editing` absent) or changes its name and emoji: its name (1 to 80 characters, one
 * of a kind on its working server), and one of 24 cells, the first 「絵文字なし（名前の頭文字）」, picked at first for a new
 * one. The circle at its top shows what the sidebar will. With two working servers or more, which one it is made on.
 */
function ReactionDialog({
  machines,
  editing,
  onClose,
  onCreated,
}: {
  machines: MachineInfo[];
  editing?: ListedReaction;
  onClose: () => void;
  onCreated: (machine: string, id: string) => void;
}) {
  const back = useFocusBack();
  const [machineId, setMachineId] = useState(editing?.machine.id ?? machines[0]?.id ?? "");
  const [name, setName] = useState(editing?.automation.name ?? "");
  const [emoji, setEmoji] = useState(editing?.automation.emoji ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const machine = editing?.machine ?? machines.find((x) => x.id === machineId);
  const problem = nameProblem(name, machine?.automations ?? [], editing?.automation.id);
  const changed = !editing || name.trim() !== editing.automation.name || emoji !== (editing.automation.emoji ?? "");
  // One chosen elsewhere (`gasho-daemon automation edit --emoji`) keeps a cell of its own at the end.
  const choices = editing?.automation.emoji && !REACTION_EMOJIS.includes(editing.automation.emoji) ? [...REACTION_EMOJIS, editing.automation.emoji] : REACTION_EMOJIS;
  const options = ["", ...choices];
  const glyph = glyphOf({ name: name || "?", emoji: emoji || undefined });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || problem || !changed || !machine) return;
    setBusy(true);
    setError(undefined);
    const n = name.trim();
    const res = editing
      ? await sendCommand(machine.id, {
          type: "automation.edit",
          id: editing.automation.id,
          ...(n !== editing.automation.name ? { name: n } : {}),
          ...(emoji !== (editing.automation.emoji ?? "") ? { emoji: emoji || null } : {}),
        })
      : await sendCommand(machine.id, { type: "automation.create", name: n, ...(emoji ? { emoji } : {}) }, 120_000);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? (editing ? "変えられませんでした。" : "作れませんでした。"));
    if (editing) return onClose();
    if (res.automationId) onCreated(machine.id, res.automationId);
    else onClose();
  };
  // ←→↑↓ move the choice among the cells, as a radio group's.
  const onCellKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const at = Math.max(0, options.indexOf(emoji));
    const next = Math.max(0, Math.min(options.length - 1, at + step));
    setEmoji(options[next]!);
    cells.current[next]?.focus();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content
          className={DIALOG_PANEL}
          onEscapeKeyDown={keepOpenWhileComposing}
          onOpenAutoFocus={(e) => {
            back.opened();
            e.preventDefault();
            input.current?.focus();
            input.current?.select();
          }}
          onCloseAutoFocus={back.closed}
        >
          <Dialog.Title className="text-base font-semibold tracking-tight">{editing ? "名前と絵文字を変える" : "新しい Reaction"}</Dialog.Title>
          <form onSubmit={(e) => void submit(e)}>
            <Dialog.Description className="mt-2 text-sm text-muted-foreground">
              {editing
                ? "サイドバーと一覧に出る絵文字と名前を変えます。"
                : "サイドバーと一覧に出る絵文字と名前を決めます。いつ何をするかは、作ったあとの会話で決めます。"}
            </Dialog.Description>
            {!editing && machines.length > 1 && (
              <label className="mt-4 block space-y-1.5">
                <span className="text-xs text-muted-foreground">working server</span>
                <select
                  value={machineId}
                  onChange={(e) => {
                    setMachineId(e.target.value);
                    setError(undefined);
                  }}
                  disabled={busy}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover"
                >
                  {machines.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="mt-4 flex items-center gap-3">
              <span
                aria-hidden
                data-reaction-preview=""
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-full border-2 border-background bg-muted font-medium text-muted-foreground",
                  glyph.emoji ? "font-emoji text-[22px] leading-none" : "text-[15px]",
                )}
              >
                {glyph.text}
              </span>
              <label className="block min-w-0 flex-1 space-y-1.5">
                <span className="text-xs text-muted-foreground">名前</span>
                <input
                  ref={input}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(undefined);
                  }}
                  placeholder="例：epic-review"
                  maxLength={MAX_REACTION_NAME}
                  disabled={busy}
                  spellCheck={false}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-border-hover disabled:opacity-60"
                />
              </label>
            </div>
            <div className="mt-4 space-y-1.5">
              <span id="reaction-emoji" className="text-xs text-muted-foreground">
                アイコンの絵文字
              </span>
              <div role="radiogroup" aria-labelledby="reaction-emoji" onKeyDown={onCellKey} className="grid grid-cols-8 gap-1">
                {options.map((e, i) => {
                  const on = emoji === e;
                  return (
                    <button
                      key={e || "none"}
                      ref={(el) => {
                        cells.current[i] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={e || "絵文字なし（名前の頭文字）"}
                      title={e ? undefined : "絵文字なし（名前の頭文字）"}
                      tabIndex={on ? 0 : -1}
                      disabled={busy}
                      onClick={() => setEmoji(e)}
                      className={cn(CELL, e ? "font-emoji text-xl" : "text-[13px] font-medium text-muted-foreground", on && "bg-surface-raised ring-1 ring-inset ring-white/25")}
                    >
                      {e || glyphOf({ name: name || "?" }).text}
                    </button>
                  );
                })}
              </div>
            </div>
            {name.trim() && problem && <p className="mt-2 text-sm text-amber-400">{problem}</p>}
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                  キャンセル
                </button>
              </Dialog.Close>
              <button type="submit" disabled={busy || problem !== undefined || !changed || !machine} className={BUTTON_PRIMARY}>
                {busy ? (editing ? "変更しています…" : "作成しています…") : editing ? "変更する" : "作成する"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
