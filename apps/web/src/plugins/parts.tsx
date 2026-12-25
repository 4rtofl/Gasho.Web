// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the plugins' parts go on Gasho's screen (docs/plugins.md): sidebar items and their badges (P1), pages (P2),
// session header items (P3), session panels (P4), settings (P5), home tiles (P6), the end of a session's
// conversation (P13), the bottom of the latest reply's card (P24), the line under its chat box (P14), a worktree's tabs and their screens (P15), the view of a
// file in a session's file panel (P20), the popup by text selected in Claude's answers (P22) and the view of a file
// attached in a session's conversation (P23). Every part is drawn in the scope of its plugin (the SDK's hooks find it
// there) and inside an error boundary of its own, so that a plugin that throws shows an error in its place while the
// rest of Gasho goes on.
import { Popover as RadixPopover } from "radix-ui";
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type {
  AnswerSelection,
  AnswerSelectionItem,
  AttachmentViewer,
  AttachmentViewerProps,
  ComposerFooterItem,
  SessionFooterItem,
  ConversationEndItem,
  ReplyCardEndItem,
  FileViewer,
  FileViewerProps,
  OpenPanel,
  Params,
  PluginDefinition,
  SessionContext,
  SessionHeaderItem,
  TileSize,
  WorktreeContext,
  WorktreeInfo,
  WorktreeTab,
  WorktreeTabItem,
} from "@gasho/plugin-sdk";
import type { MachineInfo, PluginInfo, PluginSettingSpec, PluginUiEvent, SessionInfo } from "@gasho/protocol";
import { SidePanel } from "@/components/side-panel";
import { AccordionSection } from "@/components/ui/unfold-accordion";
import { sessionAgent } from "@/lib/agents";
import { SELECTION_POPUP_ATTR, type TrackedSelection } from "@/lib/answer-selection";
import { go, hrefOf, pageOf, useRoute, type PagePanel, type Route, type SessionPanel, type WorktreeView } from "@/lib/route";
import type { WorktreeSessions } from "@/lib/sessions";
import { setSettingsSectionOpen, useSettingsSectionOpen } from "@/lib/settings-sections";
import { useAppSelector } from "@/lib/store";
import { composing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { viewerShows } from "./definition";
import { reportPluginError, usePluginRegistry, type PluginPart } from "./registry";
import { PanelScopeContext, PluginScopeContext, readiness, SessionScopeContext, Tile as TileFrame, usePluginInfo, useSettingOf } from "./sdk";
import { wasmApiAtLeast } from "./app-info";
import { useContribution } from "./contributions";
import { contributed } from "./contributed";
import { hubRuns, HubViewPart, useHubTreePlugins, useHubView, useHubViews, whyNoHubView, type HubView } from "./hub-views";
import { FullPage, TreeView, type ViewFrame } from "./tree";
import { ToneIcon, TreeIcon } from "./tree/icons";
import { TITLE } from "./tree/looks";
import { readTree } from "./tree/read";
import { DaemonViewPart, useAnyDaemonViews, useDaemonViews, useSessionLine, useTreePlugins, whyStill, type DaemonView } from "./views";

// ---- scope and error boundary ----

export function PluginScope({ id, children }: { id: string; children: ReactNode }) {
  return <PluginScopeContext.Provider value={id}>{children}</PluginScopeContext.Provider>;
}

interface BoundaryProps {
  plugin: string;
  name: string;
  /** What to show instead of the part when it throws; by default a short notice with "もう一度". */
  fallback?: ReactNode;
  /** What the part shows (a page or panel and its params): another is drawn afresh, after one that threw. */
  shows?: string;
  children: ReactNode;
}

export class PluginBoundary extends Component<BoundaryProps, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`gasho: plugin ${this.props.plugin} threw`, error);
    reportPluginError(this.props.plugin, `表示でエラーが起きました：${error.message}`);
  }

  componentDidUpdate(prev: BoundaryProps) {
    // A new version of the plugin (hot reload), or another of its pages or panels, gets another chance.
    if (!this.state.error) return;
    if ((prev.children !== this.props.children && prev.name !== this.props.name) || prev.shows !== this.props.shows) this.setState({ error: undefined });
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-300">
        {this.props.name} の表示でエラーが起きました。
        <button type="button" onClick={() => this.setState({ error: undefined })} className="ml-2 underline underline-offset-2 hover:text-red-200">
          もう一度
        </button>
      </div>
    );
  }
}

/**
 * What a part of a session is given. `replyCardEnd` is always true: the session screen shows the agents' replies in
 * cards. It stays in the plugin API for the plugins that read it, as a screen of plugin API 1.28 or older leaves it out.
 */
function sessionContext(part: PluginPart, machine: MachineInfo, session: SessionInfo): SessionContext {
  return { machine, session, daemon: readiness(part.info, machine.id), replyCardEnd: true };
}

