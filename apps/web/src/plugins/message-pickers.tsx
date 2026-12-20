// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The buttons of the model and the effort level in the SDK's MessageInput (`pickers`, plugin API 1.30,
// 4rtofl/Gasho.Epic#649): the same model picker as the session screen's chat box, and the effort
// level on a slider (EffortSlider). What is picked is kept per session with the session screen's picks (lib/drafts),
// and switched to when the next message is sent: Claude Code's `model` and `effort`, or the `agentModel` and
// `agentEffort` of an agent that lists its own models (Codex, Antigravity).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { MessagePicks } from "@gasho/plugin-sdk";
import type { EffortLevel, MachineInfo, SessionInfo, SessionModel, SwitchField } from "@gasho/protocol";
import { EFFORTS, EffortSlider, effortChoices } from "@/components/session-controls";
import type { PromptModel } from "@/components/ui/prompt-input";
import { otherAccount } from "@/lib/accounts";
import { adjustsEffort, canDo, nextModel, ownModels, ownModelSwitch, sessionAgent } from "@/lib/agents";
import { usePicks } from "@/lib/drafts";
import {
  apiModelOptions,
  catalogEfforts,
  catalogOptions,
  claudeModelOptions,
  currentModel,
  inputFeatures,
  KEEP_MODEL,
  ownModelOptions,
  sendableModel,
  useModelCatalog,
} from "@/lib/session-models";

/** What the session is switched to with the next message (session.input's fields). */
export interface PickedSwitch {
  model?: SessionModel;
  effort?: EffortLevel;
  agentModel?: string;
  agentEffort?: string;
}

/** What MessageInput puts in its PromptInput for the buttons, and what it sends. */
export interface MessagePickers {
  models: PromptModel[];
  model: string;
  onModelChange: (id: string) => void;
  modelPending: boolean;
  actions: ReactNode;
  /** "送るときに <モデル>・<effort> に切り替えます", while something picked differs from what the session uses. */
  note?: string;
  /** What to switch with the next message. */
  switch: PickedSwitch;
  /** After sending: what the session could not switch is dropped from the picks, so the buttons show its own again. */
  unapplied: (fields: readonly SwitchField[], sent: PickedSwitch) => void;
}

/**
 * The buttons of a MessageInput with `pickers` (undefined while they do not show: `on` is false, or the session is not
 * known). `initial`: what the plugin gave to start with, used until someone picks another in this box.
 */
