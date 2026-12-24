// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings of plugins (gasho-plugin.json `settings`): those of scope "browser" are kept on this device.
import { useSyncExternalStore } from "react";
import type { PluginInfo, PluginSettingSpec } from "@gasho/protocol";
import { sendPluginCommand } from "@/lib/store";
import { usePluginInfo } from "./scope";

const LOCAL_PREFIX = "gasho.plugin.";
const local = new Map<string, unknown>();
const localListeners = new Set<() => void>();

function readLocal(key: string): unknown {
  if (local.has(key)) return local.get(key);
  let v: unknown;
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + key);
    v = raw === null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    v = undefined;
  }
  local.set(key, v);
  return v;
}

function writeLocal(key: string, value: unknown): void {
  local.set(key, value);
  try {
    localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
  } catch {
    // kept for this page view only
  }
  for (const l of localListeners) l();
}

/** Calls `l` when a setting of a plugin with scope "browser" changed. */
export function onBrowserSettings(l: () => void): () => void {
  localListeners.add(l);
  return () => void localListeners.delete(l);
}

/** Whether a value fits a setting (as the Gasho server checks the ones it keeps). */
export function fits(spec: PluginSettingSpec, v: unknown): boolean {
  switch (spec.type) {
    case "boolean":
      return typeof v === "boolean";
    case "number":
      return typeof v === "number" && Number.isFinite(v) && (spec.min === undefined || v >= spec.min) && (spec.max === undefined || v <= spec.max);
    case "string":
      return typeof v === "string" && v.length <= (spec.maxLength ?? 10_000);
    case "select":
      return spec.options.some((o) => o.value === v);
  }
}

/**
 * The values of a plugin's settings with scope "browser", this browser's own (defaults included): the settings of scope
 * "app" that a view of plugin API 2 gets (WIT app-info.settings).
 */
export function browserSettings(info: PluginInfo): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(info.manifest.settings ?? {})) {
    if (spec.scope !== "browser") continue;
    const saved = readLocal(`${info.id}.${key}`);
    out[key] = fits(spec, saved) ? saved : spec.default;
  }
  return out;
}

/** A setting of the plugin being drawn (gasho-plugin.json `settings`), and a function that changes it. */
export function useSetting<T>(key: string): [T, (value: T) => Promise<void>] {
  const info = usePluginInfo();
  return useSettingOf<T>(key, info.manifest.settings?.[key]);
}

/**
 * The setting `key` as `spec` says (one of gasho-plugin.json `settings`, or of `wasm.settings`, whose scope "hub" the
 * Gasho server keeps as "server").
 */
export function useSettingOf<T>(key: string, spec: PluginSettingSpec | undefined): [T, (value: T) => Promise<void>] {
  const info = usePluginInfo();
  const storageKey = `${info.id}.${key}`;
  const saved = useSyncExternalStore(
    (l) => {
      localListeners.add(l);
      return () => localListeners.delete(l);
    },
    () => readLocal(storageKey),
  );
  if (!spec) throw new Error(`${info.manifest.name} の gasho-plugin.json の settings に ${key} がありません。`);
  const value = spec.scope === "browser" ? (fits(spec, saved) ? saved : spec.default) : (info.values[key] ?? spec.default);
  const change = async (v: T) => {
    if (spec.scope === "browser") {
      if (!fits(spec, v)) throw new Error("この値は使えません。");
      writeLocal(storageKey, v);
      return;
    }
    const r = await sendPluginCommand({ type: "plugin.setting", plugin: info.id, key, value: v });
    if (!r.ok) throw new Error(r.error ?? "設定を変えられませんでした。");
  };
  return [value as T, change];
}
