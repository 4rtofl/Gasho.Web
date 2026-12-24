// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins screen (docs/plugins.md, P9), opened from "プラグイン" in the sidebar: the plugins installed on the Gasho
// server, whether each is enabled (a switch), how its daemon part stands on each working server (it runs on every one
// while the plugin is enabled), and why it cannot be used when it cannot; and the plugins of GashoPlugins (its catalog,
// P10), listed by genre, to add, update and remove. Every change goes live at once (hot reload). Plugins being
// developed are linked with the Gasho server's command instead (npm run hub:plugin -- add --link), and are never
// updated from the catalog.
// It is a grid of cards (4rtofl/Gasho.Epic#331): every plugin,
// installed or in the catalog of GashoPlugins, as a card, narrowed down by the tabs (入れているもの・探す・更新), a genre
// and the search box. A card adds or updates its plugin where it is; pressed, it opens the plugin's detail (a dialog, or
// a sheet from the bottom on a phone): what it asks Gasho to do, where it runs, how it stands on each working server,
// and one button to update, disable or enable it, with removing beside it. A removal waits while 「元に戻す」 is offered
// and is never sent if it is pressed. The look is black with one accent (emerald) for the updates, the update buttons
// and what runs. A plugin's settings are on the settings screen: the detail only links to them.
import { AnimatePresence, motion } from "framer-motion";
import { Check, Lock, LoaderCircle, Plus, RefreshCw, Settings2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { CatalogPlugin, MachineInfo, PluginCatalog, PluginCommand, PluginDaemonState, PluginInfo, PluginPermission } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { AnimatedTabList } from "@/components/ui/animated-tab-list";
import { IOSSearchBar } from "@/components/ui/ios-search-bar";
import { PeekCard } from "@/components/ui/peek-card";
import { SheetContent } from "@/components/ui/sheet";
import { SplitButton } from "@/components/ui/split-button";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { UndoToast } from "@/components/ui/undo-toast";
import { ConfirmUpdateAll, UpdateAllButton, useUpdateAll } from "@/components/update-all";
import { ABSORBED_NOTE, isAbsorbed } from "@/lib/absorbed-plugins";
import { useFocusBack } from "@/lib/focus-back";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { oldDaemonWarning, oldDaemonWarnings } from "@/lib/old-daemons";
import { motionTransitions } from "@/lib/motion-tokens";
import { notInCatalog, updatesOf } from "@/lib/plugin-catalog";
import { genreName } from "@/lib/plugin-genres";
import { PERMISSION_NAMES, type PluginEntry, type PluginTab, asksOf, canUpdate, filterEntries, monogram, placeOf, pluginEntries, tabCounts } from "@/lib/plugins-grid";
import { go } from "@/lib/route";
import { requestCatalog, sendPluginCommand, useAppState } from "@/lib/store";
import { cn } from "@/lib/utils";
import { usePluginsWithSettings } from "@/plugins/parts";
import { apiSupported } from "@/plugins/definition";
import { useHubListPlugins } from "@/plugins/hub-lists";
import { oldKind } from "@/plugins/old";
import { useSessionListMode } from "@/plugins/session-list";
import { enabledThemes } from "@/plugins/theme";

const STATE: Record<PluginDaemonState, { label: string; className: string; dot: string }> = {
  running: { label: "動いている", className: "text-emerald-400", dot: "bg-emerald-400" },
  stopped: { label: "起動中", className: "text-muted-foreground", dot: "bg-muted-foreground" },
  off: { label: "動かさない", className: "text-muted-foreground", dot: "bg-muted-foreground" },
  old: { label: "gasho-daemon が古い", className: "text-amber-400", dot: "bg-amber-400" },
  failed: { label: "失敗", className: "text-red-400", dot: "bg-red-400" },
  offline: { label: "オフライン", className: "text-muted-foreground", dot: "bg-muted-foreground/50" },
};

/** Adding or updating fetches the plugin's file first (the Gasho server gives up after 2 minutes). */
const INSTALL_WAIT_MS = 150_000;

/** What a new version asks Gasho to do, on one line; undefined when it asks for nothing. */
function permissionsText(plugin: CatalogPlugin | undefined): string | undefined {
  const { permissions, commands } = asksOf(plugin);
  if (permissions.length === 0) return undefined;
  const run = commands.length > 0 ? `（${commands.join("・")}）` : "";
  return `権限：${permissions.map((p) => `${PERMISSION_NAMES[p] ?? p}${p === "process" ? run : ""}`).join("、")}`;
}

const needsApi = (api: string) => `この Gasho では使えません（プラグインの API ${api} が要ります）。`;

/**
 * Why the catalog could not be read (the list shown is then the one read before, if any). Where it is read from and
 * when are not shown: there is one repository, and 「再読み込み」's icon turns while it is read.
 */
function CatalogStatus({ catalog }: { catalog: PluginCatalog | undefined }) {
  if (!catalog) return <p className="text-sm text-muted-foreground">Gasho サーバーに入っているプラグインです。</p>;
  return catalog.error ? <p className="text-xs text-red-400">一覧を読めませんでした：{catalog.error}</p> : null;
}

/**
 * Why an installed plugin is not used in full: Gasho took it in, it is of the old make, or a theme or a session list that
 * another one's stands in for.
 */
function usePluginNote(): (info: PluginInfo) => string | undefined {
  const infos = useAppState().plugins;
  const [themeInUse, ...othersEnabled] = enabledThemes(infos);
  // The sidebar's session list is the first such plugin's (P17); another's is not used. While it shows, the worktrees'
  // groupings (P18) are not used either.
  const [listInUse, ...otherLists] = useHubListPlugins("sessionCategories");
  const groupings = useHubListPlugins("worktreeGroupings");
  const listMode = useSessionListMode();
  return (info) =>
    // One that Gasho took in (lib/absorbed-plugins): what it showed is Gasho's own now, enabled or not.
    isAbsorbed(info.id)
      ? ABSORBED_NOTE
      : themeInUse && othersEnabled.some((t) => t.id === info.id)
        ? `テーマが2つ以上有効です。当てているのは ${themeInUse.manifest.name} です。使わないテーマを無効にしてください。`
        : listInUse && otherLists.some((p) => p.id === info.id)
          ? `サイドバーのセッションの一覧を決めるプラグインが2つ以上有効です。使っているのは ${listInUse.manifest.name} の一覧です。`
          : listInUse && listMode.kind !== "gasho" && groupings.some((p) => p.id === info.id) && !otherLists.some((p) => p.id === info.id) && listInUse.id !== info.id
            ? `${listInUse.manifest.name} がサイドバーをセッションの一覧にしているので、worktree の分け方は使っていません。`
            : oldKind(info);
}

/** 「すべて更新」 of plugins: updates them one after another to the catalog's version (`updates`, by id). */
function usePluginUpdateAll(updates: Map<string, CatalogPlugin>) {
  return useUpdateAll(async ({ id }) => {
    const version = updates.get(id)?.version;
    const r = await sendPluginCommand({ type: "plugin.update", plugin: id }, INSTALL_WAIT_MS);
    return r.ok ? undefined : `${version ? `${version} に` : ""}更新できませんでした。${r.error ?? ""}`;
  });
}

/** What 「すべて更新」 asks before it updates `updatable` to their versions in `updates`. */
function ConfirmPluginUpdates({
  updatable,
  updates,
  machines,
  onClose,
  onConfirm,
}: {
  updatable: PluginInfo[];
  updates: Map<string, CatalogPlugin>;
  machines: MachineInfo[];
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmUpdateAll
      title={`${updatable.length} 個のプラグインを更新しますか？`}
      items={updatable.map((info) => ({
        id: info.id,
        label: (
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{info.manifest.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {info.manifest.version ? `${info.manifest.version} → ` : ""}
              {updates.get(info.id)?.version}
            </span>
          </span>
        ),
        detail: permissionsText(updates.get(info.id)),
      }))}
      warnings={oldDaemonWarnings(
        updatable.flatMap((info) => (info.enabled ? (updates.get(info.id) ?? []) : [])),
        machines,
      )}
      notes={[
        "1つずつ順に、GashoPlugins の新しいバージョンを取ってきて入れ替えます。入れ替えると、開いている画面と gasho-daemon で、すぐに新しいバージョンが動きます。",
        "うまくいかなかったプラグインはそのままにして、残りを続けます。",
        "この画面を離れると、そのとき更新しているプラグインのあとは更新しません。",
      ]}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

type Busy = "install" | "update" | "change";

const FAILED: Record<Busy, string> = { install: "入れられませんでした。", update: "更新できませんでした。", change: "変えられませんでした。" };

/** How long 「入れました」「更新しました」 stay on a card's button. */
const DONE_MS = 2000;
/** How long 「元に戻す」 is offered before the plugin is removed. */
export const UNDO_MS = 5000;
/** How long the toast says the plugin was kept, after 「元に戻す」. */
const RESTORED_MS = 1400;

const without = <T,>(o: Record<string, T>, id: string): Record<string, T> => {
  if (!(id in o)) return o;
  const { [id]: _, ...rest } = o;
  return rest;
};

/**
 * Removing with 「元に戻す」: `remove` hides the plugin and offers 「元に戻す」; once that is no longer offered (its time is
 * up, × is pressed, another plugin is removed, or the screen goes) the removal is sent. `hidden`: the plugins shown as
 * not installed meanwhile, and while their removal is sent, until they are gone.
 */
function useRemoval(infos: PluginInfo[], onFailed: (id: string, error: string) => void) {
  // seq: each removal its own toast (its own count), the same plugin removed again too.
  const [toast, setToast] = useState<{ id: string; name: string; restored: boolean; seq: number }>();
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const waiting = useRef<{ id: string; name: string }>(undefined);
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const send = (id: string) => {
    setSent((s) => new Set(s).add(id));
    void sendPluginCommand({ type: "plugin.remove", plugin: id }).then((r) => {
      if (r.ok) return;
      setSent((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
      failed.current(id, r.error ?? "外せませんでした。");
    });
  };
  // A plugin removed is no longer hidden: installed again later, it shows.
  useEffect(() => {
    setSent((s) => {
      const left = [...s].filter((id) => infos.some((i) => i.id === id));
      return left.length === s.size ? s : new Set(left);
    });
  }, [infos]);
  // The screen goes: what was waiting is removed now (「元に戻す」 can no longer be pressed).
  useEffect(
    () => () => {
      if (waiting.current) void sendPluginCommand({ type: "plugin.remove", plugin: waiting.current.id });
    },
    [],
  );
  const remove = (id: string, name: string) => {
    if (waiting.current) send(waiting.current.id);
    waiting.current = { id, name };
    setToast((t) => ({ id, name, restored: false, seq: (t?.seq ?? 0) + 1 }));
  };
  const undo = () => {
    waiting.current = undefined;
    setToast((t) => t && { ...t, restored: true });
    setTimeout(() => setToast((t) => (t?.restored ? undefined : t)), RESTORED_MS);
  };
  const expire = () => {
    const w = waiting.current;
    waiting.current = undefined;
    setToast(undefined);
    if (w) send(w.id);
  };
  const hidden = new Set(sent);
  if (toast && !toast.restored) hidden.add(toast.id);
  return { toast, hidden, remove, undo, expire };
}

export function PluginsView() {
  const { plugins: infos, synced, machines, catalog, connected } = useAppState();
  const desktop = useMediaQuery(DESKTOP);
  // Opening the screen (or connecting while it is open) reads the catalog again when it is older than 10 minutes.
  useEffect(() => {
    if (connected) requestCatalog();
  }, [connected]);
  const [tab, setTab] = useState<PluginTab>("find");
  const [genre, setGenre] = useState<string>();
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string>();
  const [asking, setAsking] = useState<CatalogPlugin>();
  const [busy, setBusy] = useState<Record<string, Busy>>({});
  const [done, setDone] = useState<Record<string, "install" | "update">>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const removal = useRemoval(infos, (id, error) => setFailures((f) => ({ ...f, [id]: error })));
  const noteOf = usePluginNote();
  const panel = useId();

  const updates = updatesOf(infos, catalog);
  const missing = notInCatalog(infos, catalog);
  const entries = pluginEntries(infos, catalog, removal.hidden);
  const counts = tabCounts(entries);
  const shown = filterEntries(entries, tab, genre, query, catalog);
  // 「すべて更新」: the plugins that can be updated now (as the sidebar's badge counts them), one after another.
  const updatable = entries.flatMap((e) => (e.info && canUpdate(e) ? [e.info] : []));
  const [askingAll, setAskingAll] = useState(false);
  const all = usePluginUpdateAll(updates);

  const run = async (id: string, kind: Busy, cmd: PluginCommand) => {
    if (kind === "update") all.forget(id);
    setBusy((b) => ({ ...b, [id]: kind }));
    setFailures((f) => without(f, id));
    const r = await sendPluginCommand(cmd, kind === "change" ? undefined : INSTALL_WAIT_MS);
    setBusy((b) => without(b, id));
    if (!r.ok) {
      setFailures((f) => ({ ...f, [id]: r.error ?? FAILED[kind] }));
      return;
    }
    if (kind === "change") return;
    setDone((d) => ({ ...d, [id]: kind }));
    setTimeout(() => setDone((d) => without(d, id)), DONE_MS);
  };
  /**
   * What to know before it is added or updated; a disabled plugin runs nowhere. The detail tells of it, so a card's button
   * that would go on without asking opens the detail instead.
   */
  const warningOf = (e: PluginEntry): string | undefined => {
    const to = e.info ? (e.info.enabled && canUpdate(e) ? e.update : undefined) : e.catalog;
    return to && oldDaemonWarning(to, machines);
  };
  const install = (e: PluginEntry, asked = false) => {
    // Being removed (「元に戻す」 still offered): it is installed yet, so it is kept.
    if (removal.toast?.id === e.id && !removal.toast.restored) return removal.undo();
    if (!e.catalog) return;
    // What it asks Gasho to do is shown before it is added (the detail shows it already).
    if (!asked && e.permissions.length > 0) return setAsking(e.catalog);
    if (!asked && warningOf(e)) return setOpened(e.id);
    void run(e.id, "install", { type: "plugin.install", plugin: e.id });
  };
  const update = (e: PluginEntry, asked = false) => {
    if (!asked && warningOf(e)) return setOpened(e.id);
    void run(e.id, "update", { type: "plugin.update", plugin: e.id });
  };
  const toggle = (e: PluginEntry) => e.info && void run(e.id, "change", { type: "plugin.enable", plugin: e.id, enabled: !e.info.enabled });
  const remove = (e: PluginEntry) => {
    setOpened(undefined);
    setFailures((f) => without(f, e.id));
    removal.remove(e.id, e.name);
  };

  const cardOf = (e: PluginEntry) => ({
    busy: busy[e.id] ?? (all.progress?.item.id === e.id ? ("update" as const) : undefined),
    done: done[e.id],
    error: failures[e.id] ?? (e.info && canUpdate(e) ? all.failures[e.id] : undefined),
    status: statusOf(e, { missing: missing.has(e.id), note: e.info && noteOf(e.info), machines }),
  });
  const genres = catalog?.genres ?? [];
  const detail = opened ? entries.find((e) => e.id === opened) : undefined;

  return (
    <div className="mx-auto flex max-w-[1080px] flex-col gap-5 p-4 md:px-7 md:py-8">
      {/* On a phone, the search box takes a row of its own under the title and the buttons. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">プラグイン</h1>
          <CatalogStatus catalog={catalog} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <UpdateAllButton count={updatable.length} progress={all.progress} disabled={!connected} onClick={() => setAskingAll(true)} />
          {catalog && (
            // As 「すべて更新」: not connected, the request would not be sent (connecting again reads it without refresh).
            <button
              type="button"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border px-3.5 text-xs whitespace-nowrap outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              disabled={catalog.loading || !connected}
              onClick={() => requestCatalog(true)}
            >
              <RefreshCw className={cn("size-3.5", catalog.loading && "animate-spin")} />
              再読み込み
            </button>
          )}
        </div>
        <IOSSearchBar value={query} onChange={setQuery} placeholder="名前・できることで探す" className="h-10 md:w-[300px]" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <AnimatedTabList
          label="プラグインの一覧"
          panel={panel}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "installed", label: "入れているもの", count: counts.installed },
            { id: "find", label: "探す", count: counts.find },
            { id: "updates", label: "更新", count: counts.updates, accent: true },
          ]}
        />
        {genres.length > 0 && (
          <div role="radiogroup" aria-label="ジャンル" className="flex flex-wrap gap-1.5">
            {[{ id: undefined, name: "すべて" }, ...genres].map((g) => (
              <button
                key={g.id ?? ""}
                type="button"
                role="radio"
                aria-checked={genre === g.id}
                onClick={() => setGenre(g.id)}
                className={cn(
                  "h-[30px] rounded-full border px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                  genre === g.id ? "border-muted-foreground text-foreground" : "border-border text-muted-foreground hover:border-border-hover hover:text-foreground",
                )}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div id={panel} role="tabpanel" aria-label={TAB_NAMES[tab]}>
        {shown.length > 0 ? (
          <ul aria-label="プラグイン" className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
            {shown.map((e) => (
              <PluginCard
                key={e.id}
                entry={e}
                catalog={catalog}
                {...cardOf(e)}
                updatingAll={Boolean(all.progress)}
                onOpen={() => setOpened(e.id)}
                onInstall={() => install(e)}
                onUpdate={() => update(e)}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-border bg-surface/40 p-8 text-center text-sm text-muted-foreground">{emptyText(tab, counts[tab], synced, catalog)}</p>
        )}
      </div>

      {detail && (
        <PluginDetail
          entry={detail}
          catalog={catalog}
          machines={machines}
          desktop={desktop}
          {...cardOf(detail)}
          warning={warningOf(detail)}
          updatingAll={Boolean(all.progress)}
          onClose={() => setOpened(undefined)}
          onInstall={() => install(detail, true)}
          onUpdate={() => update(detail, true)}
          onToggle={() => toggle(detail)}
          onRemove={() => remove(detail)}
        />
      )}
      {asking && (
        <InstallDialog
          plugin={asking}
          permissions={entries.find((x) => x.id === asking.id)?.permissions ?? asking.permissions ?? []}
          commands={entries.find((x) => x.id === asking.id)?.commands ?? []}
          warning={oldDaemonWarning(asking, machines)}
          onClose={() => setAsking(undefined)}
          onInstall={() => {
            setAsking(undefined);
            const e = entries.find((x) => x.id === asking.id);
            if (e) install(e, true);
          }}
        />
      )}
      {askingAll && (
        <ConfirmPluginUpdates
          updatable={updatable}
          updates={updates}
          machines={machines}
          onClose={() => setAskingAll(false)}
          onConfirm={() => void all.run(updatable.map((info) => ({ id: info.id, name: info.manifest.name })))}
        />
      )}
      {removal.toast && (
        <UndoToast
          key={removal.toast.seq}
          title={`${removal.toast.name} を外しました`}
          restored={removal.toast.restored}
          restoredMessage={`${removal.toast.name} を元に戻しました`}
          duration={UNDO_MS}
          onUndo={removal.undo}
          onExpire={removal.expire}
        />
      )}
    </div>
  );
}

const TAB_NAMES: Record<PluginTab, string> = { installed: "入れているもの", find: "探す", updates: "更新" };

function emptyText(tab: PluginTab, inTab: number, synced: boolean, catalog: PluginCatalog | undefined): string {
  if (inTab > 0) return "当てはまるプラグインはありません。";
  if (tab === "updates") return "更新できるプラグインはありません。";
  // Before the Gasho server's first snapshot, what is installed is not known yet (as a plugin's part says it).
  if (tab === "installed") return synced ? "まだプラグインは入っていません。" : "読み込み中…";
  if (!catalog) return "GashoPlugins の一覧はありません。";
  return catalog.loading ? "一覧を読んでいます…" : catalog.checkedAt ? "GashoPlugins にプラグインはありません。" : "一覧をまだ読めていません。";
}

type Tone = "error" | "warning" | "muted";

const TONE: Record<Tone, string> = { error: "text-red-400", warning: "text-amber-400", muted: "text-muted-foreground" };

interface Status {
  text: string;
  tone: Tone;
}

/**
 * What is to know of a plugin, most pressing first: why it cannot be used, what stands in its way, that it is disabled or
 * being developed. A card shows the first; the detail shows them all.
 */
function statusOf(e: PluginEntry, x: { missing: boolean; note?: string; machines: MachineInfo[] }): Status[] {
  const out: Status[] = [];
  const info = e.info;
  if (!info) {
    if (e.catalog && !apiSupported(e.catalog.api)) out.push({ text: needsApi(e.catalog.api), tone: "warning" });
    return out;
  }
  // One that Gasho took in is to be removed, whatever the Gasho server says of it: there is no update of it.
  if (info.error && !isAbsorbed(e.id)) out.push({ text: info.error, tone: "error" });
  if (info.enabled && e.daemon) {
    const states = x.machines.map((m) => info.daemon?.[m.id]?.state);
    if (states.includes("failed")) out.push({ text: "working server で動かせていません。", tone: "error" });
    if (states.includes("old")) out.push({ text: "gasho-daemon が古い working server があります。", tone: "warning" });
  }
  if (x.missing) out.push({ text: "GashoPlugins の一覧にありません。", tone: "warning" });
  if (x.note && x.note !== info.error) out.push({ text: x.note, tone: "warning" });
  if (e.update && !apiSupported(e.update.api)) out.push({ text: `${e.update.version} は API ${e.update.api} が要ります。`, tone: "muted" });
  if (!info.enabled) out.push({ text: "無効にしています。", tone: "muted" });
  if (info.dev) out.push({ text: "開発中（リンクで入れたもの）", tone: "muted" });
  return out;
}

interface CardState {
  busy?: Busy;
  done?: "install" | "update";
  /** Why the last action on it failed. */
  error?: string;
  status: Status[];
  /** 「すべて更新」 goes on: its own 「更新」 waits. */
  updatingAll: boolean;
}

/** The letters in place of an icon. */
function Tile({ name, large }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border border-border-hover/60 bg-surface-raised font-semibold text-foreground",
        large ? "size-14 rounded-[14px] text-lg" : "size-[38px] rounded-[10px] text-[13px]",
      )}
    >
      {monogram(name)}
    </span>
  );
}

const permissionList = (permissions: PluginPermission[]) => permissions.map((p) => PERMISSION_NAMES[p] ?? p);

function PluginCard({
  entry: e,
  catalog,
  busy,
  done,
  error,
  status,
  updatingAll,
  onOpen,
  onInstall,
  onUpdate,
}: { entry: PluginEntry; catalog: PluginCatalog | undefined; onOpen: () => void; onInstall: () => void; onUpdate: () => void } & CardState) {
  const genre = genreName(catalog, e.genre);
  const first = error ? { text: error, tone: "error" as const } : status[0];
  return (
    <li className="min-w-0">
      <SpotlightCard className="h-full">
        <button type="button" onClick={onOpen} aria-label={`${e.name} の詳細を開く`} className="flex flex-1 flex-col gap-2.5 rounded-t-[15px] px-4 pt-4 pb-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
          <span className="flex min-w-0 items-center gap-3">
            <Tile name={e.name} />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{e.name}</span>
              {genre && <span className="block truncate text-xs text-muted-foreground">{genre}</span>}
            </span>
          </span>
          <span className="line-clamp-2 min-h-[2lh] text-[13px] break-words text-muted-foreground">{e.description}</span>
          {first && (
            <span title={first.text} className={cn("truncate text-xs", TONE[first.tone])}>
              {first.text}
            </span>
          )}
        </button>
        {/* At the grid's narrowest, a button with words (「更新しています」) leaves no room for all three on one line: the button moves to a line of its own. */}
        <div className="flex flex-wrap items-center gap-2 px-4 pt-1 pb-3.5">
          {e.version && <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">v{e.version}</span>}
          {e.permissions.length > 0 && (
            <PeekCard
              label={`Gasho に頼む操作 ${e.permissions.length} 件`}
              trigger={
                <>
                  <Lock className="size-3" />
                  操作 {e.permissions.length}
                </>
              }
              className="inline-flex h-6 items-center gap-1 rounded-full border border-border px-2 text-[11px] whitespace-nowrap text-muted-foreground outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <p className="mb-1 text-xs text-muted-foreground">Gasho に頼む操作</p>
              <ul className="space-y-0.5 text-[13px]">
                {permissionList(e.permissions).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </PeekCard>
          )}
          <CardButton entry={e} busy={busy} done={done} updatingAll={updatingAll} onOpen={onOpen} onInstall={onInstall} onUpdate={onUpdate} />
        </div>
      </SpotlightCard>
    </li>
  );
}

/**
 * 「入れる」 or 「更新」, and what they are doing and did (as EasyUI's Morphing Button changes its label in place);
 * 「入れている」 opens the detail. 「入れる」 and its states show only an icon, their name in the tooltip and for screen
 * readers; 「入れました」 keeps the icon of 「入れている」, so nothing moves when its time is up.
 */
function CardButton({
  entry: e,
  busy,
  done,
  updatingAll,
  onOpen,
  onInstall,
  onUpdate,
}: { entry: PluginEntry; busy?: Busy; done?: "install" | "update"; updatingAll: boolean; onOpen: () => void; onInstall: () => void; onUpdate: () => void }) {
  const look = {
    plain: "border-border text-muted-foreground hover:border-border-hover",
    accent: "border-emerald-400/45 bg-emerald-400/10 text-emerald-400 hover:bg-emerald-400/15",
    primary: "border-foreground bg-foreground text-background hover:opacity-90",
  };
  const [key, label, icon, kind, onClick, disabled]: [string, string, ReactNode, keyof typeof look, () => void, boolean] =
    busy === "install"
      ? ["installing", "入れています", <LoaderCircle key="i" className="size-4 animate-spin" />, "plain", onInstall, true]
      : busy === "update"
        ? ["updating", "更新しています", <LoaderCircle key="i" className="size-3.5 animate-spin" />, "plain", onUpdate, true]
        : done === "install"
          ? ["installed", "入れました", <Check key="i" className="size-4" />, "plain", onOpen, false]
          : done
            ? ["updated", "更新しました", <Check key="i" className="size-3.5" />, "plain", onOpen, false]
            : e.info && canUpdate(e)
              ? ["update", "更新", null, "accent", onUpdate, busy === "change" || updatingAll]
              : e.info
                ? ["installed", "入れている", <Check key="i" className="size-4" />, "plain", onOpen, false]
                : ["install", "入れる", <Plus key="i" className="size-4" />, "primary", onInstall, Boolean(e.catalog && !apiSupported(e.catalog.api))];
  const iconOnly = key.startsWith("install");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={iconOnly ? label : undefined}
      aria-label={iconOnly ? label : undefined}
      className={cn(
        "ml-auto inline-flex h-[30px] shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        iconOnly ? "w-[30px]" : "px-3",
        look[kind],
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={key}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={motionTransitions.springSnappy}
          className="flex items-center gap-1.5"
        >
          {icon}
          {!iconOnly && label}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/** The detail of a plugin, opened from its card: a dialog, or on a phone a sheet from the bottom. */
function PluginDetail({
  entry: e,
  catalog,
  machines,
  desktop,
  busy,
  error,
  status,
  warning,
  updatingAll,
  onClose,
  onInstall,
  onUpdate,
  onToggle,
  onRemove,
}: {
  entry: PluginEntry;
  catalog: PluginCatalog | undefined;
  machines: MachineInfo[];
  desktop: boolean;
  /** What to know before it is added or updated. */
  warning?: string;
  onClose: () => void;
  onInstall: () => void;
  onUpdate: () => void;
  onToggle: () => void;
  onRemove: () => void;
} & CardState) {
  const back = useFocusBack();
  const info = e.info;
  const genre = genreName(catalog, e.genre);
  // The link goes to its section of the settings screen: shown where that screen has one.
  const hasSettings = usePluginsWithSettings().some((p) => p.id === e.id);
  // Of one that the Gasho server does not run, it leaves the parts and the permissions out.
  const told = !(info?.error && !info.hash);
  // One of the old make cannot run, whatever a Gasho server from before says of its part there.
  const states = info && e.daemon && (isAbsorbed(e.id) || !oldKind(info)) && <MachineStates info={info} machines={machines} />;
  const body = (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3.5">
        <Tile name={e.name} large />
        <div className="min-w-0 flex-1">
          <Dialog.Title className="truncate text-lg font-semibold tracking-tight">{e.name}</Dialog.Title>
          <p className="text-xs text-muted-foreground tabular-nums">
            {[genre, e.version && `v${e.version}`].filter(Boolean).join("・")}
          </p>
        </div>
        <Dialog.Close asChild>
          <button type="button" aria-label="閉じる" className="grid size-10 shrink-0 place-items-center rounded-[10px] text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
            <X className="size-[18px]" />
          </button>
        </Dialog.Close>
      </div>

      {e.description ? <Dialog.Description className="text-sm text-foreground/85">{e.description}</Dialog.Description> : <Dialog.Description className="sr-only">{e.name} の詳細</Dialog.Description>}

      {(error || status.length > 0) && (
        <div className="space-y-1 text-xs">
          {error && <p className={TONE.error}>{error}</p>}
          {status.map((s) => (
            <p key={s.text} className={TONE[s.tone]}>
              {s.text}
            </p>
          ))}
        </div>
      )}

      {(told || states) && (
        <div className="divide-y divide-border rounded-xl border border-border text-[13px]">
          {told && (
            <>
              <div className="px-3.5 py-2.5">
                <p className="mb-1 text-xs text-muted-foreground">Gasho に頼む操作</p>
                {e.permissions.length > 0 ? (
                  <ul aria-label="Gasho に頼む操作">
                    {permissionList(e.permissions).map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">セッションや worktree を操作しません</p>
                )}
              </div>
              <div className="px-3.5 py-2.5">
                <p className="mb-0.5 text-xs text-muted-foreground">動く場所</p>
                <p>{placeOf(e)}</p>
              </div>
            </>
          )}
          {states}
        </div>
      )}

      {info && hasSettings && (
        <button type="button" onClick={() => go({ name: "settings", plugin: e.id })} className="inline-flex items-center gap-1.5 self-start text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50">
          <Settings2 className="size-3.5" />
          このプラグインの設定を開く
        </button>
      )}

      {warning && <p className={cn("text-xs", TONE.warning)}>{warning}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!info ? (
          <>
            <p className="mr-auto text-xs text-muted-foreground">入れると、すぐに有効になります。</p>
            <button type="button" onClick={onInstall} disabled={busy === "install" || Boolean(e.catalog && !apiSupported(e.catalog.api))} className={cn(BUTTON_PRIMARY, "rounded-full px-5")}>
              {busy === "install" ? "入れています…" : "入れる"}
            </button>
          </>
        ) : (
          <DetailActions entry={e} info={info} busy={busy} updatingAll={updatingAll} onUpdate={onUpdate} onToggle={onToggle} onRemove={onRemove} />
        )}
      </div>
    </div>
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {desktop ? (
        <Dialog.Portal>
          <Dialog.Overlay className={DIALOG_OVERLAY} />
          <Dialog.Content
            onOpenAutoFocus={back.opened}
            onCloseAutoFocus={back.closed}
            className={cn(DIALOG_PANEL, "w-[min(35rem,calc(100vw-2rem))] p-0 shadow-[0_24px_64px_rgba(0,0,0,0.7)]")}
          >
            {body}
          </Dialog.Content>
        </Dialog.Portal>
      ) : (
        <SheetContent onDismiss={onClose} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          {body}
        </SheetContent>
      )}
    </Dialog.Root>
  );
}

/**
 * The detail's one button: 「v… に更新」 when there is a newer version, else 「無効にする」「有効にする」; ▾ offers the other
 * one and 「外す」.
 */
function DetailActions({
  entry: e,
  info,
  busy,
  updatingAll,
  onUpdate,
  onToggle,
  onRemove,
}: { entry: PluginEntry; info: PluginInfo; busy?: Busy; updatingAll: boolean; onUpdate: () => void; onToggle: () => void; onRemove: () => void }) {
  const update = canUpdate(e) && e.update;
  const toggleLabel = info.enabled ? "無効にする" : "有効にする";
  const label = busy === "update" ? "更新しています…" : busy === "change" ? "変えています…" : update ? `v${update.version} に更新` : toggleLabel;
  return (
    <SplitButton
      label={label}
      accent={Boolean(update)}
      disabled={Boolean(busy) || (Boolean(update) && updatingAll)}
      onClick={update ? onUpdate : onToggle}
      menuLabel={`${e.name} のほかの操作`}
      options={[...(update ? [{ label: toggleLabel, onSelect: onToggle }] : []), { label: info.dev ? "外す（リンクを消す）" : "外す", onSelect: onRemove, danger: true }]}
    />
  );
}

/** How the part on the working servers stands on each of them: it runs on every one while the plugin is enabled. */
function MachineStates({ info, machines }: { info: PluginInfo; machines: MachineInfo[] }) {
  if (!info.enabled) return <p className="px-3.5 py-2.5 text-muted-foreground">無効にしているので、どの working server でも動かしていません。</p>;
  if (machines.length === 0) return <p className="px-3.5 py-2.5 text-muted-foreground">working server はまだ登録されていません。</p>;
  return (
    <ul aria-label="working server ごとの状態" className="divide-y divide-border">
      {machines.map((m) => {
        const d = info.daemon?.[m.id];
        const s = d ? STATE[d.state] : undefined;
        return (
          <li key={m.id} className="px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">{m.name}</span>
              {s && (
                <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap", s.className)}>
                  <span aria-hidden className={cn("size-1.5 rounded-full", s.dot)} />
                  {s.label}
                </span>
              )}
            </div>
            {d?.error && <p className="mt-0.5 text-xs break-words text-red-400">{d.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** Adding a plugin that asks Gasho to do something: what it asks, before it is added (the card then shows it being added). */
function InstallDialog({
  plugin,
  permissions,
  commands,
  warning,
  onClose,
  onInstall,
}: {
  plugin: CatalogPlugin;
  permissions: PluginPermission[];
  /** What the permission "process" may run (plugin API 2). */
  commands: string[];
  warning?: string;
  onClose: () => void;
  onInstall: () => void;
}) {
  const back = useFocusBack();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content className={DIALOG_PANEL} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          <Dialog.Title className="text-base font-semibold tracking-tight">{plugin.name} を入れますか？</Dialog.Title>
          <Dialog.Description asChild>
            <div className="mt-2 space-y-3 text-sm text-muted-foreground">
              <p>
                <span className="tabular-nums">v{plugin.version}</span>
                {plugin.description ? `　${plugin.description}` : ""}
              </p>
              <div className="rounded-xl border border-border bg-background px-3 py-2">
                <p className="text-xs">Gasho に頼む操作</p>
                <ul aria-label="Gasho に頼む操作" className="mt-1 text-foreground">
                  {permissionList(permissions).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                {commands.length > 0 && (
                  <>
                    <p className="mt-2 text-xs">動かすコマンド</p>
                    <ul aria-label="動かすコマンド" className="mt-1 flex flex-wrap gap-1.5 text-foreground">
                      {commands.map((c) => (
                        <li key={c} className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-xs">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              {warning && <p className={TONE.warning}>{warning}</p>}
              <p>
                入れると、すぐに有効になります。コマンド・リポジトリのファイル・GitHub・セッションについて、できるのは上に挙げたことだけです。セッションと worktree の一覧は、どのプラグインも読めます。
                {commands.length > 0 && "コマンドは、working server を動かしている人の権限で動きます。"}
              </p>
              {plugin.daemon && <p>working server で動く部分は、すべての working server で動かします（あとから登録したものでも）。</p>}
            </div>
          </Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button type="button" className={BUTTON_SECONDARY}>
                やめる
              </button>
            </Dialog.Close>
            <button type="button" onClick={onInstall} className={BUTTON_PRIMARY}>
              入れる
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
