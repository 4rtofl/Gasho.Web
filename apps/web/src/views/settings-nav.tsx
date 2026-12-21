// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings screen (4rtofl/Gasho.Epic#320): the settings in categories, each
// with what it is set to now. On a computer the sidebar lists the categories while the settings are open
// (SettingsSidebar, which App draws in place of its sidebar), with 「戻る」 at its top and 「設定を探す」 under it, and the
// screen shows the content of the one picked. On a phone the screen lists them first, and a category's content goes
// back to the list with 「設定」. Where a category's settings are kept shows beside its heading, or beside each of its
// sections when they are kept in different places. The plugins' settings are in the category 「プラグイン」, one section
// each that folds, and the plugins screen's 「設定」 opens one of them there (#/settings/p/<plugin>).
import { Bell, ChevronDown, ChevronLeft, ChevronRight, Code2, Info, PanelLeft, Puzzle, Settings, SquareTerminal, Type, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AgentKind, EffortLevel, SessionModel } from "@gasho/protocol";
import { HeadingSettingsSection } from "@/components/heading-settings";
import { SidebarItemsSection, sidebarLayout, useSidebarEntries, useSidebarItemsPrefs } from "@/components/sidebar-items";
import { PushSettingsSection } from "@/components/push-settings";
import { ReleaseChannelSection } from "@/components/release-channel-settings";
import { EFFORTS } from "@/components/session-controls";
import { CategoryScopes, ScopeChip, SettingsCard, type SettingsScope } from "@/components/settings-section";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { IOSSearchBar } from "@/components/ui/ios-search-bar";
import { Sidebar, useSidebar, type SidebarSection } from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import { AGENT_NAME, adjustsEffort } from "@/lib/agents";
import { CTRL_ENTER_SEND } from "@/lib/beta";
import { useChatTextSize } from "@/lib/chat-text";
import { useCtrlEnterSendSetting } from "@/lib/ctrl-enter-send";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { useSubscriptionEndpoint } from "@/lib/push";
import { go, useRoute, type Route } from "@/lib/route";
import { CATEGORY_WORDS, matchesQuery, useSettingsQuery, type SettingsCategoryId } from "@/lib/settings-categories";
import { OWN_BUILD, useAppState, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PluginSettingsSections, usePluginsWithSettings } from "@/plugins/parts";
import {
  ChatTextSection,
  CtrlEnterSendSection,
  HomeNotificationsSection,
  VersionsSection,
  useAgentDefaults,
  useDefaultAgent,
  useDefaultEffort,
  useDefaultModel,
} from "@/views/settings";

export interface SettingsCategory {
  id: SettingsCategoryId;
  name: string;
  icon: LucideIcon;
  /** The color of its icon's tile. */
  tile: string;
  /** What it is set to now: its row's second line. */
  value: string;
  /** 「既定」 on the default agent's row. */
  tag?: string;
  /** Where its settings are kept, beside its heading; none when its sections are kept in different places. */
  scope?: SettingsScope;
  /** What else it is found by in 「設定を探す」, besides its settings' names (CATEGORY_WORDS): the plugins' names and settings. */
  words?: string;
}

/** The heading over the agents' categories, while nothing is searched for. */
const AGENTS_HEADING = "新しいセッションの既定";
const AGENTS: readonly SettingsCategoryId[] = ["claude", "codex", "antigravity", "qwen"];

/** What a row says of an agent's default model and effort level: both its own, the agent's own default. */
const defaultsText = (agent: AgentKind, model: string | undefined, effort: string | undefined) =>
  model === undefined && effort === undefined ? `${AGENT_NAME[agent]} の既定` : `${model ?? "既定"}・${effort ?? "既定"}`;

