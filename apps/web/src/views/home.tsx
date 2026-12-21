// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The home screen: a dashboard of tiles of several sizes (a bento grid): the states of the sessions and the
// instructions sent lately as number tiles, the sessions as the largest tile, the notifications, the tokens used (the
// last 24 hours, and a year of days as a heatmap), then the latest operations and the working servers, with the plugins' tiles among them. As many columns as the home's
// width holds (TILE_COLUMNS), from two (on a phone, the number tiles two by two and the rest one under the other) to
// five. Only sessions started from Gasho are shown.
// A tile can be put elsewhere by dragging the handle at the middle of its top edge, or with the arrow keys once the
// handle has the focus; this browser keeps the order.
import { motion, useTransform } from "framer-motion";
import {
  CalendarDays,
  Camera,
  ChevronDown,
  CircleArrowUp,
  CircleDot,
  CircleStop,
  Cpu,
  FilePen,
  FolderDown,
  FolderGit2,
  FolderMinus,
  FolderPlus,
  FolderX,
  GitFork,
  Grab,
  GripHorizontal,
  Hand,
  Hourglass,
  Keyboard,
  Layers,
  Command,
  MemoryStick,
  Monitor,
  MonitorSmartphone,
  Moon,
  Mouse,
  MousePointer2,
  MousePointerClick,
  Pencil,
  Pin,
  Plus,
  Power,
  Puzzle,
  Rocket,
  RotateCcw,
  Send,
  Server,
  Square,
  ShieldCheck,
  Trash2,
  Zap,
  ZoomIn,
  type LucideIcon,
  SquareTerminal,
} from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { TileSize } from "@gasho/plugin-sdk";
import type {
  GashoNotification,
  MachineHookEvent,
  MachineInfo,
  SessionInfo,
  SessionStatus,
  TokenUsage,
} from "@gasho/protocol";
import { EFFORTS } from "@/components/session-controls";
import { StatusBadge } from "@/components/status-badge";
import { ActivityHeatmap } from "@/components/ui/activity-heatmap";
import { NotificationStack, type NotificationItem } from "@/components/ui/notification-stack";
import { MemoryMeters } from "@/components/memory-meters";
import { ScreenGrants } from "@/components/screen-grants";
import { CHART_BLUE, StatCard, TILE, TILE_SHADOW } from "@/components/ui/stat-card";
import { codexOffered, sessionAgent } from "@/lib/agents";
import { updateTo } from "@/lib/daemon-update";
import { branchLabel, formatCost, relativeTime, repoLabel, sessionLabel, waitingText } from "@/lib/format";
import { arrangeTiles, sameOrder, useSavedOrder } from "@/lib/order";
import { go } from "@/lib/route";
import { notificationShown, shownSessions, shownStatus } from "@/lib/sessions";
import { useSortable, type Sortable } from "@/lib/sortable";
import { PROMPT_TOOLS, SENJU } from "@/lib/beta";
import { cvpModelName, useSessionCvp } from "@/lib/cvp";
import { MAX_OPERATIONS, markRead, onConnected, requestTokenDays, useAppSelector, useBetaFeature } from "@/lib/store";
import { sumTokenDays, tokenDayOf } from "@/lib/token-days";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { usePluginTiles, type PluginTile } from "@/plugins/parts";
import { LaunchPanel } from "@/views/launch";

interface Row {
  machine: MachineInfo;
  s: SessionInfo;
}

/**
 * The grid's columns, by the home's width (a container query on the home, not the window's width, which the sidebar
 * shares): as many as hold 210px each (easyui's StatGrid) with the 16px gaps between them, two at the least.
 */
const TILE_COLUMNS = "grid-cols-2 @min-[662px]/home:grid-cols-3 @min-[888px]/home:grid-cols-4 @min-[1114px]/home:grid-cols-5";
/**
 * The columns a tile takes (docs/plugins.md, P6): with two columns, the number tiles one and the others both; from
 * three, a small tile one, a medium one two, and a large one all but the column of the notifications beside it.
 */
const TILE_SPANS: Record<TileSize, string> = {
  stat: "",
  small: "col-span-2 @min-[662px]/home:col-span-1",
  medium: "col-span-2",
  large: "col-span-2 @min-[888px]/home:col-span-3 @min-[1114px]/home:col-span-4",
};
/** Two rows high, from three columns. */
const TALL = "@min-[662px]/home:row-span-2";
/**
 * As high as its content rather than its row: the notifications' tile shares a row with the sessions' tile, which grows
 * with the sessions.
 */
const FIT = "self-start";
/** A plugin may name a size Gasho does not know (yet): it is then small. */
const tileClass = (size: TileSize, tall?: boolean) => cn(TILE_SPANS[size] ?? TILE_SPANS.small, tall && TALL);

/** The tiles, in their default order, with the names their handles are read out with. */
const TILE_NAMES = {
  busy: "作業中",
  waiting: "確認待ち",
  idle: "待機中",
  sent: "送った指示",
  sessions: "セッション",
  notifications: "通知",
  tokens: "トークン",
  tokenBreakdown: "トークンの内訳",
  tokenHeatmap: "トークンのヒートマップ",
  operations: "最近の操作",
  machines: "working server",
  memory: "メモリ",
} as const;
type TileId = keyof typeof TILE_NAMES;
const TILE_IDS = Object.keys(TILE_NAMES) as TileId[];
const isTile = (id: string): id is TileId => Object.hasOwn(TILE_NAMES, id);

/**
 * The default order with the plugins' tiles (docs/plugins.md, P6): each after the tile it names in `after` (after the
 * plugin tiles already put there), or at the end.
 */
function withPluginTiles(ids: readonly string[], tiles: readonly PluginTile[]): string[] {
  const out = [...ids];
  const placed = new Map<string, number>();
  for (const t of tiles) {
    const at = t.after ? out.indexOf(t.after) : -1;
    if (at < 0) {
      out.push(t.id);
      continue;
    }
    const n = placed.get(t.after ?? "") ?? 0;
    out.splice(at + 1 + n, 0, t.id);
    placed.set(t.after ?? "", n + 1);
  }
  return out;
}
/** Where this browser keeps the order the tiles were dragged into. */
const TILE_ORDER_KEY = "gasho.homeTiles";
/**
 * Tiles that moved, by their new ids, so a saved order keeps them where they were: Gasho's own GitHub tile moved into
 * the github plugin, which was then renamed git (the github id now names another plugin).
 */
