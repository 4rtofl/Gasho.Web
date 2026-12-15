// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the chat boxes (the session screen's, and the SDK's MessageInput) read of a session's model: which of Claude
// Code's /model picker it uses, and what its working server can switch when a message is sent.
import type { AgentModel, InputFeature, MachineInfo, SessionModel } from "@gasho/protocol";
import { MODELS } from "@/components/session-controls";
import type { PromptModel } from "@/components/ui/prompt-input";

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
export function currentModel(machine: MachineInfo, label: string | undefined): SessionModel | typeof KEEP_MODEL | undefined {
  if (!label) return undefined;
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
 * Whether the model the next message runs on can be fast (Claude Code's fast mode is for Fable 5.2, Opus 5.5 and Opus
 * 5; on another, /fast on switches the model to Opus): not on Sonnet or Haiku, picked (the default by the model it
 * stands for) or, while none is, used now. One not known can.
 */
export function canBeFast(machine: MachineInfo, picked: SessionModel | undefined, label: string | undefined): boolean {
  const name = picked ? (machine.models?.find((m) => m.id === picked)?.name ?? picked) : label;
  return !/\b(sonnet|haiku)\b/i.test(name ?? "");
}
