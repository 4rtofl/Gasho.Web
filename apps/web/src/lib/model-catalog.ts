// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The models Claude Code offers each account (MachineInfo.modelCatalog, AgentAccount.modelCatalog; the Beta feature
// model-catalog, 4rtofl/Gasho.Epic#1159): whose list a session and the settings use, and how a list is arranged for the
// pickers. Nothing here names a model, a family or an order: they are Claude Code's, so that a model it adds shows
// without a change here.
import type { CatalogModel, MachineInfo, SessionInfo } from "@gasho/protocol";

/** The aliases of /model's picker: the only models sent while no list is used (an older gasho-daemon takes no other). */
export const MODEL_ALIASES: readonly string[] = ["default", "opus", "fable", "sonnet", "haiku"];

/** A list arranged for a picker: what it shows first, and what is under 「その他のモデル」. */
export interface ArrangedCatalog {
  top: CatalogModel[];
  more: CatalogModel[];
}

/** A model's family: the first word of its name ("Mythos" of "Mythos 5.2"), case ignored. */
const familyOf = (m: CatalogModel): string => m.displayName.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/** A model's version as numbers ("5.2" → [5, 2]); none for a name without one. */
function versionOf(m: CatalogModel): number[] {
  const v = /(\d+(?:\.\d+)*)/.exec(m.displayName.trim().split(/\s+/).slice(1).join(" "))?.[1];
  return v ? v.split(".").map(Number) : [];
}

/** Whether version a is newer than b, number by number (5.10 is newer than 5.9; 5.2 than 5). */
function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1;
    const y = b[i] ?? -1;
    if (x !== y) return x > y;
  }
  return false;
}

/**
 * The models Claude Code does not list among the others, in its order, then, for each family none of them is of, its
 * newest (Mythos 5.2), in the order the families come; the rest, in Claude Code's order, under 「その他のモデル」.
 */
export function arrangeCatalog(models: readonly CatalogModel[]): ArrangedCatalog {
  const first = models.filter((m) => !m.overflow);
  const shown = new Set(first.map(familyOf));
  const newest = new Map<string, CatalogModel>();
  for (const m of models) {
    if (!m.overflow) continue;
    const family = familyOf(m);
    if (shown.has(family)) continue;
    const best = newest.get(family);
    if (!best || newer(versionOf(m), versionOf(best))) newest.set(family, m);
  }
  const raised = new Set(newest.values());
  return { top: [...first, ...raised], more: models.filter((m) => m.overflow && !raised.has(m)) };
}

/**
 * The list of the account a session runs with: an account other than the default, its own (none while it was not
 * read); otherwise, and for a new session, the working server's (its default account's). An empty list is none.
 */
export function catalogFor(machine: MachineInfo, session: SessionInfo | undefined): CatalogModel[] | undefined {
  const agent = session?.agent ?? "claude";
  if (agent !== "claude") return undefined;
  const account = session?.account ? machine.accounts?.claude?.accounts.find((a) => a.id === session.account) : undefined;
  const list = account && !account.default ? account.modelCatalog : machine.modelCatalog;
  return list?.length ? list : undefined;
}

/**
 * The models some working server lists for new sessions, each once (by its value), in the order they come: the default
 * model of the settings is the same for all of them. None while none lists any.
 */
export function catalogOfMachines(machines: readonly MachineInfo[]): CatalogModel[] | undefined {
  const seen = new Map<string, CatalogModel>();
  for (const m of machines) for (const model of m.modelCatalog ?? []) if (!seen.has(model.value)) seen.set(model.value, model);
  return seen.size > 0 ? [...seen.values()] : undefined;
}

/** The model of a list by its value. */
export const catalogModel = (catalog: readonly CatalogModel[] | undefined, value: string | undefined): CatalogModel | undefined =>
  value === undefined ? undefined : catalog?.find((m) => m.value === value);

/**
 * The name of the model the default stands for: the name of another model of the list that runs on the same model ID
 * ("Opus 5.5"). None when no other does.
 */
export function defaultStandsFor(catalog: readonly CatalogModel[]): string | undefined {
  const own = catalog.find((m) => m.value === "default");
  if (!own?.resolvedModel) return undefined;
  return catalog.find((m) => m.value !== "default" && m.resolvedModel === own.resolvedModel)?.displayName;
}

/**
 * Which model of the list a session uses, from Claude Code's name for it: "Opus 5.5 (default)" is the default, and
 * another name is the model of that name ("Mythos 5.2"). Undefined when none has it.
 */
export function catalogModelOf(catalog: readonly CatalogModel[], label: string): string | undefined {
  if (/\(default\)/i.test(label)) return "default";
  const name = label.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
  return catalog.find((m) => m.value !== "default" && m.displayName.toLowerCase() === name)?.value;
}
