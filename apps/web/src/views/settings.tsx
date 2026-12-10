// Settings of this browser: the size of the conversation's text on the session screen, with a sample of a
// conversation to see it by, and its notifications (Web Push). The default agent, and each agent's default model and effort
// level, are the Gasho server's, the same for every browser, and so are the headings of the sidebar's worktrees
// (「手で決めた状態」) and the kinds of notification the home shows, and so is 「Beta を有効にする」, the release channel.
// Then the versions of Gasho running now. Each is a section that folds (lib/settings-sections). The screen of the Beta
// feature settings-sidebar (views/settings-nav) draws the same sections always open, and reads the defaults with the
// same hooks.
import { Check, CircleAlert, Copy, Cpu, Gauge, Home, Info, RotateCcw, Type } from "lucide-react";
import { useEffect, useState } from "react";
import type { AgentKind, EffortLevel, NotificationKind, SessionModel, TranscriptEntry } from "@gasho/protocol";
import { HeadingSettingsSection } from "@/components/heading-settings";
import { PushSettingsSection } from "@/components/push-settings";
import { ReleaseChannelSection } from "@/components/release-channel-settings";
import { SettingsSection } from "@/components/settings-section";
import { EFFORTS, MODELS, effortChoices } from "@/components/session-controls";
import { TranscriptSample } from "@/components/transcript";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { AccordionSection } from "@/components/ui/unfold-accordion";
import { MorphingButton, type MorphingButtonStatus } from "@/components/ui/morphing-button";
import { SemiGauge } from "@/components/ui/semi-gauge";
import { AGENT_NAME, OTHER_AGENTS, adjustsEffort, agentDefaultProblems, agentModelsOf, agentOffered, defaultEfforts, offersChoice } from "@/lib/agents";
import { CHAT_TEXT_DEFAULT, CHAT_TEXT_MAX, CHAT_TEXT_MIN, useChatTextSize } from "@/lib/chat-text";
import { NOTIFICATION_KINDS } from "@/lib/push";
import { go } from "@/lib/route";
import { useSettingsSectionOpen } from "@/lib/settings-sections";
import { OWN_BUILD, setAgentDefault, setDefaultAgent, setDefaultEffort, setDefaultModel, setHomeNotificationKinds, useAppState } from "@/lib/store";
import { copyToClipboard } from "@/lib/utils";
import { versionRows, versionsText } from "@/lib/versions";
import { PluginSettingsSections } from "@/plugins/parts";

const STEP =
  "grid size-9 shrink-0 place-items-center rounded-lg border border-border hover:border-border-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border";

/** A request, the tools Claude used for it (in one fold, as in a session), and its answer. */
const SAMPLE: TranscriptEntry[] = [
  {
    uuid: "sample-request",
    ts: "2026-11-14T00:41:00.000Z",
    role: "user",
    blocks: [{ type: "text", text: "ログインのボタンが押せないことがある。原因を調べて直して" }],
  },
  {
    uuid: "sample-tools",
    role: "assistant",
    blocks: [
      { type: "tool_use", id: "sample-read", name: "Read", input: JSON.stringify({ file_path: "src/LoginForm.tsx" }) },
      {
        type: "tool_use",
        id: "sample-edit",
        name: "Edit",
        input: JSON.stringify({ file_path: "src/LoginForm.tsx", old_string: "EMAIL.test(email)", new_string: "EMAIL.test(email.trim())" }),
      },
    ],
  },
  {
    uuid: "sample-results",
    role: "user",
    blocks: [
      { type: "tool_result", toolUseId: "sample-read", content: "export function LoginForm() { … }", isError: false },
      { type: "tool_result", toolUseId: "sample-edit", content: "The file src/LoginForm.tsx has been updated successfully.", isError: false },
    ],
  },
  {
    uuid: "sample-answer",
    role: "assistant",
    blocks: [
      {
        type: "text",
        text: [
          "原因は、ボタンを押せなくする条件でした。メールアドレスの前後に**空白**が入っていると、形式が正しくないと判定されていました。",
          "",
          "```ts",
          "const valid = EMAIL.test(email.trim());",
          "```",
          "",
          "- 前後の空白を除いてから判定するように直しました",
          "- `LoginForm` のテストを1件足しました",
        ].join("\n"),
      },
    ],
  },
];

