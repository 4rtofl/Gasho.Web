// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the views of plugins' components go on Gasho's screen: pages and their panels, session panels and the header's
// items that open them, a worktree's tabs and their screens, the end of a session's conversation and of the latest
// reply's card, the line under its chat box and its footer, the popup by text selected in Claude's answers, the view of
// a file and of an attached one, the home screen's tiles, and the settings. They are drawn from trees (plugins/views.tsx,
// plugins/hub-views.tsx): no code of a plugin runs here.
import { Popover as RadixPopover } from "radix-ui";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { MachineInfo, PluginInfo, PluginSettingSpec, PluginUiEvent, SessionInfo } from "@gasho/protocol";
import { SidePanel } from "@/components/side-panel";
import { AccordionSection } from "@/components/ui/unfold-accordion";
import { ABSORBED_NOTE, isAbsorbed } from "@/lib/absorbed-plugins";
import { sessionAgent } from "@/lib/agents";
import { SELECTION_POPUP_ATTR, type TrackedSelection } from "@/lib/answer-selection";
import { go, hrefOf, pageOf, useRoute, type PagePanel, type Route, type SessionPanel, type WorktreeView } from "@/lib/route";
import type { WorktreeSessions } from "@/lib/sessions";
import { setSettingsSectionOpen, useSettingsSectionOpen } from "@/lib/settings-sections";
import { useAppSelector } from "@/lib/store";
import { composing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { viewerShows } from "./definition";
import { oldKind } from "./old";
import { PluginScopeContext, usePluginInfo } from "./scope";
import { useSettingOf } from "./settings";
import { Tile as TileFrame, type TileSize } from "./tile";
import { wasmApiAtLeast } from "./app-info";
import { useContribution } from "./contributions";
import { contributed } from "./contributed";
import { hubRuns, HubViewPart, useHubView, useHubViews, whyNoHubView, type HubView } from "./hub-views";
import { FullPage, TreeView, type ViewFrame } from "./tree";
import { ToneIcon, TreeIcon } from "./tree/icons";
import { TITLE } from "./tree/looks";
import { readTree } from "./tree/read";
import { DaemonViewPart, useAnyDaemonViews, useDaemonViews, useSessionLine, whyStill, type DaemonView } from "./views";

// ---- scope ----

export function PluginScope({ id, children }: { id: string; children: ReactNode }) {
  return <PluginScopeContext.Provider value={id}>{children}</PluginScopeContext.Provider>;
}

// ---- pages (P2) ----

/** The arguments of a page: the query of its URL. */
type Params = Record<string, string>;

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl p-6 text-sm text-muted-foreground">
      <h1 className="mb-2 text-xl font-semibold tracking-tight text-foreground">{title}</h1>
      {children}
    </div>
  );
}

const toPlugins = (
  <a href={hrefOf({ name: "plugins" })} className="underline underline-offset-2 hover:text-foreground">
    プラグインの画面
  </a>
);

/** The places a link opens a view in, and what is said of one the plugin does not have. */
const NOT_THERE = { page: "このページはありません。", pagePanel: "このパネルはありません。", sessionPanel: "このパネルはありません。", worktreeView: "この画面はありません。" };

/** What stands in the place of the view `id` that a link opens and nothing draws now: its title, and why. */
function useStill(plugin: string, place: keyof typeof NOT_THERE, id: string, machine?: string): { title: string; why: string } {
  const { info, synced } = useAppSelector((s) => ({ info: s.plugins.find((p) => p.id === plugin), synced: s.synced }));
  if (!info) return { title: plugin, why: synced ? "このプラグインは、Gasho サーバーに入っていません。" : "読み込み中…" };
  const { name, wasm } = info.manifest;
  if (!info.enabled) return { title: name, why: `${name} は無効になっています。` };
  const old = isAbsorbed(plugin) ? ABSORBED_NOTE : oldKind(info);
  if (old !== undefined) return { title: name, why: old };
  const view = contributed(info, place).find((c) => c.id === id);
  const title = view?.label ?? name;
  if (info.error && !info.hash) return { title, why: info.error };
  if (!view) return { title, why: wasm ? NOT_THERE[place] : CANNOT };
  const still = place === "page" || place === "pagePanel" ? whyNoHubView(info, view) : whyStill([machine !== undefined ? info.daemon?.[machine] : undefined]);
  return { title, why: still ?? CANNOT };
}
const CANNOT = "読み込めません。";

