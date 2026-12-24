// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Plugins of the old make: written for plugin API 1, as a web.js that ran in the screen's page. The screen runs none
// any more (4rtofl/Gasho.Epic#1702), and draws only the views of components (gasho-plugin.json `wasm.contributes`).
import type { PluginInfo } from "@gasho/protocol";

const OLD_KIND = "このプラグインは古い作り（web.js）なので、動かせません。新しいバージョンに更新してください。";

/**
 * Why nothing of the plugin shows, when it has a web.js and no view of a component. Of one with a daemon.js alone, the
 * Gasho server and gasho-daemon say why themselves.
 */
export function oldKind({ manifest }: PluginInfo): string | undefined {
  const views = Object.values(manifest.wasm?.contributes ?? {}).some((v) => Array.isArray(v) && v.length > 0);
  return manifest.web && !views ? OLD_KIND : undefined;
}
