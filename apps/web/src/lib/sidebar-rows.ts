// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The key of a row of the sidebar's list (SidebarItem.rowKey, components/ui/sidebar.tsx): all the row shows, as one
// string, made here alone, so that nothing it shows is left out of it (a row whose key stays is not drawn again, and
// would show what it showed before). The rows of the worktrees, of a plugin's categories of sessions, and the items at
// the top of the sidebar (App.tsx).
import { isValidElement, type ReactNode } from "react";
import type { AgentAccount, AgentKind } from "@gasho/protocol";
import type { SidebarGroup, SidebarItem } from "@/components/ui/sidebar";
import type { Dot } from "@/lib/sessions";

/** What a row's icon, mark and menu show, which its item does not hold as text. */
export interface RowShows {
  /** Its StatusDot: the state, the working server offline ("unknown"), and the bell of a notification not read. */
  dot?: Dot;
  /** Its icon, when it is not a StatusDot (elementKey). */
  icon?: string;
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
    shows.dot ?? null,
    shows.icon ?? null,
    shows.mark ?? null,
    shows.selection ?? null,
    nest ?? null,
  ]);
}

const types = new WeakMap<object, number>();
let made = 0;

/**
 * What an element shows, as a string: its component (each one a number of its own, for this page's life) and its
 * props. One whose props cannot be written so (an element in them) is never the same as another.
 */
export function elementKey(node: ReactNode): string {
  if (!isValidElement(node)) return JSON.stringify(node ?? null);
  const type = node.type;
  let id: string | number;
  if (typeof type === "string") id = type;
  else {
    id = types.get(type) ?? ++made;
    types.set(type, id);
  }
  const props = node.props as Record<string, unknown>;
  if (Object.values(props).some((v) => isValidElement(v) || (typeof v === "object" && v !== null && !Array.isArray(v)))) return `${id}:#${++made}`;
  return `${id}:${JSON.stringify(props)}`;
}

/** The item with its key. */
export const withRowKey = (item: SidebarItem, shows: RowShows): SidebarItem => ({ ...item, rowKey: sidebarRowKey(item, shows) });

/** What a group's heading shows that its group does not hold as text: what its action's and its own `wrap` show. */
export interface HeadingShows {
  /** What the menu around its action shows (launchMenuKey, components/launch-menu.tsx). */
  actionMenu?: string;
  /** What the menu around its heading shows (the repository a category stands for, RepoContextMenu). */
  menu?: string;
}

/**
 * The key of a group's heading (SidebarGroup.headingKey): its title, line, hint, badge, whether it is folded, its icon,
 * its action (its name, its icon, and what `shows` says of its menu) and what `shows` says of its own menu.
 */
export function groupHeadingKey(group: Omit<SidebarGroup, "headingKey">, shows: HeadingShows): string {
  const action = group.action && [group.action.label, elementKey(group.action.icon), shows.actionMenu ?? null];
  return JSON.stringify([
    group.title,
    group.description ?? null,
    group.hint ?? null,
    group.badge ?? null,
    group.folded,
    elementKey(group.icon),
    action ?? null,
    group.wrap ? (shows.menu ?? null) : false,
  ]);
}

/** The group with the key of its heading. */
export const withHeadingKey = (group: SidebarGroup, shows: HeadingShows): SidebarGroup => ({ ...group, headingKey: groupHeadingKey(group, shows) });