/**
 * A part of a plugin, in its scope and boundary. The version it is drawn with (PluginPart.version) makes a new version
 * start afresh, with its own hooks. What the plugin draws sits in an element of its own, the only place its web.css
 * applies to (registry.ts); `bare` leaves that out where Gasho draws the part itself (header items) or nothing is drawn
 * (badges, the sidebar's session list).
 */
export function Part({ part, fallback, bare, shows, children }: { part: PluginPart; fallback?: ReactNode; bare?: boolean; shows?: string; children: ReactNode }) {
  return (
    <PluginScope id={part.info.id}>
      <PluginBoundary key={part.version} plugin={part.info.id} name={part.info.manifest.name} fallback={fallback} shows={shows}>
        {bare ? (
          children
        ) : (
          <div data-gasho-plugin={part.info.id} className="contents">
            {children}
          </div>
        )}
      </PluginBoundary>
    </PluginScope>
  );
}

// ---- pages (P2) ----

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

/** Why a plugin's part cannot be drawn (undefined when it can). */
function unavailable(info: PluginInfo | undefined, part: PluginPart | undefined, errors: Record<string, string>, loading: Record<string, boolean>, synced: boolean, still?: string): string | undefined {
  if (!info) return synced ? "このプラグインは、Gasho サーバーに入っていません。" : "読み込み中…";
  if (!info.enabled) return `${info.manifest.name} は無効になっています。`;
  if (part) return undefined;
  if (errors[info.id]) return errors[info.id];
  if (info.error && !info.hash) return info.error;
  // A plugin without a web part (a daemon part alone) is never loaded (registry.ts).
  return loading[info.id] || (info.hash && info.web) ? "読み込み中…" : (still ?? "読み込めません。");
}

/** A view of a plugin without a web part, which nothing draws now: what its place is called, and why (undefined: not known). */
function viewStill(info: PluginInfo | undefined, place: "page" | "pagePanel" | "sessionPanel" | "worktreeView", id: string, none: string, machine?: string): { title?: string; why?: string } {
  if (!info || info.web || !info.manifest.wasm) return {};
  const view = contributed(info, place).find((c) => c.id === id);
  if (!view) return { why: none };
  const why = place === "page" || place === "pagePanel" ? whyNoHubView(info, view) : whyStill([machine !== undefined ? info.daemon?.[machine] : undefined]);
  return { ...(view.label !== undefined ? { title: view.label } : {}), ...(why !== undefined ? { why } : {}) };
}

