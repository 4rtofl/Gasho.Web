// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins of plugin API 2 (4rtofl/Gasho.Epic#1175): a copy of the section of Gasho.Daemon's
// protocol/schema/protocol.ts of that name, its Int a number. Their parts are those of WIT gasho:plugin's
// interfaces `parts` (revision 1, API 2.0) and `parts-2` (revision 2, API 2.2); apps/web/test/plugin-tree-wit.test.ts
// holds the screen's parts to copies of them (apps/web/test/fixtures/parts.wit and parts-2.wit).

// ---- the views of plugins of plugin API 2 (WIT interfaces ui and parts) ----
// A view is drawn by the part of the plugin that runs it, as a tree (PluginTree), which gasho-daemon checks before it
// sends it. The screen asks for a view's tree with plugin.view.render (and for the contributions to a place with
// plugin.view.contributions), through the Gasho server, which does not read it; both are answered with
// plugin.view.tree. What the person does goes back as plugin.view.event, answered with plugin.view.result. The part
// asks for a view to be drawn again with plugin.view.invalidate, and for its contributions to be read again with
// plugin.view.refresh. A component that exports ui (plugin API 2.0, 2.1) gives trees of revision 1 (WIT parts,
// PluginTree), one that exports ui-2 (2.2) trees of revision 2 (WIT parts-2, PluginTree2).
// Limits (docs/wasm-plugins.md): a tree of at most 10000 nodes and 4 MiB of JSON; an event of 256 KiB; the part's code
// runs at most 5 s for render and contributions and 60 s for an event's handler, cut there by gasho-daemon, which
// answers within 10 s (render, contributions) and 61 s (an event), with an error when the part has not.

