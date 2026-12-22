// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the chat boxes (the session screen's, and the SDK's MessageInput) read of a session's model: which of Claude
// Code's /model picker it uses, and what its working server can switch when a message is sent.
import type { AgentModel, CatalogModel, EffortLevel, InputFeature, MachineInfo, SessionInfo, SessionModel } from "@gasho/protocol";
import { MODELS } from "@/components/session-controls";
import type { PromptModel } from "@/components/ui/prompt-input";
import { arrangeCatalog, catalogFor, catalogModel, catalogModelOf, defaultStandsFor, MODEL_ALIASES } from "./model-catalog.ts";

/**
 * The models Claude Code offers the account a session runs with (a new session: the working server's default
 * account), once gasho-daemon read them; until then none, and the pickers offer the five of /model's picker.
 */
export function useModelCatalog(machine: MachineInfo | undefined, session: SessionInfo | undefined): CatalogModel[] | undefined {
  return machine ? catalogFor(machine, session) : undefined;
}

/**
 * The first option when the session's model is not one of the picker's: a model the picker does not list by that
 * name (say "Opus 4.6"). Picking it switches nothing.
 */
export const KEEP_MODEL = "keep";

/**
 * What a gasho-daemon that does not list its features (older than 0.6.0) can do with an input: 0.5 switches the model
 * and carries files; older ones only type the text.
 */