export function PluginPageView({ plugin, page, params }: { plugin: string; page: string; params: Params }) {
  const tree = useHubView("page", plugin, page);
  if (tree) return <TreePage key={`${plugin}/${page}`} view={tree} params={params} />;
  return <WebPageView plugin={plugin} page={page} params={params} />;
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

/** A page of a plugin's web part (web.js). */
function WebPageView({ plugin, page, params }: { plugin: string; page: string; params: Params }) {
  const { infos, parts, errors, loading, synced } = usePluginRegistry();
  const info = infos.find((p) => p.id === plugin);
  const part = parts.find((p) => p.info.id === plugin);
  const still = viewStill(info, "page", page, "このページはありません。");
  const why = unavailable(info, part, errors, loading, synced, still.why);
  if (why || !part) {
    return (
      <Notice title={still.title ?? info?.manifest.name ?? plugin}>
        <p>{why}</p>
        <p className="mt-2">{toPlugins}で、入っているプラグインと、その状態を見られます。</p>
      </Notice>
    );
  }
  const Page = Object.hasOwn(part.def.pages ?? {}, page) ? part.def.pages?.[page] : undefined;
  if (!Page) return <Notice title={part.info.manifest.name}>このページはありません。</Notice>;
  return (
    <Part part={part} shows={JSON.stringify([page, params])}>
      <Page params={params} />
    </Part>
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
  return <WebPagePanelView plugin={plugin} panel={panel} docked={docked} onClose={onClose} />;
}

function WebPagePanelView({ plugin, panel, docked, onClose }: { plugin: string; panel: PagePanel; docked: boolean; onClose: () => void }) {
  const { infos, parts, errors, loading, synced } = usePluginRegistry();
  const info = infos.find((p) => p.id === plugin);
  const part = parts.find((p) => p.info.id === plugin);
  const still = viewStill(info, "pagePanel", panel.id, "このパネルはありません。");
  const why = unavailable(info, part, errors, loading, synced, still.why);
  const Panel = part && Object.hasOwn(part.def.pagePanels ?? {}, panel.id) ? part.def.pagePanels?.[panel.id] : undefined;
  const problem = why ?? (!Panel ? "このパネルはありません。" : undefined);
  const scope = { docked, onClose, backLabel: "戻る" };
  if (problem || !part || !Panel) {
    return (
      <SidePanel title={still.title ?? info?.manifest.name ?? plugin} docked={docked} onClose={onClose} backLabel={scope.backLabel}>
        <p className="text-sm text-muted-foreground">{problem}</p>
      </SidePanel>
    );
  }
  return (
    <PanelScopeContext.Provider value={scope}>
      <Part
        part={part}
        shows={JSON.stringify([panel.id, panel.params])}
        fallback={
          <SidePanel title={part.info.manifest.name} docked={docked} onClose={onClose} backLabel={scope.backLabel}>
            <p className="text-sm text-red-400">{part.info.manifest.name} の表示でエラーが起きました。プラグインの画面で理由を見られます。</p>
          </SidePanel>
        }
      >
        <Panel params={panel.params} docked={docked} />
      </Part>
    </PanelScopeContext.Provider>
  );
}

// ---- session panels (P4) ----

export function PluginPanelView({ machine, sessionId, panel, docked, onClose }: { machine: string; sessionId: string; panel: SessionPanel; docked: boolean; onClose: () => void }) {
  const { infos, parts, errors, loading, synced } = usePluginRegistry();
  const m = useAppSelector((st) => st.machines.find((x) => x.id === machine));
  const plugin = panel.plugin ?? "";
  const tree = useDaemonViews("sessionPanel", machine).find((v) => v.info.id === plugin && v.view.id === panel.id);
  const info = infos.find((p) => p.id === plugin);
  const part = parts.find((p) => p.info.id === plugin);
  const s = m?.sessions.find((x) => x.sessionId === sessionId);
  const line = useSessionLine(machine, sessionId);
  const still = viewStill(info, "sessionPanel", panel.id ?? "", "このパネルはありません。", machine);
  const why = unavailable(info, part, errors, loading, synced, still.why);
  const Panel = part && Object.hasOwn(part.def.sessionPanels ?? {}, panel.id ?? "") ? part.def.sessionPanels?.[panel.id ?? ""] : undefined;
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
  const problem = why ?? gone ?? (!Panel ? "このパネルはありません。" : undefined);
  if (problem || !part || !m || !s || !Panel) {
    return (
      <SidePanel title={still.title ?? info?.manifest.name ?? plugin} docked={docked} onClose={onClose}>
        <p className="text-sm text-muted-foreground">{problem}</p>
      </SidePanel>
    );
  }
  const ctx = sessionContext(part, m, s);
  return (
    <PanelScopeContext.Provider value={{ docked, onClose }}>
      <SessionScopeContext.Provider value={ctx}>
        <Part
          part={part}
          shows={JSON.stringify([machine, sessionId, panel.id, panel.params])}
          fallback={
            <SidePanel title={part.info.manifest.name} docked={docked} onClose={onClose}>
              <p className="text-sm text-red-400">{part.info.manifest.name} の表示でエラーが起きました。プラグインの画面で理由を見られます。</p>
            </SidePanel>
          }
        >
          <Panel machine={m} session={s} params={panel.params ?? {}} docked={docked} />
        </Part>
      </SessionScopeContext.Provider>
    </PanelScopeContext.Provider>
  );
}

// ---- session header items (P3) ----

const DEFAULT_ORDER = 500;
const NONE: ReadonlySet<string> = new Set();

/** The trees of plugins' daemon parts in a place of a session's screen, after the web parts' (plugins/views.tsx). */
function SessionTrees({ views, machine, session, slot, quiet }: { views: DaemonView[]; machine: MachineInfo; session: SessionInfo; slot: string; quiet?: boolean }) {
  return (
    <>
      {views.map(({ info, view }) => (
        <DaemonViewPart key={`${info.id}.${view.id}`} info={info} machine={machine.id} where={{ slot, id: view.id, sessionId: session.sessionId }} quiet={quiet} />
      ))}
    </>
  );
}

/**
 * The plugins' items of an extension point whose `order` is in [from, to): by their order, then in the plugins' order,
 * then as each plugin wrote them.
 */
function ordered<T extends { order?: number }>(
  parts: PluginPart[],
  pick: (def: PluginDefinition) => T[] | undefined,
  from = -Infinity,
  to = Infinity,
  trees: ReadonlySet<string> = NONE,
) {
  return parts
    .filter((part) => !trees.has(part.info.id))
    .flatMap((part, p) => (pick(part.def) ?? []).map((item, i) => ({ part, item, rank: [item.order ?? DEFAULT_ORDER, p, i] as const })))
    .filter(({ rank }) => rank[0] >= from && rank[0] < to)
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2]);
}

/**
 * The working server as the store has it now, while `on` (a plugin's part is there), else `machine` itself: a session's
 * screen keeps the working server it shows while only the sessions of other worktrees change (views/session.tsx), and
 * a plugin's part still gets the latest on every change, as before (4rtofl/Gasho.Web#310). Without parts, nothing is
 * drawn again for it.
 */
