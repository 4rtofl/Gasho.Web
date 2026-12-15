// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins screen (docs/plugins.md, P9), opened from "プラグイン" in the sidebar: the plugins installed on the Gasho
// server, whether each is enabled (a switch), how its daemon part stands on each working server (it runs on every one
// while the plugin is enabled), and why it cannot be used when it cannot; and the plugins of GashoPlugins (its catalog,
// P10), listed by genre, to add, update and remove. Every change goes live at once (hot reload). Plugins being
// developed are linked with the Gasho server's command instead (npm run hub:plugin -- add --link), and are never
// updated from the catalog.
import { PluginsGrid } from "@/views/plugins-grid";

/** The grid of cards (4rtofl/Gasho.Epic#331, views/plugins-grid.tsx). */
export function PluginsView() {
  return <PluginsGrid />;
}