export function PluginPageView({ plugin, page, params }: { plugin: string; page: string; params: Params }) {
  const tree = useHubView("page", plugin, page);
  if (tree) return <TreePage key={`${plugin}/${page}`} view={tree} params={params} />;
  return <NoPage plugin={plugin} page={page} />;
}

/** What the page `route` shows is known by: a page drawn from a tree stays the same one with other params. */
export function usePageKey(route: Route): string {
  const tree = useHubView("page", route.name === "plugin" ? route.plugin : "", route.name === "plugin" ? route.page : "");
  return tree && route.name === "plugin" ? pageOf({ name: "plugin", plugin: route.plugin, page: route.page, params: {} }) : pageOf(route);
}

/** What is before the title of a head: the way back, and the icon. */
const beforeTitle = (head: ViewFrame["head"]) =>
  head?.back || head?.icon ? (
    <span className="flex h-7 shrink-0 items-center gap-1.5">
      {head.back}
      {head.icon}
    </span>
  ) : undefined;

/**
 * The buttons of a page's head go under its title when that would not have its own width beside them (TITLE). The way
 * back and the icon stay beside the title.
 */
const HEAD_TITLE = cn("flex gap-x-2", TITLE.around);

/**
 * A page drawn from a tree, under the head the tree has, or the page's label. With the layout "full" it takes all of the
 * screen: a head of the tree is a line at its top, from one side to the other, and the label is only read out. The
 * margins around the view are those of another page, but for a split, which has its own (FullPage).
 */
function TreePage({ view, params }: { view: HubView; params: Params }) {
  const [frame, setFrame] = useState<ViewFrame>();
  const head = frame?.head;
  const label = view.view.label ?? view.info.manifest.name;
  if (view.view.layout === "full") {
    return (
      <div data-gasho-page="full" className="flex h-full min-h-0 flex-col">
        {head ? (
          <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-4 py-2">
            <div className={cn(HEAD_TITLE, "items-center")}>
              {beforeTitle(head)}
              <div className={TITLE.around}>
                <div className={TITLE.words}>
                  <h1 className="truncate text-sm font-semibold">{head.title}</h1>
                  {head.subtitle !== undefined && <p className="truncate text-xs text-muted-foreground">{head.subtitle}</p>}
                </div>
              </div>
            </div>
            {head.actions}
          </header>
        ) : (
          <h1 className={frame?.empty ? "px-4 py-3 text-xl font-semibold tracking-tight" : "sr-only"}>{label}</h1>
        )}
        <div className="group/page min-h-0 flex-1 overflow-y-auto p-4 [container-type:size] md:p-6 has-[[data-margins]]:p-0">
          <FullPage.Provider value="page">
            <HubViewPart view={view} slot="page" params={params} onFrame={setFrame} />
          </FullPage.Provider>
        </div>
      </div>
    );
  }
  return (
    <div data-gasho-page="" className={cn("mx-auto flex max-w-5xl flex-col gap-6 p-4 md:p-6", frame?.fill && "h-full min-h-0")}>
      {head ? (
        <header className="flex shrink-0 flex-wrap items-start gap-x-2 gap-y-1">
          <div className={cn(HEAD_TITLE, "items-start")}>
            {beforeTitle(head)}
            <div className={TITLE.around}>
              <div className={TITLE.words}>
                <h1 className="text-xl font-semibold tracking-tight break-words">{head.title}</h1>
                {head.subtitle !== undefined && <p className="text-sm break-words text-muted-foreground">{head.subtitle}</p>}
              </div>
            </div>
          </div>
          {head.actions}
        </header>
      ) : (
        <h1 className="text-xl font-semibold tracking-tight">{label}</h1>
      )}
      <HubViewPart view={view} slot="page" params={params} onFrame={setFrame} />
    </div>
  );
}

/** A panel whose view is drawn from a tree: the head the tree has, or `label`, is the panel's. */
function TreePanel({ label, docked, onClose, backLabel, children }: { label: string; docked: boolean; onClose: () => void; backLabel?: string; children: (onFrame: (frame: ViewFrame | undefined) => void) => ReactNode }) {
  const [frame, setFrame] = useState<ViewFrame>();
  const head = frame?.head;
  return (
    <SidePanel
      title={head?.title ?? label}
      before={beforeTitle(head)}
      inside={head?.back !== undefined}
      subtitle={head?.subtitle}
      actions={head?.actions}
      wraps
      docked={docked}
      onClose={onClose}
      {...(backLabel !== undefined ? { backLabel } : {})}
    >
      {children(setFrame)}
    </SidePanel>
  );
}

