// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What is said before a plugin is added or updated to a version that a working server's gasho-daemon is too old for
// (4rtofl/Gasho.Web#443): from plugin API 2.2 a plugin has no daemon.js left to run there instead of its component.
import type { CatalogPlugin, MachineInfo } from "@gasho/protocol";
import { wasmApiAtLeast } from "@/plugins/app-info";

/** The names of the working servers connected whose gasho-daemon does not run this version of the plugin, as they are said. */
function oldFor(plugin: CatalogPlugin, machines: readonly MachineInfo[]): string {
  const minor = Number(/^2\.(\d+)$/.exec(plugin.wasm?.api ?? "")?.[1] ?? 0);
  if (!plugin.daemon || minor < 2) return "";
  return machines
    .filter((m) => m.connected && !wasmApiAtLeast(m.wasmApi, minor))
    .map((m) => m.name)
    .join("・");
}

const FIRST = "先に gasho-daemon を更新してください。";

/** What to say before one plugin is added or updated to this version; undefined: every working server connected runs it. */
export function oldDaemonWarning(plugin: CatalogPlugin, machines: readonly MachineInfo[]): string | undefined {
  const names = oldFor(plugin, machines);
  return names ? `${names} の gasho-daemon は古いので、このバージョンは、そこでは動きません。${FIRST}` : undefined;
}

/** What to say before several are updated to these versions: a line for each set of working servers. */
export function oldDaemonWarnings(plugins: readonly CatalogPlugin[], machines: readonly MachineInfo[]): string[] {
  const at = new Map<string, string[]>();
  for (const p of plugins) {
    const names = oldFor(p, machines);
    if (names) at.set(names, [...(at.get(names) ?? []), p.name]);
  }
  return [...at].map(([names, of]) => `${names} の gasho-daemon は古いので、次のプラグインの新しいバージョンは、そこでは動きません：${of.join("、")}。${FIRST}`);
}
