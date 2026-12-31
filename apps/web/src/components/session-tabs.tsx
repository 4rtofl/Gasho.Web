// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tabs above a session: the sessions Gasho shows in the same worktree, in the order they started, or in the order
// they were dragged into with a mouse (kept for each worktree in this browser, lib/order; sessions started since come
// last). A tab opens its session, and its "×" removes it (asking first, as the menu's 削除 does, when that stops its
// work); a right-click (a long press on a phone) opens the session's menu (see session-menu). The button before the
// tabs lists the worktree's past conversations (see session-history); "＋" after them starts a new session in it. The
// plugins' tabs of the worktree come last (docs/plugins.md, P15). While a plugin's categories list the sessions in the
// sidebar (P17, hideSessionTabs), the sessions' tabs and their "＋" are left out: the sidebar has them. Above the tabs,
// the conversations open in the worktree outside Gasho, if any (see outside-sessions). At the right end, while a
// session is open, the button that hides or shows its header (on a phone, it is in the top bar).
// The menu also pins a tab (as Chrome does, 4rtofl/Gasho.Epic#800): the pinned tabs come
// first, with their status and agent only (the name shows on hover and in the menu), without their "×", and are dragged
// among themselves only. gasho-daemon keeps which are pinned, for every screen; their order is this browser's, as the
// others'. A tab pinned goes after the tabs pinned, and one unpinned before the others.
// A session's tab, pinned or not, shows 「✋質問」 under it for a
// while when the session comes to wait for an answer (see question-bubble, 4rtofl/Gasho.Epic#958), once the tab is in
// view.
// The sessions a Reaction started (SessionInfo.reactionId) have one tab for them all, 「Reaction」 (4rtofl/Gasho.Epic#2135):
// after "＋", behind a line, before the plugins' tabs, and none when there are none. It shows the most pressing state of
// them, and opens the one opened last. While one is open, a row under the tabs names it and lists them all to pick
// another (RunPicker); its menu is that of a tab, without pinning: one pinned before is in this tab too.
import { motion } from "framer-motion";
import { Check, ChevronDown, LoaderCircle, Plus, Smile, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import type { AgentKind, MachineInfo, SessionInfo } from "@gasho/protocol";
import { AccountMark, AgentMark } from "@/components/agent-mark";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { LaunchMenu } from "@/components/launch-menu";
import { QuestionBubble } from "@/components/question-bubble";
import { OutsideSessions } from "@/components/outside-sessions";
import { SessionHeaderToggle } from "@/components/session-header-toggle";
import { SessionHistory } from "@/components/session-history";
import { pinSession, removeSession, SessionContextMenu, sessionActionsUnavailable, type SessionActionRequest } from "@/components/session-menu";
import { StatusDot } from "@/components/status-badge";
import { accountName, otherAccount } from "@/lib/accounts";
import { launchAgentFor, launchTitle, sessionAgent, showsAgents } from "@/lib/agents";
import { relativeTime, sessionLabel } from "@/lib/format";
import { showNotice } from "@/lib/notice";
import { arrangeTabs, putBack, rememberSessions, sameOrder, useSavedOrder } from "@/lib/order";
import { go, type WorktreeView } from "@/lib/route";
import { beginWorktreeLaunch, endWorktreeLaunch, useSessionLauncher, useWorktreeLaunching } from "@/lib/session-launch";
import { hidesSessionTabs } from "@/lib/session-list";
import { isReactionRun, reactionRuns, rememberRun, runToOpen, sessionDot, unreadSessions, workRemovalStops, worktreeDot, worktreeTitle, type WorktreeSessions } from "@/lib/sessions";
import { useSortable, type Sortable } from "@/lib/sortable";
import { useAppSelector } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useWheelScroll } from "@/lib/wheel-scroll";
import { PluginWorktreeTabs } from "@/plugins/parts";
import { useSessionListMode } from "@/plugins/session-list";
import type { LaunchInitial } from "@/views/launch";

/** The key of a worktree's tabs' order in localStorage, before the worktree's id. */
const TAB_ORDER_KEY = "gasho.sessionTabs:";