function NoPage({ plugin, page }: { plugin: string; page: string }) {
  const { title, why } = useStill(plugin, "page", page);
  return <Still title={title} why={why} />;
}

/** In the place of a page or a worktree's screen that is not there. */
function Still({ title, why }: { title: string; why: string }) {
  return (
    <Notice title={title}>
      <p>{why}</p>
      <p className="mt-2">{toPlugins}で、入っているプラグインと、その状態を見られます。</p>
    </Notice>
  );
}

// ---- the panels of a page (P19) ----

/** A panel of a plugin's page (route `panel`): beside the page on a computer (`docked`), in its place on a phone. */
export function PluginPagePanelView({ plugin, panel, docked, onClose }: { plugin: string; panel: PagePanel; docked: boolean; onClose: () => void }) {
  const tree = useHubView("pagePanel", plugin, panel.id);
  if (tree) {
    return (
      <TreePanel key={`${plugin}/${panel.id}`} label={tree.view.label ?? tree.info.manifest.name} docked={docked} onClose={onClose} backLabel="戻る">
        {(onFrame) => <HubViewPart view={tree} slot="page-panel" params={panel.params} onFrame={onFrame} />}
      </TreePanel>
    );
  }
  return <NoPagePanel plugin={plugin} panel={panel} docked={docked} onClose={onClose} />;
}

function NoPagePanel({ plugin, panel, docked, onClose }: { plugin: string; panel: PagePanel; docked: boolean; onClose: () => void }) {
  const { title, why } = useStill(plugin, "pagePanel", panel.id);
  return (
    <SidePanel title={title} docked={docked} onClose={onClose} backLabel="戻る">
      <p className="text-sm text-muted-foreground">{why}</p>
    </SidePanel>
  );
}

// ---- session panels (P4) ----

export function PluginPanelView({ machine, sessionId, panel, docked, onClose }: { machine: string; sessionId: string; panel: SessionPanel; docked: boolean; onClose: () => void }) {
  const m = useAppSelector((st) => st.machines.find((x) => x.id === machine));
  const plugin = panel.plugin ?? "";
  const tree = useDaemonViews("sessionPanel", machine).find((v) => v.info.id === plugin && v.view.id === panel.id);
  const s = m?.sessions.find((x) => x.sessionId === sessionId);
  const line = useSessionLine(machine, sessionId);
  const { title, why } = useStill(plugin, "sessionPanel", panel.id ?? "", machine);
  const gone = !m || !s ? `このセッションは見つかりません。終了したか、${m?.name ?? "この working server"} の gasho-daemon が接続していません。` : undefined;
  if (tree) {
    // While the working server is away, the view stays as it was, and says so itself.
    const away = m !== undefined && !m.connected;
    return (
      <TreePanel key={JSON.stringify([plugin, machine, line, panel.id])} label={tree.view.label ?? tree.info.manifest.name} docked={docked} onClose={onClose}>
        {(onFrame) =>
          gone && !away ? (
            <p className="text-sm text-muted-foreground">{gone}</p>
          ) : (
            <DaemonViewPart info={tree.info} machine={machine} where={{ slot: "session-panel", id: tree.view.id, sessionId, params: panel.params ?? {} }} onFrame={onFrame} />
          )
        }
      </TreePanel>
    );
  }
  return (
    <SidePanel title={title} docked={docked} onClose={onClose}>
      <p className="text-sm text-muted-foreground">{why}</p>
    </SidePanel>
  );
}

// ---- session header items (P3) ----

const DEFAULT_ORDER = 500;
const NONE: ReadonlySet<string> = new Set();

/** The trees of plugins' daemon parts in a place of a session's screen (plugins/views.tsx). */
function SessionTrees({ views, machine, session, slot, quiet }: { views: DaemonView[]; machine: MachineInfo; session: SessionInfo; slot: string; quiet?: boolean }) {
  return (
    <>
      {views.map(({ info, view }) => (
        <DaemonViewPart key={`${info.id}.${view.id}`} info={info} machine={machine.id} where={{ slot, id: view.id, sessionId: session.sessionId }} quiet={quiet} />
      ))}
    </>
  );
}