const MOVED_TILES: Record<string, string> = { github: "git.repos", "github.repos": "git.repos" };

const NOTIFICATION_TYPE: Record<GashoNotification["kind"], NotificationItem["type"]> = {
  done: "success",
  permission: "warning",
  idle: "info",
  error: "warning",
};

/** Waiting first (they need an answer), then working, then idle; the latest activity first within each. */
const STATUS_ORDER: Record<SessionStatus, number> = { waiting: 0, busy: 1, idle: 2, unknown: 3 };
const HOUR = 3600_000;
/** Sessions shown before "すべて表示". */
const SESSIONS_SHOWN = 9;
/** Operations shown in their tile. */
const OPERATIONS_SHOWN = 6;

function openSession(machine: string, sessionId: string): void {
  go({ name: "session", machine, sessionId });
}

export function HomeView() {
  // Only what the home shows: the hooks' events other than Gasho's, the conversations and the rest draw it not again.
  const { machines, memory, notifications, operations, sent: sentAt, server } = useAppSelector((s) => ({
    machines: s.machines,
    memory: s.memory,
    notifications: s.notifications,
    operations: s.operations,
    sent: s.sent,
    server: s.server,
  }));
  const now = useNow();
  const senju = useBetaFeature(SENJU);
  const [launching, setLaunching] = useState(false);

  const rows = useMemo<Row[]>(
    () =>
      machines
        .flatMap((machine) => shownSessions(machine).map((s) => ({ machine, s })))
        .sort(
          (a, b) =>
            STATUS_ORDER[a.machine.connected ? shownStatus(a.s) : "unknown"] - STATUS_ORDER[b.machine.connected ? shownStatus(b.s) : "unknown"] ||
            (b.s.lastActivityAt ?? 0) - (a.s.lastActivityAt ?? 0),
        ),
    [machines],
  );
  const online = rows.filter((r) => r.machine.connected);
  const count = (status: SessionStatus) => online.filter((r) => shownStatus(r.s) === status).length;
  // Under each count, the sessions it counts.
  const names = (status: SessionStatus) => {
    const list = online.filter((r) => shownStatus(r.s) === status).map((r) => sessionLabel(r.s));
    if (list.length === 0) return "なし";
    return list.length <= 2 ? list.join("、") : `${list.slice(0, 2).join("、")} ほか ${list.length - 2} 件`;
  };
  const unread = notifications.filter((n) => !n.read && notificationShown(n, machines, server?.homeNotificationKinds));
  const sent = useMemo(() => sentTrend(operations, sentAt, now), [operations, sentAt, now]);
  const tokens = useMemo(() => tokenTrend(rows, now), [rows, now]);

  const [stored, saveOrder] = useSavedOrder(TILE_ORDER_KEY);
  const savedOrder = useMemo(() => stored?.map((id) => MOVED_TILES[id] ?? id), [stored]);
  // The plugins' tiles join Gasho's: in the default order after the tile they name, and in a saved order as tiles
  // added later do (arrangeTiles).
  const pluginTiles = usePluginTiles();
  const pluginKey = pluginTiles.map((t) => `${t.id}>${t.after ?? ""}`).join("|");
  // Computed again only when the tiles' ids or places change (pluginKey), not at every drawing.
  const defaultIds = useMemo(() => withPluginTiles(TILE_IDS, pluginTiles), [pluginKey]);
  const pluginById = new Map(pluginTiles.map((t) => [t.id, t]));
  const tileIds = useMemo(() => arrangeTiles(defaultIds, savedOrder), [defaultIds, savedOrder]);
  const sort = useSortable({
    ids: tileIds,
    mode: "grid",
    // Back in the default order, nothing is kept: a tile Gasho adds later then goes where it belongs.
    onCommit: (ids) => saveOrder(sameOrder(ids, defaultIds) ? undefined : ids),
    label: (id) => (isTile(id) ? TILE_NAMES[id] : (pluginById.get(id)?.name ?? id)),
  });

  // The tiles by id, with their sizes; the grid shows them in the order they were put in.
  const tiles: Record<TileId, { size: TileSize; fit?: boolean; content: ReactNode }> = {
    // The meters: each state's share of the sessions, in the colors of the state dots elsewhere in Gasho.
    busy: {
      size: "stat",
      content: (
        <StatCard
          label="作業中"
          icon={<Zap className="size-3.5" />}
          value={count("busy")}
          period={names("busy")}
          meter={{ total: online.length, color: "#f59e0b" }}
          className="h-full"
        />
      ),
    },
    waiting: {
      size: "stat",
      content: (
        <StatCard
          label="確認待ち"
          icon={<Hand className="size-3.5" />}
          value={count("waiting")}
          period={names("waiting")}
          valueClassName={count("waiting") > 0 ? "text-amber-400 dark:text-amber-400" : undefined}
          meter={{ total: online.length, color: "#f59e0b" }}
          className="h-full"
        />
      ),
    },
    idle: {
      size: "stat",
      content: (
        <StatCard
          label="待機中"
          icon={<Moon className="size-3.5" />}
          value={count("idle")}
          period={names("idle")}
          meter={{ total: online.length, color: "#10b981" }}
          className="h-full"
        />
      ),
    },
    sent: {
      size: "stat",
      content: (
        <StatCard
          label="送った指示"
          icon={<Send className="size-3.5" />}
          value={sent.total}
          trend={sent.trend}
          trendLabels={sent.labels}
          {...(sent.previous !== undefined ? { previous: sent.previous, deltaLabel: "前の24時間と比べて" } : {})}
          goodWhen="neither"
          period="過去24時間"
          color={CHART_BLUE}
          className="h-full"
        />
      ),
    },
    sessions: {
      size: "large",
      content: (
        <Tile title="セッション" icon={<Layers className="size-4" />}>
          <Sessions rows={rows} now={now} onLaunch={() => setLaunching(true)} />
        </Tile>
      ),
    },
    notifications: {
      size: "small",
      fit: true,
      content: (
        // The cards have padding of their own: the tile's is less, so that their titles have room.
        <Tile className="px-2 pb-2">
          <NotificationStack
            notifications={unread.map((n) => ({
              id: n.id,
              title: n.title,
              description: n.body ?? "",
              type: NOTIFICATION_TYPE[n.kind],
              time: relativeTime(n.at, now),
            }))}
            onDismiss={(id) => markRead([id])}
            // Only the ones listed: a kind the home does not show stays unread.
            onDismissAll={() => markRead(unread.map((n) => n.id))}
            onSelect={(id) => {
              const n = unread.find((x) => x.id === id);
              if (!n) return;
              markRead([id]);
              openSession(n.machine, n.sessionId);
            }}
          />
        </Tile>
      ),
    },
    tokens: {
      size: "small",
      content: (
        <StatCard
          label="トークン"
          icon={<Cpu className="size-3.5" />}
          value={tokens.total}
          trend={tokens.trend}
          trendLabels={tokens.labels}
          {...(tokens.previous ? { previous: tokens.previous, deltaLabel: "前の24時間と比べて" } : {})}
          goodWhen="neither"
          period={`過去24時間（${countsCodex(machines) ? "Claude Code と Codex" : "サブエージェントを含む"}）`}
          format={compact}
          color={CHART_BLUE}
          className="h-full"
        />
      ),
    },
    tokenBreakdown: {
      size: "medium",
      content: (
        <Tile title="トークンの内訳（過去24時間）" icon={<Cpu className="size-4" />}>
          <TokenBreakdown tokens={tokens} />
        </Tile>
      ),
    },
    tokenHeatmap: {
      size: "large",
      content: (
        <Tile title="トークンのヒートマップ" icon={<CalendarDays className="size-4" />}>
          <TokenHeatmap now={now} />
        </Tile>
      ),
    },
    operations: {
      size: "medium",
      content: (
        <Tile title="最近の操作" icon={<CircleDot className="size-4" />}>
          <Operations operations={operations} machines={machines} now={now} screen={senju} />
        </Tile>
      ),
    },
    machines: {
      size: "small",
      content: (
        <Tile title="working server" icon={<Server className="size-4" />}>
          <Machines machines={machines} now={now} />
        </Tile>
      ),
    },
    memory: {
      size: "small",
      content: (
        <Tile title="メモリ" icon={<MemoryStick className="size-4" />}>
          <MemoryMeters machines={machines} memory={memory} />
        </Tile>
      ),
    },
  };

  return (
    <div className="@container/home mx-auto flex max-w-7xl flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">ホーム</h1>
          <p className="text-sm text-muted-foreground">
            {machines.length} 台の working server・{rows.length} セッション
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {savedOrder && (
            <button
              type="button"
              onClick={() => saveOrder(undefined)}
              title="タイルを最初の並びに戻します"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <RotateCcw className="size-4" />
              並びを元に戻す
            </button>
          )}
          {!launching && (
            <button
              type="button"
              onClick={() => setLaunching(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
            >
              <Plus className="size-4" />
              新しいセッション
            </button>
          )}
        </div>
      </div>

      {launching && <LaunchPanel onClose={() => setLaunching(false)} />}

      {/* Positioned: the tiles' places are measured from it while one is dragged. */}
      <div className={cn("relative grid gap-3 sm:gap-4", TILE_COLUMNS)}>
        {sort.order.map((id) => {
          if (isTile(id)) {
            return (
              <BentoItem key={id} id={id} name={TILE_NAMES[id]} sort={sort} className={cn(tileClass(tiles[id].size), tiles[id].fit && FIT)}>
                {tiles[id].content}
              </BentoItem>
            );
          }
          const t = pluginById.get(id);
          return t ? (
            <BentoItem key={id} id={id} name={t.name} sort={sort} className={tileClass(t.size, t.tall)}>
              {t.content}
            </BentoItem>
          ) : null;
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        {sort.announcement}
      </p>
    </div>
  );
}

/** Where an arrow key (or Home, End) on a tile's handle moves the tile at `index` of `count`. */
function keyMove(key: string, index: number, count: number): number | undefined {
  if (key === "ArrowLeft" || key === "ArrowUp") return index - 1;
  if (key === "ArrowRight" || key === "ArrowDown") return index + 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}

/**
 * A place in the grid, holding a tile. The tile is dragged by the handle at the middle of its top edge (shown while
 * the pointer is over the tile, and always on a touch screen), or moved with the arrow keys once the handle has the
 * focus. The others make room while it is dragged.
 */
function BentoItem({ id, name, sort, className, children }: { id: string; name: string; sort: Sortable; className?: string; children: ReactNode }) {
  const p = sort.item(id);
  const lifted = sort.dragging && sort.active === id;
  // The place the tile will be dropped into stays where it is while the tile moves.
  const place = { x: useTransform(p.style.x, (v) => -v), y: useTransform(p.style.y, (v) => -v) };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = keyMove(e.key, sort.order.indexOf(id), sort.order.length);
    if (to === undefined) return;
    e.preventDefault();
    sort.moveTo(id, to);
  };
  return (
    <motion.div
      ref={p.ref}
      layout={p.layout}
      transition={p.transition}
      style={p.style}
      className={cn(
        "group/tile relative min-w-0 rounded-2xl",
        lifted && "shadow-2xl ring-1 shadow-black/50 ring-black/10 dark:ring-white/20",
        className,
      )}
    >
      {lifted && (
        <motion.div
          aria-hidden
          style={place}
          className="pointer-events-none absolute inset-0 rounded-2xl border border-dashed border-neutral-400/60 dark:border-white/20"
        />
      )}
      {children}
      <button
        type="button"
        aria-label={`「${name}」を移動`}
        title="ドラッグして移動（矢印キーでも動かせます）"
        onPointerDown={(e) => sort.start(id, e)}
        onKeyDown={onKeyDown}
        className={cn(
          "absolute top-0 left-1/2 z-10 flex h-5 w-10 -translate-x-1/2 cursor-grab touch-none items-start justify-center rounded-b-lg pt-0.5 text-neutral-400 outline-none select-none [-webkit-touch-callout:none] transition-[opacity,color,background-color] hover:bg-black/[0.04] hover:text-neutral-700 focus-visible:ring-2 focus-visible:ring-neutral-400/70 pointer-coarse:h-6 pointer-coarse:w-12 dark:text-neutral-500 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200 dark:focus-visible:ring-white/40",
          // Without a pointer that can hover (a touch screen), always shown.
          lifted ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      >
        <GripHorizontal className="size-4" />
      </button>
    </motion.div>
  );
}

/** A tile of the grid, with the same surface as the number tiles; it fills its place. */
function Tile({ title, icon, className, children }: { title?: string; icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn(TILE, TILE_SHADOW, "flex h-full flex-col p-4", className)}>
      {title && (
        <h2 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
          <span className="text-neutral-500">{icon}</span>
          {title}
        </h2>
      )}
      <div className="@container min-h-0 flex-1">{children}</div>
    </section>
  );
}

const compactFormat = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 });
const plainFormat = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });
/** 75,808 → "7.6万", 1,847 → "1,847": token counts at a glance. */
const compact = (n: number) => (n < 10_000 ? plainFormat.format(n) : compactFormat.format(n));
/** A share in percent, one decimal; a share too small for that is not shown as 0. */
const share = (part: number, whole: number) => {
  const pct = whole > 0 ? (part / whole) * 100 : 0;
  return pct > 0 && pct < 0.1 ? "0.1% 未満" : `${Math.round(pct * 10) / 10}%`;
};
const sumUsage = (u: TokenUsage) => u.input + u.output + u.cacheWrite + u.cacheRead;

/**
 * The kinds of tokens, in the order of the validated categorical palette (dark steps, all checks passed against the
 * tiles' surface #0b0b0c): the colors follow the kind, never its size.
 */
const TOKEN_KINDS: { key: keyof TokenUsage; name: string; color: string }[] = [
  { key: "input", name: "入力", color: "#3987e5" },
  { key: "output", name: "出力", color: "#d95926" },
  { key: "cacheWrite", name: "キャッシュへの書き込み", color: "#199e70" },
  { key: "cacheRead", name: "キャッシュからの読み込み", color: "#c98500" },
];

interface TokenTrend {
  /** The last 24 hours, in all, in twelve 2-hour steps, per kind and per session (the most first). */
  total: number;
  trend: number[];
  labels: string[];
  byKind: TokenUsage;
  bySession: { key: string; label: string; total: number }[];
  /** The 24 hours before, when any tokens were used then. */
  previous?: number;
}

/** The tokens the shown sessions used in the last 24 hours (the current hour and the 23 before it). */
function tokenTrend(rows: Row[], now: number): TokenTrend {
  const hourNow = Math.floor(now / HOUR) * HOUR;
  const start = hourNow - 23 * HOUR;
  const steps = Array.from({ length: 12 }, () => 0);
  const byKind: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  const bySession: TokenTrend["bySession"] = [];
  let previous = 0;
  for (const { machine, s } of rows) {
    let mine = 0;
    for (const [hour, u] of s.tokenHours ?? []) {
      const n = sumUsage(u);
      if (hour >= start && hour <= hourNow) {
        const i = Math.floor((hour - start) / (2 * HOUR));
        steps[i] = (steps[i] ?? 0) + n;
        for (const k of TOKEN_KINDS) byKind[k.key] += u[k.key];
        mine += n;
      } else if (hour >= start - 24 * HOUR && hour < start) previous += n;
    }
    if (mine > 0) bySession.push({ key: `${machine.id}/${s.sessionId}`, label: sessionLabel(s), total: mine });
  }
  const hm = (ms: number) => `${new Date(ms).getHours()}時`;
  return {
    total: sumUsage(byKind),
    trend: steps,
    labels: steps.map((_, i) => `${hm(start + i * 2 * HOUR)}〜${hm(start + (i + 1) * 2 * HOUR)}`),
    byKind,
    bySession: bySession.sort((a, b) => b.total - a.total),
    ...(previous > 0 ? { previous } : {}),
  };
}

/**
 * The last 24 hours' tokens by kind (a thin bar of the whole, then each kind with its swatch, amount and share) and by
 * session (bars from a common baseline, the most first).
 */
function TokenBreakdown({ tokens }: { tokens: TokenTrend }) {
  if (tokens.total === 0) return <p className="text-sm text-muted-foreground">過去24時間に使ったトークンはありません。</p>;
  const max = tokens.bySession[0]?.total ?? 0;
  return (
    <div className="grid grid-cols-1 gap-5 @xl:grid-cols-2">
      <div className="space-y-3">
        {/* The whole, split by kind: a 2px gap of the surface between the parts, no text on the bar. */}
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden>
          {TOKEN_KINDS.filter((k) => tokens.byKind[k.key] > 0).map((k) => (
            <div key={k.key} style={{ flexGrow: tokens.byKind[k.key], backgroundColor: k.color }} />
          ))}
        </div>
        <ul className="space-y-1.5 text-xs">
          {TOKEN_KINDS.map((k) => (
            <li key={k.key} className="flex items-center gap-2">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: k.color }} />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{k.name}</span>
              <span className="tabular-nums text-foreground">{compact(tokens.byKind[k.key])}</span>
              <span className="w-16 text-right tabular-nums text-muted-foreground">{share(tokens.byKind[k.key], tokens.total)}</span>
            </li>
          ))}
        </ul>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          キャッシュからの読み込みは、それまでの会話を毎回読み直した分です。
        </p>
      </div>
      <ul className="space-y-2" aria-label="セッションごとのトークン">
        {tokens.bySession.slice(0, 5).map((t) => (
          <li key={t.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-muted-foreground">{t.label}</span>
              <span className="shrink-0 tabular-nums text-foreground">{compact(t.total)}</span>
            </div>
            {/* A thin bar from a common baseline: square at the start, rounded at the data end. */}
            <div className="h-2 rounded-r-[4px] bg-white/[0.04]">
              <div className="h-full rounded-r-[4px]" style={{ width: `${max ? Math.max(2, (t.total / max) * 100) : 0}%`, backgroundColor: CHART_BLUE }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Whether the token totals may hold Codex's too: Codex can be started on a working server. The days do not say which
 * agent used them, so what the notes say goes by the working servers.
 */
const countsCodex = (machines: readonly MachineInfo[]): boolean => machines.some(codexOffered);

/** A year of the tokens used per day, of all working servers together; asked for when the home screen opens. */
export function TokenHeatmap({ now }: { now: number }) {
  const { tokenDays, tokenDaysReported, machines } = useAppSelector((s) => ({
    tokenDays: s.tokenDays,
    tokenDaysReported: s.tokenDaysReported,
    machines: s.machines,
  }));
  useEffect(() => {
    requestTokenDays();
    return onConnected(requestTokenDays);
  }, []);
  const data = useMemo(() => sumTokenDays(tokenDays ?? {}), [tokenDays]);
  if (!tokenDays) return <p className="text-sm text-muted-foreground">読み込んでいます…</p>;
  if (data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {tokenDaysReported
          ? "まだトークンの使用量はありません。Gasho から起動したセッションで使うと、ここに日ごとの量が出ます。"
          : "日ごとのトークン数を送る gasho-daemon がありません。gasho-daemon を更新すると、ここに出ます。"}
      </p>
    );
  }
  return (
    <>
      <ActivityHeatmap data={data} endDate={tokenDayOf(now)} unit="トークン" format={compact} />
      <p className="mt-2 text-[11px] text-muted-foreground">
        {countsCodex(machines)
          ? "日本時間で1日を区切っています。Claude Code はサブエージェントを含み、Codex はサブエージェントを除きます。"
          : "日本時間で1日を区切っています（サブエージェントを含む）。"}
      </p>
    </>
  );
}

/**
 * The instructions sent from Gasho in the last 24 hours, in twelve 2-hour steps, and in the 24 hours before when the
 * times on hand reach back that far: their times as the Gasho server told them (`sentAt`), or, from an older Gasho
 * server that tells none, those among the operations.
 */
export function sentTrend(
  operations: MachineHookEvent[],
  sentAt: number[] | undefined,
  now: number,
): { total: number; trend: number[]; labels: string[]; previous?: number } {
  const sent = sentAt ?? operations.filter((e) => e.event === "Gasho:session.input").map((e) => e.at);
  const start = now - 24 * HOUR;
  const trend = Array.from({ length: 12 }, (_, i) => {
    const from = start + i * 2 * HOUR;
    return sent.filter((at) => at >= from && at < from + 2 * HOUR).length;
  });
  const labels = Array.from({ length: 12 }, (_, i) => {
    const from = new Date(start + i * 2 * HOUR);
    const to = new Date(start + (i + 1) * 2 * HOUR);
    const hm = (d: Date) => d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
    return `${hm(from)}〜${hm(to)}`;
  });
  const total = trend.reduce((a, b) => a + b, 0);
  // All of the 48 hours are on hand when fewer than the most kept are, or when the oldest is older than 48 hours.
  const kept = sentAt ?? operations.map((e) => e.at);
  const oldest = kept[0] ?? now;
  const covered = kept.length < MAX_OPERATIONS || oldest <= now - 48 * HOUR;
  const previous = covered ? sent.filter((at) => at >= now - 48 * HOUR && at < start).length : undefined;
  return { total, trend, labels, ...(previous !== undefined ? { previous } : {}) };
}

function Sessions({ rows, now, onLaunch }: { rows: Row[]; now: number; onLaunch: () => void }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) {
    return (
      <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border p-6 text-center">
        <p className="text-sm text-muted-foreground">Gasho から起動したセッションはまだありません。</p>
        <button
          type="button"
          onClick={onLaunch}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:border-border-hover"
        >
          <Rocket className="size-4" />
          セッションを起動する
        </button>
      </div>
    );
  }
  const shown = all ? rows : rows.slice(0, SESSIONS_SHOWN);
  return (
    <>
      <ul className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @4xl:grid-cols-3">
        {shown.map((r) => (
          <li key={`${r.machine.id}/${r.s.sessionId}`}>
            <SessionCard row={r} now={now} />
          </li>
        ))}
      </ul>
      {rows.length > SESSIONS_SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="mt-3 text-xs text-muted-foreground hover:text-foreground">
          {all ? "少なく表示" : `すべて表示（${rows.length}）`}
        </button>
      )}
    </>
  );
}

function SessionCard({ row: { machine, s }, now }: { row: Row; now: number }) {
  const waiting = machine.connected && s.status === "waiting";
  const branch = branchLabel(s);
  const effort = EFFORTS.find((e) => e.id === s.effort)?.name;
  // Fast mode is switched with the button of tools (the Beta feature prompt-tools).
  const fast = useBetaFeature(PROMPT_TOOLS) && s.fast;
  // 「Opus 5.5 CVP」 (the Beta feature cvp-model-label).
  const cvp = useSessionCvp(s);
  const model = s.model ? cvpModelName(s.model.replace(/\s*\(default\)\s*$/i, ""), cvp) : undefined;
  const cost = formatCost(s.costUSD);
  // A div with the button that opens the session in it, and under it the session's grants of Senjus' screens (the Beta
  // feature senju), whose buttons cannot be inside that button.
  return (
    <div
      className={cn(
        "flex h-full w-full min-w-0 flex-col rounded-xl ring-1 transition-colors",
        waiting ? "bg-amber-500/[0.06] ring-amber-500/40 hover:ring-amber-500/60" : "bg-white/[0.03] ring-white/[0.06] hover:bg-white/[0.05] hover:ring-white/[0.12]",
      )}
    >
      <button
        type="button"
        onClick={() => openSession(machine.id, s.sessionId)}
        className="flex w-full min-w-0 flex-1 flex-col gap-2 rounded-xl p-3 text-left"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {machine.connected ? <StatusBadge status={shownStatus(s)} hibernation={s.hibernation} /> : <span>オフライン</span>}
          <span className="shrink-0">{relativeTime(s.lastActivityAt, now)}</span>
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{sessionLabel(s)}</p>
          <p className="truncate text-xs text-muted-foreground">
            {repoLabel(s)}
            {branch && ` · ${branch}`}
            {` · ${machine.name}`}
          </p>
        </div>
        {waiting && <p className="text-xs text-amber-400">{waitingText(s)}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          {model && <Chip title={model.title}>{model.name}</Chip>}
          {effort && <Chip>{effort}</Chip>}
          {s.ultracode && <Chip className="bg-violet-500/15 text-violet-200">Ultracode</Chip>}
          {fast && <Chip className="bg-cyan-500/15 text-cyan-200">Fast</Chip>}
          {s.pendingInputs ? <Chip className="bg-amber-500/10 text-amber-300">送信待ち {s.pendingInputs}</Chip> : null}
          {s.tokens && sumUsage(s.tokens) > 0 && (
            <span
              className="ml-auto tabular-nums"
              title={`このセッションでこれまでに使ったトークン（サブエージェント${sessionAgent(s) === "codex" ? "を除く" : "を含む"}）`}
            >
              {compact(sumUsage(s.tokens))} トークン
            </span>
          )}
          {cost && <span className={cn("tabular-nums", !(s.tokens && sumUsage(s.tokens) > 0) && "ml-auto")}>{cost}</span>}
        </div>
      </button>
      <ScreenGrants machine={machine} session={s} />
    </div>
  );
}

function Chip({ className, title, children }: { className?: string; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn("rounded-md bg-white/[0.06] px-1.5 py-0.5", className)}>
      {children}
    </span>
  );
}

/** The operations shown, by the event the Gasho server records for each, with their icons. */
const OPERATION_ICONS: Record<string, LucideIcon> = {
  "Gasho:session.launch": Rocket,
  "Gasho:session.input": Send,
  "Gasho:session.interrupt": Square,
  "Gasho:session.stopTask": CircleStop,
  "Gasho:session.rename": Pencil,
  "Gasho:session.pin": Pin,
  "Gasho:session.fork": GitFork,
  "Gasho:session.remove": Trash2,
  "Gasho:session.end": Power,
  "Gasho:permission.answer": ShieldCheck,
  "Gasho:folder.create": FolderPlus,
  "Gasho:repo.clone": FolderDown,
  "Gasho:repo.register": FolderGit2,
  "Gasho:repo.unregister": FolderMinus,
  "Gasho:file.write": FilePen,
  "Gasho:worktree.remove": FolderX,
  "Gasho:plugin.call": Puzzle,
  "Gasho:plugin.enable": Puzzle,
  "Gasho:plugin.machines": Puzzle,
  "Gasho:plugin.setting": Puzzle,
  "Gasho:plugin.install": Puzzle,
  "Gasho:plugin.update": Puzzle,
  "Gasho:plugin.remove": Puzzle,
  "Gasho:daemon.update": CircleArrowUp,
  "Gasho:terminal.open": SquareTerminal,
  "Gasho:terminal.close": SquareTerminal,
  "Gasho:terminal.end": SquareTerminal,
};

/**
 * The calls of a session's screen tools (gasho-daemon's record of each, Gasho:screen.<command>, 4rtofl/Gasho.Epic#782),
 * shown while the Beta feature senju is enabled, with their icons. Their summary is "<the Senju's name>: <the command> →
 * <what came of it>", or the command alone for those of no Senju (devices, wait).
 */
const SCREEN_ICONS: Record<string, LucideIcon> = {
  "Gasho:screen.screenshot": Camera,
  "Gasho:screen.zoom": ZoomIn,
  "Gasho:screen.click": MousePointerClick,
  "Gasho:screen.type_text": Keyboard,
  "Gasho:screen.key": Command,
  "Gasho:screen.scroll": Mouse,
  "Gasho:screen.move": MousePointer2,
  "Gasho:screen.drag": Grab,
  "Gasho:screen.devices": MonitorSmartphone,
  "Gasho:screen.wait": Hourglass,
};

const isScreen = (e: MachineHookEvent): boolean => Object.hasOwn(SCREEN_ICONS, e.event);

/** A row of 「最近の操作」: one record, or the calls of a session's screen tools one after another, the latest first. */
export type OperationRow = { kind: "one"; event: MachineHookEvent } | { kind: "screen"; events: MachineHookEvent[] };

/**
 * The rows of 「最近の操作」, the latest first, at most `count`: the records shown (the screen tools' only when `screen`),
 * and those of the screen tools that follow one another in a session, with no other record shown between them, as one
 * row. One call alone is a row of its own.
 */
export function operationRows(operations: readonly MachineHookEvent[], screen: boolean, count = OPERATIONS_SHOWN): OperationRow[] {
  const rows: OperationRow[] = [];
  for (let i = operations.length - 1; i >= 0; i--) {
    const e = operations[i]!;
    if (screen && isScreen(e)) {
      const last = rows.at(-1);
      const run = last?.kind === "screen" ? last.events : last?.kind === "one" && isScreen(last.event) ? [last.event] : undefined;
      if (run && run[0]!.machine === e.machine && run[0]!.sessionId === e.sessionId) {
        rows[rows.length - 1] = { kind: "screen", events: [...run, e] };
        continue;
      }
    } else if (!Object.hasOwn(OPERATION_ICONS, e.event)) continue;
    if (rows.length === count) break;
    rows.push({ kind: "one", event: e });
  }
  return rows;
}

/** The Senju a screen tool's call was for: its summary up to the first ": "; none for devices and wait. */
const screenDevice = (e: MachineHookEvent): string | undefined => {
  const summary = e.summary ?? "";
  const at = summary.indexOf(": ");
  return at > 0 ? summary.slice(0, at) : undefined;
};

/**
 * A row of calls in words: 「画面の操作 3 回・モックの Senju」, 「画面の操作 3 回・モックの Senju ほか」 when they were for
 * more than one Senju (the one of the latest call named, as its time is shown), 「画面の操作 3 回」 when for none.
 * `events` are the latest first.
 */
export function screenRunText(events: readonly MachineHookEvent[]): string {
  const devices = [...new Set(events.flatMap((e) => screenDevice(e) ?? []))];
  const what = `画面の操作 ${events.length} 回`;
  if (devices.length === 0) return what;
  return `${what}・${devices[0]}${devices.length > 1 ? " ほか" : ""}`;
}

/**
 * What Gasho was asked to do lately: starting, forking, renaming and removing sessions, instructions and stops, the
 * folders made and repositories cloned to start sessions in, the repositories registered and taken off, the worktrees
 * removed, and the files saved or made in sessions' folders (the Gasho server's records); with `screen` (the Beta
 * feature senju), the calls of sessions' screen tools too, those following one another in a session as one row, which
 * opens to show each.
 */
function Operations({ operations, machines, now, screen }: { operations: MachineHookEvent[]; machines: MachineInfo[]; now: number; screen: boolean }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rows = operationRows(operations, screen);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">まだ操作はありません。</p>;
  const sessionOf = (e: MachineHookEvent) => {
    const m = machines.find((x) => x.id === e.machine);
    return { m, s: m?.sessions.find((x) => x.sessionId === e.sessionId) };
  };
  return (
    <ol className="space-y-0.5">
      {rows.map((row, i) => {
        if (row.kind === "screen") {
          const latest = row.events[0]!;
          // By its first call, which stays while more come: an open row stays open.
          const first = row.events.at(-1)!;
          const key = `${first.machine}-${first.sessionId}-${first.at}`;
          const { s } = sessionOf(latest);
          const expanded = open.has(key);
          const toggle = () =>
            setOpen((o) => {
              const next = new Set(o);
              if (!next.delete(key)) next.add(key);
              return next;
            });
          return (
            <li key={key}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={toggle}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.04]"
              >
                <Monitor className="mt-0.5 size-3.5 shrink-0 text-neutral-500" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{screenRunText(row.events)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {s ? sessionLabel(s) : "終了したセッション"} · {relativeTime(latest.at, now)}
                  </span>
                </span>
                <ChevronDown className={cn("mt-0.5 size-3.5 shrink-0 text-neutral-500 transition-transform", !expanded && "-rotate-90")} aria-hidden />
              </button>
              {expanded && (
                // Every call is there, however many: past a few, they scroll within the tile.
                <ol aria-label={screenRunText(row.events)} className="ml-6 max-h-72 overflow-y-auto border-l border-white/[0.06] pl-1">
                  {row.events.map((e, j) => {
                    const Icon = SCREEN_ICONS[e.event] ?? Monitor;
                    const { m, s } = sessionOf(e);
                    const body = (
                      <>
                        <Icon className="mt-0.5 size-3.5 shrink-0 text-neutral-500" />
                        <span className="min-w-0 flex-1">
                          {/* Wrapped, not cut: what came of the call is at its end. */}
                          <span className="block text-sm break-words text-foreground">{operationText(e)}</span>
                          <span className="block truncate text-xs text-muted-foreground">{relativeTime(e.at, now)}</span>
                        </span>
                      </>
                    );
                    return (
                      <li key={`${e.at}-${j}`}>
                        {s && m ? (
                          <button
                            type="button"
                            onClick={() => openSession(m.id, s.sessionId)}
                            className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1 text-left hover:bg-white/[0.04]"
                          >
                            {body}
                          </button>
                        ) : (
                          <div className="flex items-start gap-2.5 px-2 py-1">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </li>
          );
        }
        const e = row.event;
        const { m, s } = sessionOf(e);
        const Icon = OPERATION_ICONS[e.event] ?? SCREEN_ICONS[e.event] ?? Send;
        const what = operationText(e);
        // A launch's session is not known yet, a removed one is gone, and a folder or a clone has none: these show the
        // working server instead.
        const where = s
          ? sessionLabel(s)
          : !e.sessionId || e.event === "Gasho:session.remove"
            ? (m?.name ?? (e.event.startsWith("Gasho:plugin.") ? "プラグイン" : ""))
            : "終了したセッション";
        const body = (
          <>
            <Icon className="mt-0.5 size-3.5 shrink-0 text-neutral-500" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-foreground">{what}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {where} · {relativeTime(e.at, now)}
              </span>
            </span>
          </>
        );
        return (
          <li key={`${e.at}-${i}`}>
            {s && m ? (
              <button
                type="button"
                onClick={() => openSession(m.id, s.sessionId)}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.04]"
              >
                {body}
              </button>
            ) : (
              <div className="flex items-start gap-2.5 px-2 py-1.5">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** One record in words: the instruction's text, or what was done. The device that asked is left out. */
export function operationText(e: MachineHookEvent): string {
  // A screen tool's call (gasho-daemon's own words): as it is.
  if (isScreen(e)) return e.summary ?? "";
  const summary = (e.summary ?? "").replace(/\s*\(by [^)]*\)\s*$/, "");
  // The plugins (docs/plugins.md): "Name [on]", "Name：where", "Name：label = value", "Name：what was done".
  if (e.event === "Gasho:plugin.enable") {
    const on = summary.endsWith("[on]");
    return `プラグインを${on ? "有効" : "無効"}にした：${summary.replace(/\s*\[(on|off)\]$/, "")}`;
  }
  if (e.event === "Gasho:plugin.machines") return `プラグインを動かす working server を変更：${summary}`;
  if (e.event === "Gasho:plugin.setting") return `プラグインの設定を変更：${summary.replace(/ = .*$/, "")}`;
  // "Name 1.2.0", "Name 1.2.0 → 1.3.0", "Name" ("Name [link]" for one being developed).
  if (e.event === "Gasho:plugin.install") return `プラグインを追加：${summary}`;
  if (e.event === "Gasho:plugin.update") return `プラグインを更新：${summary}`;
  if (e.event === "Gasho:plugin.remove") return `プラグインを外した：${summary.replace(/\s*\[link\]$/, "")}`;
  if (e.event === "Gasho:plugin.call") return summary;
  // A plugin's terminal (plugin API 1.22): "Name：folder".
  if (e.event === "Gasho:terminal.open" || e.event === "Gasho:terminal.close" || e.event === "Gasho:terminal.end") {
    const what = e.event === "Gasho:terminal.open" ? "ターミナルを開いた" : e.event === "Gasho:terminal.close" ? "ターミナルを閉じた" : "ターミナルを終了";
    const plugin = summary.split("：")[0];
    return plugin ? `${what}：${plugin}` : what;
  }
  // "0.15.0 → 0.16.0": the version it ran and the one asked for.
  if (e.event === "Gasho:daemon.update") return `gasho-daemon を更新：${summary}`;
  // The folder's last name; "[trust]" when Claude Code was told to trust it.
  if (e.event === "Gasho:session.launch" || e.event === "Gasho:folder.create") {
    const dir = summary.replace(/\s*\[trust\]$/, "");
    const what = e.event === "Gasho:folder.create" ? "フォルダーを作成" : dir === summary ? "起動" : "信頼して起動";
    return `${what}：${dir.split("/").filter(Boolean).pop() ?? dir}`;
  }
  // "owner/name → where it went".
  if (e.event === "Gasho:repo.clone") return `clone：${summary.split(" → ")[0]}`;
  // The folder given: the repository's own, or a folder in one of its worktrees.
  if (e.event === "Gasho:repo.register" || e.event === "Gasho:repo.unregister") {
    return `${e.event === "Gasho:repo.register" ? "リポジトリを登録" : "リポジトリを解除"}：${summary.split("/").filter(Boolean).pop() ?? summary}`;
  }
  // "notes/a.md [new] [1KB]": the file's path in the session's folder, whether it was made, its size.
  if (e.event === "Gasho:file.write") {
    const file = summary.replace(/(\s*\[(new|\d+KB)\])+$/, "");
    return `${/\[new\]/.test(summary.slice(file.length)) ? "ファイルを作成" : "ファイルを保存"}：${file.split("/").pop() ?? file}`;
  }
  if (e.event === "Gasho:session.interrupt") return "作業を止めた";
  // What was stopped and its kind ("[shell]"), or "[all]".
  if (e.event === "Gasho:session.stopTask") {
    const title = summary.replace(/\s*\[(all|shell|monitor|agent|workflow)\]$/, "");
    return title ? `バックグラウンドのタスクを止めた：${title}` : "バックグラウンドのタスクをすべて止めた";
  }
  // The new name, the fork's name, the removed session's name.
  if (e.event === "Gasho:session.rename") return summary ? `名前を変更：${summary}` : "名前を変えた";
  // "name [pin]", "name [unpin]".
  if (e.event === "Gasho:session.pin") {
    const name = summary.replace(/\s*\[(pin|unpin)\]$/, "");
    const what = /\[unpin\]$/.test(summary) ? "タブの固定を解除" : "タブを固定";
    return name ? `${what}：${name}` : what;
  }
  if (e.event === "Gasho:session.fork") return summary ? `フォーク：${summary}` : "フォークした";
  if (e.event === "Gasho:session.remove") return summary ? `削除：${summary}` : "セッションを削除した";
  if (e.event === "Gasho:session.end") return `Gasho の外の会話を終了：${summary}`;
  // "/path [branch: b] [force] [sessions: a, b] [via: plugin]": the worktree's folder, by its last name.
  if (e.event === "Gasho:worktree.remove") {
    const dir = summary.replace(/(\s*\[(branch|sessions|via): [^\]]*\]|\s*\[force\])+$/, "");
    return `worktree を削除${/\[force\]/.test(summary) ? "（変更を捨てて）" : ""}：${dir.split("/").filter(Boolean).pop() ?? dir}`;
  }
  // "[allow] Bash npm test": the answer, then the tool and what it was asked for. "[answer] Color → Blue": Claude's
  // questions answered; "[approve] title", "[revise] what to change": a plan approved, or sent back.
  if (e.event === "Gasho:permission.answer") {
    const m = /^\[(allow|always|deny|answer|approve|revise)\]\s*(.*)$/.exec(summary);
    let rest = m?.[2] ?? "";
    let what = { allow: "許可", always: "今後も許可", deny: "拒否", answer: "質問に回答", approve: "計画を承認", revise: "計画の修正を依頼" }[m?.[1] as "allow"] ?? "権限の確認に回答";
    // A question or a plan turned down without an answer: Claude stopped.
    const stopped = m?.[1] === "deny" ? /^(AskUserQuestion|ExitPlanMode)\b\s*(.*)$/.exec(rest) : null;
    if (stopped) {
      what = stopped[1] === "AskUserQuestion" ? "質問に答えずに止めた" : "計画を承認せずに止めた";
      rest = stopped[2] ?? "";
    }
    return rest ? `${what}：${rest}` : what;
  }
  const text = summary.replace(/\s*\[(model|effort|ultracode|fast|file|via): [^\]]*\]/g, "").trim();
  const files = (summary.match(/\[file: /g) ?? []).length;
  return text || (files > 0 ? `ファイルを ${files} 件送った` : "指示を送った");
}

function Machines({ machines, now }: { machines: MachineInfo[]; now: number }) {
  const latest = useAppSelector((s) => s.latest);
  if (machines.length === 0) return <p className="text-sm text-muted-foreground">登録された working server はありません。</p>;
  return (
    <ul className="space-y-2.5">
      {machines.map((m) => (
        <li key={m.id} className="flex items-start gap-2.5">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", m.connected ? "bg-emerald-500" : "bg-neutral-600")} aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{m.name}</p>
            <p className="text-xs text-muted-foreground">
              {m.connected
                ? `接続中・セッション ${shownSessions(m).length}${m.daemonVersion ? `・gasho-daemon ${m.daemonVersion}` : ""}${updateTo(m, latest) ? "（更新できます）" : ""}`
                : `オフライン・最後の接続 ${relativeTime(m.lastSeen, now)}`}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
