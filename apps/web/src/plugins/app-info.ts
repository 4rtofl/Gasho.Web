// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the screen tells the views of plugins of itself (WIT ui-types.app-info): the parts it draws, whether it is
// narrow, the plugin's settings of this browser, and, to a Gasho server that knows plugin API 2.2, the clock, whether
// the person can see it and what the plugin keeps on this device. The open views are drawn again when it changes.
import { useCallback, useSyncExternalStore } from "react";
import type { PluginAppInfo, PluginInfo } from "@gasho/protocol";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { useAppSelector } from "@/lib/store";
import { changeStored, readStored, subscribeStored } from "@/lib/stored";
import { browserSettings, onBrowserSettings } from "./settings";
import { REVISION } from "./tree/schema";

/** Whether a plugin API (`wasm.api`, ServerInfo.wasmApi) is 2.`minor` or later: "2.10" is after "2.2". */
export function wasmApiAtLeast(api: string | undefined, minor: number): boolean {
  const m = /^(\d+)\.(\d+)$/.exec(api ?? "");
  return m !== null && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) >= minor));
}

/** Whether the Gasho server relays what came with plugin API 2.2. */
export const useRelays22 = (): boolean => useAppSelector((s) => wasmApiAtLeast(s.server?.wasmApi, 2));

// ---- whether the person can see the screen ----

/** How long the page is out of sight before the plugins are told. */
const UNSEEN_MS = 10_000;

let seen = true;
let leaving: ReturnType<typeof setTimeout> | undefined;
const seenListeners = new Set<() => void>();

function setSeen(next: boolean): void {
  if (seen === next) return;
  seen = next;
  for (const l of [...seenListeners]) l();
}

function followVisibility(): void {
  clearTimeout(leaving);
  if (document.visibilityState === "visible") setSeen(true);
  else leaving = setTimeout(() => setSeen(false), UNSEEN_MS);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", followVisibility);
  // Opened in a tab behind another one.
  if (document.visibilityState !== "visible") followVisibility();
}

function onSeen(l: () => void): () => void {
  seenListeners.add(l);
  return () => void seenListeners.delete(l);
}

/** Whether the person can see the page, as the plugins are told: also with a Gasho server that does not tell them. */
export const usePageSeen = (): boolean => useSyncExternalStore(onSeen, () => seen);

// ---- what a plugin keeps on this device ----

/** The most the names and texts of a plugin take together, in bytes of UTF-8. */
const MOST_KEPT = 16 * 1024;

type Kept = Record<string, string>;
const NOTHING: Kept = {};
const keptName = (plugin: string) => `gasho.pluginKept:${plugin}`;

function parseKept(saved: unknown): Kept {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return NOTHING;
  return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === "string"));
}

const sizeOf = (kept: Kept) => Object.entries(kept).reduce((n, [name, value]) => n + new TextEncoder().encode(name + value).length, 0);

/** Keeps `value` under `name` for the plugin, or forgets it without one; one that goes past the most is not kept. */
export function keep(plugin: string, name: string, value: string | undefined): void {
  changeStored(keptName(plugin), parseKept, (now) => {
    if (value === undefined) {
      if (!Object.hasOwn(now, name)) return now;
      const { [name]: _, ...rest } = now;
      return Object.keys(rest).length > 0 ? rest : undefined;
    }
    if (Object.hasOwn(now, name) && now[name] === value) return now;
    const next = Object.fromEntries([...Object.entries(now).filter(([n]) => n !== name), [name, value]]);
    return sizeOf(next) > MOST_KEPT ? now : next;
  });
}

// ---- all of it ----

/** What the screen tells the plugin of itself now, as JSON: the same text until something of it changes. */
export function useAppInfoKey(info: PluginInfo): string {
  const narrow = !useMediaQuery(DESKTOP);
  const full = useRelays22();
  const settings = useSyncExternalStore(onBrowserSettings, () => JSON.stringify(browserSettings(info)));
  const visible = usePageSeen();
  const kept = useSyncExternalStore(
    subscribeStored,
    useCallback(() => readStored(keptName(info.id), parseKept), [info.id]),
  );
  return JSON.stringify({
    kind: "web",
    revision: REVISION,
    narrow,
    settings: JSON.parse(settings) as Record<string, unknown>,
    ...(full && !visible ? { visible: false } : {}),
    ...(full && Object.keys(kept).length > 0 ? { kept } : {}),
  } satisfies PluginAppInfo);
}

/** The app info of `key` (useAppInfoKey), with the clock as it is now. */
export function appInfoOf(key: string, full: boolean): PluginAppInfo {
  return { ...(JSON.parse(key) as PluginAppInfo), ...(full ? { utcOffset: 0 - new Date().getTimezoneOffset() } : {}) };
}