/** The header items of the plugins whose `order` is in [from, to), for a place in the header's row. */
export function PluginHeaderItems({
  machine,
  session,
  panel,
  from,
  to,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  panel: SessionPanel | undefined;
  from: number;
  to: number;
}) {
  const onGitHub = session.github !== undefined || session.repos?.some((r) => r.github !== undefined) === true;
  // A session panel of a daemon part with a label opens from an item of its own: by its order, or, of a plugin of an
  // API before 2.2, at the end of the header.
  const buttons = useDaemonViews("sessionPanel", machine.id).flatMap(({ info, view }) => {
    if (view.label === undefined || (view.when === "github" && !onGitHub) || view.agents?.includes(sessionAgent(session)) === false) return [];
    const order = wasmApiAtLeast(info.manifest.wasm?.api, 2) ? (view.order ?? DEFAULT_ORDER) : undefined;
    return (order === undefined ? to === Infinity : order >= from && order < to) ? [{ info, view, order: order ?? Infinity }] : [];
  }).sort((a, b) => (a.order === b.order ? 0 : a.order - b.order));
  const headers = useDaemonViews("sessionHeader", machine.id);
  return (
    <>
      {buttons.map(({ info, view }) => (
        <PanelButton key={`${info.id}.${view.id}`} view={{ info, view }} machine={machine.id} sessionId={session.sessionId} panel={panel} />
      ))}
      {to === Infinity && headers.map(({ info }) => <HeaderTree key={info.id} info={info} machine={machine.id} sessionId={session.sessionId} />)}
    </>
  );
}

/** The button that opens a session panel drawn from a tree. */
function PanelButton({ view: { info, view }, machine, sessionId, panel }: { view: DaemonView; machine: string; sessionId: string; panel: SessionPanel | undefined }) {
  const pressed = panel?.kind === "plugin" && panel.plugin === info.id && (panel.id === view.id || (view.opens !== undefined && panel.id === view.opens));
  return (
    <button
      type="button"
      aria-pressed={pressed}
      title={view.title}
      onClick={() => go({ name: "session", machine, sessionId, panel: { kind: "plugin", plugin: info.id, id: view.id, params: {} } }, { replace: panel !== undefined })}
      className={cn("inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline", pressed && "text-foreground")}
    >
      <TreeIcon name={view.icon} />
      {view.label}
    </button>
  );
}

/** What a plugin's daemon part puts in the header over a session's conversation (place "session-header"). */
function HeaderTree({ info, machine, sessionId }: { info: PluginInfo; machine: string; sessionId: string }) {
  const { tree, revision, origin, offline, away, returns } = useContribution(info, { place: "session-header", machine, sessionId });
  const host = useMemo(() => ({ plugin: info.id, view: "session-header", slot: "session-header", machine, sessionId }), [info.id, machine, sessionId]);
  const onEvent = useCallback((event: PluginUiEvent) => origin.send(event), [origin]);
  if (!tree || tree.nodes.length === 0) return null;
  return (
    <PluginScope id={info.id}>
      <div data-gasho-plugin={info.id} data-gasho-view="session-header" className="contents">
        <TreeView tree={tree} revision={revision} host={host} onEvent={onEvent} offline={offline} away={away} returns={returns} className="text-xs" />
      </div>
    </PluginScope>
  );
}

// ---- the end of a session's conversation (P13) ----

