// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's items in the order set on the settings screen, and the plugins' items put away in 「その他のツール」
// (4rtofl/Gasho.Epic#768, Beta feature sidebar-items): the items as the sidebar and the settings both know them, the
// order the Gasho server keeps (with a change shown at once, before every browser gets it), the card 「サイドバーの項目」
// of 設定 › サイドバー, and the dropdown of 「その他のツール」, which looks as EasyUI's panels (components/panel.tsx).
import type { SidebarItem as PluginSidebarItem } from "@gasho/plugin-sdk";
import type { CommandResult, SidebarItemsPrefs } from "@gasho/protocol";
import { motion } from "framer-motion";
import { Bot, ChevronDown, ChevronUp, Ellipsis, FlaskConical, GripVertical, Home, KeyRound, List, Puzzle, RotateCcw, Settings } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cloneElement, useId, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { PANEL_COUNT, PANEL_HEAD, PANEL_ROW, PANEL_ROW_NOTE, PANEL_ROW_TITLE, PANEL_TILE, PANEL_TITLE } from "@/components/panel";
import { useReactionsShown } from "@/components/reactions-sidebar";
import { SettingsSection } from "@/components/settings-section";
import { Switch } from "@/components/ui/switch";
import { SIDEBAR_ITEMS, showsBeta } from "@/lib/beta";
import {
  DEFAULT_PREFS,
  arrangeItems,
  changedFromDefault,
  hiddenItems,
  keptOrder,
  moveItem,
  movedItem,
  withHidden,
} from "@/lib/sidebar-items";
import { useSortable } from "@/lib/sortable";
import { getAppState, setSidebarItems, useAppSelector, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useHubSidebarItems } from "@/plugins/hub-views";
import { usePluginRegistry } from "@/plugins/registry";
import { TreeIcon } from "@/plugins/tree/icons";

/** The id of 「その他のツール」 among the sidebar's items (never saved: it is not moved). */
export const MORE_TOOLS = "more-tools";

/** An item at the top of the sidebar that can be put in another order: Gasho's own, or a plugin's. */
export interface SidebarEntry {
  id: string;
  label: string;
  icon: ReactNode;
  /** A plugin's item: the plugin, its name, and the page the item opens. */
  plugin?: { id: string; name: string; page: PluginSidebarItem["page"] };
}

/**
 * The items, in their default order: ホーム, the plugins' items (in the plugins' order), 端末, プラグイン, 自動処理, and
 * Beta 機能 on the Beta channel. 「設定」 is not among them: it is always last. While the automations are Reactions
 * (4rtofl/Gasho.Epic#823), 自動処理 is not among them either: the sidebar has the Reactions' AvatarStack in its place, and
 * the settings do not list it (its place in the saved order stays, for when they are not).
 */
export function useSidebarEntries(): SidebarEntry[] {
  const all = useAllSidebarEntries();
  const reactions = useReactionsShown();
  return reactions ? all.filter((e) => e.id !== AUTOMATIONS) : all;
}

const AUTOMATIONS = "automations";

/** The items, 自動処理 also while the automations are Reactions: where the saved order keeps it. */
function useAllSidebarEntries(): SidebarEntry[] {
  const { parts } = usePluginRegistry();
  const betaShown = useAppSelector((s) => showsBeta(s.beta));
  // The pages with a label of plugin API 2 (gasho-plugin.json `wasm.contributes`): a plugin's web part's items go while
  // they show, as its pages are drawn from trees.
  const trees = useHubSidebarItems();
  const drawn = new Set(trees.map((t) => t.info.id));
  const web = parts.flatMap(({ info, def }) =>
    drawn.has(info.id)
      ? []
      : (def.sidebar ?? []).map((item): SidebarEntry => {
          const Icon = item.icon;
          return { id: `plugin:${info.id}:${item.id}`, label: item.label, icon: <Icon />, plugin: { id: info.id, name: info.manifest.name, page: item.page } };
        }),
  );
  const fromTrees = trees.map(
    ({ info, view }): SidebarEntry => ({
      id: `plugin:${info.id}:${view.id}`,
      label: view.label ?? view.id,
      icon: view.icon ? <TreeIcon name={view.icon} className="shrink-0" /> : <Puzzle />,
      plugin: { id: info.id, name: info.manifest.name, page: { id: view.id } },
    }),
  );
  const plugins = [...web, ...fromTrees];
  return [
    { id: "home", label: "ホーム", icon: <Home /> },
    ...plugins,
    { id: "devices", label: "端末", icon: <KeyRound /> },
    { id: "plugins", label: "プラグイン", icon: <Puzzle /> },
    { id: AUTOMATIONS, label: "自動処理", icon: <Bot /> },
    ...(betaShown ? [{ id: "beta", label: "Beta 機能", icon: <FlaskConical /> }] : []),
  ];
}

