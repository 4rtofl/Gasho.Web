// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { motion } from "framer-motion";
import { AppWindow, ArrowDown, ArrowUp, BookOpen, CircleUserRound, Ellipsis, FolderGit2, ListRestart, LoaderCircle, PanelLeft, Plus, Settings, Smile, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { SessionListWorktree } from "@gasho/plugin-sdk";
import type { AgentKind } from "@gasho/protocol";
import { GasshoOverlay } from "@/components/gassho";
import { ResizeHandle } from "@/components/resize-handle";
import { SessionHeaderToggle } from "@/components/session-header-toggle";
import { MORE_TOOLS, MoreToolsMenu, sidebarLayout, useSidebarEntries, useSidebarItemsPrefs } from "@/components/sidebar-items";
import { PANEL_BUTTON, PanelBarContext } from "@/components/side-panel";
import { ClonePalette } from "@/components/clone-palette";
import { PartBoundary } from "@/components/error-boundary";
import { CloneRepoButton, RegisterRepos, RepoFilter } from "@/components/repo-filter";
import { ReposDialog } from "@/components/repos-dialog";
import { SessionActionDialog, SessionContextMenu, sessionActionsUnavailable, type SessionActionRequest } from "@/components/session-menu";
import { RepoActionDialog, RepoContextMenu, type RepoActionRequest } from "@/components/repo-menu";
import { WorktreeActionDialog, WorktreeContextMenu, type WorktreeActionRequest } from "@/components/worktree-menu";
import { showNotice, useNotice } from "@/lib/notice";
import { PluginNotices } from "@/components/plugin-notices";
import { AccountMark, AgentMark } from "@/components/agent-mark";
import { LaunchMenu, launchMenuKey } from "@/components/launch-menu";
import { launchAgentFor, launchTitle, sessionAgent, showsAgents } from "@/lib/agents";
import { StatusDot } from "@/components/status-badge";
import { CommandPalette, type CommandPaletteItem } from "@/components/ui/command-palette";
import { AccountsButton } from "@/components/accounts";
import { needsLoginUnified, otherAccount } from "@/lib/accounts";
import { totalBadge } from "@/lib/sidebar-items";
import { elementKey, withHeadingKey, withRowKey, type RowShows } from "@/lib/sidebar-rows";
import { Keyed, whileOpen } from "@/lib/keyed";
import { AccountsView } from "@/views/accounts";
import { Sidebar, SidebarTrigger, useSidebar, type SidebarAction, type SidebarGroup, type SidebarItem, type SidebarMove, type SidebarNest, type SidebarSection } from "@/components/ui/sidebar";
import { updateToTell } from "@/lib/daemon-update";
import { hubUpdateToTell } from "@/lib/server-update";
import { useChoices } from "@/lib/flag";
import { sessionLabel } from "@/lib/format";
import { prepareClap } from "@/lib/clap";
import { followQuestionBubbles } from "@/lib/question-bubbles";
import { TAPS, countTap, type GasshoFrom, type Taps } from "@/lib/gassho";
import { DESKTOP, useMediaQuery, useWindowWidth } from "@/lib/media";
import { arrangeSessions, rememberSessions, reorderShown, useSavedOrder } from "@/lib/order";
import { notInCatalog, updateCount } from "@/lib/plugin-catalog";
import { openPopout, popout, showInGasho, showsHere } from "@/lib/popout";
import { go, hrefOf, isOldGitHubLink, pageOf, parseHash, useRoute, type Route, type SessionPanel } from "@/lib/route";
import { setSettingsQuery } from "@/lib/settings-categories";
import { rememberParents, rememberWorktrees, useRememberedParents, useRememberedWorktrees } from "@/lib/remembered-worktrees";
import {
  arrangeCategories,
  hasOrder,
  holdOrder,
  movedKeys,
  OTHER_CATEGORY,
  rowAfterRemoval,
  sessionKey,
  sessionListContext,
  shownSessions,
  withCategoryOrder,
  withFolded,
  withoutOrder,
  withSessionOrder,
  type HeldOrder,
  type ListedSession,
} from "@/lib/session-list";
import { foldParent, foldReactions, setNesting, useGroupingPrefs, useNestingPrefs, useReactionsFolded, useSessionListPrefs } from "@/lib/session-list-prefs";
import { beginWorktreeLaunch, endWorktreeLaunch, useSessionLauncher } from "@/lib/session-launch";
import { appleBrowser, shortcutKeys, useShortcuts } from "@/lib/shortcuts";
import {
  movedSession,
  narrowWorktrees,
  notificationShown,
  rememberedOf,
  repoChoices,
  // session-list has a shownSessions of its own (the rows of a category).
  shownSessions as listedSessions,
  sessionDot,
  sessionToOpen,
  shownStatus,
  unreadSessions,
  worktreeDot,
  worktreeId,
  worktreeKey,
  worktreeOrigin,
  worktreesByLastUse,
  worktreeTitle,
  type Dot,
  type WorktreeSessions,
} from "@/lib/sessions";
import { reloadToNewBuild, useAppSelector, useReadWhileOpen } from "@/lib/store";
import { typingIn } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import {
  arrangeWorktreeCategories,
  groupingKey,
  holdWorktreeList,
  moveHeldWorktree,
  movesOfDrop,
  withMoves,
  worktreeListContext,
  type HeldWorktreeList,
  type PendingMove,
} from "@/lib/worktree-groupings";
import { launchFolders, nestCategories, nestWorktrees, shownWhileFolded, worktreeParents } from "@/lib/worktree-nesting";
import { useRemovingWorktrees } from "@/lib/worktree-remove";
import { PANEL_WIDTH_MAX, PANEL_WIDTH_MIN, clampPanelWidth, defaultPanelWidth, panelOverlays, usePanelWidth } from "@/lib/widths";
import { PluginBadgeProbes, PluginPagePanelView, PluginPageView, PluginPanelView, usePageKey, usePluginBadges } from "@/plugins/parts";
import { PluginSessionListProbe, useSessionListMode } from "@/plugins/session-list";
import { PluginWorktreeGroupingProbe, useWorktreeGroupings } from "@/plugins/worktree-groupings";
import { AutomationsView } from "@/views/automations";
import { ReactionsView } from "@/views/reactions";
import { ReactionsIcon, ReactionsStack, useReactionsShown } from "@/components/reactions-sidebar";
import { DevicesView } from "@/views/devices";
import { MISMATCH_TEXT } from "@/lib/protocol-range";
import { FilePanel, FolderPanel } from "@/views/files";
import { GraphPanel } from "@/views/graph";
import { HomeView } from "@/views/home";
import { LaunchDialog, type LaunchInitial } from "@/views/launch";
import { PairView } from "@/views/pair";
import { PluginsView } from "@/views/plugins";
import { SessionState, SessionView } from "@/views/session";
import { SettingsView, SettingsSidebar } from "@/views/settings-nav";
import { WorktreeView } from "@/views/worktree";

/** Where this browser keeps the order the sidebar's worktrees were dragged into, and the repositories they are narrowed to. */
const WORKTREE_ORDER_KEY = "gasho.worktreeOrder";
const WORKTREE_REPO_KEY = "gasho.worktreeRepo";

/** How long the list tells that a row could not be moved to another category of a grouping (ms). */
const MOVE_ERROR_MS = 10_000;

/** Gasho's logo: 🙏 (合掌, gasshō). The collapsed sidebar shows the logo alone. */
export const LOGO = "🙏";

/** Gasho's site, served by Nakamaba from `nakamaba/`. */
const SITE_URL = "https://d15rkbm4ghff09.cloudfront.net/gasho/";

/**
 * The logo, lined up with the items' icons. Hidden in it: tapped TAPS times, one to three seconds apart, it starts the
 * easter egg that opens Gasho's site (components/gassho.tsx), and its 🙏 is away in the middle of the screen meanwhile.
 */
function Brand({ away, onGassho }: { away: boolean; onGassho: (from: GasshoFrom) => void }) {
  const { collapsed } = useSidebar();
  const glyph = useRef<HTMLSpanElement>(null);
  const taps = useRef<Taps | undefined>(undefined);
  return (
    <div
      onClick={(e) => {
        const el = glyph.current;
        if (away || !el) return;
        taps.current = countTap(taps.current, e.timeStamp);
        if (taps.current.count < TAPS) return;
        taps.current = undefined;
        // From the tap, so that the clap can be heard later (lib/clap.ts).
        prepareClap();
        const box = el.getBoundingClientRect();
        onGassho({ x: box.left + box.width / 2, y: box.top + box.height / 2, size: Number.parseFloat(getComputedStyle(el).fontSize) });
      }}
      className="flex h-9 w-full cursor-default select-none items-center gap-2 px-2.5 text-base font-semibold tracking-tight"
    >
      <span ref={glyph} aria-hidden className={cn("grid size-5 shrink-0 place-items-center font-emoji text-lg leading-none", away && "opacity-0")}>
        {LOGO}
      </span>
      {!collapsed && <span>Gasho</span>}
    </div>
  );
}

/**
 * A panel of a session beside it on a computer, its left edge dragged to change its width (lib/widths). Where the
 * conversation would be too narrow to be read beside it, it goes over the conversation, at the right.
 */
function DockedPanel({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [savedWidth, setSavedWidth] = usePanelWidth();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const windowWidth = useWindowWidth();
  // What the conversation and the panel share (the window but the sidebar), followed as the sidebar's width changes.
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY);
  useLayoutEffect(() => {
    const row = ref.current?.parentElement;
    if (!row) return;
    const observer = new ResizeObserver(() => setRoom(row.clientWidth));
    observer.observe(row);
    setRoom(row.clientWidth);
    return () => observer.disconnect();
  }, []);
  const clampWidth = (w: number) => clampPanelWidth(w, room);
  const width = clampWidth(dragWidth ?? savedWidth ?? defaultPanelWidth(windowWidth));
  return (
    <aside
      ref={ref}
      style={{ width }}
      className={cn("shrink-0 border-l border-border bg-background", panelOverlays(room) ? "absolute inset-y-0 right-0 z-30 shadow-2xl shadow-black/50" : "relative")}
    >
      {children}
      <ResizeHandle
        edge="left"
        label="パネルの幅"
        width={width}
        min={PANEL_WIDTH_MIN}
        max={clampWidth(PANEL_WIDTH_MAX)}
        clamp={clampWidth}
        onDrag={setDragWidth}
        onChange={setSavedWidth}
        onReset={() => setSavedWidth(null)}
      />
    </aside>
  );
}

/** A panel of a session (see SidePanel): beside it on a computer (`docked`), in its place on a phone. */
function PanelView({ machine, sessionId, panel, docked }: { machine: string; sessionId: string; panel: SessionPanel; docked: boolean }) {
  // Back to the session, replacing the panel in the history.
  const close = () => go({ name: "session", machine, sessionId }, { replace: true });
  if (panel.kind === "plugin") return <PluginPanelView machine={machine} sessionId={sessionId} panel={panel} docked={docked} onClose={close} />;
  if (panel.kind === "graph") return <GraphPanel machine={machine} sessionId={sessionId} repo={panel.repo} docked={docked} onClose={close} />;
  // A folder or a file starts afresh when another one opens.
  if (panel.kind === "files") {
    const path = panel.path ?? "";
    return <FolderPanel key={path} machine={machine} sessionId={sessionId} path={path} docked={docked} onClose={close} />;
  }
  const path = panel.path ?? "";
  return <FilePanel key={path} machine={machine} sessionId={sessionId} path={path} docked={docked} onClose={close} />;
}

/** The screen's keyboard shortcuts (lib/shortcuts), with what they do now. */
function Shortcuts({ on }: { on: Parameters<typeof useShortcuts>[0] }) {
  useShortcuts(on);
  return null;
}

/** The bar over a plugin's page on a computer, with the button that opens the page in a window of its own (lib/popout). */
function PopoutBar({ plugin, page, params }: { plugin: string; page: string; params: Record<string, string> }) {
  const open = () => {
    if (!openPopout({ plugin, page }, hrefOf({ name: "plugin", plugin, page, params }))) {
      showNotice("別ウィンドウを開けませんでした。ブラウザーで、Gasho のポップアップを許可してください。");
    }
  };
  return (
    <div className="flex h-9 shrink-0 items-center justify-end border-b border-border px-3">
      <button type="button" onClick={open} className={PANEL_BUTTON}>
        <AppWindow className="size-3.5" />
        別ウィンドウで開く
      </button>
    </div>
  );
}

/**
 * In a page's own window, a link to elsewhere in Gasho (a session's, say) opens in Gasho's window, as go does. One
 * pressed with a key held is left to the browser (a new tab).
 */
function useLinksToGasho(on: boolean) {
  useEffect(() => {
    if (!on) return;
    // On the window, after the parts' own handlers: a link whose click a part handled itself is left alone.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      const href = a?.getAttribute("href");
      if (!a || !href?.startsWith("#") || (a.target && a.target !== "_self") || showsHere(parseHash(href))) return;
      e.preventDefault();
      showInGasho(href);
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [on]);
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center bg-background p-4 text-sm text-muted-foreground">{children}</div>;
}

/** What the app's latest drawing does, for the functions that stay the same (App's `stable`). */
type AppLatest = {
  openLaunch: (initial?: LaunchInitial) => void;
  openDrawer: () => void;
  launchIn: (w: SessionListWorktree, agent?: AgentKind, account?: string) => Promise<void>;
  moveTo: (step: 1 | -1) => void;
  removeOpen: () => void;
  pickRepos: (keys: string[]) => void;
  pickGrouping: (key: string | undefined) => void;
};

export function App() {
  // Which sessions come to wait for an answer, from the start: one may before its tab is drawn (lib/question-bubbles).
  useEffect(() => followQuestionBubbles(), []);
  const route = useRoute();
  // A link from before the GitHub plugin (…/issues, …/pull/<n>) opens the plugin's panel; the address bar gets its URL.
  useEffect(() => {
    if (isOldGitHubLink(location.hash)) go(route, { replace: true });
  }, [route]);
  // The pages scroll in `main`, which stays as they change: another page starts at its top. A layout effect, so that it
  // runs before the pages' own effects, which scroll to a section of theirs (#/devices/updates).
  const main = useRef<HTMLElement>(null);
  const page = usePageKey(route);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [page]);
  const { auth, machines, notifications, connected, plugins, catalog, latest, server, outdated, protocolMismatch } = useAppSelector((s) => ({
    auth: s.auth,
    machines: s.machines,
    notifications: s.notifications,
    connected: s.connected,
    plugins: s.plugins,
    catalog: s.catalog,
    latest: s.latest,
    server: s.server,
    outdated: s.outdated,
    protocolMismatch: s.protocolMismatch,
  }));
  // A plugin's page in a window of its own (lib/popout): the page alone, without the sidebar and the top bar.
  const own = popout();
  useLinksToGasho(own !== undefined);
  const ownName = own && (plugins.find((p) => p.id === own.plugin)?.manifest.name ?? own.plugin);
  useEffect(() => {
    if (ownName) document.title = `${ownName} - Gasho`;
  }, [ownName]);
  // After /clear, the session goes on under a new id: its page (and the panel open beside it) goes there too, and shows
  // it already while the address changes.
  const movedTo = route.name === "session" ? movedSession(machines.find((m) => m.id === route.machine), route.sessionId)?.sessionId : undefined;
  useEffect(() => {
    if (movedTo && route.name === "session") go({ ...route, sessionId: movedTo }, { replace: true });
  }, [route, movedTo]);
  const [mobileOpen, setMobileOpen] = useState(false);
  // The sidebar folded to its icons on a computer (⌘B), and the palette opened with ⌘K.
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The logo's easter egg while it is out (where the logo's 🙏 was when it started), drawn over everything.
  const [gassho, setGassho] = useState<GasshoFrom | null>(null);
  // What was picked from a session tab's menu (rename, fork, remove); its dialog is open meanwhile.
  const [sessionAction, setSessionAction] = useState<SessionActionRequest | null>(null);
  // What was picked from a worktree row's menu (rename, remove); its dialog is open meanwhile.
  const [worktreeAction, setWorktreeAction] = useState<WorktreeActionRequest | null>(null);
  // The removals asked again (those removed in the background that had changes), each shown once the dialogs before it
  // have closed.
  const [worktreeAsks, setWorktreeAsks] = useState<WorktreeActionRequest[]>([]);
  // The worktrees being removed in the background: their rows say so.
  const removingWorktrees = useRemovingWorktrees();
  // The repository whose category's menu (P18, a category's `repo`) is taking it off its working server.
  const [repoAction, setRepoAction] = useState<RepoActionRequest | null>(null);
  // The worktrees' rows selected together (pressed with Shift), and the row pressed last without it, which a range of
  // them starts from. Esc lets them go, unless something else took it (a menu or a dialog closes) or it is typed.
  const [selectedRows, setSelectedRows] = useState<ReadonlySet<string>>(new Set());
  const rangeStart = useRef<string>(undefined);
  const selecting = selectedRows.size > 0;
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || typingIn(e.target)) return;
      e.preventDefault();
      setSelectedRows(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);
  // What to tell once the screen it belonged to went away (a worktree removed with a warning).
  const notice = useNotice();
  // The dialog that starts a new session, opened from the "＋" of the sidebar's worktree list.
  const [launchOpen, setLaunchOpen] = useState(false);
  // The dialog that registers repositories, opened from the menu that narrows the sidebar's worktrees.
  const [reposOpen, setReposOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [repoKeys, setRepoKeys] = useChoices(WORKTREE_REPO_KEY);
  // The order the sidebar's worktrees were dragged into (none: the one used last first), and the order held while the
  // pointer is over the list.
  const [worktreeOrder, setWorktreeOrder] = useSavedOrder(WORKTREE_ORDER_KEY);
  const [heldWorktreeOrder, setHeldWorktreeOrder] = useState<string[]>();
  const desktop = useMediaQuery(DESKTOP);
  // A panel takes a phone's screen: its heading goes into the top bar, in this place (see SidePanel).
  const [panelBar, setPanelBar] = useState<HTMLElement | null>(null);
  // The sidebar's items (Gasho's and the plugins', docs/plugins.md) and the badges the plugins' hooks give, in the
  // order set on the settings screen, with the plugins' items put away in 「その他のツール」 (4rtofl/Gasho.Epic#768).
  const entries = useSidebarEntries();
  // The automations are Reactions (4rtofl/Gasho.Epic#823): the sidebar has them in place of 自動処理.
  const reactions = useReactionsShown();
  const reactionsFolded = useReactionsFolded();
  const badges = usePluginBadges();
  const sidebarPrefs = useSidebarItemsPrefs();
  // Every worktree with sessions is kept, so that it stays in the sidebar once they are gone.
  const remembered = useRememberedWorktrees();
  const ownWorktrees = useMemo(() => worktreesByLastUse(machines), [machines]);
  useEffect(() => rememberWorktrees(ownWorktrees.flatMap((w) => (w.sessions.length > 0 ? [rememberedOf(w)] : []))), [ownWorktrees]);
  // A plugin's categories of the sessions, in place of the worktrees (docs/plugins.md, P17): what its hook gets, which
  // list shows, the order dragged into and the folded categories, and the order held while the pointer is over the list.
  const listContext = useMemo(() => sessionListContext(ownWorktrees, machines), [ownWorktrees, machines]);
  const listMode = useSessionListMode();
  const [listPrefs, changeListPrefs] = useSessionListPrefs(listMode.kind === "gasho" ? undefined : listMode.plugin);
  const [heldOrder, setHeldOrder] = useState<HeldOrder | null>(null);
  // The worktrees the sidebar lists, with those only this browser keeps (the one used last first), and the repositories
  // they are narrowed to (one picked may come back: its working server reconnects, say).
  const allWorktrees = useMemo(() => worktreesByLastUse(machines, remembered), [machines, remembered]);
  const repos = useMemo(() => repoChoices(allWorktrees), [allWorktrees]);
  const narrowed = useMemo(() => repos.filter((r) => repoKeys.includes(r.key)), [repos, repoKeys]);
  // The worktrees nested under those they were started from (lib/worktree-nesting): the folders their sessions were
  // started from, kept once those sessions are gone, and with them each one's parent among those listed.
  const nesting = useNestingPrefs();
  const launched = useMemo(() => launchFolders(allWorktrees), [allWorktrees]);
  useEffect(() => rememberParents(launched), [launched]);
  const keptParents = useRememberedParents();
  const parents = useMemo(
    () => (nesting.on ? worktreeParents(allWorktrees, new Map([...keptParents, ...launched])) : new Map<string, string>()),
    [nesting.on, allWorktrees, keptParents, launched],
  );
  // A plugin's grouping of the worktrees (docs/plugins.md, P18): what its hook gets (those narrowed to, in the order of
  // last use, not the one dragged into), which list shows, the grouping's order dragged into and its folded categories,
  // and what is held while the pointer is over the list.
  const groupingContext = useMemo(() => worktreeListContext(narrowWorktrees(allWorktrees, narrowed), machines), [allWorktrees, narrowed, machines]);
  const groupings = useWorktreeGroupings();
  const shownGrouping = groupings.mode.kind === "flat" ? undefined : groupingKey(groupings.mode.plugin, groupings.mode.grouping);
  const [groupingPrefs, changeGroupingPrefs] = useGroupingPrefs(shownGrouping);
  const [heldWorktrees, setHeldWorktrees] = useState<HeldWorktreeList | null>(null);
  // Rows dropped in another category, until the plugin's function for that settles, and why the last one failed.
  const [moves, setMoves] = useState<PendingMove[]>([]);
  const [moveError, setMoveError] = useState<string>();
  useEffect(() => {
    if (!moveError) return;
    const t = setTimeout(() => setMoveError(undefined), MOVE_ERROR_MS);
    return () => clearTimeout(t);
  }, [moveError]);
  // The drawer is a phone's: once the window is wide, it is hidden, so it is closed, and the list it held is let go
  // (else the list would stay held while the pointer comes and goes on a computer).
  useEffect(() => {
    if (!desktop) return;
    setMobileOpen(false);
    setHeldOrder(null);
    setHeldWorktrees(null);
    setHeldWorktreeOrder(undefined);
  }, [desktop]);
  // The category whose "＋" is starting a session, and what the dialog opens with when that did not work.
  const [launchingIn, setLaunchingIn] = useState<string>();
  const launchSession = useSessionLauncher();
  const [launchInitial, setLaunchInitial] = useState<LaunchInitial>();
  useReadWhileOpen(route.name === "session" ? route.machine : undefined, route.name === "session" ? route.sessionId : undefined);
  // The settings screen (4rtofl/Gasho.Epic#320): on a computer, the sidebar lists the settings' categories while it is
  // open, and its 「戻る」 goes back to the screen it was opened from. What was searched for there is let go once it is
  // left.
  const inSettings = desktop && route.name === "settings";
  // The sidebar taken away with the pointer in it (「設定」 was pressed there) never tells that the pointer left it: the
  // order it held is let go, or it would stay held after the settings until the pointer went in and out again.
  useEffect(() => {
    if (!inSettings) return;
    setHeldWorktreeOrder(undefined);
    setHeldOrder(null);
    setHeldWorktrees(null);
  }, [inSettings]);
  const openedFrom = useRef<Route>({ name: "home" });
  useEffect(() => {
    if (route.name === "settings") return;
    openedFrom.current = route;
    setSettingsQuery("");
  }, [route]);

  // What the parts drawn again only when what they show changes (Keyed, the session's screen, the sidebar's headings)
  // call: the same functions for the app's life, which do what the app's latest drawing says (4rtofl/Gasho.Web#310).
  const drawing = useRef<AppLatest>(null!);
  const stable = useMemo(
    () => ({
      openLaunch: (initial?: LaunchInitial) => drawing.current.openLaunch(initial),
      openDrawer: () => drawing.current.openDrawer(),
      launchIn: (w: SessionListWorktree, agent?: AgentKind, account?: string) => drawing.current.launchIn(w, agent, account),
      moveTo: (step: 1 | -1) => drawing.current.moveTo(step),
      removeOpen: () => drawing.current.removeOpen(),
      pickRepos: (keys: string[]) => drawing.current.pickRepos(keys),
      pickGrouping: (key: string | undefined) => drawing.current.pickGrouping(key),
      togglePalette: () => setPaletteOpen((o) => !o),
      openRepos: () => setReposOpen(true),
      openClone: () => setCloneOpen(true),
    }),
    [],
  );

  if (auth === "checking") return <Centered>読み込み中…</Centered>;
  if (auth === "unreachable") return <Centered>Gasho サーバーにつながりません。再試行しています…</Centered>;
  if (auth === "unregistered") return <PairView />;

  const homeKinds = server?.homeNotificationKinds;
  const unread = notifications.filter((n) => !n.read && notificationShown(n, machines, homeKinds)).length;
  const unreadOnes = unreadSessions(notifications, homeKinds);
  // The worktrees of all working servers in one list: the one used last first, then those without sessions, or as held,
  // then in the order they were dragged into (worktrees that got their first session since then come first).
  const byId = new Map(allWorktrees.map((w) => [w.id, w]));
  const worktrees = arrangeSessions(arrangeSessions([...byId.keys()], heldWorktreeOrder), worktreeOrder).flatMap((id) => byId.get(id) ?? []);
  // Narrowed to the repositories picked.
  const listed = narrowWorktrees(worktrees, narrowed);
  const openSession =
    route.name === "session" ? machines.find((m) => m.id === route.machine)?.sessions.find((s) => s.sessionId === route.sessionId) : undefined;
  // The worktree whose row is the open one (a folded category of a grouping still shows it).
  const openWorktree =
    route.name === "session"
      ? openSession
        ? worktreeId(route.machine, openSession)
        : undefined
      : route.name === "worktree"
        ? worktreeKey(route.machine, route.path)
        : undefined;
  // The plugins' sidebar items: between ホーム and 端末, in the plugins' order. Each opens a page of its plugin.
  const pluginItems = entries.flatMap((e) => (e.plugin ? [{ id: e.id, label: e.label, icon: e.icon, badge: badges.get(e.id), plugin: e.plugin.id, page: e.plugin.page }] : []));
  // A list narrowed to other repositories would not show the one just cloned.
  const showCloned = (machine: string, path: string) => {
    if (narrowed.length > 0) setRepoKeys([...repoKeys, worktreeKey(machine, path)]);
  };
  const openLaunch = (initial?: LaunchInitial) => {
    setLaunchInitial(initial);
    setLaunchOpen(true);
  };

  // The plugin's categories, in the order dragged into (or held), each with its sessions as rows.
  const categories = listMode.kind === "plugin" ? arrangeCategories(listMode.categories, listPrefs, heldOrder, movedKeys(machines)) : [];
  // The grouping's categories of the worktrees, in the order dragged into, or as held.
  const worktreeCategories =
    groupings.mode.kind === "grouped"
      ? arrangeWorktreeCategories(
          withMoves(groupings.mode.categories, moves, shownGrouping),
          groupingPrefs,
          heldWorktrees?.grouping === shownGrouping ? heldWorktrees : null,
        )
      : [];
  // While the pointer is over the list (on a phone, while the drawer is open), the order shown stays: the time a
  // session was last used changes as Claude works, and its row would move away from under the pointer. A grouping's
  // worktrees also stay in the categories they showed in: their state, and with it their category, changes as Claude
  // works. What shows while waiting for the categories is not held.
  const holdList = (on: boolean) => {
    setHeldWorktreeOrder(on ? worktrees.map((w) => w.id) : undefined);
    setHeldOrder(on ? holdOrder(categories) : null);
    setHeldWorktrees(on && shownGrouping && groupings.mode.kind === "grouped" ? holdWorktreeList(shownGrouping, worktreeCategories) : null);
  };
  const openKey = route.name === "session" ? sessionKey(route.machine, route.sessionId) : undefined;
  const shownByKey = new Map(machines.flatMap((m) => listedSessions(m).map((s) => [sessionKey(m.id, s.sessionId), { m, s }] as const)));
  const listWorktrees = new Map(listContext.worktrees.map((w) => [w.key, w]));
  const folded = new Set(listPrefs.folded ?? []);
  // "＋" of a category: a session in its worktree's folder, at once (as the "＋" after a worktree's tabs). When it does
  // not start (Claude Code asks whether to trust the folder, say), "新しいセッション" opens for that folder and tells why.
  // Once another page was opened meanwhile, neither opens: the top of the screen tells why it did not start.
  const defaultAgent = server?.defaultAgent;
  const marks = showsAgents(machines);
  const launchIn = async (w: SessionListWorktree, agent = launchAgentFor(w.machine, defaultAgent), account?: string) => {
    if (launchingIn) return;
    setLaunchingIn(w.key);
    const id = beginWorktreeLaunch();
    const r = await launchSession(w.machine.id, { cwd: w.path, agent, account });
    const shown = endWorktreeLaunch(id);
    setLaunchingIn(undefined);
    if (r.ok && r.sessionId) {
      const started: Route = { name: "session", machine: w.machine.id, sessionId: r.sessionId };
      // The page of a worktree without sessions goes to the one started there by itself, before the answer (WorktreeView).
      if (!shown && pageOf(parseHash(location.hash)) !== pageOf(started)) return;
      setMobileOpen(false);
      if (r.warning) showNotice(r.warning);
      if (shown) go(started);
      return;
    }
    const why = r.error ?? "起動できませんでした。";
    if (!shown) {
      const worktree = byId.get(w.key);
      showNotice(`「${worktree ? worktreeTitle(worktree) : w.path}」の新しいセッション：${why}`);
      return;
    }
    openLaunch({ machine: w.machine.id, folder: w.path, agent, account, ...(r.needsTrust ? { trust: r.trustWarnings ?? [] } : { error: why }) });
  };
  // The "＋" of a category: it starts the default agent, and its menu picks another.
  const launchAction = (title: string, target: SessionListWorktree): SidebarAction => ({
    label: launchTitle(target.machine, defaultAgent, `${title} で新しいセッションを起動`),
    icon: launchingIn === target.key ? <LoaderCircle className="animate-spin" /> : <Plus />,
    onClick: () => void stable.launchIn(target),
    wrap: (button) => (
      <LaunchMenu machine={target.machine} onPick={(agent, account) => void stable.launchIn(target, agent, account)}>
        {button}
      </LaunchMenu>
    ),
  });
  // A session's row, as the sidebar's list of sessions had them: its state, its name, waiting or offline, the work it
  // runs in the background, and its menu (rename, fork, remove).
  const sessionRow = (row: ListedSession): SidebarItem[] => {
    const found = shownByKey.get(row.key);
    if (!found) return [];
    const { m, s } = found;
    const background = m.connected ? (s.background?.length ?? 0) : 0;
    const account = otherAccount(m, s);
    const dot = sessionDot(m, s, unreadOnes);
    // The menu reads the session when it opens (the row is not drawn again for what it does not show).
    const shows: RowShows = { dot, mark: { agent: marks ? sessionAgent(s) : undefined, account, background } };
    return [
      withRowKey({
        id: row.key,
        label: sessionLabel(s),
        description: row.description,
        icon: <StatusDot {...dot} />,
        badge: !m.connected ? "オフライン" : s.status === "waiting" ? "確認" : undefined,
        mark:
          background || marks || account ? (
            <span className="flex items-center gap-1">
              {marks && <AgentMark agent={sessionAgent(s)} />}
              {account && <AccountMark account={account} />}
              {background > 0 && (
                <LoaderCircle role="img" aria-label={`バックグラウンドで ${background} 件実行中`} className="size-3 animate-spin text-sky-400 motion-reduce:animate-none">
                  <title>{`バックグラウンドで ${background} 件実行中`}</title>
                </LoaderCircle>
              )}
            </span>
          ) : undefined,
        wrap: (button: ReactElement) => (
          <SessionContextMenu machine={m} session={s} onPick={setSessionAction}>
            {button}
          </SessionContextMenu>
        ),
      }, shows),
    ];
  };
  const groups: SidebarGroup[] = categories.map((c) => {
    const isFolded = folded.has(c.id);
    const waiting = c.sessions.filter((row) => {
      const found = shownByKey.get(row.key);
      return found?.m.connected && found.s.status === "waiting";
    }).length;
    const target = c.launch ? listWorktrees.get(c.launch) : undefined;
    const canLaunch = target !== undefined && target.machine.connected && target.machine.canLaunch === true;
    return withHeadingKey({
      id: c.id,
      title: c.title,
      description: c.description,
      hint: c.hint,
      // Folded, a category still tells that a session in it waits for an answer.
      badge: isFolded && waiting > 0 ? `確認 ${waiting}` : undefined,
      icon: <FolderGit2 />,
      action: canLaunch ? launchAction(c.title, target) : undefined,
      folded: isFolded,
      onFoldedChange: (f) => changeListPrefs((p) => withFolded(p, c.id, f)),
      // Folded, only the open session's row shows (where the person is).
      items: shownSessions(c, isFolded, openKey).flatMap(sessionRow),
      sort: isFolded ? undefined : { onReorder: (keys) => changeListPrefs((p) => withSessionOrder(p, c.id, keys, categories.map((x) => x.id))) },
    }, { actionMenu: canLaunch ? launchMenuKey(target.machine) : undefined });
  });

  // A grouping's categories show in place of the rows (none yet while waiting for them); the order dragged into and
  // "最後に使った順に戻す" are then the grouping's.
  const grouped = groupings.mode.kind !== "flat";
  const groupingFolded = new Set(groupingPrefs.folded ?? []);
  // The worktrees nested under those they were started from: in Gasho's list, and in a grouping's categories, where a
  // child shows in its parent's category. A folded parent still shows the way to the open worktree.
  const flatTree = nestWorktrees(
    listed.map((w) => w.id),
    parents,
  );
  const categoryTree = nestCategories(
    worktreeCategories.map((c) => ({ id: c.id, keys: c.worktrees.flatMap((w) => (byId.has(w.key) ? [w.key] : [])) })),
    parents,
  );
  const children = grouped ? categoryTree.children : flatTree.children;
  const foldedParents = new Set(nesting.folded);
  const nestedShown = (key: string): string[] => (foldedParents.has(key) ? shownWhileFolded(key, children, openWorktree) : (children.get(key) ?? []));
  const allUnder = (key: string): string[] => (children.get(key) ?? []).flatMap((k) => [k, ...allUnder(k)]);
  const shownUnder = (key: string): string[] => nestedShown(key).flatMap((k) => [k, ...shownUnder(k)]);
  // The grouping's descriptions of the rows, which a child takes to its parent's category.
  const lines = new Map(worktreeCategories.flatMap((c) => c.worktrees.map((w) => [w.key, w.description] as const)));
  // Each category's rows (its own and the children under them), and those that show: folded, only the open worktree's
  // (where the person is), as it is, not under its parent.
  const categoryRows = worktreeCategories.map((c) => {
    const isFolded = groupingFolded.has(c.id);
    const roots = categoryTree.roots.get(c.id) ?? [];
    const rows = roots.flatMap((k) => [k, ...allUnder(k)]).flatMap((k) => byId.get(k) ?? []);
    return { c, isFolded, roots, rows, shown: rows.filter((w) => !isFolded || w.id === openWorktree) };
  });
  // The worktrees' rows in the order they show, and those of them selected together (a menu or a drag of one of them
  // does the same to all, when they are several).
  const shownRows = grouped
    ? categoryRows.flatMap((x) => (x.isFolded ? x.shown.map((w) => w.id) : x.roots.flatMap((k) => [k, ...shownUnder(k)])))
    : flatTree.roots.flatMap((k) => [k, ...shownUnder(k)]);
  const selection = shownRows.filter((id) => selectedRows.has(id));
  const selectedShown = new Set(selection);
  const together = selection.length > 1 ? selection.flatMap((id) => byId.get(id) ?? []) : undefined;
  // A row pressed with Shift: the rows from the one pressed last without it (or the open one) to it are selected.
  const selectRange = (id: string) => {
    const start = [rangeStart.current, openWorktree].find((x) => x !== undefined && shownRows.includes(x)) ?? id;
    rangeStart.current = start;
    const [a, b] = [shownRows.indexOf(start), shownRows.indexOf(id)].sort((x, y) => x - y);
    setSelectedRows(new Set(shownRows.slice(a, b! + 1)));
  };

  // A worktree's row, in Gasho's list and in a grouping's categories: its state (a bell in its place while a session
  // has a notification not read), its name (the one given to it, whose branch the tooltip tells, or its branch), the
  // line under it (its repository, and its working server when there are several, unless the grouping gave another or
  // none), whether it waits for an answer or is offline, and whether it is selected. Which agents run its sessions is
  // not told here: the sessions' tabs tell it.
  // What its dot shows, and the rows selected together whose menu is its (the menu reads them when it opens).
  const worktreeShows = (w: WorktreeSessions): RowShows & { dot: Dot } => {
    const dot = worktreeDot(w, unreadOnes);
    return together && selectedShown.has(w.id) ? { dot, selection: together.map((x) => x.id) } : { dot };
  };
  const worktreeRow = (w: WorktreeSessions, line?: string): SidebarItem => {
    const shows = worktreeShows(w);
    return withRowKey({
      id: w.id,
      label: worktreeTitle(w),
      tip: w.name ? worktreeOrigin(w) : undefined,
      description: line === undefined ? [w.repo, machines.length > 1 ? w.machine.name : undefined].filter(Boolean).join(" · ") || undefined : line || undefined,
      icon: <StatusDot {...shows.dot} />,
      badge: removingWorktrees.has(w.id)
        ? "削除中"
        : !w.machine.connected
          ? "オフライン"
          : w.sessions.some((s) => s.status === "waiting")
            ? "確認"
            : undefined,
      selected: selectedShown.has(w.id),
      onShiftClick: () => selectRange(w.id),
      wrap: (button: ReactElement) => (
        <WorktreeContextMenu worktree={w} selection={together && selectedShown.has(w.id) ? together : undefined} onPick={setWorktreeAction}>
          {button}
        </WorktreeContextMenu>
      ),
    }, shows);
  };
  const waits = (w: WorktreeSessions) => w.machine.connected && w.sessions.some((s) => s.status === "waiting");
  // A row with the rows nested under it. Folded, it tells that a worktree hidden under it waits for an answer.
  const treeRow = (w: WorktreeSessions): SidebarItem => {
    const row = worktreeRow(w, grouped ? lines.get(w.id) : undefined);
    const under = children.get(w.id);
    if (!under?.length) return row;
    const folded = foldedParents.has(w.id);
    const shown = new Set(shownUnder(w.id));
    const hiddenWaiting = folded && allUnder(w.id).some((k) => !shown.has(k) && byId.get(k) && waits(byId.get(k)!));
    const nest: SidebarNest = {
      items: nestedShown(w.id).flatMap((k) => {
        const c = byId.get(k);
        return c ? [treeRow(c)] : [];
      }),
      folded,
      onFoldedChange: (f) => foldParent(w.id, f),
    };
    return withRowKey({ ...row, badge: row.badge ?? (hiddenWaiting ? "確認" : undefined), nest }, worktreeShows(w));
  };
  const groupingWorktrees = new Map(groupingContext.worktrees.map((w) => [w.key, w]));
  const worktreeGroups: SidebarGroup[] = categoryRows.map(({ c, isFolded, roots, rows, shown }) => {
    const waiting = rows.filter(waits).length;
    const target = c.launch ? groupingWorktrees.get(c.launch) : undefined;
    const canLaunch = target !== undefined && target.machine.connected && target.machine.canLaunch === true;
    const repo = c.repo && { ...c.repo, title: c.title };
    return withHeadingKey({
      id: c.id,
      title: c.title,
      description: c.description,
      hint: c.hint,
      // Folded, a category still tells that a worktree in it waits for an answer.
      badge: isFolded && waiting > 0 ? `確認 ${waiting}` : undefined,
      icon: <FolderGit2 />,
      action: canLaunch ? launchAction(c.title, target) : undefined,
      folded: isFolded,
      onFoldedChange: (f) => changeGroupingPrefs((p) => withFolded(p, c.id, f)),
      // A category that stands for a repository: its heading's menu takes it off the working server.
      wrap: repo
        ? (button: ReactElement) => (
            <RepoContextMenu repo={repo} onPick={setRepoAction}>
              {button}
            </RepoContextMenu>
          )
        : undefined,
      items: isFolded ? shown.map((w) => worktreeRow(w, lines.get(w.id))) : roots.flatMap((k) => byId.get(k) ?? []).map(treeRow),
      sort: isFolded
        ? undefined
        : { onReorder: (keys) => changeGroupingPrefs((p) => withSessionOrder(p, c.id, keys, worktreeCategories.map((x) => x.id))) },
    }, { actionMenu: canLaunch ? launchMenuKey(target.machine) : undefined, menu: repo ? JSON.stringify(repo) : undefined });
  });
  // A row dropped in another category of a grouping with useOnMove, with the rows selected together when it is one of
  // them: they show there at once, where it was dropped, until the plugin's function settles for each; then the
  // plugin's categories decide (while the list is held, from when the pointer leaves it). When the function fails for
  // one, it goes back and the list tells why for a while.
  const moveRow = (m: SidebarMove) => {
    const move = groupings.move;
    if (!move || !shownGrouping) return;
    const grouping = shownGrouping;
    const categoryOf = (key: string) => worktreeCategories.find((c) => c.worktrees.some((w) => w.key === key))?.id;
    const { ids, moves: rows } = movesOfDrop(m, selection, categoryOf);
    const backTo = (r: { worktree: string; from: string }) =>
      Math.max(0, worktreeCategories.find((c) => c.id === r.from)?.worktrees.findIndex((w) => w.key === r.worktree) ?? 0);
    const keys = new Set(rows.map((r) => r.worktree));
    const pending = rows.map((r): PendingMove => ({ grouping, worktree: r.worktree, to: m.to }));
    changeGroupingPrefs((p) => withSessionOrder(p, m.to, ids, worktreeCategories.map((x) => x.id)));
    setMoves((prev) => [...prev.filter((x) => x.grouping !== grouping || !keys.has(x.worktree)), ...pending]);
    setHeldWorktrees((h) => (h?.grouping === grouping ? rows.reduce((held, r) => moveHeldWorktree(held, r.worktree, m.to, r.index), h) : h));
    setMoveError(undefined);
    const plugins = (id: string) => (id === OTHER_CATEGORY ? null : id);
    void (async () => {
      const failed: { label: string; reason: string }[] = [];
      // One after another, in the order they show (each `index` counts those before it), as the plugin may keep where
      // each goes in one value that every call changes.
      for (const [i, r] of rows.entries()) {
        try {
          await move({ worktree: r.worktree, from: plugins(r.from), to: plugins(m.to), index: r.index });
        } catch (e) {
          setHeldWorktrees((h) => (h?.grouping === grouping ? moveHeldWorktree(h, r.worktree, r.from, backTo(r)) : h));
          const w = byId.get(r.worktree);
          failed.push({ label: w ? worktreeTitle(w) : r.worktree, reason: e instanceof Error ? e.message : String(e) });
        }
        setMoves((prev) => prev.filter((x) => x !== pending[i]));
      }
      if (failed.length > 0) {
        setMoveError(`${failed.map((f) => `「${f.label}」`).join("")}を移せませんでした（${[...new Set(failed.map((f) => f.reason))].join("、")}）。`);
      }
    })();
  };
  const notices = [
    listMode.kind === "gasho" && listMode.failed ? `${listMode.failed} の一覧を出せないので、worktree を並べています（理由はプラグインの画面に）。` : undefined,
    groupings.mode.kind === "flat" && groupings.mode.failed
      ? `${groupings.mode.failed} の分け方を使えないので、worktree を分けずに並べています（理由はプラグインの画面に）。`
      : undefined,
    groupings.mode.kind === "grouped" ? moveError : undefined,
  ].filter(Boolean);
  const worktreeSection: SidebarSection = {
    // Shown even without worktrees, for its menu that registers the repositories. No "＋": the rows are worktrees, and
    // a "＋" there reads as adding one. A session starts from a worktree's tabs, or from "新しいセッション" at home.
    title: narrowed.length > 0 ? `worktree · ${narrowed.map((r) => r.name).join("、")}` : "worktree",
    notice: notices.length > 0 ? notices.join(" ") : undefined,
    secondaryAction: grouped
      ? hasOrder(groupingPrefs)
        ? { label: "最後に使った順に戻す", icon: <ListRestart />, onClick: () => changeGroupingPrefs(withoutOrder) }
        : undefined
      : worktreeOrder
        ? {
            label: "最後に使った順に戻す",
            icon: <ListRestart />,
            onClick: () => {
              setWorktreeOrder(undefined);
              // Held, the list would keep the order dragged into until the pointer leaves it.
              setHeldWorktreeOrder((held) => held && allWorktrees.map((w) => w.id));
            },
          }
        : undefined,
    // Drawn again only when what the menu shows changes: the repositories (with their working servers' names), those
    // picked, the groupings, and whether the worktrees are nested.
    tools: (
      <Keyed k={JSON.stringify([repos.map((r) => [r.key, r.name, r.machine.name]), narrowed.map((r) => r.key), machines.length > 1, groupings.options, groupings.picked ?? null, nesting.on, desktop])}>
        <RepoFilter
          choices={repos}
          picked={narrowed}
          onPick={stable.pickRepos}
          onRegister={stable.openRepos}
          machineNames={machines.length > 1}
          groupings={groupings.options}
          grouping={groupings.picked}
          onGroup={stable.pickGrouping}
          nested={nesting.on}
          onNest={setNesting}
          beside={desktop}
        />
        <CloneRepoButton onClick={stable.openClone} />
      </Keyed>
    ),
    sort: grouped
      ? undefined
      : {
          onReorder: (ids) => setWorktreeOrder((saved) => rememberSessions(reorderShown(worktrees.map((w) => w.id), ids), saved)),
        },
    items: grouped ? [] : flatTree.roots.flatMap((k) => byId.get(k) ?? []).map(treeRow),
    groups: grouped ? worktreeGroups : undefined,
    groupSort: grouped ? { onReorder: (ids) => changeGroupingPrefs((p) => withCategoryOrder(p, ids)) } : undefined,
    itemMove: grouped && groupings.move ? moveRow : undefined,
  };
  // The plugin's categories (none yet while waiting for it). The repositories need no narrowing there; registering
  // them stays.
  const categorySection: SidebarSection = {
    title: "セッション",
    action: { label: "新しいセッション", icon: <Plus />, onClick: () => openLaunch() },
    secondaryAction: hasOrder(listPrefs)
      ? { label: "最後に使った順に戻す", icon: <ListRestart />, onClick: () => changeListPrefs(withoutOrder) }
      : undefined,
    tools: <RegisterRepos onRegister={() => setReposOpen(true)} />,
    items: [],
    groups,
    groupSort: { onReorder: (ids) => changeListPrefs((p) => withCategoryOrder(p, ids)) },
  };
  // The items at the top of the sidebar, in their default order (lib/sidebar-items), each with its badge.
  const badgeOf = (id: string): string | number | undefined => {
    switch (id) {
      case "home":
        return unread || undefined;
      // gasho-daemon on a working server, or the Gasho server itself, can be updated.
      case "devices":
        return machines.some((m) => updateToTell(m, latest)) || hubUpdateToTell(server, latest) ? "更新" : undefined;
      // The plugins that the catalog has a newer version of, or no longer lists.
      case "plugins":
        return updateCount(plugins, catalog) + notInCatalog(plugins, catalog).size || undefined;
      default:
        return badges.get(id);
    }
  };
  // ホーム, the plugins' items, 端末, プラグイン and 自動処理 (4rtofl/Gasho.Epic#251), in the order set; those put away
  // are left out, and 「その他のツール」 lists them.
  // Keyed as the rows of the list are: drawn again only when their name, icon or badge changes.
  const topItems = new Map(entries.map((e): [string, SidebarItem] => [e.id, withRowKey({ id: e.id, label: e.label, icon: e.icon, badge: badgeOf(e.id) }, { icon: elementKey(e.icon) })]));
  const { arranged, hidden } = sidebarLayout([...topItems.keys()], sidebarPrefs);
  const settingsItems: SidebarItem[] = [
    withRowKey({ id: "settings", label: "設定", icon: <Settings /> }, { icon: "settings" }),
    // A phone's: a computer has the アカウント button at the sidebar's foot.
    ...(desktop
      ? []
      : [
          withRowKey(
            { id: "accounts", label: "アカウント", icon: <CircleUserRound />, badge: needsLoginUnified(machines) ? "要ログイン" : undefined },
            { icon: "accounts" },
          ),
        ]),
  ];
  // A pick of its dropdown (which closes itself) closes a phone's drawer too.
  const pickMore = (open: () => void) => {
    setMobileOpen(false);
    open();
  };
  const moreItems: SidebarItem[] =
    hidden.length === 0
      ? []
      : [
          {
            id: MORE_TOOLS,
            label: "その他のツール",
            icon: <Ellipsis />,
            badge: totalBadge(hidden.map((id) => topItems.get(id)?.badge)),
            opensMenu: true,
            wrap: (button) => (
              <MoreToolsMenu
                items={hidden.map((id) => {
                  const item = topItems.get(id)!;
                  const plugin = entries.find((e) => e.id === id)?.plugin;
                  return { id, label: item.label, icon: item.icon, badge: item.badge, note: plugin ? `${plugin.name} プラグイン` : "" };
                })}
                onPick={(id) => pickMore(() => openItem(id))}
                onSettings={() => pickMore(() => go({ name: "settings", category: "sidebar" }))}
                side={desktop ? "right" : "bottom"}
              >
                {button}
              </MoreToolsMenu>
            ),
          },
        ];
  // The Reactions (4rtofl/Gasho.Epic#823), between the items and the worktrees: their AvatarStack, or one icon in the
  // icon-only sidebar. Its title opens the Reactions screen; the button at its row's right end folds the AvatarStack
  // away (4rtofl/Gasho.Epic#950), as this browser keeps it.
  const reactionsSection: SidebarSection | undefined = reactions
    ? {
        title: "Reactions",
        onTitleClick: () => go({ name: "automations" }),
        titleCurrent: route.name === "automations",
        items: [{ id: "automations", label: "Reactions", icon: <ReactionsIcon /> }],
        body: <ReactionsStack onOpen={() => setMobileOpen(false)} />,
        folded: reactionsFolded,
        onFoldedChange: foldReactions,
      }
    : undefined;
  const sections: SidebarSection[] = [
    { items: [...arranged.filter((id) => !hidden.includes(id)).map((id) => topItems.get(id)!), ...moreItems, ...settingsItems] },
    ...(reactionsSection ? [reactionsSection] : []),
    listMode.kind === "gasho" ? worktreeSection : categorySection,
  ];
  const activeId =
    route.name === "session"
      ? listMode.kind !== "gasho"
        ? sessionKey(route.machine, route.sessionId)
        : (openWorktree ?? "")
      : route.name === "worktree"
        ? worktreeKey(route.machine, route.path)
        : route.name === "plugin"
        ? (pluginItems.find((i) => i.plugin === route.plugin && i.page.id === route.page)?.id ?? "")
        : route.name;
  // A page put away in 「その他のツール」 shows that one as the open one.
  const shownActiveId = hidden.includes(activeId) ? MORE_TOOLS : activeId;
  // A row of the sidebar opened (pressed, moved to with ⌥⌘↑↓, or picked from ⌘K).
  const openItem = (id: string) => {
    if (id === "home" || id === "devices" || id === "settings" || id === "plugins" || id === "automations" || id === "accounts") return go({ name: id });
    const item = pluginItems.find((i) => i.id === id);
    if (item) return go({ name: "plugin", plugin: item.plugin, page: item.page.id, params: item.page.params ?? {} });
    // A session's row of the plugin's categories.
    const row = listMode.kind !== "gasho" ? shownByKey.get(id) : undefined;
    if (row) return go({ name: "session", machine: row.m.id, sessionId: row.s.sessionId });
    const w = worktrees.find((x) => x.id === id);
    if (!w) return;
    // Pressed without Shift: the rows selected together are let go, and a range starts from this one.
    rangeStart.current = w.id;
    setSelectedRows(new Set());
    const s = sessionToOpen(w);
    go(s ? { name: "session", machine: w.machine.id, sessionId: s.sessionId } : { name: "worktree", machine: w.machine.id, path: w.path });
  };
  // ⌥⌘↓ / ⌥⌘↑: the row under or over the open one in the sidebar's list, as it shows (the worktrees, or the sessions of
  // a plugin's categories), the first or the last from elsewhere. They stop at the list's ends.
  const listRows = listMode.kind === "gasho" ? shownRows : groups.flatMap((g) => g.items.map((i) => i.id));
  const rowFrom = (step: 1 | -1): string | undefined => {
    const at = listRows.indexOf(activeId);
    return at < 0 ? (step > 0 ? listRows[0] : listRows.at(-1)) : listRows[at + step];
  };
  const moveTo = (step: 1 | -1) => {
    const id = rowFrom(step);
    if (id) openItem(id);
  };
  // ⌥⌘W: the open session's removal, always asked first (a key is pressed by mistake more easily than its tab's ×).
  const openMachine = route.name === "session" ? machines.find((m) => m.id === route.machine) : undefined;
  const removable = openMachine && openSession?.managed ? { machine: openMachine, session: openSession } : undefined;
  const removeUnavailable = removable ? sessionActionsUnavailable(removable.machine) : "セッションを開いているときに使えます。";
  const removeOpen = () => {
    if (!removable) return;
    if (removeUnavailable) return showNotice(removeUnavailable);
    setSessionAction({ action: "remove", ...removable });
  };
  const toggleSidebar = () => {
    if (desktop) return setCollapsed(!collapsed);
    setMobileOpen(true);
    holdList(true);
  };
  // ⌘K: what can be done (each with its shortcut), the pages, the worktrees and the sessions, to be found by their names.
  const apple = appleBrowser();
  const rowsAre = listMode.kind === "gasho" ? "の worktree " : "のセッション";
  const paletteItems: CommandPaletteItem[] = [
    {
      id: "sidebar",
      group: "操作",
      label: desktop && !collapsed ? "サイドバーを畳む" : "サイドバーを開く",
      icon: <PanelLeft />,
      keys: shortcutKeys("sidebar", apple),
      run: toggleSidebar,
    },
    {
      id: "next",
      group: "操作",
      label: `1 つ下${rowsAre}へ移る`,
      icon: <ArrowDown />,
      keys: shortcutKeys("next", apple),
      unavailable: rowFrom(1) ? undefined : `サイドバーの一番下${rowsAre}です。`,
      run: () => moveTo(1),
    },
    {
      id: "previous",
      group: "操作",
      label: `1 つ上${rowsAre}へ移る`,
      icon: <ArrowUp />,
      keys: shortcutKeys("previous", apple),
      unavailable: rowFrom(-1) ? undefined : `サイドバーの一番上${rowsAre}です。`,
      run: () => moveTo(-1),
    },
    {
      id: "remove",
      group: "操作",
      label: "開いているセッションを削除…",
      icon: <Trash2 />,
      keys: shortcutKeys("remove", apple),
      unavailable: removeUnavailable,
      run: removeOpen,
    },
    { id: "launch", group: "操作", label: "新しいセッション…", icon: <Plus />, run: () => openLaunch() },
    { id: "repos", group: "操作", label: "リポジトリを登録・解除…", icon: <FolderGit2 />, run: () => setReposOpen(true) },
    { id: "clone", group: "操作", label: "リポジトリを clone…", icon: <BookOpen />, run: () => setCloneOpen(true) },
    // Those put away in 「その他のツール」 too, in the order set.
    ...[...arranged.map((id) => topItems.get(id)!), ...(reactionsSection?.items ?? []), ...settingsItems].map((i) => ({
      id: `page:${i.id}`,
      group: "ページ",
      label: i.label,
      icon: i.id === "automations" && reactions ? <Smile /> : i.icon,
      run: () => openItem(i.id),
    })),
    ...worktrees.map((w) => ({
      id: `worktree:${w.id}`,
      group: "worktree",
      label: worktreeTitle(w),
      description: [w.repo, machines.length > 1 ? w.machine.name : undefined, w.name ? worktreeOrigin(w) : undefined].filter(Boolean).join(" · ") || undefined,
      icon: <StatusDot {...worktreeDot(w, unreadOnes)} />,
      run: () => openItem(w.id),
    })),
    ...ownWorktrees.flatMap((w) =>
      w.sessions.map((s) => ({
        id: `session:${sessionKey(w.machine.id, s.sessionId)}`,
        group: "セッション",
        label: sessionLabel(s),
        description: [worktreeTitle(w), machines.length > 1 ? w.machine.name : undefined].filter(Boolean).join(" · "),
        icon: <StatusDot {...sessionDot(w.machine, s, unreadOnes)} />,
        run: () => go({ name: "session", machine: w.machine.id, sessionId: s.sessionId }),
      })),
    ),
  ];

  const panel = route.name === "session" ? route.panel : undefined;
  // The main screen and a panel that threw while drawing are drawn again once another screen or panel opens.
  const shown = hrefOf(route);
  // A panel of a plugin's page (P19), shown as a session's panel is.
  const pagePanel = route.name === "plugin" ? route.panel : undefined;
  const closePagePanel = () => {
    if (route.name === "plugin") go({ name: "plugin", plugin: route.plugin, page: route.page, params: route.params }, { replace: true });
  };
  // The session on a phone's screen (not while one of its panels takes the screen): the top bar shows its name and
  // state, and its header leaves them out (see SessionView), so the two bars become one.
  const onScreen = route.name === "session" && !panel && openSession?.managed ? openSession : undefined;
  const onScreenMachine = onScreen && machines.find((m) => m.id === (route.name === "session" ? route.machine : ""));
  drawing.current = {
    openLaunch,
    openDrawer: () => {
      setMobileOpen(true);
      holdList(true);
    },
    launchIn,
    moveTo,
    removeOpen,
    pickRepos: setRepoKeys,
    pickGrouping: groupings.pick,
  };

  return (
    // On an iPhone, the screen's edges are kept clear of its notch and status bar (--safe-*, index.css): the sidebar
    // keeps its own side, this the right and, below the sidebar's width, the left.
    <div className="flex h-dvh overflow-hidden bg-background pr-(--safe-right) pl-(--safe-left) text-foreground md:pl-0">
      {own ? null : inSettings ? (
        <SettingsSidebar onBack={() => go(openedFrom.current)} collapsed={collapsed} onCollapsedChange={setCollapsed} footer={<AccountsButton />} />
      ) : (
        <Sidebar
          sections={sections}
          activeId={shownActiveId}
          onActiveChange={openItem}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          mobileOpen={mobileOpen}
          onMobileOpenChange={(open) => {
            setMobileOpen(open);
            holdList(open);
          }}
          onPointerInside={(inside) => {
            if (inside || !mobileOpen) holdList(inside);
          }}
          header={
            <Keyed k={String(gassho !== null)}>
              <Brand away={gassho !== null} onGassho={setGassho} />
            </Keyed>
          }
          footer={
            desktop ? (
              <Keyed k="">
                <AccountsButton />
              </Keyed>
            ) : undefined
          }
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col pt-(--safe-top)">
        {/* The Gasho server serves a new build of the screen, and this page did not reload itself: something is being written in it. */}
        {outdated && (
          <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs md:px-4">
            <span className="min-w-0 flex-1 text-amber-200">
              Gasho が新しいバージョンになりました。書きかけの文やファイルを送るか写してから、読み込み直してください（読み込み直すと、書きかけは消えます）。
            </span>
            <button type="button" onClick={reloadToNewBuild} className="shrink-0 rounded-md border border-amber-500/40 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/10">
              読み込み直す
            </button>
          </div>
        )}
        {/* gasho-hub and this screen do not go together (lib/protocol-range.ts): the 端末 screen still works, to update either. */}
        {protocolMismatch && (
          <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs md:px-4">
            <span className="min-w-0 flex-1 text-amber-200">{MISMATCH_TEXT[protocolMismatch]}</span>
            {!(route.name === "devices" && route.section === "updates") && (
              <button
                type="button"
                onClick={() => go({ name: "devices", section: "updates" })}
                className="shrink-0 rounded-md border border-amber-500/40 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/10"
              >
                端末の画面を開く
              </button>
            )}
          </div>
        )}
        {notice && (
          <div role="status" className="flex shrink-0 items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs md:px-4">
            <span className="min-w-0 flex-1 text-amber-200">{notice}</span>
            <button type="button" onClick={() => showNotice(undefined)} aria-label="閉じる" className="grid size-6 shrink-0 place-items-center rounded-md text-amber-100 hover:bg-amber-500/10">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {!own && (
          // Drawn again only when what it shows changes: the panel's place, the session's name and state, the connection.
          <Keyed
            k={JSON.stringify([
              !desktop && Boolean(panel || pagePanel),
              onScreen && onScreenMachine ? [sessionLabel(onScreen), onScreenMachine.connected, shownStatus(onScreen), onScreen.hibernation ?? null] : null,
              connected,
            ])}
          >
            <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border px-3 py-1 md:hidden">
              <SidebarTrigger onClick={stable.openDrawer} />
              {!desktop && (panel || pagePanel) ? (
                <div ref={setPanelBar} className="flex min-w-0 flex-1 items-center gap-2" />
              ) : onScreen && onScreenMachine ? (
                <>
                  <h1 className="min-w-0 truncate text-sm font-semibold">{sessionLabel(onScreen)}</h1>
                  <SessionState connected={onScreenMachine.connected} session={onScreen} />
                </>
              ) : (
                <span className="flex items-center gap-1.5 font-semibold">
                  <span aria-hidden className="font-emoji">
                    {LOGO}
                  </span>
                  Gasho
                </span>
              )}
              {/* The connection shows in a session's footer (SessionFooter); here only while it is down. */}
              {!connected && <span className="ml-auto shrink-0 text-xs text-red-400">再接続中…</span>}
              {onScreen && <SessionHeaderToggle className={cn("-mr-1", connected && "ml-auto")} />}
            </header>
          </Keyed>
        )}
        {!own && desktop && route.name === "plugin" && <PopoutBar plugin={route.plugin} page={route.page} params={route.params} />}
        <div className="relative flex min-h-0 flex-1">
          {/* layoutScroll: the home screen's tiles slide to new places inside it, also while it scrolls. relative: an
              absolutely placed element with no placed parent of its own (an sr-only status line) is placed in here and
              scrolls with the screen. Otherwise it is placed on the page and makes the page longer than the window. */}
          <motion.main ref={main} layoutScroll className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PartBoundary what="この画面" resetKey={shown}>
              {route.name === "home" && <HomeView />}
              {route.name === "devices" && <DevicesView />}
              {route.name === "settings" && <SettingsView />}
              {route.name === "plugins" && <PluginsView />}
              {route.name === "automations" && (reactions ? <ReactionsView route={route} /> : <AutomationsView />)}
              {route.name === "accounts" && <AccountsView />}
              {/* The page stays where it is while its panel opens beside it, so it keeps its state and its scroll. */}
              {route.name === "plugin" && (desktop || !pagePanel) && <PluginPageView plugin={route.plugin} page={route.page} params={route.params} />}
              {route.name === "plugin" && !desktop && pagePanel && (
                <PanelBarContext.Provider value={panelBar}>
                  <PartBoundary what="パネル" resetKey={shown}>
                    <PluginPagePanelView plugin={route.plugin} panel={pagePanel} docked={false} onClose={closePagePanel} />
                  </PartBoundary>
                </PanelBarContext.Provider>
              )}
              {route.name === "worktree" && (
                <WorktreeView
                  key={worktreeKey(route.machine, route.path)}
                  worktree={worktrees.find((w) => w.id === worktreeKey(route.machine, route.path))}
                  view={route.view}
                  onSessionAction={setSessionAction}
                  onAskTrust={openLaunch}
                />
              )}
              {route.name === "session" && (desktop || !panel) && (
                <SessionView
                  key={`${route.machine}/${movedTo ?? route.sessionId}`}
                  machine={route.machine}
                  sessionId={movedTo ?? route.sessionId}
                  panel={panel}
                  onSessionAction={setSessionAction}
                  onAskTrust={stable.openLaunch}
                />
              )}
              {route.name === "session" && !desktop && panel && (
                <PanelBarContext.Provider value={panelBar}>
                  <PartBoundary what="パネル" resetKey={shown}>
                    <PanelView machine={route.machine} sessionId={movedTo ?? route.sessionId} panel={panel} docked={false} />
                  </PartBoundary>
                </PanelBarContext.Provider>
              )}
            </PartBoundary>
          </motion.main>
          {route.name === "plugin" && desktop && pagePanel && (
            <DockedPanel>
              <PartBoundary what="パネル" resetKey={shown}>
                <PluginPagePanelView key={`${route.plugin}/${route.page}`} plugin={route.plugin} panel={pagePanel} docked onClose={closePagePanel} />
              </PartBoundary>
            </DockedPanel>
          )}
          {route.name === "session" && desktop && panel && (
            <DockedPanel>
              <PartBoundary what="パネル" resetKey={shown}>
                <PanelView machine={route.machine} sessionId={movedTo ?? route.sessionId} panel={panel} docked />
              </PartBoundary>
            </DockedPanel>
          )}
        </div>
      </div>
      {!own && (
        <>
          <Keyed k="">
            <PluginBadgeProbes />
          </Keyed>
          <PluginSessionListProbe ctx={listContext} />
          <PluginWorktreeGroupingProbe ctx={groupingContext} off={listMode.kind !== "gasho"} />
        </>
      )}
      <Keyed k={whileOpen(sessionAction !== null)}>
        <SessionActionDialog
          request={sessionAction}
          onClose={() => setSessionAction(null)}
          rowAfter={
            listMode.kind === "plugin"
              ? (machine, sessionId) => {
                  const next = rowAfterRemoval(categories, sessionKey(machine, sessionId));
                  return next && { machine: next.machine, sessionId: next.sessionId };
                }
              : undefined
          }
        />
      </Keyed>
      <Keyed k={whileOpen((worktreeAction ?? worktreeAsks[0] ?? null) !== null)}>
        <WorktreeActionDialog
          request={worktreeAction ?? worktreeAsks[0] ?? null}
          onClose={() => (worktreeAction ? setWorktreeAction(null) : setWorktreeAsks((asks) => asks.slice(1)))}
          onAsk={(request) => setWorktreeAsks((asks) => [...asks, request])}
        />
      </Keyed>
      {!own && (
        <>
          <Keyed k="">
            <Shortcuts on={{ palette: stable.togglePalette, next: () => stable.moveTo(1), previous: () => stable.moveTo(-1), remove: stable.removeOpen }} />
          </Keyed>
          {/* Closed, it shows nothing of the screen: its items are drawn once it opens, the latest. */}
          <Keyed k={whileOpen(paletteOpen)}>
            <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
          </Keyed>
        </>
      )}
      <Keyed k={whileOpen(repoAction !== null)}>
        <RepoActionDialog request={repoAction} onClose={() => setRepoAction(null)} />
      </Keyed>
      <Keyed k={whileOpen(launchOpen)}>
        <LaunchDialog
          open={launchOpen}
          initial={launchInitial}
          onClose={() => {
            setLaunchOpen(false);
            setLaunchInitial(undefined);
          }}
          onLaunched={() => setMobileOpen(false)}
        />
      </Keyed>
      <Keyed k={whileOpen(reposOpen)}>
        <ReposDialog open={reposOpen} onClose={() => setReposOpen(false)} />
      </Keyed>
      <Keyed k={whileOpen(cloneOpen)}>
        <ClonePalette
          open={cloneOpen}
          onClose={() => setCloneOpen(false)}
          onCloned={showCloned}
          onStartSession={(machine, folder) => openLaunch({ machine, folder })}
        />
      </Keyed>
      {/* Out of the sidebar: its events do not reach the drawer, and closing the drawer does not take it away. */}
      {gassho && <GasshoOverlay from={gassho} logo={LOGO} href={SITE_URL} onClose={() => setGassho(null)} />}
      <PluginNotices />
    </div>
  );
}