/** The plugins' parts at the end of a session's conversation, below its newest entry. */
export function PluginConversationEnd({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  return <SessionTrees views={useDaemonViews("conversationEnd", machine.id)} machine={machine} session={session} slot="conversation-end" />;
}

// ---- the bottom of the latest reply's card (P24) ----

/** Whether a plugin puts parts at the bottom of the latest reply's card: without any, the card leaves the place out. */
export function useReplyCardEndParts(): boolean {
  return useAnyDaemonViews("replyCardEnd");
}

/**
 * The plugins' parts at the bottom of the latest reply's card, or at the end of the conversation when the latest turn
 * has no card.
 */
export function PluginReplyCardEnd({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  return <SessionTrees views={useDaemonViews("replyCardEnd", machine.id)} machine={machine} session={session} slot="reply-card-end" />;
}

// ---- the line under a session's chat box (P14) ----

/** The plugins' parts in the line under a session's chat box, left of the character count. */
export function PluginComposerFooter({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  return <SessionTrees views={useDaemonViews("composerFooter", machine.id)} machine={machine} session={session} slot="composer-footer" quiet />;
}

/** Whether a plugin puts parts in the line under the chat box (P14): without any, a phone leaves the line out. */
export function useComposerFooterParts(): boolean {
  return useAnyDaemonViews("composerFooter");
}

// ---- the footer of a session's screen (P21) ----

/** The plugins' parts of the footer of a session's screen, on its right. */
export function PluginSessionFooter({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  return <SessionTrees views={useDaemonViews("sessionFooter", machine.id)} machine={machine} session={session} slot="session-footer" quiet />;
}

// ---- the popup by text selected in Claude's answers (P22) ----

/** Whether a plugin shows parts by text selected in Claude's answers (P22): without any, selections are not read. */
export function useAnswerSelectionParts(): boolean {
  return useAnyDaemonViews("answerSelection");
}

/** How much of the answer around the selected text a view of plugin API 2 gets, before it and after it. */
const AROUND_SELECTION = 4000;

/**
 * The plugins' parts by text selected in one of Claude's answers, in a popup below the selection (above it when there
 * is no room). It follows the selection as the conversation scrolls, and is hidden
 * while the selection is out of view. Esc and a press outside it end it (`onClose`).
 */
export function PluginAnswerSelection({
  machine,
  session,
  selection,
  onClose,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  selection: TrackedSelection;
  onClose: () => void;
}) {
  const trees = useDaemonViews("answerSelection", machine.id);
  // contextElement: the popup moves as what scrolls the answer scrolls, and is hidden when the answer is scrolled away.
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => selection.range.getBoundingClientRect(), contextElement: selection.container } }),
    [selection],
  );
  if (trees.length === 0) return null;
  const textBefore = selection.answer.slice(Math.max(0, selection.start - AROUND_SELECTION), selection.start);
  const textAfter = selection.answer.slice(selection.end, selection.end + AROUND_SELECTION);
  return (
    <RadixPopover.Root open modal={false} onOpenChange={(open) => !open && onClose()}>
      <RadixPopover.Anchor virtualRef={anchor} />
      <RadixPopover.Portal>
        <RadixPopover.Content
          {...{ [SELECTION_POPUP_ATTR]: "" }}
          side="bottom"
          align="center"
          sideOffset={8}
          collisionPadding={12}
          hideWhenDetached
          aria-label="選んだ文"
          // The focus stays where it was: the popup comes and goes with the selection, as the reader reads.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="z-50 outline-none"
        >
          <div className="flex w-max max-w-[min(24rem,calc(100vw-24px))] flex-col gap-1 rounded-xl border border-border bg-surface p-1.5 text-sm text-foreground shadow-xl empty:hidden">
            {trees.map(({ info, view }) => (
              // Made anew for every selection.
              <DaemonViewPart
                key={`${info.id}.${view.id}.${selection.id}`}
                info={info}
                machine={machine.id}
                where={{
                  slot: "answer-selection",
                  id: view.id,
                  sessionId: session.sessionId,
                  selectedText: selection.text,
                  replyText: textBefore + selection.text + textAfter,
                  textBefore,
                  textAfter,
                }}
              />
            ))}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

// ---- a worktree's tabs and their screens (P15) ----

/** The plugins' tabs of a worktree, after its sessions' tabs. `open`: the plugin's screen open below, if any. */
export function PluginWorktreeTabs({ worktree, open }: { worktree: WorktreeSessions; open?: WorktreeView }) {
  const trees = useDaemonViews("worktreeView", worktree.machine.id).filter((v) => v.view.label !== undefined);
  const lists = useDaemonViews("worktreeTabs", worktree.machine.id);
  return (
    // Without any tab (none of the plugins gave one), nothing shows, the line before them neither.
    <div className="flex shrink-0 gap-1 empty:hidden before:my-2 before:mr-1 before:w-px before:bg-border">
      {/* A view of a daemon part with a label has a tab of its own. */}
      {trees.map(({ info, view }) => (
        <WorktreeTabButton key={`${info.id}.${view.id}`} plugin={info.id} tab={{ label: view.label ?? view.id, view: view.id }} worktree={worktree} open={open} />
      ))}
      {lists.map(({ info }) => (
        <TreeTabs key={info.id} info={info} worktree={worktree} open={open} />
      ))}
    </div>
  );
}

/** The tabs a plugin's daemon part adds to a worktree's (place "worktree-tabs"). */
function TreeTabs({ info, worktree, open }: { info: PluginInfo; worktree: WorktreeSessions; open?: WorktreeView }) {
  const { tree, revision = 1 } = useContribution(info, { place: "worktree-tabs", machine: worktree.machine.id, worktree: worktree.path });
  const nodes = useMemo(() => (tree && tree.nodes.length > 0 ? readTree(tree, revision).tree?.nodes : undefined), [tree, revision]);
  return (
    <>
      {[...(nodes?.values() ?? [])].map((node) => {
        if (!node.is("worktree-tab")) return null;
        const { view, params, label, icon, badge, tooltip } = node.val;
        const tab = { label, view, params: Object.fromEntries(params), ...(badge !== undefined ? { badge } : {}), ...(tooltip !== undefined ? { title: tooltip } : {}) };
        return <WorktreeTabButton key={node.id} plugin={info.id} tab={tab} icon={icon && <ToneIcon icon={icon} plain className="size-3.5 shrink-0" />} worktree={worktree} open={open} />;
      })}
    </>
  );
}

/** A tab that a plugin adds to a worktree. */
interface WorktreeTab {
  label: string;
  /** Shown on hover (by default the label). */
  title?: string;
  view: string;
  params?: Params;
  /** A number or a short text beside the label. */
  badge?: string | number;
}

function WorktreeTabButton({ plugin, tab, icon, worktree, open }: { plugin: string; tab: WorktreeTab; icon?: ReactNode; worktree: WorktreeSessions; open?: WorktreeView }) {
  const params = tab.params ?? {};
  // As a header item's panel: the same screen, with every param the tab has.
  const pressed = open?.plugin === plugin && open.id === tab.view && Object.entries(params).every(([k, v]) => open.params[k] === v);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (pressed) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pressed]);
  const to: Route = { name: "worktree", machine: worktree.machine.id, path: worktree.path, view: { plugin, id: tab.view, params } };
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => {
        if (location.hash !== hrefOf(to)) go(to);
      }}
      aria-current={pressed ? "page" : undefined}
      title={tab.title ?? tab.label}
      className={cn(
        "relative flex h-9 max-w-56 shrink-0 items-center gap-1.5 px-2.5 text-xs transition-colors",
        "after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full",
        pressed ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      <span className="truncate">{tab.label}</span>
      {tab.badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{tab.badge}</span>}
    </button>
  );
}

