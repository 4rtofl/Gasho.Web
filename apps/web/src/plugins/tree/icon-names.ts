// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The names of the icons a plugin's tree may use (WIT parts-2.icon; test/plugin-tree-wit.test.ts holds them to it).
// icons.tsx draws them. Gasho.GPUI draws the same names.

/** Lucide's icons, by their kebab-case names. */
const LUCIDE_NAMES = [
  "archive", "arrow-down", "arrow-left", "arrow-right", "arrow-up", "arrow-up-down", "ban", "bell", "book-open",
  "bot", "box", "bug", "calendar", "check", "chevron-down", "chevron-left", "chevron-right", "chevron-up",
  "chevrons-down-up", "chevrons-up-down", "circle", "circle-alert", "circle-check", "circle-dashed", "circle-dot",
  "circle-minus", "circle-play", "circle-slash", "circle-x", "clipboard", "clock", "code", "container", "copy",
  "dot", "download", "ellipsis", "external-link", "eye", "eye-off", "file", "file-diff", "file-text", "filter",
  "flag", "folder", "folder-git-2", "folder-open", "folder-x", "git-branch", "git-commit", "git-merge",
  "git-pull-request", "git-pull-request-arrow", "git-pull-request-closed", "git-pull-request-draft", "globe", "hand",
  "heart", "history", "home", "hourglass", "image", "info", "link", "list", "list-checks", "list-ordered",
  "loader-circle", "lock", "lock-open", "message-circle", "message-square", "message-square-plus",
  "message-square-reply", "message-square-text", "messages-square", "minus", "moon", "pause", "pencil", "pin",
  "pin-off", "play", "plus", "refresh-cw", "rotate-ccw", "scan-search", "search", "send", "server", "settings",
  "settings-2", "smile-plus", "sparkles", "square", "square-arrow-right", "square-dot", "square-kanban",
  "square-minus", "square-pen", "square-plus", "square-terminal", "star", "table-2", "tag", "terminal", "trash-2",
  "triangle-alert", "undo-2", "upload", "user", "user-minus", "user-plus", "user-round", "wrench", "x", "zap",
] as const;

/** The marks of the agents. */
export const MARK_NAMES = ["claude", "codex", "antigravity", "qwen"] as const;

/** Other names of Lucide's icons. */
export const OTHER_NAMES = {
  "alert-triangle": "triangle-alert",
  warning: "triangle-alert",
  refresh: "refresh-cw",
  trash: "trash-2",
} as const satisfies Record<string, LucideName>;

export type LucideName = (typeof LUCIDE_NAMES)[number];

export const ICON_NAMES: readonly string[] = [...LUCIDE_NAMES, ...MARK_NAMES, ...Object.keys(OTHER_NAMES)];
