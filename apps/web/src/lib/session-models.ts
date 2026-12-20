// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the chat boxes (the session screen's, and the SDK's MessageInput) read of a session's model: which of Claude
// Code's /model picker it uses, and what its working server can switch when a message is sent.
import type { AgentModel, CatalogModel, EffortLevel, InputFeature, MachineInfo, SessionInfo, SessionModel } from "@gasho/protocol";
import { MODELS } from "@/components/session-controls";
import type { PromptModel } from "@/components/ui/prompt-input";
import { MODEL_CATALOG } from "./beta.ts";
import { arrangeCatalog, catalogFor, catalogModel, catalogModelOf, defaultStandsFor, MODEL_ALIASES } from "./model-catalog.ts";
import { useBetaFeature } from "./store.ts";

/**
 * The models Claude Code offers the account a session runs with (a new session: the working server's default
 * account), while the Beta feature model-catalog is enabled and gasho-daemon read them; otherwise none, and the pickers
 * offer the five of /model's picker.
 */
export function useModelCatalog(machine: MachineInfo | undefined, session: SessionInfo | undefined): CatalogModel[] | undefined {
  const on = useBetaFeature(MODEL_CATALOG);
  return on && machine ? catalogFor(machine, session) : undefined;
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

/**
 * The picker's only option for a session of an API connection (AgentAccount.api): its model, which Claude Code's
 * models cannot replace. Picking it switches nothing.
 */
export const apiModelOptions = (model: string): PromptModel[] => [
  { id: KEEP_MODEL, name: model, description: "API 接続のモデル（切り替えられません）", badge: "いま" },
];

/**
 * The picker's options for a session of an agent with its own models (Codex's, Antigravity's), with their names. The session's model
 * comes first when the list does not have it.
 */
export function ownModelOptions(models: readonly AgentModel[], current: string | undefined): PromptModel[] {
  const options: PromptModel[] = models.map((m) => ({ id: m.id, name: m.name, ...(m.id === current ? { badge: "いま" } : {}) }));
  if (current && !models.some((m) => m.id === current)) {
    options.unshift({ id: current, name: current, description: "このセッションがいま使っているモデル", badge: "いま" });
  }
  return options;
}

/**
 * The options of Claude Code's models where one is always picked (the SDK's MessageInput): those the working server
 * read from /model (MachineInfo.models; Opus, Fable, Sonnet and Haiku while it has none), never its default, and Fable
 * only where it can be picked. What the session uses comes first as KEEP_MODEL when it is not one of them (its default
 * among them, named by the model it stands for), and the one `picked` is always among them.
 */
export function claudeModelOptions(
  machine: MachineInfo,
  current: SessionModel | typeof KEEP_MODEL | undefined,
  label: string | undefined,
  canPickFable: boolean,
  picked?: SessionModel,
): PromptModel[] {
  const named = new Map(machine.models?.map((m) => [m.id, m.name]));
  const options: PromptModel[] = MODELS.filter(
    (m) => m.id !== "default" && (canPickFable || m.id !== "fable") && (!machine.models || named.has(m.id) || m.id === picked),
  ).map((m) => ({ id: m.id, name: named.get(m.id) ?? m.name, description: m.description, ...(m.id === current ? { badge: "いま" } : {}) }));
  if (!options.some((o) => o.id === current)) {
    const name = label?.replace(/\s*\(default\)\s*$/i, "").trim();
    options.unshift({ id: KEEP_MODEL, name: name || "いまのモデル", description: "このセッションがいま使っているモデル", badge: "いま" });
  }
  return options;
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
 * What a model of the list is for, in Japanese where the list says what one of /model's aliases is for (Opus 4.8 is
 * "For complex work and everyday tasks", as Opus is); otherwise as Claude Code says it.
 */
export function catalogDescription(m: CatalogModel, catalog: readonly CatalogModel[]): string | undefined {
  const own = MODELS.find((a) => a.id === m.value);
  if (own) return own.description;
  const like = m.description ? catalog.find((o) => o.value !== "default" && o.description === m.description && MODELS.some((a) => a.id === o.value)) : undefined;
  return (like && MODELS.find((a) => a.id === like.value)?.description) || m.description || undefined;
}

/**
 * The picker's options from the account's list (the Beta feature model-catalog, lib/model-catalog.ts): the first ones,
 * then those under 「その他のモデル」 (`more`). `withDefault`: the default is offered, named by the model it stands for
 * (the session's own name for it first: "Sonnet 5.5 (default)"). What the session uses comes first as KEEP_MODEL when
 * it is not among them.
 */
export function catalogOptions(
  catalog: readonly CatalogModel[],
  current: SessionModel | typeof KEEP_MODEL | undefined,
  label: string | undefined,
  withDefault: boolean,
): PromptModel[] {
  const { top, more } = arrangeCatalog(withDefault ? catalog : catalog.filter((m) => m.value !== "default"));
  const ownDefault = current === "default" ? label?.replace(/\s*\(default\)\s*$/i, "").trim() : undefined;
  const standsFor = ownDefault || defaultStandsFor(catalog);
  const option = (m: CatalogModel, inMore: boolean): PromptModel => ({
    id: m.value,
    name: m.value === "default" ? (standsFor ? `既定（${standsFor}）` : "既定") : m.displayName,
    description: catalogDescription(m, catalog),
    ...(inMore ? { more: true } : {}),
    ...(m.value === current ? { badge: "いま" } : {}),
  });
  const options = [...top.map((m) => option(m, false)), ...more.map((m) => option(m, true))];
  if (!options.some((o) => o.id === current)) {
    const name = label?.replace(/\s*\(default\)\s*$/i, "").trim();
    if (name || !withDefault) {
      options.unshift({ id: KEEP_MODEL, name: name || "いまのモデル", description: "このセッションがいま使っているモデル", badge: "いま" });
    }
  }
  return options;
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
