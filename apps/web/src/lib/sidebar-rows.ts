// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The key of a row of the sidebar's list (SidebarItem.rowKey, components/ui/sidebar.tsx): all the row shows, as one
// string, made here alone, so that nothing it shows is left out of it (a row whose key stays is not drawn again, and
// would show what it showed before). The rows of the worktrees and of a plugin's categories of sessions (App.tsx).
import type { AgentAccount, AgentKind } from "@gasho/protocol";
import type { SidebarItem } from "@/components/ui/sidebar";
import type { Dot } from "@/lib/sessions";

/** What a row's icon, mark and menu show, which its item does not hold as text. */
export interface RowShows {
  /** Its StatusDot: the state, the working server offline ("unknown"), and the bell of a notification not read. */
  dot: Dot;
  /** Its mark at the right: the agent (when the marks show), an account other than the default, and the background work. */
  mark?: { agent?: AgentKind; account?: AgentAccount; background: number };
  /** The rows selected together whose menu is this row's too (WorktreeContextMenu's `selection`), by their ids. */
  selection?: readonly string[];
}

/**
 * The key of a row: its name, tooltip, second line, badge, whether it is selected and opens a menu, what `shows` says,
 * and the items nested under it (their keys) and whether they are folded.
 */
export function sidebarRowKey(item: Omit<SidebarItem, "rowKey">, shows: RowShows): string {
  const nest = item.nest && [item.nest.folded, item.nest.items.map((i) => i.rowKey ?? `?${i.id}`)];
  return JSON.stringify([
    item.label,
    item.tip ?? null,
    item.description ?? null,
    item.badge ?? null,
    item.selected ?? false,
    item.opensMenu ?? false,
    shows.dot,
    shows.mark ?? null,
    shows.selection ?? null,
    nest ?? null,
  ]);
}

/** The item with its key. */
export const withRowKey = (item: SidebarItem, shows: RowShows): SidebarItem => ({ ...item, rowKey: sidebarRowKey(item, shows) });