/** The plugin's screen a worktree's tab opened, below the tabs. */
export function PluginWorktreeView({ worktree, view }: { worktree: WorktreeSessions; view: WorktreeView }) {
  const tree = useDaemonViews("worktreeView", worktree.machine.id).find((v) => v.info.id === view.plugin && v.view.id === view.id);
  const { title, why } = useStill(view.plugin, "worktreeView", view.id, worktree.machine.id);
  if (tree) return <TreeWorktreeView key={JSON.stringify([worktree.id, view.plugin, view.id])} info={tree.info} worktree={worktree} view={view} />;
  return <Still title={title} why={why} />;
}

function TreeWorktreeView({ info, worktree, view }: { info: PluginInfo; worktree: WorktreeSessions; view: WorktreeView }) {
  const [frame, setFrame] = useState<ViewFrame>();
  return (
    <div className={cn("min-h-0 p-4", frame?.fill && "h-full")}>
      <DaemonViewPart info={info} machine={worktree.machine.id} where={{ slot: "worktree-view", id: view.id, worktree: worktree.path, params: view.params }} onFrame={setFrame} ownHead />
    </div>
  );
}

// ---- the view of a file in a session's file panel (P20) ----

/** The first of `views`, in the plugins' order, that shows the file `name`. */
const viewerOf = (views: DaemonView[], name: string) => views.find((v) => viewerShows({ extensions: v.view.extensions ?? [] }, name));

/** The plugins' view of the file at `path` on `machine`. */
export const useFileViewer = (path: string, machine = ""): DaemonView | undefined => viewerOf(useDaemonViews("fileViewer", machine), path);

/** A plugin's view of a file in the file panel. */
export function PluginFileView({ viewer, machine, session, path }: { viewer: DaemonView; machine: MachineInfo; session: SessionInfo; path: string }) {
  return <DaemonViewPart info={viewer.info} machine={machine.id} where={{ slot: "file-viewer", id: viewer.view.id, sessionId: session.sessionId, filePath: path }} />;
}