/**
 * Starting a session in a worktree's top folder and opening it: whether it can be, whether it is under way, and why it
 * could not. The new session opens only while the page it was started from is still shown: one picked meanwhile is not
 * left for it. Closing the open session's tab picks none: the page shown in its place takes the launch over
 * (lib/session-launch), and tells at the top of the screen why it could not start. When Claude Code asks whether to
 * trust the folder (a repository just cloned, say), `onAskTrust` puts that question to the person, in the app's dialog:
 * the first session of a worktree replaces the screen that asked, and what the launch has to tell must still show then.
 * Only "信頼して起動する" there starts the session.
 */
export function useWorktreeLaunch(worktree: WorktreeSessions, onAskTrust: (initial: LaunchInitial) => void) {
  const { machine } = worktree;
  const defaultAgent = useAppSelector((s) => s.server?.defaultAgent);
  const launchSession = useSessionLauncher();
  const launching = useWorktreeLaunching(worktree.id);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const canLaunch = machine.connected && machine.canLaunch === true;
  /** `agent`, `account`: those picked from the menu of the "＋"; else the default agent, with its default account. */
  const launch = async (agent: AgentKind = launchAgentFor(machine, defaultAgent), account?: string) => {
    if (!canLaunch || launching) return;
    const id = beginWorktreeLaunch(worktree.id);
    setError(undefined);
    const r = await launchSession(machine.id, { cwd: worktree.path, agent, account });
    if (!endWorktreeLaunch(id)) return;
    if (!r.ok || !r.sessionId) {
      const why = r.error ?? "起動できませんでした。";
      if (r.needsTrust) onAskTrust({ machine: machine.id, folder: worktree.path, trust: r.trustWarnings ?? [], agent, account });
      else if (mounted.current) setError(why);
      else showNotice(`「${worktreeTitle(worktree)}」の新しいセッション：${why}`);
      return;
    }
    // Started without a default its agent does not offer: said at the top of the session it goes to.
    if (r.warning) showNotice(r.warning);
    go({ name: "session", machine: machine.id, sessionId: r.sessionId });
  };
  return { canLaunch, launching, error, launch, defaultAgent };
}

/**
 * `current`: the session open below, if any. `view`: the plugin's screen open below instead, if any. `onAskTrust`: see
 * useWorktreeLaunch.
 */
