// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins of plugin API 2 (4rtofl/Gasho.Epic#1175): a copy of the section of Gasho.Daemon's
// protocol/schema/protocol.ts of that name, its Int a number. Their parts are those of WIT gasho:plugin@2.0.0's
// interface `parts` (revision 1); apps/web/test/plugin-tree-wit.test.ts holds the screen's parts to a copy of that WIT
// (apps/web/test/fixtures/parts.wit).

// ---- the views of plugins of plugin API 2 (WIT interfaces ui and parts) ----
// A view is drawn by the part of the plugin that runs it, as a tree (PluginTree), which gasho-daemon checks before it
// sends it. The screen asks for a view's tree with plugin.view.render (and for the contributions to a place with
// plugin.view.contributions), through the Gasho server, which does not read it; both are answered with
// plugin.view.tree. What the person does goes back as plugin.view.event, answered with plugin.view.result. The part
// asks for a view to be drawn again with plugin.view.invalidate, and for its contributions to be read again with
// plugin.view.refresh. Limits (docs/wasm-plugins.md): a tree of at most 10000 nodes and 1 MiB of JSON; render and
// contributions within 5 s, an event's handler within 60 s, cut there by gasho-daemon.

/** The app a view shows in (WIT ui-types.app-info). */
export interface PluginAppInfo {
  /** "web", "gpui", … */
  kind: string;
  /** The newest revision of the parts it draws (1: interface parts). */
  revision: number;
  /** A narrow screen (a phone). */
  narrow: boolean;
  /** The values of the plugin's settings with scope "app" (the screen's own, scope "browser" of plugin API 1). */
  settings: Record<string, unknown>;
}

/** Where a view shows, and for what (WIT ui-types.view-context). */
export interface PluginViewContext {
  /**
   * The kind of place, as WIT names it: "session-panel", "conversation-end", "reply-card-end", "composer-footer",
   * "session-footer", "worktree-view", "answer-selection", "file-viewer", "attachment-viewer", "page", "page-panel",
   * "home-tile", "settings".
   */
  slot: string;
  /** The contribution's id (PluginContribution `id`). */
  id: string;
  /** The arguments it was opened with. */
  params?: Record<string, string>;
  /** The session it shows for. */
  sessionId?: string;
  /** The worktree it shows for: its top folder. */
  worktree?: string;
  /** The text the person selected in a reply (answer-selection). */
  selectedText?: string;
  /** The reply it was selected in, or the reply a part follows (reply-card-end). */
  replyText?: string;
  /** answer-selection: the reply before and after the text selected (reply-text is the three of them in a row). */
  textBefore?: string;
  textAfter?: string;
  /** The file a file viewer shows: an absolute path on the working server. */
  filePath?: string;
  attachment?: { name: string; url: string; mediaType?: string };
  app: PluginAppInfo;
}

/**
 * A view's tree (WIT parts.tree), and the other values of WIT in this section, as JSON in jco's shape: a variant is
 * `{ "tag": <case>, "val": <its value> }` (a case with no value: `{ "tag": <case> }`), a record's fields are in
 * camelCase, an enum is WIT's kebab-case string, an option is its value or the field left out, a tuple is an array.
 * The last node is the root; a part names the nodes it holds by their index, only nodes before it, and a node is held
 * at most once. gasho-daemon sends none that breaks this, or that is larger than it takes (docs/wasm-plugins.md).
 */
export interface PluginTree {
  nodes: PluginNode[];
}

export interface PluginNode {
  part: PluginPart;
  /** Keeps what the person typed, whether a section is open and where it scrolled, across renders. */
  key?: string;
}

export type PluginTone = "neutral" | "accent" | "success" | "warning" | "danger";

/** A session, or a worktree, named in a tree. */
export interface PluginSessionRef {
  machine: string;
  sessionId: string;
}

export interface PluginWorktreeRef {
  machine: string;
  path: string;
}

export interface PluginStack {
  direction: "column" | "row";
  gap: "none" | "small" | "medium" | "large";
  align: "start" | "center" | "end" | "stretch";
  spread: boolean;
  children: number[];
}

export interface PluginScrollArea {
  maxHeight?: number;
  child: number;
}

export interface PluginSection {
  title: string;
  trailing: number[];
  children: number[];
}

export interface PluginText {
  text: string;
  style: "normal" | "muted" | "strong" | "small" | "heading";
  tone: PluginTone;
  maxLines?: number;
  selectable: boolean;
}

export interface PluginCodeBlock {
  text: string;
  language?: string;
  maxLines?: number;
}

export interface PluginImage {
  src: string;
  alt: string;
  maxWidth?: number;
}

export interface PluginBadge {
  label: string;
  tone: PluginTone;
  icon?: string;
}

export interface PluginTime {
  at: number;
  format: "relative" | "date" | "date-time" | "time-of-day";
}

export interface PluginProgress {
  label?: string;
  /** From 0 to 1; a spinner when absent. */
  value?: number;
}

export interface PluginEmpty {
  title: string;
  body?: string;
  action?: number;
}

export interface PluginCallout {
  tone: PluginTone;
  title?: string;
  body: string;
  actions: number[];
}

export interface PluginButton {
  label: string;
  action: string;
  style: "primary" | "secondary" | "ghost" | "danger";
  icon?: string;
  disabled: boolean;
  confirm?: string;
}

export interface PluginLink {
  label: string;
  url: string;
}

export interface PluginMenuItem {
  label: string;
  action: string;
  icon?: string;
  danger: boolean;
  disabled: boolean;
}