export function SettingsView() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">設定</h1>
        <p className="text-sm text-muted-foreground">このブラウザで使う設定です。スマホと PC で別々に決められます。</p>
      </div>

      <ChatTextSection />

      <DefaultAgentSection />

      <DefaultModelSection />

      <DefaultEffortSection />

      <AgentDefaultsSection agent="codex" />

      <AgentDefaultsSection agent="antigravity" />

      <HeadingSettingsSection />

      <HomeNotificationsSection />

      <PushSettingsSection />

      {/* The settings of the enabled plugins (docs/plugins.md, P5). */}
      <PluginSettingsSections />

      <ReleaseChannelSection />

      <VersionsSection />
    </div>
  );
}

/** The size of the conversation's text on the session screen, with a sample of a conversation to see it by. */
export function ChatTextSection() {
  const [size, setSize] = useChatTextSize();
  const [open, setOpen] = useSettingsSectionOpen("chat-text");
  return (
    <SettingsSection
      icon={<Type className="size-4" />}
      title="会話の文字の大きさ"
      description="セッション画面の会話の文字です。入力欄の文字は変わりません。"
      scope="browser"
      open={open}
      onOpenChange={setOpen}
      bodyClassName="space-y-4"
      actions={
        <div className="flex items-center gap-3 text-sm">
          <span className="tabular-nums">
            {size}px{size === CHAT_TEXT_DEFAULT && <span className="text-muted-foreground">（標準）</span>}
          </span>
          {size !== CHAT_TEXT_DEFAULT && (
            <button
              type="button"
              onClick={() => setSize(CHAT_TEXT_DEFAULT)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs hover:border-border-hover"
            >
              <RotateCcw className="size-3.5" />
              標準に戻す
            </button>
          )}
        </div>
      }
    >
      <div className="flex items-center gap-3">
        <button type="button" aria-label="小さくする" title="小さくする" disabled={size <= CHAT_TEXT_MIN} onClick={() => setSize(size - 1)} className={STEP}>
          <span aria-hidden className="text-xs font-medium">
            A
          </span>
        </button>
        <input
          type="range"
          min={CHAT_TEXT_MIN}
          max={CHAT_TEXT_MAX}
          step={1}
          value={size}
          onChange={(e) => setSize(Number(e.currentTarget.value))}
          aria-label="会話の文字の大きさ"
          aria-valuetext={`${size}px`}
          className="h-6 min-w-0 flex-1 cursor-pointer accent-foreground"
        />
        <button type="button" aria-label="大きくする" title="大きくする" disabled={size >= CHAT_TEXT_MAX} onClick={() => setSize(size + 1)} className={STEP}>
          <span aria-hidden className="text-lg font-medium">
            A
          </span>
        </button>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-background p-4">
        <p className="text-xs text-muted-foreground">見本</p>
        <TranscriptSample entries={SAMPLE} textSize={size} />
      </div>
    </SettingsSection>
  );
}

/** How long the copy button says how the copy went. */
const COPIED_MS = 2000;

/**
 * The agent a new session starts with, and the agents to pick it from: Claude Code, the agents some working server
 * offers, and the default even where none offers it now. `current` is undefined while there is nothing to pick (no
 * agent besides Claude Code is installed on any working server), or with a Gasho server that does not keep it.
 */
export function useDefaultAgent() {
  const { server, machines } = useAppState();
  const [error, setError] = useState<string>();
  const told = server?.defaultAgent;
  const current = told && machines.some(offersChoice) ? told : undefined;
  const agents: AgentKind[] = ["claude", ...OTHER_AGENTS.filter((a) => a === told || machines.some((m) => agentOffered(m, a)))];
  const pick = async (agent: AgentKind) => {
    setError(undefined);
    const r = await setDefaultAgent(agent);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  return { current, agents, pick, error };
}

/** The agent a new session starts with. Shown once an agent besides Claude Code is installed on some working server. */
export function DefaultAgentSection() {
  const { current, agents, pick, error } = useDefaultAgent();
  const [open, setOpen] = useSettingsSectionOpen("default-agent");
  if (!current) return null;
  return (
    <AccordionSection
      title="既定のエージェント"
      description={`「＋」で起動するエージェントです。どのブラウザーでも同じです。${agents.length > 2 ? "選んだエージェントを" : `${AGENT_NAME[agents[1] ?? "codex"]} を`}使えない working server では、Claude Code を起動します。`}
      open={open}
      onOpenChange={setOpen}
      actions={<span className="text-sm">{AGENT_NAME[current]}</span>}
    >
      <div role="radiogroup" aria-label="既定のエージェント" className="flex flex-wrap gap-2">
        {agents.map((agent) => (
          <button
            key={agent}
            type="button"
            role="radio"
            aria-checked={current === agent}
            onClick={() => void pick(agent)}
            className={
              current === agent
                ? "rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                : "rounded-lg border border-border px-3 py-1.5 text-sm hover:border-border-hover"
            }
          >
            {AGENT_NAME[agent]}
          </button>
        ))}
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </AccordionSection>
  );
}

const CLAUDE_DEFAULT = "Claude Code の既定";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover disabled:opacity-60";

/**
 * The model a new session of Claude Code starts with, and the models to pick it from: Fable only while some working
 * server may have it (`selected` is undefined while the saved one is Fable and none does). `shown`: the Gasho server
 * keeps it.
 */
export function useDefaultModel() {
  const { machines, server } = useAppState();
  const [error, setError] = useState<string>();
  const current: SessionModel = server?.defaultModel ?? "default";
  // The setting is shared by all working servers, including ones whose plan is unknown.
  const offersFable = machines.length === 0 || machines.some((m) => m.claudeSubscriptionType !== "pro");
  const hasPro = machines.some((m) => m.claudeSubscriptionType === "pro");
  const models = MODELS.filter((m) => offersFable || m.id !== "fable");
  const selected = models.find((m) => m.id === current);
  const pick = async (model: SessionModel) => {
    setError(undefined);
    const r = await setDefaultModel(model);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  return { shown: Boolean(server), current, models, selected, hasPro, pick, error };
}

/** The model a new session of Claude Code starts with, picked from a combobox. */
export function DefaultModelSection() {
  const { shown, current, models, selected, hasPro, pick, error } = useDefaultModel();
  const [open, setOpen] = useSettingsSectionOpen("default-model");
  if (!shown) return null;
  return (
    <AccordionSection
      icon={<Cpu className="size-4" />}
      title="Claude Code の既定のモデル"
      description="新しく起動する Claude Code のセッション（画面、プラグイン、gasho-daemon session launch）のモデルです。どのブラウザーでも同じです。起動したあとは、入力欄でそのセッションだけ切り替えられます。開き直し・フォークには使いません。"
      open={open}
      onOpenChange={setOpen}
      actions={<span className="text-sm">{current === "default" || !selected ? CLAUDE_DEFAULT : selected.name}</span>}
    >
      <label className="block max-w-sm space-y-1.5">
        <span className="text-xs text-muted-foreground">Claude Code の既定のモデル</span>
        <select value={selected?.id ?? ""} onChange={(e) => void pick(e.target.value as SessionModel)} className={FIELD}>
          {!selected && <option value="" disabled>Fable（Pro プランでは使えません）</option>}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === "default" ? `${CLAUDE_DEFAULT}（working server の Claude Code の設定のまま）` : `${m.name}（${m.description}）`}
            </option>
          ))}
        </select>
      </label>
      {hasPro && (
        <p className="text-xs text-muted-foreground">
          Pro プランの working server では Fable を使えません。既定のモデルが Fable でも、Claude Code の既定のモデルで起動します。
        </p>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </AccordionSection>
  );
}

/** The effort level a new session of Claude Code starts with (undefined: Claude Code's own). `shown`: the Gasho server keeps it. */
export function useDefaultEffort() {
  const { server } = useAppState();
  const [error, setError] = useState<string>();
  const pick = async (effort: EffortLevel | undefined) => {
    setError(undefined);
    const r = await setDefaultEffort(effort);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  return { shown: Boolean(server), current: server?.defaultEffort, pick, error };
}

/** The effort level a new session of Claude Code starts with. */
export function DefaultEffortSection() {
  const { shown, current, pick, error } = useDefaultEffort();
  const [open, setOpen] = useSettingsSectionOpen("default-effort");
  if (!shown) return null;
  return (
    <AccordionSection
      icon={<Gauge className="size-4" />}
      title="Claude Code の既定の Effort"
      description="新しく起動する Claude Code のセッション（画面、プラグイン、gasho-daemon session launch）の Effort です。どのブラウザーでも同じです。モデルにその Effort が無いときは、そのモデルにある近い Effort で起動します。開き直し・フォークには使いません。"
      open={open}
      onOpenChange={setOpen}
      actions={<span className="text-sm">{EFFORTS.find((e) => e.id === current)?.name ?? CLAUDE_DEFAULT}</span>}
    >
      <SemiGauge
        steps={EFFORTS}
        value={current}
        onChange={(effort) => void pick(effort)}
        label="Claude Code の既定の Effort"
        empty={{ name: "既定", description: "working server の Claude Code の設定（effortLevel）のまま起動します" }}
      >
        <button
          type="button"
          role="radio"
          aria-checked={current === undefined}
          onClick={() => current !== undefined && void pick(undefined)}
          className={
            current === undefined
              ? "rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
              : "rounded-lg border border-border px-3 py-1.5 text-sm hover:border-border-hover"
          }
        >
          {CLAUDE_DEFAULT}
        </button>
      </SemiGauge>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </AccordionSection>
  );
}

/**
 * The model and effort level a new session of an agent with its own models (Codex, Antigravity) starts with: one of the
 * models the working servers' agent lists, and one of its effort levels. `shown` once the agent is offered, by a Gasho
 * server that keeps them. A saved one that a list does not have stays shown, with why it will not be used as it is.
 */
export function useAgentDefaults(agent: Exclude<AgentKind, "claude">) {
  const { machines, server } = useAppState();
  const [error, setError] = useState<string>();
  const saved = server?.agentDefaults;
  const name = AGENT_NAME[agent];
  const own = `${name} の既定`;
  const current = saved?.[agent] ?? {};
  const models = agentModelsOf(machines, agent);
  const listed = models.find((m) => m.id === current.model);
  const levels = defaultEfforts(models, listed?.id);
  // A model without effort levels (Antigravity's Orchestrator ones) offers none, and the saved one is not used on it.
  const noEfforts = listed !== undefined && listed.efforts.length === 0;
  const shownLevels = noEfforts || current.effort === undefined || levels.includes(current.effort) ? levels : [...levels, current.effort];
  const steps = effortChoices(shownLevels).map((e) => ({ ...e, description: e.description ?? "" }));
  const problems = agentDefaultProblems(agent, models, saved?.[agent]);
  const set = async (field: "model" | "effort", value: string | undefined) => {
    setError(undefined);
    const r = await setAgentDefault(agent, field, value);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
    return r.ok;
  };
  const pickModel = async (model: string | undefined) => {
    if (!(await set("model", model))) return;
    // The saved effort level would be left out on the new model: the agent's own is taken instead. Antigravity's
    // gasho-daemon moves it to a near one the model has (or uses none on a model without them), so it is kept.
    const effort = current.effort;
    if (adjustsEffort(agent) || effort === undefined || models.length === 0) return;
    if (!defaultEfforts(models, model).includes(effort)) await set("effort", undefined);
  };
  const effortName = noEfforts ? "Effort なし" : (steps.find((e) => e.id === current.effort)?.name ?? own);
  return {
    shown: saved !== undefined && machines.some((m) => agentOffered(m, agent)),
    name,
    own,
    current,
    models,
    listed,
    noEfforts,
    steps,
    problems,
    set,
    pickModel,
    effortName,
    error,
  };
}

export function AgentDefaultsSection({ agent }: { agent: Exclude<AgentKind, "claude"> }) {
  const { shown, name, own, current, models, listed, noEfforts, steps, problems, set, pickModel, effortName, error } = useAgentDefaults(agent);
  const [open, setOpen] = useSettingsSectionOpen(`${agent}-defaults`);
  if (!shown) return null;
  return (
    <AccordionSection
      icon={<Cpu className="size-4" />}
      title={`${name} の既定のモデルと Effort`}
      description={`新しく起動する ${name} のセッション（画面、プラグイン、gasho-daemon session launch）のモデルと Effort です。どのブラウザーでも同じです。${adjustsEffort(agent) ? `working server の ${name} に無いモデルは使わずに起動し、そのモデルに無い Effort は近いものに寄せて、` : `working server の ${name} に無いモデルや Effort は使わずに起動し、`}そのことを画面に出します。開き直し・フォークには使いません。`}
      open={open}
      onOpenChange={setOpen}
      actions={<span className="text-sm">{`${listed?.name ?? current.model ?? own}・${effortName}`}</span>}
    >
      <label className="block max-w-sm space-y-1.5">
        <span className="text-xs text-muted-foreground">{`${name} の既定のモデル`}</span>
        <select value={current.model ?? ""} onChange={(e) => void pickModel(e.target.value || undefined)} className={FIELD}>
          <option value="">{`${own}（working server の ${name} の設定のまま）`}</option>
          {current.model !== undefined && !listed && <option value={current.model}>{`${current.model}（一覧にありません）`}</option>}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {models.length === 0 && <p className="text-xs text-muted-foreground">{`${name} のセッションを開くと、${name} のモデルの一覧から選べます。`}</p>}
      {steps.length > 0 && (
        <SemiGauge
          steps={steps}
          value={current.effort}
          onChange={(effort) => void set("effort", effort)}
          label={`${name} の既定の Effort`}
          empty={{ name: "既定", description: `${name} の設定のまま起動します` }}
        >
          <button
            type="button"
            role="radio"
            aria-checked={current.effort === undefined}
            onClick={() => current.effort !== undefined && void set("effort", undefined)}
            className={
              current.effort === undefined
                ? "rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                : "rounded-lg border border-border px-3 py-1.5 text-sm hover:border-border-hover"
            }
          >
            {own}
          </button>
        </SemiGauge>
      )}
      {noEfforts && current.effort === undefined && <p className="text-xs text-muted-foreground">{`${listed?.name} には Effort がありません。`}</p>}
      {problems.map((p) => (
        <p key={p} className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {p}
        </p>
      ))}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </AccordionSection>
  );
}

/**
 * The kinds of notification the home lists and counts, and the bells of the sidebar and the tabs ring for. Not shown
 * with an older Gasho server, which shows them all.
 */
export function HomeNotificationsSection() {
  const { server, connected } = useAppState();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useSettingsSectionOpen("home-notifications");
  // The kinds last sent, shown and changed further while the Gasho server's list is still the one they were made from
  // (as PushSettingsSection).
  const [sent, setSent] = useState<{ from: NotificationKind[]; kinds: NotificationKind[] }>();
  const told = server?.homeNotificationKinds;
  if (!told) return null;
  const kinds = sent && sent.from === told ? sent.kinds : told;
  const toggle = async (kind: NotificationKind, on: boolean) => {
    const changed = NOTIFICATION_KINDS.map((k) => k.kind).filter((k) => (k === kind ? on : kinds.includes(k)));
    setSent({ from: told, kinds: changed });
    setError(undefined);
    const r = await setHomeNotificationKinds(changed);
    if (!r.ok) {
      setSent(undefined);
      setError(r.error ?? "変えられませんでした。");
    }
  };
  const shown = NOTIFICATION_KINDS.filter((k) => kinds.includes(k.kind));
  const summary = shown.length === NOTIFICATION_KINDS.length ? "すべて" : shown.length === 0 ? "なし" : shown.map((k) => k.label).join("・");
  return (
    <SettingsSection
      icon={<Home className="size-4" />}
      title="ホームに出す通知"
      scope="server"
      description="ホームの通知の一覧と「ホーム」の横の数、サイドバーとタブのベルに出す種類です。どのブラウザーでも同じです。オフにした種類の通知も残り、この端末に届く通知は「この端末に通知する」で決めます。"
      open={open}
      onOpenChange={setOpen}
      actions={<span className="text-sm">{summary}</span>}
      notes={error && <p className="text-xs text-red-400">{error}</p>}
    >
      <ul className="divide-y divide-border rounded-xl border border-border bg-background">
        {NOTIFICATION_KINDS.map(({ kind, label, note }) => (
          <li key={kind}>
            <label className="flex cursor-pointer items-center justify-between gap-3 p-3">
              <span className="min-w-0">
                <span className="block text-sm">{label}</span>
                <span className="block text-xs text-muted-foreground">{note}</span>
              </span>
              <Switch checked={kinds.includes(kind)} disabled={!connected} onCheckedChange={(v) => void toggle(kind, v)} />
            </label>
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

/** The versions running now, a newer one published taking to the updates on the 端末 screen, and a copy of them all. */
export function VersionsSection() {
  const { server, machines, latest } = useAppState();
  const rows = versionRows({ server, machines, latest, build: OWN_BUILD });
  // A new object for each copy, so that copying again while it says how the last one went starts the time over.
  const [copied, setCopied] = useState<{ status: MorphingButtonStatus }>({ status: "idle" });
  useEffect(() => {
    if (copied.status === "idle") return;
    const timer = setTimeout(() => setCopied({ status: "idle" }), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const openUpdates = () => go({ name: "devices", section: "updates" });
  const [open, setOpen] = useSettingsSectionOpen("versions");

  return (
    <SettingsSection
      icon={<Info className="size-4" />}
      title="バージョン"
      description="いま動いている Gasho のバージョンです。不具合を伝えるときは、まとめてコピーして貼ってください。"
      open={open}
      onOpenChange={setOpen}
      actions={
        <MorphingButton
          status={copied.status}
          idleText="バージョンをコピー"
          successText="コピーしました"
          errorText="コピーできません"
          idleIcon={<Copy className="size-3.5" />}
          successIcon={<Check className="size-3.5" />}
          errorIcon={<CircleAlert className="size-3.5" />}
          onClick={() => void copyToClipboard(versionsText(rows)).then((ok) => setCopied({ status: ok ? "success" : "error" }))}
        />
      }
    >
      <ul className="divide-y divide-border rounded-xl border border-border bg-background">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 p-3">
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{r.label}</span>
              <span className="font-mono text-xs text-foreground/80">{r.value}</span>
              {r.details.map((d) => (
                <span key={d} className="text-xs text-muted-foreground">
                  {d}
                </span>
              ))}
            </p>
            {r.newer && (
              <button
                type="button"
                onClick={openUpdates}
                title="端末の画面の、更新の欄を開きます"
                className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {r.newer.updatable ? (
                  <Badge tone="success" dot>{`${r.newer.version} に更新できます`}</Badge>
                ) : (
                  <Badge dot>{`${r.newer.version} が公開されています`}</Badge>
                )}
              </button>
            )}
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

/** Codex's defaults (AgentDefaultsSection). */
export const CodexDefaultsSection = () => <AgentDefaultsSection agent="codex" />;