// ---- the view of a file attached in a session's conversation (P23) ----

/** The plugins' view of a file attached as `name`. */
export const useAttachmentViewer = (name: string, machine = ""): DaemonView | undefined => viewerOf(useDaemonViews("attachmentViewer", machine), name);

/** A plugin's view of an attached file, in the dialog the conversation opens. `url`: where the browser reads it (/media/…). */
export function PluginAttachmentView({ viewer, machine, session, name, url }: { viewer: DaemonView; machine: MachineInfo; session: SessionInfo; name: string; url: string }) {
  return (
    <DaemonViewPart
      info={viewer.info}
      machine={machine.id}
      where={{ slot: "attachment-viewer", id: viewer.view.id, sessionId: session.sessionId, attachment: { name, url } }}
    />
  );
}

// ---- home tiles (P6) ----

export interface PluginTile {
  /** `<plugin>.<tile>` */
  id: string;
  name: string;
  after?: string;
  size: TileSize;
  tall: boolean;
  /** It has nothing to show now, and takes no room; it is drawn all the same, so that it can tell when it has. */
  hidden?: boolean;
  content: ReactNode;
}

/** The plugins' home tiles, for the bento grid of the home screen. */
export function usePluginTiles(): PluginTile[] {
  const trees = useHubViews("homeTile");
  const [empty, setEmpty] = useState<ReadonlySet<string>>(NONE);
  return trees.map((t): PluginTile => {
    const id = `${t.info.id}.${t.view.id}`;
    return {
      id,
      name: t.view.label ?? t.info.manifest.name,
      ...(t.view.after !== undefined ? { after: t.view.after } : {}),
      size: t.view.size ?? "small",
      tall: t.view.tall === true,
      ...(empty.has(id) ? { hidden: true } : {}),
      content: <TreeTile id={id} view={t} setEmpty={setEmpty} />,
    };
  });
}

function TreeTile({ id, view, setEmpty }: { id: string; view: HubView; setEmpty: (change: (now: ReadonlySet<string>) => ReadonlySet<string>) => void }) {
  const [frame, setFrame] = useState<ViewFrame>();
  const empty = frame?.empty === true;
  const head = frame?.head;
  useLayoutEffect(() => {
    if (!empty) return;
    setEmpty((now) => new Set([...now, id]));
    return () => setEmpty((now) => new Set([...now].filter((x) => x !== id)));
  }, [empty, id, setEmpty]);
  const icon = head?.icon ?? (view.view.icon ? <TreeIcon name={view.view.icon} /> : undefined);
  return (
    <TileFrame title={head?.title ?? view.view.label ?? view.info.manifest.name} icon={icon}>
      {head?.subtitle !== undefined && <p className="mb-2 text-xs text-muted-foreground">{head.subtitle}</p>}
      <HubViewPart view={view} slot="home-tile" params={NO_PARAMS} onFrame={setFrame} />
      {head?.actions && <div className="mt-3">{head.actions}</div>}
    </TileFrame>
  );
}
const NO_PARAMS: Params = {};

// ---- settings (P5) ----

/** The enabled plugins that have settings (in their manifest, or a view of their own for them), by name. */
export function usePluginsWithSettings(): PluginInfo[] {
  const infos = useAppSelector((s) => s.plugins);
  const views = useHubViews("settings");
  return infos
    .filter(
      (info) =>
        info.enabled &&
        (Object.keys(info.manifest.settings ?? {}).length > 0 || Object.keys(hubSettingsOf(info)).length > 0 || views.some((v) => v.info.id === info.id)),
    )
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"));
}

/**
 * The settings of plugin API 2 of a plugin (gasho-plugin.json `wasm.settings`, scope "hub"), while the Gasho server runs
 * its hub part, which reads them.
 */
function hubSettingsOf(info: PluginInfo): Record<string, PluginSettingSpec> {
  if (!hubRuns(info)) return {};
  return Object.fromEntries(Object.entries(info.manifest.wasm?.settings ?? {}).filter(([key, spec]) => spec.scope === "hub" && !Object.hasOwn(info.manifest.settings ?? {}, key)));
}