export function SessionTabs({
  worktree,
  current,
  view,
  onAction,
  onAskTrust,
}: {
  worktree: WorktreeSessions;
  current?: string;
  view?: WorktreeView;
  onAction: (request: SessionActionRequest) => void;
  onAskTrust: (initial: LaunchInitial) => void;
}) {
  const { machine } = worktree;
  const sessions = worktree.sessions.filter((s) => !isReactionRun(s));
  const runs = reactionRuns(worktree);
  const run = runs.find((s) => s.sessionId === current);
  const shownRun = run?.sessionId;
  useEffect(() => {
    if (shownRun) rememberRun(worktree.id, shownRun);
  }, [worktree.id, shownRun]);
  const active = useRef<HTMLDivElement>(null);
  // A mouse's wheel scrolls the tabs across, when more of them than fit (lib/wheel-scroll).
  const row = useRef<HTMLElement>(null);
  useWheelScroll(row);
  // The tabs drawn, by session: the bubble 「✋質問」 comes down from its session's (components/question-bubble).
  const tabEls = useRef(new Map<string, HTMLElement>());
  // With more tabs than fit, the open one is scrolled into view.
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  const { canLaunch, launching, error, launch, defaultAgent } = useWorktreeLaunch(worktree, onAskTrust);
  const hidden = hidesSessionTabs(useSessionListMode());
  const { notifications, marks, homeKinds } = useAppSelector((s) => ({
    notifications: s.notifications,
    marks: showsAgents(s.machines),
    homeKinds: s.server?.homeNotificationKinds,
  }));
  const unread = unreadSessions(notifications, homeKinds);
  // The tabs in the order dragged into, if any. Put back in the order the sessions started, nothing is kept.
  const started = sessions.map((s) => s.sessionId);
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  const [savedOrder, saveOrder] = useSavedOrder(TAB_ORDER_KEY + worktree.id);
  const isPinned = (id: string) => byId.get(id)?.pinned === true;
  /** The two lists, left to right: the pinned tabs, and the others. */
  const lists = (ids: readonly string[]) => [ids.filter(isPinned), ids.filter((id) => !isPinned(id))] as const;
  const arranged = arrangeTabs(started, savedOrder);
  const [pinnedIds, otherIds] = lists(arranged);
  const toSave = (ids: string[], saved: string[] | undefined) => (sameOrder(ids, lists(started).flat()) ? undefined : rememberSessions(ids, saved));
  const commit = (ids: string[]) => saveOrder((saved) => toSave(ids, saved));
  /** Puts the tab back among the tabs of its list, where it was in `before`; the others stay in the order saved now. */
  const putTabBack = (id: string, before: readonly string[]) =>
    saveOrder((saved) => toSave(lists(arrangeTabs(started, saved)).flatMap((list) => (list.includes(id) ? putBack(list, id, before) : list)), saved));
  // As last drawn, for an answer that comes after the tabs changed again (see pin).
  const latest = useRef(putTabBack);
  latest.current = putTabBack;
  const label = (id: string) => {
    const s = byId.get(id);
    return s ? sessionLabel(s) : id;
  };
  // Two lists dragged apart: a tab never goes from one to the other.
  const pinnedSort = useSortable({ ids: pinnedIds, mode: "row", onCommit: (ids) => commit([...ids, ...otherIds]), label });
  const sort = useSortable({ ids: otherIds, mode: "row", onCommit: (ids) => commit([...pinnedIds, ...ids]), label });
  const pin = (id: string, pinned: boolean) => {
    // Pinned, it goes after the tabs pinned; unpinned, before the others. Saved as it is: compared with the order of
    // the tabs started, the tab would still be pinned or not as before gasho-daemon tells otherwise. gasho-daemon sends
    // the sessions before it answers, so the order is saved first. If gasho-daemon refuses, only this tab goes back
    // where it was among the tabs of its list: the tabs pinned, unpinned or dragged while it waited stay as they are now.
    let before: string[] = [];
    saveOrder((saved) => {
      const now = arrangeTabs(started, saved);
      before = lists(now).flat();
      const [p, o] = lists(now.filter((x) => x !== id));
      return rememberSessions([...p, id, ...o], saved);
    });
    void pinSession(machine.id, id, pinned).then((ok) => {
      if (!ok) latest.current(id, before);
    });
  };
  const tab = (id: string, list: Sortable) => {
    const s = byId.get(id);
    if (!s) return null;
    const open = s.sessionId === current;
    const p = list.item(id);
    // Pinned: its status and agent only.
    const short = isPinned(id);
    const account = otherAccount(machine, s);
    return (
      <SessionContextMenu
        key={s.sessionId}
        machine={machine}
        session={s}
        onPick={onAction}
        onPin={(on) => pin(id, on)}
      >
        {/* Dragged with a mouse only: a finger still scrolls the row, and a long press still opens the menu. */}
        <motion.div
          ref={(el: HTMLDivElement | null) => {
            p.ref(el);
            if (open) active.current = el;
            if (el) tabEls.current.set(id, el);
            else tabEls.current.delete(id);
          }}
          layout={p.layout}
          transition={p.transition}
          style={p.style}
          onPointerDown={(e) => {
            if (e.pointerType === "mouse") list.start(id, e);
          }}
          className={cn(
            "relative flex h-9 max-w-56 shrink-0 items-center text-xs transition-colors",
            "after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full",
            open ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
            list.dragging && list.active === id && "rounded-md bg-background shadow-lg ring-1 ring-border",
          )}
        >
          <button
            type="button"
            onClick={() => {
              if (!open) go({ name: "session", machine: machine.id, sessionId: s.sessionId });
            }}
            aria-current={open ? "page" : undefined}
            // A short tab shows no name: the button is still called by it.
            aria-label={short ? sessionLabel(s) : undefined}
            title={account ? `${sessionLabel(s)}（${accountName(account)}）` : sessionLabel(s)}
            className={cn("flex h-full min-w-0 items-center gap-2", short ? "px-2.5" : "pr-1 pl-2.5")}
          >
            <StatusDot {...sessionDot(machine, s, unread)} />
            {(marks || short) && <AgentMark agent={sessionAgent(s)} />}
            {!short && account && <AccountMark account={account} />}
            {!short && <span className="truncate">{sessionLabel(s)}</span>}
            {/* Work Claude started that runs on in the background (listed above the chat box, where it can be stopped). */}
            {!short && machine.connected && s.background?.length ? (
              <LoaderCircle
                role="img"
                aria-label={`バックグラウンドで ${s.background.length} 件実行中`}
                className="size-3 shrink-0 animate-spin text-sky-400 motion-reduce:animate-none"
              >
                <title>{`バックグラウンドで ${s.background.length} 件実行中`}</title>
              </LoaderCircle>
            ) : null}
          </button>
          {!short && <CloseTabButton machine={machine} session={s} onAction={onAction} />}
        </motion.div>
      </SessionContextMenu>
    );
  };

  return (
    <>
      <OutsideSessions worktree={worktree} />
      <div className="flex shrink-0 items-center border-b border-border">
        {/* relative: the tabs' places are read from it, as scrolled (lib/sortable). layoutScroll: the tabs slide to new
            places inside it, also while it scrolls. */}
        <motion.nav
          ref={row}
          layoutScroll
          aria-label={hidden ? "この worktree" : "この worktree のセッション"}
          className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto px-2 [scrollbar-width:none] md:px-4 [&::-webkit-scrollbar]:hidden"
        >
          <SessionHistory worktree={worktree} />
          {!hidden && pinnedSort.order.map((id) => tab(id, pinnedSort))}
          {!hidden && sort.order.map((id) => tab(id, sort))}
          {!hidden && (
            <LaunchMenu machine={machine} onPick={(agent, account) => void launch(agent, account)}>
              <button
                type="button"
                onClick={() => void launch()}
                disabled={!canLaunch || launching}
                aria-label="この worktree で新しいセッションを起動"
                title={canLaunch ? launchTitle(machine, defaultAgent, "この worktree で新しいセッションを起動") : "接続していて、セッションの端末を作れる working server でだけ起動できます"}
                className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                {launching ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
              </button>
            </LaunchMenu>
          )}
          {!hidden && runs.length > 0 && (
            <div
              ref={(el) => {
                if (run) active.current = el;
                // The bubbles 「✋質問」 of its sessions come down from it.
                for (const s of runs) {
                  if (el) tabEls.current.set(s.sessionId, el);
                  else tabEls.current.delete(s.sessionId);
                }
              }}
              className="flex h-9 shrink-0 before:my-2 before:mr-1 before:w-px before:bg-border"
            >
              <button
                type="button"
                onClick={() => {
                  const s = run ? undefined : runToOpen(worktree);
                  if (s) go({ name: "session", machine: machine.id, sessionId: s.sessionId });
                }}
                aria-current={run ? "page" : undefined}
                title={`Reaction が起動したセッション（${runs.length} 件）`}
                className={cn(
                  "relative flex h-full items-center gap-2 px-2.5 text-xs transition-colors",
                  "after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full",
                  run ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <StatusDot {...worktreeDot({ ...worktree, sessions: runs }, unread)} />
                <Smile aria-hidden className="size-3.5" />
                Reaction
              </button>
            </div>
          )}
          <PluginWorktreeTabs worktree={worktree} open={view} />
          {error && (
            <p role="alert" title={error} className="self-center truncate text-xs text-red-400">
              {error}
            </p>
          )}
          <p className="sr-only" aria-live="polite">
            {pinnedSort.announcement || sort.announcement}
          </p>
        </motion.nav>
        {/* Outside the tabs, so it stays in view however far they scroll. */}
        {current && <SessionHeaderToggle className="mr-2 hidden md:grid" />}
      </div>
      {!hidden && run && <RunPicker machine={machine} runs={runs} current={run} unread={unread} onAction={onAction} />}
      {!hidden &&
        worktree.sessions.map((s) => <QuestionBubble key={s.sessionId} machine={machine.id} sessionId={s.sessionId} label={sessionLabel(s)} tabs={tabEls} row={row} />)}
    </>
  );
}

/**
 * The row under the tabs while a session a Reaction started is open (4rtofl/Gasho.Epic#2135): its name, which lists the
 * worktree's others too, the one started last first, to open the one picked in its place. A right-click (a long press)
 * opens the menu of the session shown.
 */
function RunPicker({
  machine,
  runs,
  current,
  unread,
  onAction,
}: {
  machine: MachineInfo;
  runs: SessionInfo[];
  current: SessionInfo;
  unread: ReadonlySet<string>;
  onAction: (request: SessionActionRequest) => void;
}) {
  const [open, setOpen] = useState(false);
  // Radix opens the list as a finger comes down, which would leave no long press for the menu: with a finger, it opens
  // once tapped (the click) instead.
  const touched = useRef(false);
  return (
    <div className="flex shrink-0 items-center border-b border-border px-2 py-1 md:px-4">
      <DropdownMenu.Root open={open} onOpenChange={(next) => setOpen(next && !touched.current)}>
        <SessionContextMenu machine={machine} session={current} onPick={onAction}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label={`Reaction の実行を選ぶ：${sessionLabel(current)}`}
              title="Reaction の実行を選ぶ"
              onPointerDownCapture={(e) => {
                touched.current = e.pointerType !== "mouse";
              }}
              onKeyDownCapture={() => {
                touched.current = false;
              }}
              onClick={() => {
                if (touched.current) setOpen(true);
              }}
              className="flex h-8 max-w-full min-w-0 items-center gap-2 rounded-md px-2 text-xs text-foreground outline-none transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-surface-raised"
            >
              <StatusDot {...sessionDot(machine, current, unread)} />
              <AgentMark agent={sessionAgent(current)} />
              <span className="truncate">{sessionLabel(current)}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{runs.length} 件</span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenu.Trigger>
        </SessionContextMenu>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            collisionPadding={12}
            // No taller than the room under the row: the list scrolls in it.
            className={cn(MENU, "max-h-(--radix-dropdown-menu-content-available-height) w-80 max-w-[calc(100vw-24px)] overflow-y-auto")}
          >
            <DropdownMenu.RadioGroup
              value={current.sessionId}
              onValueChange={(sessionId) => {
                if (sessionId !== current.sessionId) go({ name: "session", machine: machine.id, sessionId });
              }}
            >
              {runs.map((s) => (
                <DropdownMenu.RadioItem key={s.sessionId} value={s.sessionId} title={sessionLabel(s)} className={MENU_ITEM}>
                  <StatusDot {...sessionDot(machine, s, unread)} />
                  <AgentMark agent={sessionAgent(s)} />
                  <span className="min-w-0 flex-1 truncate">{sessionLabel(s)}</span>
                  {s.startedAt !== undefined && <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(s.startedAt)}</span>}
                  <span className="grid size-4 shrink-0 place-items-center">
                    <DropdownMenu.ItemIndicator>
                      <Check aria-hidden className="size-4" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

/**
 * The "×" at the right of a session's tab: the × of EasyUI's Badge with `onRemove` (easyui.site/components/badge),
 * changed for Gasho: Gasho's focus ring, and a larger target for a finger. When removing stops the session's work or
 * drops its inputs waiting to be sent, it asks first, in the same dialog as the menu's 削除; else it removes the session
 * at once, spinning until it is gone, and tells at the top of the screen why it could not (the tabs' row may have no
 * room left for it on a phone). It can be used when the menu's items can.
 */
function CloseTabButton({ machine, session, onAction }: { machine: MachineInfo; session: SessionInfo; onAction: (request: SessionActionRequest) => void }) {
  const unavailable = sessionActionsUnavailable(machine);
  const { working, pending } = workRemovalStops(session);
  const asks = working || pending > 0;
  const [removing, setRemoving] = useState(false);
  const close = async () => {
    if (asks) {
      onAction({ action: "remove", machine, session });
      return;
    }
    setRemoving(true);
    const r = await removeSession(machine.id, session.sessionId);
    // Once removed, the tab goes as the list comes: it spins until then.
    if (r.ok) return;
    setRemoving(false);
    showNotice(`「${sessionLabel(session)}」：${r.error}`);
  };
  return (
    <button
      type="button"
      onClick={() => void close()}
      disabled={unavailable !== undefined || removing}
      aria-label={`${sessionLabel(session)} を削除`}
      title={unavailable ?? (removing ? "削除しています…" : asks ? "削除…" : "削除")}
      className={cn(
        "mr-1.5 grid size-5 shrink-0 place-items-center rounded-full opacity-60 outline-none transition hover:bg-white/15 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-25 pointer-coarse:size-8",
        removing && "disabled:opacity-60",
      )}
    >
      {removing ? (
        <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none pointer-coarse:size-3.5" />
      ) : (
        <X className="size-3 pointer-coarse:size-3.5" />
      )}
    </button>
  );
}