export function useMessagePickers(
  on: boolean,
  key: string,
  machine: MachineInfo | undefined,
  session: SessionInfo | undefined,
  initial: MessagePicks,
  onPicksChange: ((picks: MessagePicks) => void) | undefined,
  disabled: boolean,
): MessagePickers | undefined {
  const [picks, setPicks] = usePicks(key);
  // The fields someone has picked in this box: the plugin's `initial` no longer stands in for them.
  const [touched, setTouched] = useState<ReadonlySet<keyof MessagePicks>>(new Set());
  useEffect(() => setTouched(new Set()), [key]);
  const pick = <K extends keyof MessagePicks>(field: K): MessagePicks[K] =>
    (picks[field] as MessagePicks[K]) ?? (touched.has(field) ? undefined : initial[field]);

  const agent = session ? sessionAgent(session) : "claude";
  // The models Claude Code offers the session's account (the Beta feature model-catalog, 4rtofl/Gasho.Epic#1159), as the
  // session screen's chat box offers them.
  const catalog = useModelCatalog(machine, session);
  const canPickFable = catalog !== undefined || agent !== "claude" || machine?.claudeSubscriptionType !== "pro";
  const reported = machine && session ? currentModel(machine, session.model, catalog) : undefined;
  const current = !canPickFable && reported === "fable" ? KEEP_MODEL : reported;
  const own = machine && session ? ownModels(machine, session) : undefined;
  const claude = !own && agent === "claude";
  // A session of an API connection runs its model: Claude Code's are not offered, and none is switched to.
  const api = machine && session ? otherAccount(machine, session)?.api : undefined;
  const pickedModel = ((m) => (api || m === "default" || (m === "fable" && !canPickFable) ? undefined : sendableModel(catalog, m)))(pick("model"));
  const pickedEffort = pick("effort");
  const next = own && session ? nextModel(own, session, { agentModel: pick("agentModel"), agentEffort: pick("agentEffort") }, adjustsEffort(agent)) : undefined;

  // Once the session runs with what was picked, the buttons follow the session again (as the session screen's do).
  const sModel = session?.model;
  const sEffort = session?.effort;
  const sAgentEffort = session?.agentEffort;
  useEffect(() => {
    if (picks.model && picks.model === current) setPicks((p) => (p.model === current ? { ...p, model: undefined } : p));
  }, [picks.model, current, setPicks]);
  useEffect(() => {
    if (picks.effort && picks.effort === sEffort) setPicks((p) => (p.effort === sEffort ? { ...p, effort: undefined } : p));
  }, [picks.effort, sEffort, setPicks]);
  useEffect(() => {
    if (picks.agentModel !== undefined && picks.agentModel === sModel) setPicks((p) => (p.agentModel === sModel ? { ...p, agentModel: undefined } : p));
  }, [picks.agentModel, sModel, setPicks]);
  useEffect(() => {
    if (picks.agentEffort !== undefined && picks.agentEffort === sAgentEffort) {
      setPicks((p) => (p.agentEffort === sAgentEffort ? { ...p, agentEffort: undefined } : p));
    }
  }, [picks.agentEffort, sAgentEffort, setPicks]);

  const change = useCallback(
    (fields: Partial<Record<keyof MessagePicks, string | undefined>>, shown: MessagePicks) => {
      setTouched((t) => new Set([...t, ...(Object.keys(fields) as (keyof MessagePicks)[])]));
      setPicks((p) => ({ ...p, ...fields }) as typeof p);
      onPicksChange?.(shown);
    },
    [setPicks, onPicksChange],
  );

  if (!on || !machine || !session) return undefined;
  const features = inputFeatures(machine).filter((f) => canDo(machine, session, f));
  const offline = disabled;

  if (own && next) {
    const models = features.includes("model") ? ownModelOptions(own, session.model) : [];
    const levels = next.efforts?.length
      ? effortChoices(next.effort && !next.efforts.includes(next.effort) ? [next.effort, ...next.efforts] : next.efforts)
      : [];
    const sw = ownModelSwitch(next, session);
    const modelName = models.find((m) => m.id === next.model)?.name ?? next.model;
    const effortName = levels.find((e) => e.id === next.effort)?.name ?? next.effort;
    const shown = (model: string | undefined, effort: string | undefined): MessagePicks => ({
      ...(model !== undefined ? { agentModel: model } : {}),
      ...(effort !== undefined ? { agentEffort: effort } : {}),
    });
    return {
      models,
      model: next.model ?? "",
      onModelChange: (id) => {
        const model = id === session.model ? undefined : id;
        const after = nextModel(own, session, { agentModel: id, agentEffort: pick("agentEffort") }, adjustsEffort(agent));
        change({ agentModel: model }, shown(id, after.effort));
      },
      modelPending: sw.agentModel !== undefined,
      actions:
        features.includes("effort") && levels.length > 0 ? (
          <EffortSlider
            value={next.effort}
            current={session.agentEffort}
            levels={levels}
            onChange={(level) => change({ agentEffort: level }, shown(next.model, level))}
            disabled={offline}
          />
        ) : null,
      note: sw.agentModel !== undefined || sw.agentEffort !== undefined ? switchNote(modelName, effortName) : undefined,
      switch: sw,
      unapplied: (fields, sent) => {
        if (fields.includes("model")) setPicks((p) => (p.agentModel === sent.agentModel ? { ...p, agentModel: undefined } : p));
        if (fields.includes("effort")) setPicks((p) => (p.agentEffort === sent.agentEffort ? { ...p, agentEffort: undefined } : p));
        setTouched((t) => new Set([...t, "agentModel", "agentEffort"]));
      },
    };
  }

  if (!claude) return undefined;
  const models = api
    ? apiModelOptions(api.model)
    : features.includes("model")
      ? catalog
        ? catalogOptions(catalog, current, session.model, false)
        : claudeModelOptions(machine, current, session.model, canPickFable, pickedModel)
      : [];
  const shownModel = api ? KEEP_MODEL : (pickedModel ?? (models.some((m) => m.id === current) ? current : KEEP_MODEL));
  const effort = pickedEffort ?? session.effort;
  const model = pickedModel && pickedModel !== current ? pickedModel : undefined;
  // The effort levels of the model the next message runs on, by the list: none for one that takes none.
  const efforts = catalogEfforts(catalog, pickedModel ?? current);
  const effortTo = efforts?.length !== 0 && pickedEffort && pickedEffort !== session.effort ? pickedEffort : undefined;
  const modelName = models.find((m) => m.id === shownModel)?.name;
  const effortName = EFFORTS.find((e) => e.id === effort)?.name;
  const shown = (m: SessionModel | undefined, e: EffortLevel | undefined): MessagePicks => ({
    ...(m !== undefined ? { model: m } : {}),
    ...(e !== undefined ? { effort: e } : {}),
  });
  return {
    models,
    model: shownModel ?? KEEP_MODEL,
    onModelChange: (id) => {
      const m = id === KEEP_MODEL || id === current ? undefined : (id as SessionModel);
      change({ model: m }, shown(id === KEEP_MODEL ? undefined : (id as SessionModel), effort));
    },
    modelPending: model !== undefined,
    actions: features.includes("effort") && efforts?.length !== 0 ? (
      <EffortSlider
        value={effort}
        current={session.effort}
        levels={efforts ? EFFORTS.filter((e) => efforts.includes(e.id)) : undefined}
        onChange={(level) => change({ effort: level }, shown(shownModel === KEEP_MODEL ? undefined : (shownModel as SessionModel), level as EffortLevel))}
        disabled={offline}
      />
    ) : null,
    note: model !== undefined || effortTo !== undefined ? switchNote(modelName, effortName) : undefined,
    switch: { ...(model ? { model } : {}), ...(effortTo ? { effort: effortTo } : {}) },
    unapplied: (fields, sent) => {
      if (fields.includes("model")) setPicks((p) => (p.model === sent.model ? { ...p, model: undefined } : p));
      if (fields.includes("effort")) setPicks((p) => (p.effort === sent.effort ? { ...p, effort: undefined } : p));
      setTouched((t) => new Set([...t, "model", "effort"]));
    },
  };
}

const switchNote = (model: string | undefined, effort: string | undefined): string =>
  `送るときに ${[model, effort].filter(Boolean).join("・")} に切り替えます`;
