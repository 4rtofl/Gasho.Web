// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sections and hooks of the settings that the settings screen (views/settings-nav, 4rtofl/Gasho.Epic#320) draws:
// whether Ctrl+Enter sends from the chat box (the Beta feature ctrl-enter-send); the size of the conversation's text on
// the session screen, with a sample of a conversation to see it by; the default agent, and each agent's default model
// and effort level, which are the Gasho server's, the same for every browser; the kinds of notification the home shows;
// and the versions of Gasho running now.
import { Check, CircleAlert, Copy, Home, Info, Keyboard, RotateCcw, Type } from "lucide-react";
import { useEffect, useState } from "react";
import type { AgentKind, EffortLevel, NotificationKind, SessionModel, TranscriptEntry } from "@gasho/protocol";
import { SettingsSection } from "@/components/settings-section";
import { MODELS, effortChoices } from "@/components/session-controls";
import { TranscriptSample } from "@/components/transcript";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { MorphingButton, type MorphingButtonStatus } from "@/components/ui/morphing-button";
import { AGENT_NAME, OTHER_AGENTS, adjustsEffort, agentDefaultProblems, agentModelsOf, agentOffered, defaultEfforts, offersChoice } from "@/lib/agents";
import { MODEL_CATALOG } from "@/lib/beta";
import { CHAT_TEXT_DEFAULT, CHAT_TEXT_MAX, CHAT_TEXT_MIN, useChatTextSize } from "@/lib/chat-text";
import { useCtrlEnterSendSetting } from "@/lib/ctrl-enter-send";
import { arrangeCatalog, catalogOfMachines } from "@/lib/model-catalog";
import { NOTIFICATION_KINDS } from "@/lib/push";
import { go } from "@/lib/route";
import { catalogDescription } from "@/lib/session-models";
import { OWN_BUILD, setAgentDefault, setDefaultAgent, setDefaultEffort, setDefaultModel, setHomeNotificationKinds, useAppState, useBetaFeature } from "@/lib/store";
import { copyToClipboard } from "@/lib/utils";
import { versionRows, versionsText } from "@/lib/versions";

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

/** Whether Ctrl+Enter (⌘+Enter) sends from the chat box and Enter adds a line, in this browser. */
export function CtrlEnterSendSection() {
  const [on, setOn] = useCtrlEnterSendSetting();
  return (
    <SettingsSection
      icon={<Keyboard className="size-4" />}
      title="Ctrl+Enter で送信する"
      description="オンのときは、入力欄で Enter は改行になり、Ctrl+Enter（macOS は ⌘+Enter）で送信します。オフのときは、Enter で送信し、Shift+Enter で改行します。タッチ端末では、オフのとき Enter で改行します。"
      scope="browser"
      actions={<Switch checked={on} onCheckedChange={setOn} aria-label="Ctrl+Enter で送信する" />}
    />
  );
}

/** The size of the conversation's text on the session screen, with a sample of a conversation to see it by. */
export function ChatTextSection() {
  const [size, setSize] = useChatTextSize();
  return (
    <SettingsSection
      icon={<Type className="size-4" />}
      title="会話の文字の大きさ"
      description="セッション画面の会話の文字です。入力欄の文字は変わりません。"
      scope="browser"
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

/** A model to pick the default from. */
export interface DefaultModelChoice {
  id: SessionModel;
  name: string;
  description?: string;
}

/**
 * The model a new session of Claude Code starts with, and the models to pick it from: Fable only while some working
 * server may have it (`selected` is undefined while the saved one is Fable and none does). With the Beta feature
 * model-catalog (4rtofl/Gasho.Epic#1159), the models some working server's default account is offered, arranged as the
 * chat box's (`more`: those under 「その他のモデル」); Pro then has Fable as its list says. `shown`: the Gasho server
 * keeps it.
 */
export function useDefaultModel() {
  const { machines, server } = useAppState();
  const [error, setError] = useState<string>();
  const current: SessionModel = server?.defaultModel ?? "default";
  const catalog = useBetaFeature(MODEL_CATALOG) ? catalogOfMachines(machines) : undefined;
  // The setting is shared by all working servers, including ones whose plan is unknown.
  const offersFable = machines.length === 0 || machines.some((m) => m.claudeSubscriptionType !== "pro");
  const hasPro = !catalog && machines.some((m) => m.claudeSubscriptionType === "pro");
  let models: DefaultModelChoice[] = MODELS.filter((m) => offersFable || m.id !== "fable");
  let more: DefaultModelChoice[] = [];
  if (catalog) {
    const arranged = arrangeCatalog(catalog);
    const choice = (m: (typeof catalog)[number]): DefaultModelChoice => ({
      id: m.value,
      name: m.value === "default" ? "既定" : m.displayName,
      description: catalogDescription(m, catalog),
    });
    models = arranged.top.map(choice);
    more = arranged.more.map(choice);
  }
  const selected = [...models, ...more].find((m) => m.id === current);
  const pick = async (model: SessionModel) => {
    setError(undefined);
    const r = await setDefaultModel(model);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  return { shown: Boolean(server), current, models, more, selected, hasPro, pick, error };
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

/**
 * The kinds of notification the home lists and counts, and the bells of the sidebar and the tabs ring for. Not shown
 * with an older Gasho server, which shows them all.
 */
export function HomeNotificationsSection() {
  const { server, connected } = useAppState();
  const [error, setError] = useState<string>();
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

  return (
    <SettingsSection
      icon={<Info className="size-4" />}
      title="バージョン"
      description="いま動いている Gasho のバージョンです。不具合を伝えるときは、まとめてコピーして貼ってください。"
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