/** The categories shown, in their order: those whose settings this Gasho server and its working servers have. */
export function useSettingsCategories(): SettingsCategory[] {
  const { server, push } = useAppState();
  const [textSize] = useChatTextSize();
  const ctrlEnterSend = useBetaFeature(CTRL_ENTER_SEND);
  const [ctrlEnterSendOn] = useCtrlEnterSendSetting();
  const endpoint = useSubscriptionEndpoint(push);
  const mine = endpoint ? push?.subscriptions.find((s) => s.endpoint === endpoint) : undefined;
  const agent = useDefaultAgent();
  const model = useDefaultModel();
  const effort = useDefaultEffort();
  const codex = useAgentDefaults("codex");
  const antigravity = useAgentDefaults("antigravity");
  const qwen = useAgentDefaults("qwen");
  const headings = server?.headings;
  // The order of the sidebar's items (Beta feature sidebar-items): its row says how many are shown and put away.
  const sidebarIds = useSidebarEntries().map((e) => e.id);
  const sidebarPrefs = useSidebarItemsPrefs();
  const sidebarHidden = sidebarLayout(sidebarIds, sidebarPrefs).hidden.length;
  const plugins = usePluginsWithSettings();
  const tag = (a: AgentKind) => (agent.current === a ? "既定" : undefined);
  const agentRow = (id: "codex" | "antigravity" | "qwen", d: typeof codex, icon: LucideIcon, tile: string): SettingsCategory[] =>
    d.shown
      ? [
          {
            id,
            name: d.name,
            icon,
            tile,
            value: defaultsText(id, d.listed?.name ?? d.current.model, d.noEfforts ? "Effort なし" : d.steps.find((e) => e.id === d.current.effort)?.name),
            tag: tag(id),
            scope: "server",
          },
        ]
      : [];
  return [
    ...(ctrlEnterSend
      ? [
          {
            id: "general" as const,
            name: "一般",
            icon: Settings,
            tile: "bg-neutral-600",
            value: `Ctrl+Enter で送信 ${ctrlEnterSendOn ? "オン" : "オフ"}`,
            scope: "browser" as const,
          },
        ]
      : []),
    { id: "display", name: "表示", icon: Type, tile: "bg-sky-600", value: `会話の文字 ${textSize}px`, scope: "browser" },
    { id: "notify", name: "通知", icon: Bell, tile: "bg-rose-600", value: mine ? `オン・${mine.kinds.length} 種類` : "オフ" },
    ...(model.shown
      ? [
          {
            id: "claude" as const,
            name: "Claude Code",
            icon: SquareTerminal,
            tile: "bg-orange-700",
            value: defaultsText(
              "claude",
              model.current === "default" ? undefined : (model.selected?.name ?? model.current),
              EFFORTS.find((e) => e.id === effort.current)?.name,
            ),
            tag: tag("claude"),
            scope: "server" as const,
          },
        ]
      : []),
    ...agentRow("codex", codex, Code2, "bg-emerald-700"),
    ...agentRow("antigravity", antigravity, Code2, "bg-indigo-600"),
    ...agentRow("qwen", qwen, Code2, "bg-violet-700"),
    ...(headings || sidebarPrefs
      ? [
          {
            id: "sidebar" as const,
            name: "サイドバー",
            icon: PanelLeft,
            tile: "bg-violet-600",
            value: sidebarPrefs
              ? `項目 ${sidebarIds.length - sidebarHidden} 個・隠した ${sidebarHidden} 個`
              : `worktree の見出し ${headings!.length === 0 ? "なし" : `${headings!.length} 個`}`,
            scope: "server" as const,
            words: sidebarPrefs ? "サイドバーの項目 並べ替え 隠す その他のツール" : undefined,
          },
        ]
      : []),
    ...(plugins.length > 0
      ? [
          {
            id: "plugins" as const,
            name: "プラグイン",
            icon: Puzzle,
            tile: "bg-fuchsia-700",
            value: plugins.map((p) => p.manifest.name).join("・"),
            words: plugins.flatMap((p) => [p.manifest.name, ...Object.values(p.manifest.settings ?? {}).map((s) => s.label)]).join(" "),
          },
        ]
      : []),
    { id: "about", name: "バージョン", icon: Info, tile: "bg-neutral-600", value: `画面 ${OWN_BUILD}` },
  ];
}

/** The categories found by what is typed in 「設定を探す」: by their names, what they are set to, and their settings' names. */
export function searchCategories(categories: SettingsCategory[], query: string): SettingsCategory[] {
  return categories.filter((c) => matchesQuery(query, [c.name, c.value, CATEGORY_WORDS[c.id], c.words ?? ""]));
}

/** The groups the categories are listed in, apart; the agents' under a heading of their own. */
const GROUPS: { title?: string; ids: readonly SettingsCategoryId[] }[] = [
  { ids: ["general", "display", "notify"] },
  { title: AGENTS_HEADING, ids: AGENTS },
  { ids: ["sidebar", "plugins"] },
  { ids: ["about"] },
];

/** The categories in the groups they are listed in. One group while searched for. */
export function groupCategories(found: SettingsCategory[], searching: boolean): { title?: string; categories: SettingsCategory[] }[] {
  if (searching) return [{ categories: found }];
  return GROUPS.map((g) => ({ title: g.title, categories: found.filter((c) => g.ids.includes(c.id)) })).filter((g) => g.categories.length > 0);
}

