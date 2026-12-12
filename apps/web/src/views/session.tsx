import { ArrowLeft, CircleUserRound, ExternalLink, FolderOpen, GitBranch, GitPullRequest, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentModel, EffortLevel, InputFeature, MachineInfo, SessionInfo, SessionModel } from "@gasho/protocol";
import { AgentMark } from "@/components/agent-mark";
import { BackgroundInConversation, BackgroundTasks, useBackgroundInConversation, useBackgroundListOpen } from "@/components/background-tasks";
import { HibernationNotice } from "@/components/hibernation-notice";
import { RepoPicker } from "@/components/repo-picker";
import { BackgroundToggle, EffortPicker, effortChoices, MODELS } from "@/components/session-controls";
import type { SessionActionRequest } from "@/components/session-menu";
import { SessionTabs } from "@/components/session-tabs";
import { StatusBadge } from "@/components/status-badge";
import { PermissionRequests } from "@/components/permission-card";
import { type Paging, SessionPages } from "@/components/session-pages";
import { Pondering } from "@/components/pondering";
import { LiveTurn, type LiveTurnInfo, type ReplyCards, Transcript } from "@/components/transcript";
import { PromptInput, type PromptInputHandle, type PromptModel } from "@/components/ui/prompt-input";
import { accountName, otherAccount } from "@/lib/accounts";
import { adjustsEffort, AGENT_SPEAKER, canDo, nextModel, ownModels, ownModelSwitch, sessionAgent, showsAgents } from "@/lib/agents";
import {
  branchLabel,
  formatCost,
  githubTreeUrl,
  relativeTime,
  repoLabel,
  sessionLabel,
  waitingLabel,
} from "@/lib/format";
import { promptDraft, useDraftBox, usePicks, useUnsent } from "@/lib/drafts";
import {
  addPending,
  noneWaiting,
  notRecordedYet,
  type PendingMessage,
  pendingShown,
  removePending,
  sessionWorking,
  settlePending,
  usePending,
} from "@/lib/pending";
import { go, type SessionPanel } from "@/lib/route";
import { closeSmallSessionHeader, useSessionHeaderShown } from "@/lib/session-header";
import { useAccountPicking } from "@/lib/session-launch";
import { daemonAtLeast, rememberOpened, shownStatus, startingSession, worktreeId, worktreesByLastUse } from "@/lib/sessions";
import { loadSkills, useSkills } from "@/lib/skills";
import { beginsTurn } from "@/lib/turns";
import { ACTIVITY_WHILE_WORKING, AI_RESPONSE_CARDS, SESSION_PAGING } from "@/lib/beta";
import { modelLabel } from "@/lib/reply-turns";
import {
  loadTranscript,
  sendCommand,
  type SentResult,
  showTranscript,
  transcriptKey,
  type TranscriptState,
  useAppSelector,
  useBetaFeature,
} from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { PluginAnswerSelection, PluginComposerFooter, PluginConversationEnd, PluginHeaderItems, PluginReplyCardEnd, useAnswerSelectionParts, useComposerFooterParts, useReplyCardEndParts } from "@/plugins/parts";
import { SessionFooter } from "@/components/session-footer";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import type { LaunchInitial } from "@/views/launch";

/**
 * `panel`: the panel open beside the session (a computer), if any; its link in the header shows as open.
 * `onSessionAction`: an item picked from a tab's menu (rename, fork, remove); the app opens its dialog.
 * `onAskTrust`: Claude Code asks whether to trust the worktree's folder; the app opens its dialog.
 */
