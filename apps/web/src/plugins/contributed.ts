// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What gasho-plugin.json `wasm.contributes` says, as the screen may count on it: the Gasho server passes it on as it is
// written, so a value of another shape than the plugin API's counts as not written, and what came with a later plugin
// API than the plugin's does too.
import type { PluginContribution, PluginInfo, PluginPartKind } from "@gasho/protocol";
import { wasmApiAtLeast } from "./app-info";

type Checks = { [K in keyof Required<PluginContribution>]: (v: unknown) => boolean };

const text = (v: unknown) => typeof v === "string";
const flag = (v: unknown) => typeof v === "boolean";
const oneOf = (...names: string[]) => (v: unknown) => names.includes(v as string);
const listOf = (is: (v: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(is);

const CHECKS: Checks = {
  id: text,
  label: text,
  icon: text,
  parts: listOf(oneOf("daemon", "hub", "app") satisfies (v: PluginPartKind) => boolean),
  extensions: listOf(text),
  machines: oneOf("pick", "each"),
  hideSessionTabs: flag,
  order: (v) => typeof v === "number" && Number.isFinite(v),
  title: text,
  when: oneOf("github"),
  agents: listOf(text),
  opens: text,
  layout: oneOf("full"),
  after: text,
  size: oneOf("stat", "small", "medium", "large"),
  tall: flag,
};
/** Those of plugin API 2.2. */
const LATER: ReadonlySet<string> = new Set<keyof PluginContribution>(["order", "title", "when", "agents", "opens", "layout", "after", "size", "tall"]);
/** The places of plugin API 2.2. */
const LATER_PLACES: ReadonlySet<string> = new Set(["sessionHeader", "worktreeTabs"]);

const known = new WeakMap<PluginInfo, Map<string, PluginContribution[]>>();

/** What the plugin adds to `place` (a key of `wasm.contributes`), in its order. */
export function contributed(info: PluginInfo, place: string): PluginContribution[] {
  let places = known.get(info);
  if (!places) known.set(info, (places = new Map()));
  let views = places.get(place);
  if (!views) places.set(place, (views = read(info, place)));
  return views;
}

function read(info: PluginInfo, place: string): PluginContribution[] {
  const wasm = info.manifest.wasm;
  const later = wasmApiAtLeast(wasm?.api, 2);
  const given: unknown = LATER_PLACES.has(place) && !later ? undefined : wasm?.contributes?.[place];
  if (!Array.isArray(given)) return [];
  return given.flatMap((c: unknown) => {
    if (typeof c !== "object" || c === null || !CHECKS.id((c as PluginContribution).id)) return [];
    return [Object.fromEntries(Object.entries(c).filter(([k, v]) => Object.hasOwn(CHECKS, k) && CHECKS[k as keyof Checks](v) && (later || !LATER.has(k)))) as unknown as PluginContribution];
  });
}