// A change sent and not yet back from the Gasho server, shown meanwhile; with what the server had then (undefined: the
// default, which it does not send), so that it goes once the server sends anything else.
let pending: { prefs: SidebarItemsPrefs; base: SidebarItemsPrefs | undefined } | null = null;
const pendingListeners = new Set<() => void>();
const setPending = (p: typeof pending) => {
  pending = p;
  for (const l of pendingListeners) l();
};
const subscribePending = (l: () => void) => {
  pendingListeners.add(l);
  return () => pendingListeners.delete(l);
};

/**
 * The order and the hidden items the sidebar follows: undefined while the Beta feature is off (then the sidebar is as it
 * was, and the settings have no card). The Gasho server sends none while they are the default (nobody has changed them,
 * or they went back to it: docs/sidebar-items.md of 4rtofl/Gasho.Hub), so none sent is the default: a Gasho server that
 * tells of the feature keeps them.
 */
export function useSidebarItemsPrefs(): SidebarItemsPrefs | undefined {
  const on = useBetaFeature(SIDEBAR_ITEMS);
  const saved = useAppSelector((s) => s.server?.sidebarItems, Object.is);
  const sent = useSyncExternalStore(subscribePending, () => pending);
  if (!on) return undefined;
  if (sent && sent.base === saved) return sent.prefs;
  return saved ?? DEFAULT_PREFS;
}

/** Sends a new order and hidden items to the Gasho server, shown at once; what was there comes back if it refuses. */
export function saveSidebarItems(prefs: SidebarItemsPrefs): Promise<CommandResult> {
  setPending({ prefs, base: getAppState().server?.sidebarItems });
  return setSidebarItems(prefs.order, prefs.hidden).then((r) => {
    if (!r.ok && pending?.prefs === prefs) setPending(null);
    return r;
  });
}

/** The items as the sidebar shows them: all of them in the order set, and those put away in 「その他のツール」. */
export function sidebarLayout(ids: readonly string[], prefs: SidebarItemsPrefs | undefined): { arranged: string[]; hidden: string[] } {
  if (!prefs) return { arranged: [...ids], hidden: [] };
  const arranged = arrangeItems(ids, prefs.order);
  return { arranged, hidden: hiddenItems(prefs.hidden, arranged) };
}

/** What a row of the settings says under an item's name. */
function entryNote(entry: SidebarEntry, hidden: boolean): string {
  if (!entry.plugin) return "Gasho の項目";
  return `${entry.plugin.name} プラグイン${hidden ? "・「その他のツール」に入っています" : ""}`;
}

const QUIET =
  "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5";
const RESET =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground outline-none transition-colors hover:border-border-hover hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-3.5";

/**
 * 設定 › サイドバー's card 「サイドバーの項目」: the items, dragged or moved with ↑↓ into another order, and a switch on each
 * plugin's item that puts it away in 「その他のツール」. Every change is sent at once. Not shown while the Beta feature is
 * off.
 */