/**
 * The category a settings route shows: the one asked for when it is shown (「プラグイン」 for a plugin's section), or, on a
 * computer, the first.
 */
export function shownCategory(categories: SettingsCategory[], route: Route, desktop: boolean): SettingsCategory | undefined {
  const asked = route.name === "settings" ? (route.category ?? (route.plugin ? "plugins" : undefined)) : undefined;
  return categories.find((c) => c.id === asked) ?? (desktop ? categories[0] : undefined);
}

const ITEM = "settings/";

/**
 * The sidebar while the settings are open on a computer: their categories (as searched for), the one shown, 「戻る」 at
 * its top, and the title and 「設定を探す」 under it. Drawn in place of App's sidebar, so that what it reads of the
 * state draws App again only while the settings are open.
 */
export function SettingsSidebar({
  onBack,
  collapsed,
  onCollapsedChange,
  footer,
}: {
  onBack: () => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  footer: ReactNode;
}) {
  const route = useRoute();
  const categories = useSettingsCategories();
  const [query] = useSettingsQuery();
  const found = searchCategories(categories, query);
  const item = (c: SettingsCategory) => ({
    id: `${ITEM}${c.id}`,
    label: c.name,
    description: c.value,
    icon: <c.icon />,
    tile: c.tile,
    ...(c.tag ? { badge: c.tag } : {}),
  });
  const sections: SidebarSection[] = groupCategories(found, query.trim() !== "").map((g) => ({ title: g.title, items: g.categories.map(item) }));
  const shown = shownCategory(categories, route, true);
  return (
    <Sidebar
      sections={sections}
      activeId={shown ? `${ITEM}${shown.id}` : ""}
      onActiveChange={(id) => go({ name: "settings", category: id.slice(ITEM.length) })}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      header={<BackButton onBack={onBack} />}
      subheader={<SidebarTop none={found.length === 0} />}
      footer={footer}
    />
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  const { collapsed } = useSidebar();
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={collapsed ? "戻る" : undefined}
      className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-neutral-500 outline-none transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-white"
    >
      <ChevronLeft aria-hidden className="-ml-1 size-[18px] shrink-0" />
      {!collapsed && "戻る"}
    </button>
  );
}

function SidebarTop({ none }: { none: boolean }) {
  const [query, setQuery] = useSettingsQuery();
  return (
    <div className="space-y-2">
      <h2 className="px-2.5 text-lg font-semibold tracking-tight">設定</h2>
      <IOSSearchBar value={query} onChange={setQuery} placeholder="設定を探す" />
      {none && <p className="px-2.5 pt-1 text-xs text-muted-foreground">当てはまる設定はありません。</p>}
    </div>
  );
}

/** The screen of the settings: a category's content, or, on a phone, the list of the categories first. */
export function SettingsView() {
  const route = useRoute();
  const desktop = useMediaQuery(DESKTOP);
  const categories = useSettingsCategories();
  const shown = shownCategory(categories, route, desktop);
  if (!shown) return <CategoryList categories={categories} />;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 md:px-8 md:py-10">
      {!desktop && (
        <button
          type="button"
          onClick={() => go({ name: "settings" })}
          className="-ml-1.5 flex h-9 items-center gap-1 self-start rounded-lg pr-2.5 pl-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronLeft aria-hidden className="size-[18px]" />
          設定
        </button>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{shown.name}</h1>
        {shown.scope && <ScopeChip scope={shown.scope} />}
      </div>
      <CategoryScopes shown={!shown.scope}>
        <CategoryContent id={shown.id} />
      </CategoryScopes>
    </div>
  );
}

function CategoryContent({ id }: { id: SettingsCategoryId }) {
  switch (id) {
    case "general":
      return <CtrlEnterSendSection />;
    case "display":
      return <ChatTextSection />;
    case "notify":
      return (
        <>
          <PushSettingsSection />
          <HomeNotificationsSection />
        </>
      );
    case "claude":
      return <ClaudeDefaults />;
    case "codex":
    case "antigravity":
    case "qwen":
      return <AgentDefaults agent={id} />;
    case "sidebar":
      return (
        <>
          <SidebarItemsSection />
          <HeadingSettingsSection />
        </>
      );
    case "plugins":
      return <PluginSettingsSections />;
    case "about":
      return (
        <>
          <VersionsSection />
          <ReleaseChannelSection />
        </>
      );
  }
}

/** A phone's first screen of the settings: the categories, to be searched, each opening its content. */
function CategoryList({ categories }: { categories: SettingsCategory[] }) {
  const [query, setQuery] = useSettingsQuery();
  const found = searchCategories(categories, query);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
      <h1 className="px-1 text-xl font-semibold tracking-tight">設定</h1>
      <IOSSearchBar value={query} onChange={setQuery} placeholder="設定を探す" />
      <nav aria-label="設定の分類" className="flex flex-col gap-3">
        {groupCategories(found, query.trim() !== "").map((g) => (
          <div key={g.categories[0].id} className="flex flex-col gap-0.5">
            {g.title && <p className="px-2 pb-1 text-xs text-muted-foreground">{g.title}</p>}
            {g.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => go({ name: "settings", category: c.id })}
                className="flex min-h-13 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-lg text-white", c.tile)}>
                  <c.icon className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {c.name}
                    {c.tag && <span className="rounded-md bg-neutral-800 px-1.5 text-[11px] font-medium text-neutral-300">{c.tag}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{c.value}</span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        ))}
      </nav>
      {found.length === 0 && <p className="px-2 text-sm text-muted-foreground">当てはまる設定はありません。</p>}
    </div>
  );
}