/** The app a view shows in (WIT ui-types.app-info). */
export interface PluginAppInfo {
  /** "web", "gpui", … */
  kind: string;
  /**
   * The newest revision of the parts it draws (1: interface parts, 2: parts-2). A view of a newer one is answered with an
   * error that says to update Gasho.
   */
  revision: number;
  /** A narrow screen (a phone). */
  narrow: boolean;
  /** The values of the plugin's settings with scope "app" (the screen's own, scope "browser" of plugin API 1). */
  settings: Record<string, unknown>;
  // Those that follow, and PluginViewContext `drafts`: plugin API 2.2. The screen says them only when ServerInfo.wasmApi is
  // 2.2 or later, and the Gasho server leaves them out for a gasho-daemon (MachineInfo.wasmApi) or a gasho-plugin-host
  // (hello `api`) that serves an older one, which would drop the whole message.
  /** How many minutes the person's clock is ahead of UTC now (540 in Japan). */
  utcOffset?: number;
  /** false while the person cannot see the app; absent otherwise. */
  visible?: boolean;
  /** What the screen action "keep" kept on this device for the plugin, by name; absent when there is nothing. */
  kept?: Record<string, string>;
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
  /** The text of the reply before and after the selected text (answer-selection): replyText is the three together. */
  textBefore?: string;
  textAfter?: string;
  /** The file a file viewer shows: an absolute path on the working server. */
  filePath?: string;
  attachment?: { name: string; url: string; mediaType?: string };
  /**
   * The keys of the fields with `keepDraft` in this view that this device has a draft of, the newest first, at most 100;
   * absent when there are none (plugin API 2.2, as PluginAppInfo `utcOffset`).
   */
  drafts?: string[];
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

// ---- the parts of revision 2 (WIT interface parts-2, plugin API 2.2) ----
// The JSON follows the same rules as revision 1's (PluginTree). Types of the same shape in both are not written twice:
// PluginStack, PluginTable, PluginSessionRef, PluginWorktreeRef, PluginFieldValue, PluginCardMove, PluginDropped.

/**
 * A view's tree of revision 2 (WIT parts-2.tree). At most 10000 nodes and 4 MiB of JSON. With no nodes, there is nothing
 * to show now: the screen leaves out the place of the view too (a page or a panel shows its head). What `header.actions`
 * names is held there, as what a part names is held by the part. `card.menu` and `row.menu` name a `menu` or a `popover`.
 */
export interface PluginTree2 {
  nodes: PluginNode2[];
  /** The head of the page or the panel, in place of its label (PluginContribution `label`). */
  header?: PluginViewHeader;
  /** The view is as high as its place, which does not scroll. */
  fill: boolean;
}

export interface PluginNode2 {
  part: PluginPart2;
  /** Keeps what the person typed, whether a disclosure is open and where it scrolled, across renders. */
  key?: string;
  /** Details of its looks (a name and a value), absent when there are none: the screen leaves out those it does not know. */
  hints?: [string, string][];
}

export interface PluginViewHeader {
  title: string;
  subtitle?: string;
  icon?: PluginIcon;
  back?: PluginTarget;
  actions: number[];
}

/** PluginTone, and "merged": the purple of a merged pull request. */
export type PluginTone2 = "neutral" | "accent" | "success" | "warning" | "danger" | "merged";

/** One of Gasho's icons, by name (WIT parts-2.icon lists them). `label`: its tooltip. */
export interface PluginIcon {
  name: string;
  tone: PluginTone2;
  label?: string;
}

/** A page or a panel of the plugin, by its id. */
export interface PluginPlace {
  id: string;
  params: [string, string][];
}

export interface PluginSessionPlace {
  session: PluginSessionRef;
  panel: string;
  params: [string, string][];
}

export interface PluginWorktreePlace {
  worktree: PluginWorktreeRef;
  view: string;
  params: [string, string][];
}

/** Somewhere to go (WIT parts-2.target). */
export type PluginTarget =
  | { tag: "page"; val: PluginPlace }
  | { tag: "panel"; val: PluginPlace }
  | { tag: "session-panel"; val: PluginSessionPlace }
  | { tag: "worktree-view"; val: PluginWorktreePlace }
  | { tag: "session"; val: PluginSessionRef }
  /** An https or http URL. */
  | { tag: "url"; val: string }
  /** A screen of Gasho's own: "home", "settings", "plugins". One the screen does not know opens "settings". */
  | { tag: "gasho"; val: string };

/** What a press does (WIT parts-2.press). */
export type PluginPress =
  /** Sends plugin.view.event with this action. */
  | { tag: "action"; val: string }
  | { tag: "open"; val: PluginTarget }
  | { tag: "copy"; val: string };

export interface PluginConfirmation {
  text: string;
  detail?: string;
  button?: string;
}

export type PluginButtonStyle = "primary" | "secondary" | "ghost" | "danger";

export interface PluginSplit {
  main: number;
  side: number;
  sideFirst: boolean;
  sideWidth?: number;
  mainWidth?: number;
  narrow: "side-above" | "side-below" | "main-only" | "side-only";
}

export interface PluginScrollArea2 {
  maxHeight?: number;
  followEnd: boolean;
  child: number;
}

export interface PluginSection2 {
  title: string;
  icon?: PluginIcon;
  trailing: number[];
  children: number[];
}

export interface PluginCard {
  tone: PluginTone2;
  press?: PluginPress;
  /** A `menu` or a `popover`. */
  menu?: number;
  selected: boolean;
  tooltip?: string;
  children: number[];
}

export interface PluginText2 {
  text: string;
  style: "normal" | "muted" | "strong" | "small" | "heading" | "mono";
  tone: PluginTone2;
  maxLines?: number;
  selectable: boolean;
}

export interface PluginMarkdown {
  text: string;
  /** The URL of an image in the text, and what shows there (as PluginImage2 `src`). */
  images: [string, string][];
  /** The URL of a link in the text, and what a press does. */
  links: [string, PluginPress][];
  onTask?: string;
}

export interface PluginCodeBlock2 {
  text: string;
  language?: string;
  maxLines?: number;
  fromEnd: boolean;
  /** Lines, from 0, and their tones. */
  tones: [number, PluginTone2][];
}

export interface PluginImage2 {
  /** An https URL, a data: URL of PNG, JPEG, GIF or WebP, or `gasho-asset:<working server's id>/<SHA-256>` (plugin.asset.get). */
  src: string;
  alt: string;
  maxWidth?: number;
  round: boolean;
  press?: PluginPress;
}

export interface PluginBadge2 {
  label: string;
  tone: PluginTone2;
  icon?: string;
  image?: string;
  color?: string;
  tooltip?: string;
  press?: PluginPress;
  onRemove?: string;
}

export interface PluginTime2 {
  at: number;
  format: "relative" | "date" | "date-time" | "time-of-day" | "remaining" | "elapsed";
}

export interface PluginProgress2 {
  label?: string;
  /** From 0 to 1; a spinner when absent. */
  value?: number;
  tone: PluginTone2;
}

export interface PluginEmpty2 {
  title: string;
  body?: string;
  icon?: PluginIcon;
  actions: number[];
}

export interface PluginCallout2 {
  tone: PluginTone2;
  icon?: PluginIcon;
  title?: string;
  body?: string;
  children: number[];
  actions: number[];
}

export interface PluginShortcut {
  key: string;
  holdMs: number;
}

export interface PluginButton2 {
  label: string;
  press: PluginPress;
  style: PluginButtonStyle;
  icon?: string;
  tooltip?: string;
  badge?: string;
  pressed?: boolean;
  busy: boolean;
  disabled: boolean;
  confirm?: PluginConfirmation;
  shortcut?: PluginShortcut;
}

export interface PluginLink2 {
  label: string;
  icon?: string;
  press: PluginPress;
}

export interface PluginMenuItem2 {
  label: string;
  press: PluginPress;
  icon?: string;
  hint?: string;
  checked?: boolean;
  danger: boolean;
  disabled: boolean;
  confirm?: PluginConfirmation;
}

export interface PluginMenuText {
  text: string;
  tone: PluginTone2;
}

export type PluginMenuEntry =
  | { tag: "item"; val: PluginMenuItem2 }
  | { tag: "heading"; val: string }
  | { tag: "text"; val: PluginMenuText }
  | { tag: "divider" };

export interface PluginMenu2 {
  label: string;
  icon?: string;
  style: PluginButtonStyle;
  tooltip?: string;
  disabled: boolean;
  entries: PluginMenuEntry[];
}

export interface PluginPickerOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  icon?: string;
  image?: string;
  color?: string;
  checked: boolean;
  disabled: boolean;
}