export function SidebarItemsSection() {
  const entries = useSidebarEntries();
  const allIds = useAllSidebarEntries().map((e) => e.id);
  const prefs = useSidebarItemsPrefs();
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState("");
  const ids = entries.map((e) => e.id);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const { arranged, hidden } = sidebarLayout(ids, prefs);
  const label = (id: string) => byId.get(id)?.label ?? id;
  const save = (next: SidebarItemsPrefs) => {
    setError(undefined);
    void saveSidebarItems(next).then((r) => {
      if (!r.ok) setError(r.error ?? "Gasho サーバーが断りました。");
    });
  };
  const sortable = useSortable({
    ids: arranged,
    mode: "list",
    onCommit: (next) => {
      const moved = movedItem(arranged, next);
      // 自動処理, not listed while the automations are Reactions, stays where it is.
      if (prefs && moved) save({ order: moveItem(keptOrder(prefs.order, allIds), arranged, moved.id, moved.to).order, hidden: prefs.hidden });
    },
    label,
    describe: (id, order) => `${label(id)}を ${order.indexOf(id) + 1} 番目にしました`,
  });
  if (!prefs) return null;
  const toggle = (id: string, show: boolean) => {
    save({ order: prefs.order, hidden: withHidden(prefs.hidden, id, !show) });
    setSaid(show ? `${label(id)}をサイドバーに出しました` : `${label(id)}を隠しました。「その他のツール」から開けます`);
  };
  const reset = () => {
    save(DEFAULT_PREFS);
    setSaid("はじめの並びに戻しました");
  };
  const changed = changedFromDefault(ids, arranged, hidden);
  const last = sortable.order.length - 1;
  return (
    <SettingsSection
      icon={<List className="size-4" />}
      title="サイドバーの項目"
      scope="server"
      description="ドラッグか ↑↓ で並べ替えます。プラグインが足した項目は、スイッチを切るとサイドバーから隠れ、「設定」の上の「その他のツール」から開けます。"
      actions={
        changed ? (
          <button type="button" onClick={reset} className={RESET}>
            <RotateCcw />
            はじめの並びに戻す
          </button>
        ) : undefined
      }
    >
      <ul aria-label="サイドバーの項目の並び" className="overflow-hidden rounded-xl border border-border bg-background">
        {sortable.order.map((id, i) => {
          const entry = byId.get(id);
          if (!entry) return null;
          const isHidden = hidden.includes(id);
          const p = sortable.item(id);
          const lifted = sortable.dragging && sortable.active === id;
          return (
            <motion.li
              key={id}
              ref={p.ref}
              layout={p.layout}
              transition={p.transition}
              style={p.style}
              onPointerDown={(e) => {
                // With a mouse the row is dragged, but not from its buttons and its switch.
                if (e.pointerType === "mouse" && !(e.target as Element).closest("button")) sortable.start(id, e);
              }}
              className={cn(
                "relative flex items-center gap-2.5 bg-background py-2 pr-2.5 pl-1.5",
                i > 0 && "border-t border-border",
                lifted && "z-10 rounded-lg bg-surface shadow-lg ring-1 ring-black/[0.06] dark:ring-white/10",
              )}
            >
              <span
                aria-hidden
                onPointerDown={(e) => {
                  if (e.pointerType !== "mouse") sortable.start(id, e);
                }}
                className="grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-neutral-400 select-none dark:text-neutral-500"
              >
                <GripVertical className="size-4" />
              </span>
              <span className={cn("grid size-5 shrink-0 place-items-center [&>svg]:size-[18px]", isHidden ? "text-neutral-400 dark:text-neutral-500" : "text-foreground/80")}>
                {entry.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-sm", isHidden ? "text-muted-foreground" : "text-foreground")}>{entry.label}</span>
                <span className="block text-xs text-muted-foreground">{entryNote(entry, isHidden)}</span>
              </span>
              <button type="button" disabled={i === 0} onClick={() => sortable.moveTo(id, i - 1)} aria-label={`${entry.label}を上へ`} title="上へ" className={QUIET}>
                <ChevronUp />
              </button>
              <button type="button" disabled={i === last} onClick={() => sortable.moveTo(id, i + 1)} aria-label={`${entry.label}を下へ`} title="下へ" className={QUIET}>
                <ChevronDown />
              </button>
              <span className="grid w-11 shrink-0 place-items-center">
                {entry.plugin && (
                  <Switch
                    checked={!isHidden}
                    onCheckedChange={(on) => toggle(id, on)}
                    aria-label={`${entry.label}をサイドバーに出す`}
                    title={`${entry.label}をサイドバーに出す`}
                  />
                )}
              </span>
            </motion.li>
          );
        })}
      </ul>
      <ul aria-label="いつも最後に置く項目" className="overflow-hidden rounded-xl border border-dashed border-border">
        <li className="flex items-center gap-2.5 py-2 pr-2.5 pl-8">
          <Ellipsis className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-foreground/80">その他のツール</span>
            <span className="block text-xs text-muted-foreground">
              {hidden.length > 0 ? `隠した ${hidden.length} 個が入っています。いつも「設定」の上に置きます` : "隠した項目が無いときは出ません"}
            </span>
          </span>
        </li>
        <li className="flex items-center gap-2.5 border-t border-border py-2 pr-2.5 pl-8">
          <Settings className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-foreground/80">設定</span>
            <span className="block text-xs text-muted-foreground">いつも最後に置きます</span>
          </span>
        </li>
      </ul>
      {error && <p className="text-xs text-red-500">保存できませんでした：{error}</p>}
      <p className="sr-only" aria-live="polite">
        {sortable.announcement}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </SettingsSection>
  );
}

/** An item put away in 「その他のツール」, as its dropdown lists it. */
export interface MoreToolsItem {
  id: string;
  label: string;
  icon: ReactNode;
  /** 「<plugin> プラグイン」. */
  note: string;
  badge?: string | number;
}

const BADGE = "shrink-0 rounded-md bg-neutral-200/70 px-1.5 text-[11px] tabular-nums text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300";

/**
 * The dropdown of 「その他のツール」 around its sidebar button (`children`): the items put away, each opening its page,
 * and 「サイドバーの項目を設定する」 under them. It opens to the right (under it on a phone), closes with Esc and a press
 * outside, and ↑↓ go through its rows (Radix DropdownMenu: menu and menuitem). Each sidebar drawn (the computer's,
 * hidden on a phone, and the phone's drawer) has its own, open on its own.
 */
export function MoreToolsMenu({
  items,
  onPick,
  onSettings,
  side,
  children,
}: {
  items: MoreToolsItem[];
  onPick: (id: string) => void;
  onSettings: () => void;
  side: "right" | "bottom";
  children: ReactElement;
}) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      {/* The sidebar's button says nothing of a popup: what it says is set here, as Radix's would be. */}
      <DropdownMenu.Trigger asChild>{cloneElement(children as ReactElement<Record<string, unknown>>, { "aria-haspopup": "menu", "aria-expanded": open })}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={side}
          align="start"
          sideOffset={side === "right" ? 12 : 4}
          alignOffset={side === "right" ? -6 : 0}
          collisionPadding={8}
          aria-labelledby={titleId}
          className="z-[100] flex max-h-(--radix-dropdown-menu-content-available-height) w-72 max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-xl ring-1 ring-black/[0.08] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 dark:ring-white/[0.1]"
        >
          <DropdownMenu.Label className={PANEL_HEAD}>
            <span id={titleId} className={cn(PANEL_TITLE, "text-neutral-500 dark:text-neutral-400")}>
              その他のツール
            </span>
            <span className={cn(PANEL_COUNT, "bg-neutral-900/[0.06] text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400")}>{items.length}</span>
          </DropdownMenu.Label>
          <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1.5 pb-1.5">
            {items.map((item) => (
              <DropdownMenu.Item
                key={item.id}
                onSelect={() => onPick(item.id)}
                className={cn(PANEL_ROW, "cursor-pointer outline-none select-none data-[highlighted]:bg-neutral-100 dark:data-[highlighted]:bg-white/[0.05]")}
              >
                <span
                  className={cn(
                    PANEL_TILE,
                    "bg-neutral-50 text-neutral-700 ring-neutral-200 dark:bg-white/[0.04] dark:text-neutral-200 dark:ring-white/10 [&>svg]:size-4",
                  )}
                >
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn(PANEL_ROW_TITLE, "truncate text-neutral-900 dark:text-neutral-100")}>{item.label}</span>
                  <span className={cn(PANEL_ROW_NOTE, "truncate text-neutral-500")}>{item.note}</span>
                </span>
                {item.badge !== undefined && <span className={BADGE}>{item.badge}</span>}
              </DropdownMenu.Item>
            ))}
          </div>
          <DropdownMenu.Separator className="h-px shrink-0 bg-neutral-200 dark:bg-white/[0.08]" />
          <div className="shrink-0 p-1.5">
            <DropdownMenu.Item
              onSelect={onSettings}
              className="flex h-9 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 text-[12.5px] text-neutral-500 outline-none select-none data-[highlighted]:bg-neutral-100 data-[highlighted]:text-neutral-900 dark:text-neutral-400 dark:data-[highlighted]:bg-white/[0.05] dark:data-[highlighted]:text-white [&>svg]:size-3.5"
            >
              <Settings />
              サイドバーの項目を設定する
            </DropdownMenu.Item>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