/** The settings of the enabled plugins, one section each, for the settings screen. */
export function PluginSettingsSections() {
  const shown = usePluginsWithSettings();
  // Opened for one of them (its "設定" on the plugins screen): its section is opened and scrolled to once it is drawn,
  // also after the Gasho server's first snapshot when the page was reloaded there. It is drawn open at its full height
  // at once, so that the page is long enough to scroll to it; then it folds as any other.
  const route = useRoute();
  const opened = route.name === "settings" ? route.plugin : undefined;
  const [handled, setHandled] = useState<string>();
  const pending = opened !== handled && shown.some((info) => info.id === opened) ? opened : undefined;
  useEffect(() => {
    if (!pending) return;
    setSettingsSectionOpen(pluginSection(pending), true);
    setHandled(pending);
    document.getElementById(`plugin-settings-${pending}`)?.scrollIntoView({ block: "start" });
  }, [pending]);
  return (
    <>
      {shown.map((info) => (
        <PluginSettingsSection key={info.id} info={info} pending={info.id === pending} />
      ))}
    </>
  );
}

const pluginSection = (plugin: string) => `plugin:${plugin}`;

function PluginSettingsSection({ info, pending }: { info: PluginInfo; pending: boolean }) {
  const [open, setOpen] = useSettingsSectionOpen(pluginSection(info.id));
  const trees = useHubViews("settings").filter((v) => v.info.id === info.id);
  return (
    <AccordionSection
      id={`plugin-settings-${info.id}`}
      title={info.manifest.name}
      description="プラグインの設定です。"
      open={open || pending}
      instant={pending}
      onOpenChange={setOpen}
      className="scroll-mt-4"
      bodyClassName="space-y-4"
    >
      <PluginScope id={info.id}>
        {[...Object.entries(info.manifest.settings ?? {}), ...Object.entries(hubSettingsOf(info))].map(([key, spec]) => (
          <SettingRow key={key} settingKey={key} spec={spec} />
        ))}
      </PluginScope>
      {trees.map((t) => (
        <HubViewPart key={t.view.id} view={t} slot="settings" params={{}} />
      ))}
    </AccordionSection>
  );
}

const FIELD = "rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-border-hover";

function SettingRow({ settingKey, spec }: { settingKey: string; spec: PluginSettingSpec }) {
  const info = usePluginInfo();
  const id = `plugin-setting-${info.id}-${settingKey}`;
  const [error, setError] = useState<string>();
  const [value, setValue] = useSettingOf<unknown>(settingKey, spec);
  const saved = { value, set: setValue };
  const [draft, setDraft] = useState<string>();
  // `typed`: the text saved. What was typed on while it was being saved stays (a draft of its own).
  const commit = async (value: unknown, typed?: string) => {
    setError(undefined);
    try {
      await saved.set(value);
      setDraft((d) => (d === typed ? undefined : d));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  let control: ReactNode;
  if (spec.type === "boolean") {
    control = <input id={id} type="checkbox" checked={saved.value === true} onChange={(e) => void commit(e.currentTarget.checked)} className="size-4 accent-foreground" />;
  } else if (spec.type === "select") {
    control = (
      <select id={id} value={String(saved.value ?? "")} onChange={(e) => void commit(e.currentTarget.value)} className={FIELD}>
        {spec.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else {
    const text = draft ?? (saved.value === undefined ? "" : String(saved.value));
    const done = () => {
      if (draft === undefined) return;
      if (spec.type === "number") {
        const n = Number(draft);
        if (draft.trim() === "" || !Number.isFinite(n)) {
          setError("数を入れてください。");
          return;
        }
        void commit(n, draft);
      } else void commit(draft, draft);
    };
    control = (
      <input
        id={id}
        type={spec.type === "number" ? "number" : "text"}
        value={text}
        {...(spec.type === "number" ? { min: spec.min, max: spec.max, step: spec.step } : { maxLength: spec.maxLength })}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !composing(e)) done();
        }}
        className={cn(FIELD, spec.type === "number" ? "w-28" : "w-full max-w-sm")}
      />
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm">
          {spec.label}
        </label>
        {spec.description && <p className="text-xs text-muted-foreground">{spec.description}</p>}
        <p className="text-[11px] text-muted-foreground">
          {spec.scope === "browser" ? "このブラウザーだけの設定" : spec.scope === "hub" ? "Gasho サーバーで共通の設定" : "すべてのブラウザーで共通の設定"}
        </p>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
      {control}
    </div>
  );
}