// ---- the agents' defaults ----

const CLAUDE_OWN = "working server の Claude Code の設定のまま";

/** 「既定のエージェントにする」, on an agent's category, once there is an agent besides Claude Code to pick. */
function DefaultAgentSwitch({ agent }: { agent: AgentKind }) {
  const { current, pick, error } = useDefaultAgent();
  if (!current) return null;
  const on = current === agent;
  const name = AGENT_NAME[agent];
  return (
    <SettingsCard
      title="既定のエージェントにする"
      description={
        agent === "claude"
          ? "「＋」で Claude Code を起動します。ほかのエージェントを既定にすると、オフになります。"
          : `「＋」で ${name} を起動します。${name} を使えない working server では、Claude Code を起動します。オフにすると、Claude Code に戻ります。`
      }
      // Claude Code is what is left when another is turned off: it is turned off by turning another on.
      actions={<Switch checked={on} disabled={agent === "claude" && on} onCheckedChange={(v) => void pick(v ? agent : "claude")} aria-label="既定のエージェントにする" />}
      notes={error && <p className="text-xs text-red-400">{error}</p>}
    />
  );
}

interface ModelCard {
  id: string;
  name: string;
  description?: string;
  disabled?: boolean;
}

/** The models to pick a default from, as cards. */
function ModelCards({ label, cards, value, onPick }: { label: string; cards: ModelCard[]; value: string; onPick: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] gap-2">
      {cards.map((c) => {
        const on = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={c.disabled}
            onClick={() => !on && onPick(c.id)}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed",
              on ? "border-foreground/70 bg-surface-raised" : "border-border bg-background hover:border-border-hover",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{c.name}</span>
              {c.description && <span className="block text-xs text-muted-foreground">{c.description}</span>}
            </span>
            <span aria-hidden className={cn("mt-0.5 size-4 shrink-0 rounded-full", on ? "border-[5px] border-foreground" : "border-[1.5px] border-neutral-600")} />
          </button>
        );
      })}
    </div>
  );
}

/** An effort level picked from tabs, its own default first, with what the one picked does under them. */
function EffortTabs({
  label,
  own,
  steps,
  value,
  onPick,
}: {
  label: string;
  own: string;
  steps: { id: string; name: string; description?: string }[];
  value: string | undefined;
  onPick: (id: string | undefined) => void;
}) {
  const picked = steps.find((s) => s.id === value);
  return (
    <div className="space-y-2">
      <AnimatedTabs label={label} tabs={[{ id: "", label: "既定" }, ...steps.map((s) => ({ id: s.id, label: s.name }))]} value={value ?? ""} onChange={(id) => onPick(id || undefined)} />
      <p className="text-xs text-muted-foreground">{value === undefined ? own : picked?.description}</p>
    </div>
  );
}