export interface PluginPicker {
  label: string;
  icon?: string;
  style: PluginButtonStyle;
  tooltip?: string;
  disabled: boolean;
  placeholder?: string;
  options: PluginPickerOption[];
  multiple: boolean;
  onPick: string;
  onSearch?: string;
  onOpen?: string;
  onCreate?: string;
  busy: boolean;
  more: boolean;
  error?: string;
}

export interface PluginPopover {
  label: string;
  icon?: string;
  style: PluginButtonStyle;
  tooltip?: string;
  disabled: boolean;
  onOpen?: string;
  stayOpen: boolean;
  children: number[];
}

export interface PluginTab2 {
  id: string;
  label: string;
  icon?: PluginIcon;
  badge?: string;
  child?: number;
}

export interface PluginTabs2 {
  tabs: PluginTab2[];
  selected: string;
  onChange?: string;
}

export interface PluginDisclosure2 {
  summary: string;
  icon?: PluginIcon;
  image?: string;
  trailing: number[];
  open: boolean;
  onToggle?: string;
  children: number[];
}

export interface PluginDialog {
  title: string;
  wide: boolean;
  children: number[];
  actions: number[];
  onClose?: string;
}

export interface PluginSubmit {
  label: string;
  action: string;
  style: PluginButtonStyle;
  icon?: string;
  disabled: boolean;
  confirm?: PluginConfirmation;
}