function legacyFeatures(daemonVersion: string | undefined): InputFeature[] {
  const [major = 0, minor = 0] = (daemonVersion ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  return major > 0 || minor >= 5 ? ["model", "files"] : [];
}

/** What the working server can do with an input (switch the model, the effort level…), as it says or by its version. */
export const inputFeatures = (machine: MachineInfo): InputFeature[] => machine.features ?? legacyFeatures(machine.daemonVersion);

/**
 * Which of the picker's models the session uses, from Claude Code's name for it: "Sonnet 5.5 (default)" (its name
 * after picking the default) is the default, and other names must equal a name the picker gives ("Opus 5.5"). A
 * session on a model the picker does not list ("Opus 4.6") is KEEP_MODEL. Without the picker's names, the family
 * ("opus") is the best guess. Undefined while not known: gasho-daemon reads it from Claude Code's welcome banner
 * soon after the session starts, so this is brief; the default is shown meanwhile.
 */
export function currentModel(
  machine: MachineInfo,
  label: string | undefined,
  catalog?: readonly CatalogModel[],
): SessionModel | typeof KEEP_MODEL | undefined {
  if (!label) return undefined;
  // With the account's list (the Beta feature model-catalog), by its names.
  if (catalog) return catalogModelOf(catalog, label) ?? KEEP_MODEL;
  if (/\(default\)/i.test(label)) return "default";
  const name = label.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
  if (machine.models) {
    return machine.models.find((m) => m.id !== "default" && m.name.toLowerCase() === name)?.id ?? KEEP_MODEL;
  }
  return (/^(opus|fable|sonnet|haiku)\b/.exec(name)?.[1] as SessionModel | undefined) ?? KEEP_MODEL;
}

/** Claude Code's name for a session's model without its " (default)": "Sonnet 5.5". None while not known. */
const withoutDefault = (label: string | undefined): string | undefined => label?.replace(/\s*\(default\)\s*$/i, "").trim() || undefined;

/**
 * How long after the working server read the picker the name of the model that the default stands for is taken: the
 * default can move to another model, the other names hardly change.
 */
const DEFAULT_NAME_MAX_AGE_MS = 24 * 3600_000;

/** The name the working server read for the default in /model's picker, while it is less than a day old. */
function readDefaultName(machine: MachineInfo): string | undefined {
  const fresh = machine.modelsAt !== undefined && Date.now() - machine.modelsAt < DEFAULT_NAME_MAX_AGE_MS;
  return fresh ? machine.models?.find((m) => m.id === "default")?.name : undefined;
}

/** Which of the picker's models a session uses, and which one Claude Code's default stands for. */
export interface ModelUse {
  /** As currentModel tells it, a session on the default being on the model it stands for, where that is known. */
  current: SessionModel | typeof KEEP_MODEL | undefined;
  /** The option that wears 「既定」. Undefined while it is not known, or is not one of the picker's. */
  standsFor: SessionModel | undefined;
}

/**
 * What the pickers need to know of a session's model (4rtofl/Gasho.Epic#1444). The model the default stands for is told
 * by the session's own name for it where it runs on it ("Opus 5.5 (default)"), the surest; else by the account's list
 * (`catalog`), or while there is none, by the name read from /model's picker within a day.
 */
export function modelUse(machine: MachineInfo, label: string | undefined, catalog: readonly CatalogModel[] | undefined, canPickFable: boolean): ModelUse {
  const reported = currentModel(machine, label, catalog);
  const own = reported === "default" ? withoutDefault(label) : undefined;
  let standsFor: SessionModel | undefined;
  if (catalog && !own) standsFor = defaultStandsFor(catalog)?.value;
  else {
    const named = catalog?.map((m) => ({ id: m.value, name: m.displayName })) ?? machine.models ?? [];
    const name = (own ?? readDefaultName(machine))?.toLowerCase();
    standsFor = named.find((m) => m.id !== "default" && (canPickFable || m.id !== "fable") && m.name.toLowerCase() === name)?.id;
  }
  if (reported === "default") return { current: standsFor ?? "default", standsFor };
  return { current: !canPickFable && reported === "fable" ? KEEP_MODEL : reported, standsFor };
}

/** What the option of the model the default stands for wears. */
const DEFAULT_BADGE = "既定";

/** The default's own option, for while the model it stands for has none: 「既定（Opus 6）」, or 「既定」 without a name. */
const defaultName = (name: string | undefined): string => (name ? `既定（${name}）` : "既定");

/** Puts what the session uses first, as KEEP_MODEL, when it is not among the options. */
function withCurrent(options: PromptModel[], { current }: ModelUse, label: string | undefined, withDefault: boolean): PromptModel[] {
  if (options.some((o) => o.id === current)) return options;
  const name = withoutDefault(label);
  // Where the default is offered, it is shown while the session's model is not known.
  return name || !withDefault ? [{ id: KEEP_MODEL, name: name ?? "いまのモデル" }, ...options] : options;
}

/**
 * The picker's only option for a session of an API connection (AgentAccount.api): its model, which Claude Code's
 * models cannot replace. Picking it switches nothing.
 */
export const apiModelOptions = (model: string): PromptModel[] => [
  { id: KEEP_MODEL, name: model, description: "API 接続のモデル（切り替えられません）" },
];

/**
 * The picker's options for a session of an agent with its own models (Codex's, Antigravity's), with their names. The session's model
 * comes first when the list does not have it.
 */
export function ownModelOptions(models: readonly AgentModel[], current: string | undefined): PromptModel[] {
  const options: PromptModel[] = models.map((m) => ({ id: m.id, name: m.name }));
  return current && !models.some((m) => m.id === current) ? [{ id: current, name: current }, ...options] : options;
}

/**
 * The options of Claude Code's models without the account's list: those the working server read from /model
 * (MachineInfo.models; Opus, Fable, Sonnet and Haiku while it has none), and Fable only where it can be picked. The one
 * the default stands for wears 「既定」; while it is not known, the default has an option of its own `withDefault` (the
 * session screen's), and none otherwise (the SDK's MessageInput, where one is always picked). What the session uses
 * comes first as KEEP_MODEL when it is not one of them, and the one `picked` is always among them.
 */
export function claudeModelOptions(
  machine: MachineInfo,
  use: ModelUse,
  label: string | undefined,
  canPickFable: boolean,
  withDefault: boolean,
  picked?: SessionModel,
): PromptModel[] {
  const named = new Map(machine.models?.map((m) => [m.id, m.name]));
  const listed = (id: SessionModel) => {
    if (id === "default") return withDefault && !use.standsFor;
    return (canPickFable || id !== "fable") && (!machine.models || named.has(id) || id === picked);
  };
  const options = MODELS.filter((m) => listed(m.id)).map((m): PromptModel => {
    if (m.id === "default") return { id: m.id, name: defaultName(use.current === "default" ? withoutDefault(label) : readDefaultName(machine)) };
    return { id: m.id, name: named.get(m.id) ?? m.name, ...(m.id === use.standsFor ? { badge: DEFAULT_BADGE } : {}) };
  });
  return withCurrent(options, use, label, withDefault);
}

/**
 * The model picked, if it can be sent: one of the account's list (`catalog`, the Beta feature model-catalog), or while
 * there is none, one of /model's aliases (a model of a list picked while the feature was on is not sent to a
 * gasho-daemon that may not take it).
 */
export function sendableModel(catalog: readonly CatalogModel[] | undefined, picked: SessionModel | undefined): SessionModel | undefined {
  if (picked === undefined) return undefined;
  return (catalog ? catalogModel(catalog, picked) !== undefined : MODEL_ALIASES.includes(picked)) ? picked : undefined;
}

/**
 * What a model of the list is for (the settings say it; the chat boxes do not), in Japanese where the list says what one
 * of /model's aliases is for (Opus 4.8 is "For complex work and everyday tasks", as Opus is); otherwise as Claude Code
 * says it.
 */
export function catalogDescription(m: CatalogModel, catalog: readonly CatalogModel[]): string | undefined {
  const own = MODELS.find((a) => a.id === m.value);
  if (own) return own.description;
  const like = m.description ? catalog.find((o) => o.value !== "default" && o.description === m.description && MODELS.some((a) => a.id === o.value)) : undefined;
  return (like && MODELS.find((a) => a.id === like.value)?.description) || m.description || undefined;
}

/**
 * The picker's options from the account's list (the Beta feature model-catalog, lib/model-catalog.ts): the first ones,
 * then those under 「その他のモデル」 (`more`). The default is told, or has an option of its own (`withDefault`), as in
 * claudeModelOptions. What the session uses comes first as KEEP_MODEL when it is not among them.
 */
export function catalogOptions(catalog: readonly CatalogModel[], use: ModelUse, label: string | undefined, withDefault: boolean): PromptModel[] {
  const { top, more } = arrangeCatalog(withDefault && !use.standsFor ? catalog : catalog.filter((m) => m.value !== "default"));
  const option = (m: CatalogModel): PromptModel => ({
    id: m.value,
    name: m.value === "default" ? defaultName(use.current === "default" ? withoutDefault(label) : undefined) : m.displayName,
    ...(m.value === use.standsFor ? { badge: DEFAULT_BADGE } : {}),
  });
  return withCurrent([...top.map(option), ...more.map((m) => ({ ...option(m), more: true }))], use, label, withDefault);
}

/**
 * The effort levels of the model the next message runs on, by the account's list: none for a model that takes none.
 * Undefined while the model is not one of the list (or there is none): Claude Code's all.
 */
export function catalogEfforts(catalog: readonly CatalogModel[] | undefined, model: string | undefined): EffortLevel[] | undefined {
  const m = catalogModel(catalog, model);
  return m ? (m.effortLevels ?? []) : undefined;
}

/**
 * Whether the model the next message runs on can be fast (Claude Code's fast mode is for Fable 5.2, Opus 5.5 and Opus
 * 5; on another, /fast on switches the model to Opus): not on Sonnet or Haiku, picked (the default by the model it
 * stands for) or, while none is, used now. One not known can.
 */
export function canBeFast(
  machine: MachineInfo,
  picked: SessionModel | undefined,
  label: string | undefined,
  catalog?: readonly CatalogModel[],
  current?: SessionModel | typeof KEEP_MODEL,
): boolean {
  // With the account's list, as it says of the model (supportsFastMode).
  const listed = catalogModel(catalog, picked ?? current);
  if (listed) return listed.fast === true;
  const name = picked ? (machine.models?.find((m) => m.id === picked)?.name ?? picked) : label;
  return !/\b(sonnet|haiku)\b/i.test(name ?? "");
}