function ClaudeDefaults() {
  const model = useDefaultModel();
  const effort = useDefaultEffort();
  // A saved one that is not offered: Fable on Pro, or a model no working server's list has now.
  const missing: ModelCard =
    model.current === "fable"
      ? { id: model.current, name: "Fable", description: "Pro プランでは使えません", disabled: true }
      : { id: model.current, name: model.current, description: "どの working server の一覧にもありません", disabled: true };
  const cards: ModelCard[] = [
    ...(model.selected ? [] : [missing]),
    ...model.models.map((m) => ({ id: m.id, name: m.name, description: m.id === "default" ? CLAUDE_OWN : m.description })),
  ];
  // 「その他のモデル」 (the Beta feature model-catalog) opens by itself while the saved one is among them.
  const savedInMore = model.more.some((m) => m.id === model.current);
  const [moreOpen, setMoreOpen] = useState(false);
  const showsMore = moreOpen || savedInMore;
  return (
    <>
      <DefaultAgentSwitch agent="claude" />
      <SettingsCard
        title="モデル"
        description="新しく起動する Claude Code のセッション（画面、プラグイン、gasho-daemon session launch）のモデルです。起動したあとは、入力欄でそのセッションだけ切り替えられます。開き直し・フォークには使いません。"
        notes={model.error && <p className="text-xs text-red-400">{model.error}</p>}
      >
        <ModelCards label="Claude Code の既定のモデル" cards={cards} value={model.current} onPick={(id) => void model.pick(id as SessionModel)} />
        {model.more.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={showsMore}
              disabled={savedInMore}
              onClick={() => setMoreOpen((o) => !o)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground outline-none hover:bg-white/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-transparent"
            >
              その他のモデル
              <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", showsMore && "rotate-180")} />
            </button>
            {showsMore && (
              <ModelCards
                label="その他のモデル"
                cards={model.more.map((m) => ({ id: m.id, name: m.name, description: m.description }))}
                value={model.current}
                onPick={(id) => void model.pick(id as SessionModel)}
              />
            )}
          </>
        )}
        {model.hasPro && (
          <p className="text-xs text-muted-foreground">Pro プランの working server では Fable を使えません。既定のモデルが Fable でも、Claude Code の既定のモデルで起動します。</p>
        )}
      </SettingsCard>
      <SettingsCard
        title="Effort"
        description="新しく起動する Claude Code のセッションの Effort です。モデルにその Effort が無いときは、そのモデルにある近い Effort で起動します。開き直し・フォークには使いません。"
        notes={effort.error && <p className="text-xs text-red-400">{effort.error}</p>}
      >
        <EffortTabs
          label="Claude Code の既定の Effort"
          own="working server の Claude Code の設定（effortLevel）のまま起動します。"
          steps={EFFORTS}
          value={effort.current}
          onPick={(id) => void effort.pick(id as EffortLevel | undefined)}
        />
      </SettingsCard>
    </>
  );
}

function AgentDefaults({ agent }: { agent: Exclude<AgentKind, "claude"> }) {
  const d = useAgentDefaults(agent);
  const { name, current, listed } = d;
  const cards: ModelCard[] = [
    { id: "", name: "既定", description: `working server の ${name} の設定のまま` },
    ...(current.model !== undefined && !listed ? [{ id: current.model, name: current.model, description: "一覧にありません" }] : []),
    ...d.models.map((m) => ({ id: m.id, name: m.name })),
  ];
  return (
    <>
      <DefaultAgentSwitch agent={agent} />
      <SettingsCard
        title="モデル"
        description={`新しく起動する ${name} のセッション（画面、プラグイン、gasho-daemon session launch）のモデルと Effort です。${adjustsEffort(agent) ? `working server の ${name} に無いモデルは使わずに起動し、そのモデルに無い Effort は近いものに寄せて、` : `working server の ${name} に無いモデルや Effort は使わずに起動し、`}そのことを画面に出します。開き直し・フォークには使いません。`}
        notes={d.error && <p className="text-xs text-red-400">{d.error}</p>}
      >
        <ModelCards label={`${name} の既定のモデル`} cards={cards} value={current.model ?? ""} onPick={(id) => void d.pickModel(id || undefined)} />
        {d.models.length === 0 && <p className="text-xs text-muted-foreground">{`${name} のセッションを開くと、${name} のモデルの一覧から選べます。`}</p>}
      </SettingsCard>
      {(d.steps.length > 0 || d.noEfforts) && (
        <SettingsCard title="Effort">
          {d.steps.length > 0 && (
            <EffortTabs label={`${name} の既定の Effort`} own={`${name} の設定のまま起動します。`} steps={d.steps} value={current.effort} onPick={(id) => void d.set("effort", id)} />
          )}
          {d.noEfforts && current.effort === undefined && <p className="text-xs text-muted-foreground">{`${listed?.name} には Effort がありません。`}</p>}
        </SettingsCard>
      )}
      {d.problems.length > 0 && (
        <div className="space-y-1.5">
          {d.problems.map((p) => (
            <p key={p} className="text-xs text-amber-600 dark:text-amber-400">
              {p}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