export interface PluginForm2 {
  children: number[];
  submits: PluginSubmit[];
  trailing: number[];
  submitOn: "button" | "enter" | "mod-enter";
  disabled: boolean;
  busy: boolean;
  reset: boolean;
}

export interface PluginField2 {
  name: string;
  label: string;
  kind: "text" | "multiline" | "number" | "search" | "date";
  value: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  disabled: boolean;
  autofocus: boolean;
  keepDraft: boolean;
  onChange?: string;
  onEdit?: string;
}

export interface PluginSelectOption2 {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  disabled: boolean;
}

export interface PluginSelect2 {
  name: string;
  label: string;
  options: PluginSelectOption2[];
  value: string;
  hint?: string;
  error?: string;
  disabled: boolean;
  onChange?: string;
}

export interface PluginCheckbox2 {
  name: string;
  label: string;
  checked: boolean;
  switch: boolean;
  hint?: string;
  disabled: boolean;
  onChange?: string;
}

export interface PluginRow2 {
  icon?: PluginIcon;
  title: string;
  wrap: boolean;
  subtitle?: string;
  meta: number[];
  trailing: number[];
  children: number[];
  press?: PluginPress;
  /** A `menu` or a `popover`. */
  menu?: number;
  selected: boolean;
  tooltip?: string;
}

export interface PluginBoardColumn2 {
  id: string;
  title: string;
  icon?: PluginIcon;
  hint?: string;
  count?: number;
  width?: number;
  trailing: number[];
  cards: number[];
}

export interface PluginBoard2 {
  columns: PluginBoardColumn2[];
  onMove?: string;
}

export interface PluginTerminal {
  session: PluginSessionRef;
  onExit?: string;
}

export interface PluginMessageInput2 {
  session: PluginSessionRef;
  placeholder?: string;
  pickers: boolean;
  autofocus: boolean;
  onSent?: string;
}

export interface PluginGroup2 {
  id: string;
  title: string;
  /** Dimmer, after the title. */
  subtitle?: string;
  /** Shown when its heading is pointed at. */
  tooltip?: string;
  icon?: PluginIcon;
  collapsed: boolean;
  children: number[];
  /** In the sidebar's lists: the worktree the "＋" of the heading starts a session in. */
  launch?: PluginWorktreeRef;
  onDrop?: string;
}

export interface PluginWorktreeTab {
  view: string;
  params: [string, string][];
  label: string;
  icon?: PluginIcon;
  badge?: string;
  tooltip?: string;
}

/** A part of revision 2 (WIT parts-2.part). */
export type PluginPart2 =
  | { tag: "stack"; val: PluginStack }
  | { tag: "split"; val: PluginSplit }
  | { tag: "scroll"; val: PluginScrollArea2 }
  | { tag: "section"; val: PluginSection2 }
  | { tag: "card"; val: PluginCard }
  | { tag: "divider" }
  | { tag: "text"; val: PluginText2 }
  | { tag: "markdown"; val: PluginMarkdown }
  | { tag: "code"; val: PluginCodeBlock2 }
  /** A unified diff. */
  | { tag: "diff"; val: string }
  | { tag: "image"; val: PluginImage2 }
  | { tag: "badge"; val: PluginBadge2 }
  | { tag: "icon"; val: PluginIcon }
  | { tag: "time"; val: PluginTime2 }
  | { tag: "progress"; val: PluginProgress2 }
  | { tag: "empty"; val: PluginEmpty2 }
  | { tag: "callout"; val: PluginCallout2 }
  | { tag: "button"; val: PluginButton2 }
  | { tag: "link"; val: PluginLink2 }
  | { tag: "menu"; val: PluginMenu2 }
  | { tag: "picker"; val: PluginPicker }
  | { tag: "popover"; val: PluginPopover }
  | { tag: "tabs"; val: PluginTabs2 }
  | { tag: "disclosure"; val: PluginDisclosure2 }
  | { tag: "dialog"; val: PluginDialog }
  | { tag: "form"; val: PluginForm2 }
  | { tag: "field"; val: PluginField2 }
  | { tag: "select"; val: PluginSelect2 }
  | { tag: "checkbox"; val: PluginCheckbox2 }
  | { tag: "rows"; val: number[] }
  | { tag: "row"; val: PluginRow2 }
  | { tag: "table"; val: PluginTable }
  | { tag: "board"; val: PluginBoard2 }
  | { tag: "terminal"; val: PluginTerminal }
  | { tag: "transcript"; val: PluginSessionRef }
  | { tag: "message-input"; val: PluginMessageInput2 }
  | { tag: "group"; val: PluginGroup2 }
  | { tag: "session-item"; val: PluginSessionRef }
  | { tag: "worktree-item"; val: PluginWorktreeRef }
  | { tag: "worktree-tab"; val: PluginWorktreeTab };

