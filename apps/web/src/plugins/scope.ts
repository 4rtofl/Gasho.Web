// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Which plugin a part being drawn belongs to.
import { createContext, useContext } from "react";
import type { PluginInfo } from "@gasho/protocol";
import { useAppSelector } from "@/lib/store";

/** The plugin a part belongs to (set by PluginScope). */
export const PluginScopeContext = createContext<string | undefined>(undefined);

/** The plugin of the part being drawn, as the Gasho server last described it. */
export function usePluginInfo(): PluginInfo {
  const id = useContext(PluginScopeContext);
  const info = useAppSelector((s) => (id ? s.plugins.find((p) => p.id === id) : undefined));
  if (!id || !info) throw new Error("@gasho/plugin-sdk のフックは、プラグインの部品の中で使ってください。");
  return info;
}