function useLatestMachine(machine: MachineInfo, on: boolean): MachineInfo {
  return useAppSelector((st) => (on ? (st.machines.find((m) => m.id === machine.id) ?? machine) : machine), Object.is);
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
  const { parts } = usePluginRegistry();
  const onGitHub = session.github !== undefined || session.repos?.some((r) => r.github !== undefined) === true;
  // A session panel of a daemon part with a label opens from an item of its own: by its order, or, of a plugin of an
  // API before 2.2, at the end of the header.
  const buttons = useDaemonViews("sessionPanel", machine.id).flatMap(({ info, view }) => {
    if (view.label === undefined || (view.when === "github" && !onGitHub) || view.agents?.includes(sessionAgent(session)) === false) return [];
    const order = wasmApiAtLeast(info.manifest.wasm?.api, 2) ? (view.order ?? DEFAULT_ORDER) : undefined;
    return (order === undefined ? to === Infinity : order >= from && order < to) ? [{ info, view, order: order ?? Infinity }] : [];
  });
  const headers = useDaemonViews("sessionHeader", machine.id);
  const inPanels = useTreePlugins("sessionPanel", machine.id);
  const inHeader = useTreePlugins("sessionHeader", machine.id);
  const items = ordered(parts, (def) => def.sessionHeader, from, to, new Set([...inPanels, ...inHeader]));
  const latest = useLatestMachine(machine, items.length > 0);
  const shown = [
    ...items.map(({ part, item, rank }) => ({
      order: rank[0],
      node: (
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null} bare>
          <HeaderItem part={part} item={item} machine={latest} session={session} panel={panel} />
        </Part>
      ),
    })),
    ...buttons.map(({ info, view, order }) => ({
      order,
      node: <PanelButton key={`${info.id}.${view.id}`} view={{ info, view }} machine={machine.id} sessionId={session.sessionId} panel={panel} />,
    })),
  ].sort((a, b) => (a.order === b.order ? 0 : a.order - b.order));
  return (
    <>
      {shown.map(({ node }) => node)}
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

function HeaderItem({ part, item, machine, session, panel }: { part: PluginPart; item: SessionHeaderItem; machine: MachineInfo; session: SessionInfo; panel: SessionPanel | undefined }) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when(ctx)) return null;
  return (
    <SessionScopeContext.Provider value={ctx}>
      <HeaderButton part={part} item={item} ctx={ctx} panel={panel} />
    </SessionScopeContext.Provider>
  );
}