/** The tree of plugin.view.tree: its `revision` tells which (1, also when absent: PluginTree; 2: PluginTree2). */
export type PluginAnyTree = PluginTree | PluginTree2;

/** The value of a field of a form (WIT parts.field-value, parts-2.field-value). */
export type PluginFieldValue = { tag: "text"; val: string } | { tag: "flag"; val: boolean };

export interface PluginCardMove {
  card: string;
  fromColumn: string;
  toColumn: string;
  index: number;
}

/** An item of a task list that the person checked or unchecked (WIT parts-2.task-change). */
export interface PluginTaskChange {
  /** Which item of the text's task lists, from 0. */
  index: number;
  checked: boolean;
}

/** What the event carries (WIT parts.event-value; `texts` and `task`: parts-2.event-value only). */
export type PluginEventValue =
  | { tag: "none" }
  | { tag: "text"; val: string }
  | { tag: "flag"; val: boolean }
  | { tag: "texts"; val: string[] }
  | { tag: "task"; val: PluginTaskChange }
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

/**
 * What a handler asked of the screen the event came from (WIT ui-types.screen), for the screen to do, in order; also when
 * the view is gone by then, but one that goes elsewhere (open-*, replace-*, close-panel) only while the person did not.
 */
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
  | { type: "copy-text"; text: string }
  // Plugin API 2.2.
  | { type: "open-session-panel"; machine: string; sessionId: string; panel: string; params: Record<string, string> }
  /** In place of the open page, or worktree view, with no new history entry. */
  | { type: "replace-page"; page: string; params: Record<string, string> }
  | { type: "replace-worktree-view"; machine: string; path: string; view: string; params: Record<string, string> }
  /** "home", "settings" (the plugin's), "plugins". One the screen does not know opens "settings". */
  | { type: "open-gasho"; name: string }
  /**
   * Keeps a text on this device for the plugin (PluginAppInfo `kept`), 16 KiB for all of a plugin's; without `value`,
   * forgets it. The screen then has the plugin's open views drawn again.
   */
  | { type: "keep"; name: string; value?: string }
  /** `action`: a button, which sends its action to the view the notice came from. */
  | { type: "notify"; message: string; tone: "info" | "success" | "warning" | "error"; detail?: string; action?: { label: string; action: string } }
  /** Ends the shell of the session's terminal (asked only by a plugin with the permission "terminal"). */
  | { type: "end-terminal"; machine: string; sessionId: string }
  /** Sends a message to the session as the person's own (asked only by a plugin with the permission "session.input"). */
  | { type: "send-input"; machine: string; sessionId: string; text: string };

/** The parts of revision 1 and of revision 2, by their tags. */
export type PluginPartTag = PluginPart["tag"];
export type PluginPartTag2 = PluginPart2["tag"];