export function SessionView({
  machine,
  sessionId,
  panel,
  onSessionAction,
  onAskTrust,
}: {
  machine: string;
  sessionId: string;
  panel?: SessionPanel;
  onSessionAction: (request: SessionActionRequest) => void;
  onAskTrust: (initial: LaunchInitial) => void;
}) {
  // Not drawn again for what this session does not show: the memory of the working servers, the hooks' events, other
  // conversations.
  const { m, t, agents } = useAppSelector((st) => ({
    m: st.machines.find((x) => x.id === machine),
    t: st.transcripts[transcriptKey(machine, sessionId)],
    agents: showsAgents(st.machines),
  }));
  const now = useNow();
  const headerShown = useSessionHeaderShown();
  const s = m?.sessions.find((x) => x.sessionId === sessionId);
  // Messages sent from here that the conversation does not show yet.
  const sent = usePending(transcriptKey(machine, sessionId));
  // Gasho shows only the sessions it started.
  const shown = s?.managed === true;

  // Before the conversation is loaded: what is added to it after the page was read is sent to this page.
  useEffect(() => (shown ? showTranscript(machine, sessionId) : undefined), [machine, sessionId, shown]);
  useEffect(() => {
    if (m?.connected && shown) loadTranscript(machine, sessionId);
  }, [machine, sessionId, m?.connected, shown]);
  useEffect(() => closeSmallSessionHeader(), [machine, sessionId]);
  const worktree = s && worktreeId(machine, s);
  useEffect(() => {
    if (worktree && shown) rememberOpened(worktree, sessionId);
  }, [worktree, shown, sessionId]);
  // Where the files Claude sent in the conversation are read from.
  const online = m?.connected === true;
  const source = useMemo(() => ({ machine, sessionId, online }), [machine, sessionId, online]);
  const selectable = useAnswerSelectionParts();
  const paging = useBetaFeature(SESSION_PAGING);
  const cardsOn = useBetaFeature(AI_RESPONSE_CARDS);
  const activityOn = useBetaFeature(ACTIVITY_WHILE_WORKING);
  const picking = useAccountPicking();
  const key = transcriptKey(machine, sessionId);
  const total = t?.total ?? 0;
  const totalNow = useRef(total);
  totalNow.current = total;
  const connected = m?.connected === true;
  const agent = s ? sessionAgent(s) : "claude";
  const model = modelLabel(s?.model);
  // Claude's replies in cards (the Beta feature ai-response-cards); one is regenerated by sending its message again.
  // The same object while nothing of it changes: the cards are drawn again when it does.
  const cards = useMemo<ReplyCards | undefined>(
    () =>
      cardsOn
        ? {
            model,
            speaker: AGENT_SPEAKER[agent],
            onRegenerate: connected ? (text, page) => resend(machine, sessionId, key, text, totalNow.current, page) : undefined,
            agent,
            activity: activityOn,
          }
        : undefined,
    [cardsOn, activityOn, model, agent, connected, machine, sessionId, key],
  );
  // What the latest turn shows of the session with the Beta feature activity-while-working: the same object while none
  // of it changes, so that the cards are not drawn again on every message from the Gasho server.
  const awaiting = s?.awaiting;
  const background = s?.background;
  const liveKey = cardsOn && activityOn ? JSON.stringify([awaiting, background]) : "";
  const live = useMemo<LiveTurnInfo | undefined>(
    () => (liveKey ? { machineId: machine, connected, sessionId, awaiting, background: background ?? [] } : undefined),
    // awaiting and background by their contents (liveKey).
    [liveKey, machine, connected, sessionId],
  );
  // The plugins' parts at the bottom of the latest card (P24), when a plugin has some: the same while the session does
  // not change, so that the latest card is not drawn again for it.
  const cardEndParts = useReplyCardEndParts();
  const cardEnd = useMemo(
    () => (cards && cardEndParts && m && s ? <PluginReplyCardEnd machine={m} session={s} /> : undefined),
    [cards, cardEndParts, m, s],
  );

  if (!m || !s || !shown) return <SessionNotShown machine={m} machineId={machine} sessionId={sessionId} listed={s !== undefined} />;

  // Opens a panel beside the session (in its place on a phone); one already open is swapped, not stacked in the history.
  const open = (p: SessionPanel) => go({ name: "session", machine, sessionId, panel: p }, { replace: panel !== undefined });

  const cost = formatCost(s.costUSD);
  const account = otherAccount(m, s, picking);
  // A folder that is not a repository but holds several shows "複数のリポジトリ…" and "ブランチ…"; one that holds
  // exactly one shows that repository as if the session worked in it.
  const several = s.repos && s.repos.length >= 2 ? s.repos : undefined;
  const only = s.repos?.length === 1 ? s.repos[0] : undefined;
  const github = only ? only.github : s.github;
  const branch = only ? only.branch : branchLabel(s);
  const repoText = github ? `${github.owner}/${github.name}` : only ? only.path : repoLabel(s);
  const pending = sent.filter((p) => pendingShown(p, t?.entries ?? [], t?.start ?? 0, s.pendingInputs ?? 0, now));
  const selection = selectable
    ? (sel: Parameters<typeof PluginAnswerSelection>[0]["selection"], close: () => void) => (
        <PluginAnswerSelection machine={m} session={s} selection={sel} onClose={close} />
      )
    : undefined;
  const transcript = (
    <Transcript
      key={`${machine}/${sessionId}`}
      state={t}
      working={m.connected && (s.status === "busy" || s.status === "waiting")}
      pending={pending}
      onLoadOlder={() => loadTranscript(machine, sessionId, true)}
      footer={<Composer machine={m} session={s} transcript={t} />}
      end={
        <>
          <Pondering machine={m} session={s} />
          <PluginConversationEnd machine={m} session={s} />
        </>
      }
      source={source}
      selection={selection}
      cards={cards}
      cardEnd={cardEnd}
    />
  );

  return (
    <LiveTurn.Provider value={live}>
    <BackgroundInConversation>
    <div className="flex h-full flex-col">
      <SessionTabs worktree={worktreesByLastUse([m]).find((w) => w.id === worktree)!} current={sessionId} onAction={onSessionAction} onAskTrust={onAskTrust} />
      {headerShown && (
        <header className="shrink-0 space-y-2 border-b border-border px-4 py-3 md:px-6">
          <BackLink />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              {/* A phone has the name and the state in its top bar (see App). */}
              <h1 className="hidden truncate text-lg font-semibold tracking-tight md:block">{sessionLabel(s)}</h1>
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                {agents && <AgentMark agent={sessionAgent(s)} />}
                <span className="truncate">
                  {m.name} · {s.cwd}
                </span>
                {account && (
                  <span className="flex min-w-0 shrink-0 items-center gap-1" title="このセッションのアカウント（既定でないもの）">
                    <CircleUserRound className="size-3 shrink-0" />
                    <span className="max-w-56 truncate">{accountName(account)}</span>
                  </span>
                )}
              </p>
            </div>
            <div className="hidden md:flex">
              <SessionState machine={m} session={s} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {/* The plugins' items go between Gasho's own by their order (docs/plugins.md): waiting 0, repository 100,
                branch 200, files 400, pull request links 800, last activity 900, cost 1000. */}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={-Infinity} to={0} />
            {s.status === "waiting" && <span className="text-amber-400">{waitingLabel(s.waitingFor) ?? "確認待ち"}</span>}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={0} to={100} />
            {several ? (
              <>
                <RepoPicker repos={several} />
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="size-3.5" />
                  <button
                    type="button"
                    onClick={() => open({ kind: "graph" })}
                    title="ブランチグラフを開き、リポジトリを切り替えて見る"
                    aria-pressed={panel?.kind === "graph"}
                    className={cn("underline-offset-2 hover:text-foreground hover:underline", panel?.kind === "graph" && "text-foreground")}
                  >
                    ブランチ…
                  </button>
                </span>
              </>
            ) : github ? (
              <a href={github.url} target="_blank" rel="noreferrer" className="hover:text-foreground">
                {repoText}
              </a>
            ) : (
              <span>{repoText}</span>
            )}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={100} to={200} />
            {!several && branch && (
              <span className="inline-flex items-center gap-1">
                <GitBranch className="size-3.5" />
                <button
                  type="button"
                  onClick={() => open({ kind: "graph", ...(only ? { repo: only.path } : {}) })}
                  title="ブランチグラフを開く"
                  aria-pressed={panel?.kind === "graph"}
                  className={cn("underline-offset-2 hover:text-foreground hover:underline", panel?.kind === "graph" && "text-foreground")}
                >
                  {branch}
                </button>
                {github && (
                  <a
                    href={githubTreeUrl(github, branch)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${branch} を GitHub で開く`}
                    title="GitHub で開く"
                    className="grid size-5 place-items-center rounded hover:bg-surface-raised hover:text-foreground"
                  >
                    <ExternalLink className="size-3" />
                  </a>
                )}
              </span>
            )}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={200} to={400} />
            {/* gasho-daemon 0.11 reads and writes the files of the session's folder. */}
            {daemonAtLeast(m, 0, 11) && (
              <PanelLink
                icon={<FolderOpen className="size-3.5" />}
                open={panel?.kind === "files" || panel?.kind === "file"}
                title="このセッションのフォルダーのファイルを開く"
                onClick={() => open({ kind: "files" })}
              >
                ファイル
              </PanelLink>
            )}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={400} to={800} />
            {s.prLinks.map((p) => (
              <a
                key={p.url}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-foreground"
                title={p.repository}
              >
                <GitPullRequest className="size-3.5" />#{p.number}
              </a>
            ))}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={800} to={900} />
            <span>最終更新 {relativeTime(s.lastActivityAt, now)}</span>
            <PluginHeaderItems machine={m} session={s} panel={panel} from={900} to={1000} />
            {cost && <span>費用 {cost}</span>}
            <PluginHeaderItems machine={m} session={s} panel={panel} from={1000} to={Infinity} />
          </div>
        </header>
      )}
      <div className="min-h-0 flex-1">
        {paging && sessionAgent(s) === "claude" ? (
          <SessionPages
            key={`${machine}/${sessionId}`}
            machine={m}
            session={s}
            state={t}
            source={source}
            composer={(p) => <Composer machine={m} session={s} transcript={t} paging={p} pending={pending} />}
            fallback={transcript}
            end={<PluginConversationEnd machine={m} session={s} />}
            selection={selection}
            cards={cards}
            cardEnd={cardEnd}
          />
        ) : (
          transcript
        )}
      </div>
      <SessionFooter machine={m} session={s} />
    </div>
    </BackgroundInConversation>
    </LiveTurn.Provider>
  );
}

/**
 * Sends `text` to the session again, as the chat box sends a message (it shows at the end of the conversation at once,
 * see lib/pending), with the model and the like as the session has them. Resolves to why it could not be sent.
 * `entries`: how many entries the conversation has. `page`: it begins a turn, shown at once as the newest page.
 */
async function resend(machine: string, sessionId: string, key: string, text: string, entries: number, page?: boolean): Promise<string | undefined> {
  const pending = addPending(key, { text, files: [], after: entries, page });
  let r: SentResult;
  try {
    r = await sendCommand(machine, { type: "session.input", sessionId, text }, 160_000);
  } catch (e) {
    removePending(key, pending);
    return e instanceof Error ? e.message : String(e);
  }
  if (r.unknown) {
    // It may have been typed into the session: the conversation shows it if it was.
    removePending(key, pending);
    return "送れたかどうか分かりません。会話に出ていなければ、もう一度押してください。";
  }
  if (!r.ok) {
    removePending(key, pending);
    return r.error ?? "送れませんでした。";
  }
  settlePending(key, pending, r.queued ? "queued" : "sent");
  return undefined;
}

/** The session's state, or "オフライン" while its working server is not connected. Also in a phone's top bar (see App). */
export function SessionState({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  return machine.connected ? (
    <StatusBadge status={shownStatus(session)} hibernation={session.hibernation} />
  ) : (
    <span className="shrink-0 text-xs text-muted-foreground">オフライン</span>
  );
}

/**
 * The first option when the session's model is not one of the picker's: a model the picker does not list by that
 * name (say "Opus 4.6"). Picking it switches nothing.
 */
const KEEP_MODEL = "keep";
/**
 * How long after the working server read the picker the name of the model that the default stands for is shown
 * ("既定（Sonnet 5.5）"): the default can move to another model, the other names hardly change. After an hour, the
 * option says when it was read.
 */
const DEFAULT_NAME_MAX_AGE_MS = 24 * 3600_000;
const DEFAULT_NAME_AGE_NOTE_MS = 3600_000;

/**
 * What a gasho-daemon that does not list its features (older than 0.6.0) can do with an input: 0.5 switches the model
 * and carries files; older ones only type the text.
 */
function legacyFeatures(daemonVersion: string | undefined): InputFeature[] {
  const [major = 0, minor = 0] = (daemonVersion ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  return major > 0 || minor >= 5 ? ["model", "files"] : [];
}

/**
 * The picker's options with the names the working server read ("既定（Sonnet 5.5）", "Opus 5.5"). The session's
 * model and the picked one are always among them; a model that is not one of the picker's comes first.
 */
function modelOptions(
  machine: MachineInfo,
  current: SessionModel | typeof KEEP_MODEL | undefined,
  label: string | undefined,
  canPickFable: boolean,
  picked?: SessionModel,
): PromptModel[] {
  const now = Date.now();
  const named = new Map(machine.models?.map((m) => [m.id, m.name]));
  // The session's own name for the default ("Sonnet 5.5 (default)") is the surest; the picker's is from when it was read.
  const ownDefault = current === "default" ? label?.replace(/\s*\(default\)\s*$/i, "").trim() : undefined;
  const readAt = machine.modelsAt;
  const fresh = readAt !== undefined && now - readAt < DEFAULT_NAME_MAX_AGE_MS;
  const options: PromptModel[] = MODELS.filter(
    (m) => (canPickFable || m.id !== "fable") && (!machine.models || named.has(m.id) || m.id === current || m.id === picked),
  ).map(
    (m) => {
      const name = named.get(m.id);
      let shown = name ?? m.name;
      let description = m.description;
      if (m.id === "default") {
        shown = ownDefault ? `既定（${ownDefault}）` : name && fresh ? `既定（${name}）` : m.name;
        if (!ownDefault && name && fresh && readAt !== undefined && now - readAt > DEFAULT_NAME_AGE_NOTE_MS) {
          description = `${m.description}（${relativeTime(readAt, now)}に確認）`;
        }
      }
      return { id: m.id, name: shown, description, ...(m.id === current ? { badge: "いま" } : {}) };
    },
  );
  if (current === KEEP_MODEL && label) {
    options.unshift({ id: KEEP_MODEL, name: label, description: "このセッションがいま使っているモデル", badge: "いま" });
  }
  return options;
}
/**
 * The picker's options for a session of an agent with its own models (Codex's, Antigravity's), with their names. The session's model
 * comes first when the list does not have it.
 */
function ownModelOptions(models: readonly AgentModel[], current: string | undefined): PromptModel[] {
  const options: PromptModel[] = models.map((m) => ({ id: m.id, name: m.name, ...(m.id === current ? { badge: "いま" } : {}) }));
  if (current && !models.some((m) => m.id === current)) {
    options.unshift({ id: current, name: current, description: "このセッションがいま使っているモデル", badge: "いま" });
  }
  return options;
}
/** Files sent with one input, in all (the Gasho server checks it too). */
const MAX_FILES_BYTES = 10 * 1024 * 1024;
/**
 * The connection closed before a message's result came. A message that comes while Claude works waits on the working
 * server until it is done; this page may not know yet that the session works (it sends nothing while it knows).
 */
const UNKNOWN_SENT_HEAD =
  "Gasho サーバーとの接続が切れたので、送れたか分かりません。Claude の作業中に届いた指示は、作業が終わってから会話に出ます。";
const UNKNOWN_SENT = `${UNKNOWN_SENT_HEAD}出なければ、入力欄に戻して、もう一度送ってください。`;
/** When the page read again less of the conversation than came after the message was sent: it may show in the rest. */
const UNKNOWN_SENT_UNREAD = `${UNKNOWN_SENT_HEAD}切れているあいだに進んだ会話は、上に遡ると読み込みます。そこにも出ていなければ、入力欄に戻して、もう一度送ってください。`;

/**
 * Which of the picker's models the session uses, from Claude Code's name for it: "Sonnet 5.5 (default)" (its name
 * after picking the default) is the default, and other names must equal a name the picker gives ("Opus 5.5"). A
 * session on a model the picker does not list ("Opus 4.6") is KEEP_MODEL. Without the picker's names, the family
 * ("opus") is the best guess. Undefined while not known: gasho-daemon reads it from Claude Code's welcome banner
 * soon after the session starts, so this is brief; the default is shown meanwhile.
 */
function currentModel(machine: MachineInfo, label: string | undefined): SessionModel | typeof KEEP_MODEL | undefined {
  if (!label) return undefined;
  if (/\(default\)/i.test(label)) return "default";
  const name = label.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
  if (machine.models) {
    return machine.models.find((m) => m.id !== "default" && m.name.toLowerCase() === name)?.id ?? KEEP_MODEL;
  }
  return (/^(opus|fable|sonnet|haiku)\b/.exec(name)?.[1] as SessionModel | undefined) ?? KEEP_MODEL;
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("読み込めませんでした。"));
    reader.readAsDataURL(file);
  });
}

/**
 * The chat box. It floats over the bottom of the conversation (see the footer of Transcript). What is typed and picked
 * in it is kept per session (see lib/drafts), and a message sent shows in the conversation at once (see lib/pending).
 * `transcript`: what is loaded of the conversation. `paging`: the pages' (the Beta feature session-paging) row of
 * ticks and the like; the box then lists what was sent and waits (`pending`, the session's queuedInputs) and takes the
 * place of what is typed with what Claude asks.
 */
function Composer({
  machine,
  session: s,
  transcript,
  paging,
  pending = [],
}: {
  machine: MachineInfo;
  session: SessionInfo;
  transcript?: TranscriptState;
  paging?: Paging;
  pending?: readonly PendingMessage[];
}) {
  const key = transcriptKey(machine.id, s.sessionId);
  const entries = transcript?.total ?? 0;
  const box = useRef<HTMLDivElement>(null);
  useDraftBox(key, box);
  const [error, setError] = useState<string>();
  const [warning, setWarning] = useState<string>();
  const input = useRef<PromptInputHandle>(null);
  const phone = !useMediaQuery(DESKTOP);
  const composerParts = useComposerFooterParts();
  // Sent when the connection closed before their results came: put back in the box only when asked (see UNKNOWN_SENT).
  const [unsent, setUnsent] = useUnsent(key);
  // One the conversation shows as it was sent was typed into the session after all.
  useEffect(() => {
    if (!transcript) return;
    setUnsent((list) => notRecordedYet(list, transcript.entries, transcript.start));
  }, [transcript, setUnsent]);
  // Puts back the oldest one: each goes back as it was sent, to be sent again on its own.
  const putBack = () => {
    const first = unsent[0];
    if (!first) return;
    const draft = promptDraft(key);
    if (first.text) {
      // What was typed since stays, before it.
      const typed = draft.get().text.trimEnd();
      input.current?.setValue(typed ? `${typed}\n${first.text}` : first.text);
    }
    input.current?.attach(first.files);
    // The box takes no files while the working server is offline, nor more than it holds: those stay to put back.
    const taken = draft.get().attachments;
    const left = first.files.filter(
      (f) => !taken.some((a) => a.name === f.name && a.size === f.size && a.file.lastModified === f.lastModified),
    );
    setUnsent((list) =>
      left.length > 0
        ? list.map((u) => (u.id === first.id ? { ...u, text: "", files: left } : u))
        : list.filter((u) => u.id !== first.id),
    );
    input.current?.focus();
  };
  const [picks, setPicks] = usePicks(key);
  const { model: pickedModel, effort: pickedEffort, ultracode: pickedUltracode, agentModel: pickedAgentModel, agentEffort: pickedAgentEffort } = picks;
  const canPickFable = sessionAgent(s) !== "claude" || machine.claudeSubscriptionType !== "pro";
  const picked = !canPickFable && pickedModel === "fable" ? undefined : pickedModel;
  const reportedModel = currentModel(machine, s.model);
  const current = !canPickFable && reportedModel === "fable" ? KEEP_MODEL : reportedModel;
  const ultracode = Boolean(s.ultracode);
  const features = (machine.features ?? legacyFeatures(machine.daemonVersion)).filter((f) => canDo(machine, s, f));
  // A session of Codex or Antigravity switches among its agent's own models and their effort levels, in place of Claude
  // Code's.
  const own = ownModels(machine, s);
  const next = own && nextModel(own, s, picks, adjustsEffort(sessionAgent(s)));
  // Claude Code's models and effort levels are for its sessions only: a Codex or Antigravity session whose list did not
  // come through (a Gasho server older than its gasho-daemon, or one that has not learned it yet) shows none rather than
  // Claude Code's.
  const claudeModels = !own && sessionAgent(s) === "claude";
  const offersSkills = canDo(machine, s, "skills");
  const skills = useSkills(machine.id, s.sessionId);
  const [backgroundOpen, toggleBackground] = useBackgroundListOpen();
  // Not above the chat box while the latest turn shows it (the Beta feature activity-while-working).
  const inConversation = useBackgroundInConversation();
  const showsBackground = canDo(machine, s, "background") && !inConversation;
  // Once the session runs with what was picked, follow the session again.
  useEffect(() => {
    if (picked && picked === current) setPicks((p) => (p.model === current ? { ...p, model: undefined } : p));
  }, [picked, current, setPicks]);
  useEffect(() => {
    if (pickedEffort && pickedEffort === s.effort) setPicks((p) => (p.effort === s.effort ? { ...p, effort: undefined } : p));
  }, [pickedEffort, s.effort, setPicks]);
  useEffect(() => {
    if (pickedUltracode !== undefined && pickedUltracode === ultracode) {
      setPicks((p) => (p.ultracode === ultracode ? { ...p, ultracode: undefined } : p));
    }
  }, [pickedUltracode, ultracode, setPicks]);
  useEffect(() => {
    if (pickedAgentModel !== undefined && pickedAgentModel === s.model) {
      setPicks((p) => (p.agentModel === s.model ? { ...p, agentModel: undefined } : p));
    }
  }, [pickedAgentModel, s.model, setPicks]);
  useEffect(() => {
    if (pickedAgentEffort !== undefined && pickedAgentEffort === s.agentEffort) {
      setPicks((p) => (p.agentEffort === s.agentEffort ? { ...p, agentEffort: undefined } : p));
    }
  }, [pickedAgentEffort, s.agentEffort, setPicks]);
  // Messages that waited on the working server have been typed into the session once it has none waiting.
  useEffect(() => {
    if (!s.pendingInputs) noneWaiting(key);
  }, [key, s.pendingInputs]);
  // A shell command typed from here runs, and a message typed while the session works waits in Claude Code, while the
  // session works; Claude Code records them later.
  useEffect(() => sessionWorking(key, s.status === "busy"), [key, s.status]);
  // The pages show what Claude asks in place of the box, until 指示を書く; a new request shows again.
  const [writingFor, setWritingFor] = useState<string>();
  const asking = s.permissionRequests?.[0];

  if (!s.managed) {
    return (
      <div className="flex min-h-0 flex-col">
        <PermissionRequests machine={machine} session={s} />
        <PromptInput
          onSend={() => undefined}
          disabled
          models={modelOptions(machine, current, s.model, canPickFable)}
          model={current ?? "default"}
          placeholder="Gasho からは入力できません"
          hint={false}
          footer={<PluginComposerFooter machine={machine} session={s} />}
        />
        <p className="mt-1.5 px-3 text-xs text-muted-foreground">
          claude rc が起動したセッションには、外から入力する公式の手段がありません。入力は公式アプリで行ってください。
        </p>
      </div>
    );
  }

  const busy = s.status === "busy";
  const offline = !machine.connected;
  const status = offline
    ? "working server がオフラインです。"
    : s.hibernation
      ? undefined // coming back, or why it could not, is said above the chat box (HibernationNotice)
      : s.pendingInputs && !(paging && s.queuedInputs)
        ? `送信待ち ${s.pendingInputs} 件。作業が終わったら順に送ります。`
        : s.status === "waiting" && !s.permissionRequests?.length
          ? s.waitingFor === "input needed"
            ? "この質問は Gasho に届いていないため、端末か公式アプリで答えてください。（質問中の gasho-daemon の再起動や時間切れ、更新前に起動したセッションで起こります）"
            : "確認を待っています。端末か公式アプリで答えてください。"
          : undefined;

  const stop = async () => {
    // While Claude only waits for its subagents, stopping goes through Claude Code's list of background tasks, one at a
    // time: a little longer than the Gasho server waits.
    const r = await sendCommand(machine.id, { type: "session.interrupt", sessionId: s.sessionId }, 70_000);
    if (!r.ok) setError(r.error);
    else if (r.warning) setWarning(r.warning);
  };

  const carded = paging && asking && writingFor !== asking.id;
  const waitingRows = paging ? <WaitingInputs machine={machine} session={s} pending={pending} nextNumber={paging.nextNumber} onError={setError} /> : null;
  const top = paging && (
    <>
      {paging.top}
      {waitingRows}
    </>
  );

  return (
    <div ref={box} className="flex min-h-0 flex-col">
      {/* The pages' card, put aside with 指示を書く, stays above the box to be answered. */}
      {!carded && <PermissionRequests machine={machine} session={s} />}
      {showsBackground && <BackgroundTasks machine={machine} session={s} open={backgroundOpen} />}
      <HibernationNotice machine={machine} session={s} />
      {carded ? (
        <div
          className={cn(
            "rounded-[24px] border bg-surface p-2",
            asking.questions || asking.toolName === "AskUserQuestion" ? "border-[#1d3a5c]" : "border-[#5a4314]",
          )}
        >
          <div className="-mx-2 -mt-2 mb-2 overflow-hidden rounded-t-[24px]">{top}</div>
          <PermissionRequests machine={machine} session={s} keys={paging.keys} prefix={paging.prefix} />
          <div className="flex flex-wrap items-center gap-2 px-1 pt-2">
            {(s.queuedInputs?.length ?? 0) > 0 && (
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                {asking.questions
                  ? "答えずに止めると、送った指示の 1 件目が次の指示になります"
                  : "拒否すると、送った指示の 1 件目が次の指示になります"}
              </p>
            )}
            <button
              type="button"
              onClick={() => setWritingFor(asking.id)}
              className="ml-auto min-h-9 rounded-lg px-3 text-xs text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              指示を書く
            </button>
          </div>
        </div>
      ) : (
      <PromptInput
        onSend={async ({ text, files }) => {
          setError(undefined);
          setWarning(undefined);
          const fail = (message: string): never => {
            setError(message);
            throw new Error(message);
          };
          if (files.reduce((n, f) => n + f.size, 0) > MAX_FILES_BYTES) fail("添付できるのは、合わせて 10MB までです。");
          // Switch only what was picked and differs from what the session uses (any pick, while its model is not known).
          const switchTo = picked && picked !== current ? picked : undefined;
          const effort = pickedEffort && pickedEffort !== s.effort ? pickedEffort : undefined;
          const ultra = pickedUltracode !== undefined && pickedUltracode !== ultracode ? pickedUltracode : undefined;
          // Shown at the end of the conversation at once (on the pages, as the newest page when it begins a turn):
          // Claude Code records the message only once it is typed into the session, after switching the model (/model)
          // and the like.
          const sentAt = Date.now();
          const page = paging?.newPage === true && beginsTurn(text);
          const pending = addPending(key, { text, files: files.map((f) => f.name), after: entries, page });
          let r: SentResult;
          try {
            const encoded = await Promise.all(files.map(async (f) => ({ name: f.name, data: await toBase64(f) })));
            r = await sendCommand(
              machine.id,
              {
                type: "session.input",
                sessionId: s.sessionId,
                text,
                ...(switchTo ? { model: switchTo } : {}),
                ...(effort ? { effort } : {}),
                ...(ultra !== undefined ? { ultracode: ultra } : {}),
                ...(next ? ownModelSwitch(next, s) : {}),
                ...(encoded.length > 0 ? { files: encoded } : {}),
              },
              // A little longer than the Gasho server waits for the working server.
              160_000,
            );
          } catch (e) {
            removePending(key, pending);
            throw e;
          }
          if (r.unknown) {
            // Not put back in the box at once: it may have been typed into the session, and could be sent twice.
            // After /clear, it is looked for in the new conversation, from its first entry (see movePending).
            const after = removePending(key, pending)?.after ?? entries;
            const sent = { text, files: files.map((f) => f.name), after, at: sentAt };
            setUnsent((list) => [...list, { id: pending, text, files, sent }]);
            return;
          }
          if (!r.ok) {
            removePending(key, pending);
            fail(r.error ?? "送れませんでした。");
          }
          settlePending(key, pending, r.queued ? "queued" : "sent");
          // Its page was shown as it was sent.
          if (!page) paging?.onSent();
          if (r.warning) setWarning(r.warning);
          // What could not be switched stays as the session has it: drop the pick, so the control shows that again.
          // A pick changed while this was being sent is for the next message, and stays.
          for (const field of r.unapplied ?? []) {
            if (field === "model") setPicks((p) => (p.model === switchTo ? { ...p, model: undefined } : p));
            else if (field === "effort") setPicks((p) => (p.effort === effort ? { ...p, effort: undefined } : p));
            else setPicks((p) => (p.ultracode === ultra ? { ...p, ultracode: undefined } : p));
          }
        }}
        // While Claude is working, the send button turns into a stop button while the box is empty (Esc also stops).
        streaming={busy}
        onStop={() => void stop()}
        disabled={offline}
        models={
          !features.includes("model")
            ? []
            : own
              ? ownModelOptions(own, s.model)
              : claudeModels
                ? modelOptions(machine, current, s.model, canPickFable, picked)
                : []
        }
        model={next ? (next.model ?? "") : (picked ?? current ?? "default")}
        onModelChange={(id) =>
          setPicks((p) =>
            own ? { ...p, agentModel: id === s.model ? undefined : id } : { ...p, model: id === KEEP_MODEL ? undefined : (id as SessionModel) },
          )
        }
        actions={
          <>
            {features.includes("effort") && claudeModels && (
              <EffortPicker
                value={pickedEffort ?? s.effort}
                current={s.effort}
                onChange={(level) => setPicks((p) => ({ ...p, effort: level as EffortLevel }))}
                ultracode={
                  features.includes("ultracode")
                    ? { value: pickedUltracode ?? ultracode, current: ultracode, onChange: (on) => setPicks((p) => ({ ...p, ultracode: on })) }
                    : undefined
                }
                disabled={offline}
              />
            )}
            {/* Only the effort levels of the model the next reply runs on (none while the list does not have it). */}
            {features.includes("effort") && next?.efforts?.length ? (
              <EffortPicker
                value={next.effort}
                current={s.agentEffort}
                onChange={(level) => setPicks((p) => ({ ...p, agentEffort: level }))}
                // The session's own comes first when its model does not list it.
                levels={effortChoices(next.effort && !next.efforts.includes(next.effort) ? [next.effort, ...next.efforts] : next.efforts)}
                disabled={offline}
              />
            ) : null}
            {showsBackground && <BackgroundToggle count={s.background?.length ?? 0} open={backgroundOpen} onToggle={toggleBackground} />}
          </>
        }
        draft={promptDraft(key)}
        commands={offersSkills && machine.canListSkills ? (skills.list ?? []) : []}
        commandsNote={
          !offersSkills
            ? undefined
            : !machine.canListSkills
            ? "この working server の gasho-daemon は古いため、スキルの候補を出せません。gasho-daemon を更新してください。"
            : skills.list?.length
              ? undefined
              : skills.error
                ? `スキルを読み込めませんでした：${skills.error}`
                : skills.loading || !skills.list
                  ? "スキルを読み込んでいます…"
                  : undefined
        }
        onCommandsOpen={offersSkills && machine.canListSkills ? () => loadSkills(machine.id, s.sessionId) : undefined}
        allowAttachments={features.includes("files")}
        maxFiles={5}
        maxFileSizeMB={10}
        maxLength={20_000}
        placeholder={paging?.placeholder ?? "Agent への指示を入力…"}
        // A phone leaves out the line of the count (the footer is right below): the count shows in the box near the
        // limit, and the line only for the plugins' parts (P14) and errors.
        showCount={!phone}
        hint={phone ? false : undefined}
        shell={canDo(machine, s, "shell")}
        footer={composerParts ? <PluginComposerFooter machine={machine} session={s} /> : undefined}
        top={top || undefined}
        ref={input}
      />
      )}
      {(status || error || warning) && (
        <p className={cn("mt-1.5 px-3 text-xs", error ? "text-red-400" : warning ? "text-amber-400" : "text-muted-foreground")}>
          {error ?? warning ?? status}
        </p>
      )}
      {unsent.length > 0 && (
        <p className="mt-1.5 px-3 text-xs text-amber-400">
          {transcript && (unsent[0]?.sent.after ?? 0) < transcript.start ? UNKNOWN_SENT_UNREAD : UNKNOWN_SENT}
          <button
            type="button"
            onClick={putBack}
            // Only files are left, and the box takes none now.
            disabled={!unsent[0]?.text && (offline || !features.includes("files"))}
            className="ml-1.5 font-medium underline decoration-amber-400/50 underline-offset-4 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {unsent.length > 1 ? `入力欄に戻す（残り ${unsent.length} 件）` : "入力欄に戻す"}
          </button>
          {/* For one that reached the session but shows in the conversation otherwise (a slash command's note). The
              oldest only, as 入力欄に戻す takes it: the next ones may not have reached it. */}
          <button
            type="button"
            onClick={() => setUnsent((list) => list.slice(1))}
            className="ml-3 font-medium underline decoration-amber-400/50 underline-offset-4 hover:text-foreground"
          >
            閉じる
          </button>
        </p>
      )}
    </div>
  );
}

/**
 * What was sent and has not reached Claude yet, at the top of the pages' chat box: what waits on the working server
 * (the session's queuedInputs; those can be taken back), and what was typed into Claude Code while it worked.
 */
function WaitingInputs({
  machine,
  session: s,
  pending,
  nextNumber,
  onError,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  pending: readonly PendingMessage[];
  nextNumber: number;
  onError: (error: string | undefined) => void;
}) {
  const [cancelling, setCancelling] = useState<string>();
  const queued = s.queuedInputs;
  // A gasho-daemon that does not list them: the ones sent from here that wait on it, as they were sent. One sent while
  // Claude was stopped shows as a page while it is sent (see SessionPages).
  const rows: { key: string; text: string; files?: readonly string[]; note: string; id?: string }[] = [
    ...pending
      .filter((p) => (p.state === "sent" && p.whileWorking) || (p.state === "sending" && !p.page) || (p.state === "queued" && !queued))
      .map((p) => ({
        key: p.id,
        text: p.text,
        files: p.files,
        note:
          p.state === "sending" ? "送っています…" : p.state === "queued" ? "作業が終わったら送ります" : "今の手順が終わったら届きます · 取り消せません",
      })),
  ];
  let n = nextNumber;
  for (const w of queued ?? []) {
    rows.push({
      key: w.id,
      id: w.id,
      text: w.text,
      files: w.files,
      note: w.next ? `作業が終わったら送ります · ${n++} 件目になります` : "確認に答えたら届きます",
    });
  }
  if (rows.length === 0) return null;
  const cancel = async (id: string) => {
    setCancelling(id);
    onError(undefined);
    const r = await sendCommand(machine.id, { type: "session.cancelInput", sessionId: s.sessionId, inputId: id });
    setCancelling(undefined);
    if (!r.ok) onError(r.error ?? "取り消せませんでした。");
  };
  return (
    <div className="space-y-1.5 border-b border-white/[0.06] px-3 py-2">
      <p className="text-xs text-muted-foreground">送った指示 {rows.length} 件</p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2.5 rounded-[10px] border border-dashed border-[#3a3a42] bg-[#17171b] px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground/85">{r.text || r.files?.join("、")}</p>
            <p className={cn("text-xs", r.note.endsWith("取り消せません") ? "text-amber-400" : "text-muted-foreground")}>{r.note}</p>
          </div>
          {r.id && machine.canCancelInput && (
            <button
              type="button"
              disabled={cancelling !== undefined}
              onClick={() => void cancel(r.id!)}
              className="min-h-9 shrink-0 rounded-lg px-2.5 text-xs text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-50"
            >
              {cancelling === r.id ? <LoaderCircle className="size-3.5 animate-spin" /> : "取り消す"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** A text in the session's header that opens one of its panels. */
function PanelLink({
  icon,
  open,
  title,
  onClick,
  children,
}: {
  icon: ReactNode;
  open: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={open}
      className={cn("inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline", open && "text-foreground")}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * The page of a session that is not shown. `listed`: the working server lists it, as one Gasho did not start. One just
 * started from this page says so until its working server lists it (see startingSession).
 */
function SessionNotShown({ machine, machineId, sessionId, listed }: { machine?: MachineInfo; machineId: string; sessionId: string; listed: boolean }) {
  const now = useNow(1_000);
  const starting = !listed && machine?.connected === true && startingSession(machineId, sessionId, now);
  return (
    <div className="mx-auto max-w-3xl p-6 text-sm text-muted-foreground">
      <BackLink />
      {starting ? (
        <p role="status" className="mt-4 flex items-center gap-2">
          <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
          セッションを起動しています。まもなく表示されます。
        </p>
      ) : (
        <p className="mt-4">
          {listed
            ? "このセッションは Gasho から起動したものではないので、表示しません。"
            : `このセッションは見つかりません。終了したか、${machine?.name ?? "この working server"} の gasho-daemon が接続していません。`}
        </p>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <button
      type="button"
      onClick={() => go({ name: "home" })}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      ホーム
    </button>
  );
}