function HeaderButton({ part, item, ctx, panel }: { part: PluginPart; item: SessionHeaderItem; ctx: SessionContext; panel: SessionPanel | undefined }) {
  const badge = item.useBadge?.(ctx);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const open: OpenPanel | undefined =
    panel?.kind === "plugin" && panel.plugin === part.info.id ? { plugin: part.info.id, id: panel.id ?? "", params: panel.params ?? {} } : undefined;
  const pressed =
    Boolean(item.panel && open) &&
    (item.isOpen && open
      ? item.isOpen(open)
      : open?.id === item.panel?.id && Object.entries(item.panel?.params ?? {}).every(([k, v]) => open?.params[k] === v));
  const Icon = item.icon;
  const onClick = async () => {
    setError(undefined);
    const where = { machine: ctx.machine.id, sessionId: ctx.session.sessionId };
    if (item.panel) {
      // A panel already open is swapped, not stacked in the history (as Gasho's own panels).
      go({ name: "session", ...where, panel: { kind: "plugin", plugin: part.info.id, id: item.panel.id, params: item.panel.params ?? {} } }, { replace: panel !== undefined });
    } else if (item.page) {
      go({ name: "plugin", plugin: part.info.id, page: item.page.id, params: item.page.params ?? {} });
    } else if (item.href) {
      const url = item.href(ctx);
      if (url?.startsWith("https://")) window.open(url, "_blank", "noopener,noreferrer");
    } else if (item.onClick) {
      setBusy(true);
      try {
        await item.onClick(ctx);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={busy}
        title={item.title}
        aria-pressed={item.panel ? pressed : undefined}
        className={cn("inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50", pressed && "text-foreground")}
      >
        {Icon && <Icon className="size-3.5" />}
        {item.label}
        {badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{badge}</span>}
      </button>
      {error && <span className="text-red-400">{error}</span>}
    </>
  );
}

// ---- the end of a session's conversation (P13) ----

/** The plugins' parts at the end of a session's conversation, below its newest entry. */
export function PluginConversationEnd({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("conversationEnd", machine.id);
  const items = ordered(parts, (def) => def.conversationEnd, -Infinity, Infinity, useTreePlugins("conversationEnd", machine.id));
  const latest = useLatestMachine(machine, items.length > 0);
  return (
    <>
      {items.map(({ part, item }) => (
        // A `when` that throws leaves the part out, as a header item's does.
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null}>
          <ConversationEndPart part={part} item={item} machine={latest} session={session} />
        </Part>
      ))}
      <SessionTrees views={trees} machine={machine} session={session} slot="conversation-end" />
    </>
  );
}

function ConversationEndPart({ part, item, machine, session }: { part: PluginPart; item: ConversationEndItem; machine: MachineInfo; session: SessionInfo }) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when(ctx)) return null;
  const Shown = item.component;
  return (
    <SessionScopeContext.Provider value={ctx}>
      <Part part={part}>
        <Shown machine={machine} session={session} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

// ---- the bottom of the latest reply's card (P24) ----

/** Whether a plugin puts parts at the bottom of the latest reply's card: without any, the card leaves the place out. */
export function useReplyCardEndParts(): boolean {
  const { parts } = usePluginRegistry();
  const trees = useAnyDaemonViews("replyCardEnd");
  return trees || parts.some((p) => (p.def.replyCardEnd?.length ?? 0) > 0);
}

/**
 * The plugins' parts at the bottom of the latest reply's card, or at the end of the conversation when the latest turn
 * has no card.
 */
export function PluginReplyCardEnd({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("replyCardEnd", machine.id);
  const items = ordered(parts, (def) => def.replyCardEnd, -Infinity, Infinity, useTreePlugins("replyCardEnd", machine.id));
  const latest = useLatestMachine(machine, items.length > 0);
  return (
    <>
      {items.map(({ part, item }) => (
        // A `when` that throws leaves the part out, as a header item's does.
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null}>
          <ReplyCardEndPart part={part} item={item} machine={latest} session={session} />
        </Part>
      ))}
      <SessionTrees views={trees} machine={machine} session={session} slot="reply-card-end" />
    </>
  );
}

function ReplyCardEndPart({ part, item, machine, session }: { part: PluginPart; item: ReplyCardEndItem; machine: MachineInfo; session: SessionInfo }) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when(ctx)) return null;
  const Shown = item.component;
  return (
    <SessionScopeContext.Provider value={ctx}>
      <Part part={part}>
        <Shown machine={machine} session={session} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

// ---- the line under a session's chat box (P14) ----

/** The plugins' parts in the line under a session's chat box, left of the character count. */
export function PluginComposerFooter({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("composerFooter", machine.id);
  const items = ordered(parts, (def) => def.composerFooter, -Infinity, Infinity, useTreePlugins("composerFooter", machine.id));
  const latest = useLatestMachine(machine, items.length > 0);
  return (
    <>
      {items.map(({ part, item }) => (
        // A `when` that throws leaves the part out, as a header item's does.
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null}>
          <ComposerFooterPart part={part} item={item} machine={latest} session={session} />
        </Part>
      ))}
      <SessionTrees views={trees} machine={machine} session={session} slot="composer-footer" quiet />
    </>
  );
}

function ComposerFooterPart({ part, item, machine, session }: { part: PluginPart; item: ComposerFooterItem; machine: MachineInfo; session: SessionInfo }) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when(ctx)) return null;
  const Shown = item.component;
  return (
    <SessionScopeContext.Provider value={ctx}>
      {/* What throws is left out: the line is too small for the notice with "もう一度". */}
      <Part part={part} fallback={null}>
        <Shown machine={machine} session={session} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

/** Whether a plugin puts parts in the line under the chat box (P14): without any, a phone leaves the line out. */
export function useComposerFooterParts(): boolean {
  const { parts } = usePluginRegistry();
  const trees = useAnyDaemonViews("composerFooter");
  return trees || parts.some((p) => (p.def.composerFooter?.length ?? 0) > 0);
}

// ---- the footer of a session's screen (P21) ----

/** The plugins' parts on one side of the footer of a session's screen. */
export function PluginSessionFooter({ machine, session, side }: { machine: MachineInfo; session: SessionInfo; side: "left" | "right" }) {
  const { parts } = usePluginRegistry();
  const all = useDaemonViews("sessionFooter", machine.id);
  // The trees go on the right, where a web part's items go unless they say otherwise.
  const trees = side === "right" ? all : [];
  const items = ordered(parts, (def) => def.sessionFooter?.filter((item) => (item.side ?? "right") === side), -Infinity, Infinity, useTreePlugins("sessionFooter", machine.id));
  const latest = useLatestMachine(machine, items.length > 0);
  return (
    <>
      {items.map(({ part, item }) => (
        // A `when` that throws leaves the part out, as a header item's does.
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null}>
          <SessionFooterPart part={part} item={item} machine={latest} session={session} />
        </Part>
      ))}
      <SessionTrees views={trees} machine={machine} session={session} slot="session-footer" quiet />
    </>
  );
}

function SessionFooterPart({ part, item, machine, session }: { part: PluginPart; item: SessionFooterItem; machine: MachineInfo; session: SessionInfo }) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when(ctx)) return null;
  const Shown = item.component;
  return (
    <SessionScopeContext.Provider value={ctx}>
      {/* What throws is left out: the line is too small for the notice with "もう一度" (as P14). */}
      <Part part={part} fallback={null}>
        <Shown machine={machine} session={session} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

// ---- the popup by text selected in Claude's answers (P22) ----

/** Whether a plugin shows parts by text selected in Claude's answers (P22): without any, selections are not read. */
export function useAnswerSelectionParts(): boolean {
  const { parts } = usePluginRegistry();
  const trees = useAnyDaemonViews("answerSelection");
  return trees || parts.some((p) => (p.def.answerSelection?.length ?? 0) > 0);
}

/** How much of the answer around the selected text a view of plugin API 2 gets, before it and after it. */
const AROUND_SELECTION = 4000;

/**
 * The plugins' parts by text selected in one of Claude's answers, in a popup below the selection (above it when there
 * is no room), in the look of the SDK's Popover. It follows the selection as the conversation scrolls, and is hidden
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
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("answerSelection", machine.id);
  const items = ordered(parts, (def) => def.answerSelection, -Infinity, Infinity, useTreePlugins("answerSelection", machine.id));
  const latest = useLatestMachine(machine, items.length > 0);
  // contextElement: the popup moves as what scrolls the answer scrolls, and is hidden when the answer is scrolled away.
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => selection.range.getBoundingClientRect(), contextElement: selection.container } }),
    [selection],
  );
  if (items.length === 0 && trees.length === 0) return null;
  const selected: AnswerSelection = { text: selection.text, answer: selection.answer, start: selection.start, end: selection.end };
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
            {items.map(({ part, item }) => (
              // Drawn anew for every selection; a `when` that throws leaves the part out, as a header item's does.
              <Part key={`${part.info.id}.${item.id}.${selection.id}`} part={part} fallback={null} bare>
                <AnswerSelectionPart part={part} item={item} machine={latest} session={session} selection={selected} />
              </Part>
            ))}
            {trees.map(({ info, view }) => (
              // Made anew for every selection, as the web parts' parts are drawn anew.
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

function AnswerSelectionPart({
  part,
  item,
  machine,
  session,
  selection,
}: {
  part: PluginPart;
  item: AnswerSelectionItem;
  machine: MachineInfo;
  session: SessionInfo;
  selection: AnswerSelection;
}) {
  const ctx = sessionContext(part, machine, session);
  if (item.when && !item.when({ ...ctx, selection })) return null;
  const Shown = item.component;
  return (
    <SessionScopeContext.Provider value={ctx}>
      <Part part={part}>
        <Shown machine={machine} session={session} {...selection} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

// ---- a worktree's tabs and their screens (P15) ----

/** What a plugin gets of a worktree. */
function worktreeInfo(w: WorktreeSessions): WorktreeInfo {
  return {
    path: w.path,
    ...(w.branch ? { branch: w.branch } : {}),
    ...(w.repoFolder ? { repo: w.repoFolder } : {}),
    ...(w.github ? { github: w.github } : {}),
    sessions: w.sessions,
  };
}

/** The plugins' tabs of a worktree, after its sessions' tabs. `open`: the plugin's screen open below, if any. */
export function PluginWorktreeTabs({ worktree, open }: { worktree: WorktreeSessions; open?: WorktreeView }) {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("worktreeView", worktree.machine.id).filter((v) => v.view.label !== undefined);
  const lists = useDaemonViews("worktreeTabs", worktree.machine.id);
  const inViews = useTreePlugins("worktreeView", worktree.machine.id);
  const inTabs = useTreePlugins("worktreeTabs", worktree.machine.id);
  const items = ordered(parts, (def) => def.worktreeTabs, -Infinity, Infinity, new Set([...inViews, ...inTabs]));
  const machine = useLatestMachine(worktree.machine, items.length > 0);
  const shown = machine === worktree.machine ? worktree : { ...worktree, machine };
  return (
    // Without any tab (none of the hooks gave one), nothing shows, the line before them neither.
    <div className="flex shrink-0 gap-1 empty:hidden before:my-2 before:mr-1 before:w-px before:bg-border">
      {items.map(({ part, item }) => (
        // A hook that throws leaves its tabs out, as a header item's `when` does.
        <Part key={`${part.info.id}.${item.id}`} part={part} fallback={null} bare>
          <WorktreeTabs part={part} item={item} worktree={shown} open={open} />
        </Part>
      ))}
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

function WorktreeTabs({ part, item, worktree, open }: { part: PluginPart; item: WorktreeTabItem; worktree: WorktreeSessions; open?: WorktreeView }) {
  const ctx: WorktreeContext = { machine: worktree.machine, worktree: worktreeInfo(worktree), daemon: readiness(part.info, worktree.machine.id) };
  const tabs = item.useTabs(ctx) ?? [];
  return (
    <>
      {tabs.map((tab, i) => (
        <WorktreeTabButton key={i} plugin={part.info.id} tab={tab} worktree={worktree} open={open} />
      ))}
    </>
  );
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
  const Icon = tab.icon;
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
      {Icon && <Icon className="size-3.5 shrink-0" />}
      <span className="truncate">{tab.label}</span>
      {tab.badge !== undefined && <span className="rounded bg-surface-raised px-1 text-[10px] tabular-nums">{tab.badge}</span>}
    </button>
  );
}

/** The plugin's screen a worktree's tab opened, below the tabs. */
export function PluginWorktreeView({ worktree, view }: { worktree: WorktreeSessions; view: WorktreeView }) {
  const { infos, parts, errors, loading, synced } = usePluginRegistry();
  const tree = useDaemonViews("worktreeView", worktree.machine.id).find((v) => v.info.id === view.plugin && v.view.id === view.id);
  const info = infos.find((p) => p.id === view.plugin);
  const part = parts.find((p) => p.info.id === view.plugin);
  const still = viewStill(info, "worktreeView", view.id, "この画面はありません。", worktree.machine.id);
  const why = unavailable(info, part, errors, loading, synced, still.why);
  const View = part && Object.hasOwn(part.def.worktreeViews ?? {}, view.id) ? part.def.worktreeViews?.[view.id] : undefined;
  if (tree) return <TreeWorktreeView key={JSON.stringify([worktree.id, view.plugin, view.id])} info={tree.info} worktree={worktree} view={view} />;
  if (why || !part || !View) {
    return (
      <Notice title={still.title ?? info?.manifest.name ?? view.plugin}>
        <p>{why ?? "この画面はありません。"}</p>
        {why && <p className="mt-2">{toPlugins}で、入っているプラグインと、その状態を見られます。</p>}
      </Notice>
    );
  }
  return (
    <Part part={part} shows={JSON.stringify([worktree.id, view.id, view.params])}>
      <View machine={worktree.machine} worktree={worktreeInfo(worktree)} params={view.params} />
    </Part>
  );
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

/** A viewer of a plugin: its web part's, or a view of its daemon part drawn from its tree (`tree`). */
export type FoundViewer<V> = { part: PluginPart; viewer: V; tree?: undefined } | { tree: DaemonView; part?: undefined; viewer?: undefined };

/** The first viewer, in the plugins' order, that shows the file `name`: a tree where its plugin draws the place so. */
function findViewer<V extends { extensions: string[] }>(parts: PluginPart[], trees: DaemonView[], name: string, pick: (def: PluginDefinition) => V[] | undefined): FoundViewer<V> | undefined {
  const drawn = new Set(trees.map((t) => t.info.id));
  const tree = trees.find((t) => viewerShows({ extensions: t.view.extensions ?? [] }, name));
  for (const part of parts) {
    if (tree?.info.id === part.info.id) return { tree };
    if (drawn.has(part.info.id)) continue;
    const viewer = pick(part.def)?.find((v) => viewerShows(v, name));
    if (viewer) return { part, viewer };
  }
  return tree ? { tree } : undefined;
}

/** The plugins' view of the file at `path` on `machine`: the first plugin's, in the plugins' order, whose viewer shows it. */
export function useFileViewer(path: string, machine = ""): FoundViewer<FileViewer> | undefined {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("fileViewer", machine);
  return findViewer(parts, trees, path, (def) => def.fileViewers);
}

/** A plugin's view of a file in the file panel; Gasho's own (`fallback`) while it throws. */
export function PluginFileView({ part, viewer, tree, fallback, ...props }: FileViewerProps & FoundViewer<FileViewer> & { fallback: ReactNode }) {
  if (tree) {
    return (
      <DaemonViewPart info={tree.info} machine={props.machine.id} where={{ slot: "file-viewer", id: tree.view.id, sessionId: props.session.sessionId, filePath: props.path }} />
    );
  }
  const View = viewer.component;
  return (
    <SessionScopeContext.Provider value={sessionContext(part, props.machine, props.session)}>
      <Part part={part} fallback={fallback}>
        <View {...props} />
      </Part>
    </SessionScopeContext.Provider>
  );
}

// ---- the view of a file attached in a session's conversation (P23) ----

/** The plugins' view of a file attached as `name`: the first plugin's, in the plugins' order, whose viewer shows it. */
export function useAttachmentViewer(name: string, machine = ""): FoundViewer<AttachmentViewer> | undefined {
  const { parts } = usePluginRegistry();
  const trees = useDaemonViews("attachmentViewer", machine);
  return findViewer(parts, trees, name, (def) => def.attachmentViewers);
}

/** A plugin's view of an attached file, in the dialog the conversation opens. */
export function PluginAttachmentView({ part, viewer, tree, ...props }: AttachmentViewerProps & FoundViewer<AttachmentViewer>) {
  if (tree) {
    return (
      <DaemonViewPart
        info={tree.info}
        machine={props.machine.id}
        where={{ slot: "attachment-viewer", id: tree.view.id, sessionId: props.session.sessionId, attachment: { name: props.name, url: props.url } }}
      />
    );
  }
  const View = viewer.component;
  return (
    <SessionScopeContext.Provider value={sessionContext(part, props.machine, props.session)}>
      <Part part={part}>
        <View {...props} />
      </Part>
    </SessionScopeContext.Provider>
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
  const { parts } = usePluginRegistry();
  const trees = useHubViews("homeTile");
  const drawn = new Set(trees.map((t) => t.info.id));
  const [empty, setEmpty] = useState<ReadonlySet<string>>(NONE);
  const treeTiles = trees.map((t): PluginTile => {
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
  const webTiles = parts.filter((part) => !drawn.has(part.info.id)).flatMap((part) =>
    (part.def.homeTiles ?? []).map((t) => {
      const Tile = t.component;
      return {
        id: `${part.info.id}.${t.id}`,
        name: t.title,
        ...(t.after ? { after: t.after } : {}),
        size: t.size ?? "small",
        tall: t.tall === true,
        content: (
          <Part part={part}>
            <Tile />
          </Part>
        ),
      };
    }),
  );
  return [...webTiles, ...treeTiles];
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

// ---- sidebar badges (P1) ----

const badges = new Map<string, string | number | undefined>();
const badgeListeners = new Set<() => void>();
let badgeSnapshot = new Map(badges);

function setBadge(id: string, value: string | number | undefined): void {
  if (badges.get(id) === value) return;
  badges.set(id, value);
  badgeSnapshot = new Map(badges);
  for (const l of badgeListeners) l();
}

/** The badges of the plugins' sidebar items, by `plugin:<plugin>:<item>`. */
export function usePluginBadges(): Map<string, string | number | undefined> {
  return useSyncExternalStore(
    (l) => {
      badgeListeners.add(l);
      return () => badgeListeners.delete(l);
    },
    () => badgeSnapshot,
  );
}

function BadgeProbe({ id, use }: { id: string; use: () => string | number | undefined }) {
  const value = use();
  useEffect(() => setBadge(id, value), [id, value]);
  useEffect(() => () => setBadge(id, undefined), [id]);
  return null;
}

/** Runs the plugins' sidebar badge hooks out of sight; the sidebar reads the values (usePluginBadges). */
export function PluginBadgeProbes() {
  const { parts } = usePluginRegistry();
  return (
    <>
      {parts.flatMap((part) =>
        (part.def.sidebar ?? []).flatMap((item) => {
          const use = item.useBadge;
          if (!use) return [];
          const id = `plugin:${part.info.id}:${item.id}`;
          return [
            <Part key={id} part={part} fallback={null} bare>
              <BadgeProbe id={id} use={use} />
            </Part>,
          ];
        }),
      )}
    </>
  );
}

// ---- settings (P5) ----

/** The enabled plugins that have settings (in their manifest, or a part of their own for them), by name. */
export function usePluginsWithSettings(): PluginInfo[] {
  const { infos, parts } = usePluginRegistry();
  const trees = useHubTreePlugins("settings");
  return infos
    .filter(
      (info) =>
        info.enabled &&
        (Object.keys(info.manifest.settings ?? {}).length > 0 ||
          Object.keys(hubSettingsOf(info)).length > 0 ||
          trees.has(info.id) ||
          parts.find((p) => p.info.id === info.id)?.def.settings),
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
  const { parts } = usePluginRegistry();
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
        <PluginSettingsSection key={info.id} info={info} part={parts.find((p) => p.info.id === info.id)} pending={info.id === pending} />
      ))}
    </>
  );
}

const pluginSection = (plugin: string) => `plugin:${plugin}`;

function PluginSettingsSection({ info, part, pending }: { info: PluginInfo; part: PluginPart | undefined; pending: boolean }) {
  const [open, setOpen] = useSettingsSectionOpen(pluginSection(info.id));
  const trees = useHubViews("settings").filter((v) => v.info.id === info.id);
  // The settings view of the hub part (or of the daemon part) takes the place of the web part's.
  const Custom = trees.length > 0 ? undefined : part?.def.settings;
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
      {part && Custom && (
        <Part part={part}>
          <Custom />
        </Part>
      )}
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
