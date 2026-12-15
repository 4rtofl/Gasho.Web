// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins whose parts Gasho took in (4rtofl/Gasho.Epic#218): one that is still installed does not have its web
// part loaded (plugins/registry), so that what it showed does not show twice, and the plugins screen asks for it to be
// removed. Taking in another is adding its id here.
export const ABSORBED_PLUGINS: readonly string[] = [
  // 「リポジトリごと」「作業中・待機中」 of the sidebar's worktrees (lib/grouping-repo, lib/grouping-status).
  "better-worktree-list",
  // 「手で決めた状態」 of the sidebar's worktrees (lib/grouping-manual), and its headings on the settings screen.
  "worktree-status",
  // The line at the end of a session's conversation while it works (components/pondering).
  "pondering",
  // The images of a session's file panel and of its conversation's attachments, zoomed (components/image-preview).
  "image-preview",
];

export const isAbsorbed = (plugin: string): boolean => ABSORBED_PLUGINS.includes(plugin);

/** What the plugins screen tells on the card of such a plugin. */
export const ABSORBED_NOTE = "Gasho の本体に取り込みました。外してください。";