export interface PluginMenu {
  label: string;
  icon?: string;
  items: PluginMenuItem[];
}

export interface PluginTab {
  id: string;
  label: string;
  badge?: string;
  child: number;
}

export interface PluginTabs {
  tabs: PluginTab[];
  selected: string;
  onChange?: string;
}

export interface PluginDisclosure {
  summary: string;
  open: boolean;
  children: number[];
}

export interface PluginForm {
  action: string;
  submitLabel: string;
  children: number[];
}

export interface PluginField {
  name: string;
  label: string;
  kind: "text" | "multiline" | "number" | "search";
  value: string;
  placeholder?: string;
  onChange?: string;
}

export interface PluginSelectOption {
  value: string;
  label: string;
}

export interface PluginSelect {
  name: string;
  label: string;
  options: PluginSelectOption[];
  value: string;
  onChange?: string;
}

export interface PluginCheckbox {
  name: string;
  label: string;
  checked: boolean;
  switch: boolean;
  onChange?: string;
}

export interface PluginRow {
  title: string;
  subtitle?: string;
  icon?: string;
  trailing: number[];
  action?: string;
  selected: boolean;
}

export interface PluginColumn {
  label: string;
  numeric: boolean;
}

export interface PluginTable {
  columns: PluginColumn[];
  rows: number[][];
}

export interface PluginBoardColumn {
  id: string;
  title: string;
  cards: number[];
}

export interface PluginBoard {
  columns: PluginBoardColumn[];
  onMove?: string;
}

export interface PluginMessageInput {
  session: PluginSessionRef;
  placeholder?: string;
}

export interface PluginGroup {
  id: string;
  title: string;
  icon?: string;
  collapsed: boolean;
  children: number[];
  onDrop?: string;
}

/** A part of revision 1 (WIT parts.part). */
export type PluginPart =
  | { tag: "stack"; val: PluginStack }
  | { tag: "scroll"; val: PluginScrollArea }
  | { tag: "section"; val: PluginSection }
  | { tag: "divider" }
  | { tag: "text"; val: PluginText }
  | { tag: "markdown"; val: string }
  | { tag: "code"; val: PluginCodeBlock }
  /** A unified diff. */
  | { tag: "diff"; val: string }
  | { tag: "image"; val: PluginImage }
  | { tag: "badge"; val: PluginBadge }
  | { tag: "icon"; val: string }
  | { tag: "time"; val: PluginTime }
  | { tag: "progress"; val: PluginProgress }
  | { tag: "empty"; val: PluginEmpty }
  | { tag: "callout"; val: PluginCallout }
  | { tag: "button"; val: PluginButton }
  | { tag: "link"; val: PluginLink }
  | { tag: "menu"; val: PluginMenu }
  | { tag: "tabs"; val: PluginTabs }
  | { tag: "disclosure"; val: PluginDisclosure }
  | { tag: "form"; val: PluginForm }
  | { tag: "field"; val: PluginField }
  | { tag: "select"; val: PluginSelect }
  | { tag: "checkbox"; val: PluginCheckbox }
  | { tag: "rows"; val: number[] }
  | { tag: "row"; val: PluginRow }
  | { tag: "table"; val: PluginTable }
  | { tag: "board"; val: PluginBoard }
  | { tag: "terminal"; val: PluginSessionRef }
  | { tag: "transcript"; val: PluginSessionRef }
  | { tag: "message-input"; val: PluginMessageInput }
  | { tag: "group"; val: PluginGroup }
  | { tag: "session-item"; val: PluginSessionRef }
  | { tag: "worktree-item"; val: PluginWorktreeRef };

/** The value of a field of a form (WIT parts.field-value). */
export type PluginFieldValue = { tag: "text"; val: string } | { tag: "flag"; val: boolean };

export interface PluginCardMove {
  card: string;
  fromColumn: string;
  toColumn: string;
  index: number;
}

/** What the event carries (WIT parts.event-value). */
export type PluginEventValue =
  | { tag: "none" }
  | { tag: "text"; val: string }
  | { tag: "flag"; val: boolean }
  /** The fields of a form, by name, in their order. */
  | { tag: "form"; val: [string, PluginFieldValue][] }
  | { tag: "move"; val: PluginCardMove }
  | { tag: "drop"; val: PluginDropped };

/** What the person dropped in a group (WIT parts.dropped). */
export type PluginDropped = { tag: "session"; val: PluginSessionRef } | { tag: "worktree"; val: PluginWorktreeRef };

/** Something the person did in a view, or in a contribution (WIT parts.ui-event). */
export interface PluginUiEvent {
  /** The part's action (or on-change, on-move, on-drop). */
  action: string;
  /** The key of the node it came from. */
  key?: string;
  value: PluginEventValue;
}

/** What a handler asked of the screen the event came from (WIT ui-types.screen), for the screen to do, in order. */
export type PluginScreenAction =
  | { type: "open-page"; page: string; params: Record<string, string> }
  | { type: "open-panel"; panel: string; params: Record<string, string> }
  /** In place of the open panel, with no new history entry. */
  | { type: "replace-panel"; panel: string; params: Record<string, string> }
  | { type: "close-panel" }
  | { type: "open-session"; machine: string; sessionId: string }
  | { type: "open-worktree-view"; machine: string; path: string; view: string; params: Record<string, string> }
  | { type: "open-url"; url: string }
  | { type: "toast"; message: string }
  | { type: "copy-text"; text: string };

/** The parts a screen draws: which it knows by their tag. */
export type PluginPartTag = PluginPart["tag"];
