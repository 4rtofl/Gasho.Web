// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The shapes of WIT gasho:plugin's interfaces `parts` (revision 1) and `parts-2` (revision 2) that the screen draws, as
// values: what tells a part of these revisions from one of a newer revision (PART_TAGS, PART_TAGS_2), and what
// test/plugin-tree-wit.test.ts holds to the WIT (WIT_SHAPES, WIT_SHAPES_2). Each record's fields are checked against the protocol's types (packages/protocol/src/parts.ts) here, so
// that the types, these shapes and the WIT agree.
import type {
  PluginBadge,
  PluginBadge2,
  PluginBoard,
  PluginBoard2,
  PluginBoardColumn,
  PluginBoardColumn2,
  PluginButton,
  PluginButton2,
  PluginButtonStyle,
  PluginCallout,
  PluginCallout2,
  PluginCard,
  PluginCardMove,
  PluginCheckbox,
  PluginCheckbox2,
  PluginCodeBlock,
  PluginCodeBlock2,
  PluginColumn,
  PluginConfirmation,
  PluginDialog,
  PluginDisclosure,
  PluginDisclosure2,
  PluginDropped,
  PluginEmpty,
  PluginEmpty2,
  PluginEventValue,
  PluginField,
  PluginField2,
  PluginFieldValue,
  PluginForm,
  PluginForm2,
  PluginGroup,
  PluginGroup2,
  PluginIcon,
  PluginImage,
  PluginImage2,
  PluginLink,
  PluginLink2,
  PluginMarkdown,
  PluginMenu,
  PluginMenu2,
  PluginMenuEntry,
  PluginMenuItem,
  PluginMenuItem2,
  PluginMenuText,
  PluginMessageInput,
  PluginMessageInput2,
  PluginNode,
  PluginNode2,
  PluginPart,
  PluginPart2,
  PluginPartTag,
  PluginPartTag2,
  PluginPicker,
  PluginPickerOption,
  PluginPlace,
  PluginPopover,
  PluginPress,
  PluginProgress,
  PluginProgress2,
  PluginRow,
  PluginRow2,
  PluginScrollArea,
  PluginScrollArea2,
  PluginSection,
  PluginSection2,
  PluginSelect,
  PluginSelect2,
  PluginSelectOption,
  PluginSelectOption2,
  PluginSessionPlace,
  PluginSessionRef,
  PluginShortcut,
  PluginSplit,
  PluginStack,
  PluginSubmit,
  PluginTab,
  PluginTab2,
  PluginTable,
  PluginTabs,
  PluginTabs2,
  PluginTarget,
  PluginTaskChange,
  PluginTerminal,
  PluginText,
  PluginText2,
  PluginTime,
  PluginTime2,
  PluginTone2,
  PluginTree,
  PluginTree2,
  PluginUiEvent,
  PluginViewHeader,
  PluginWorktreePlace,
  PluginWorktreeRef,
  PluginWorktreeTab,
} from "@gasho/protocol";

/** The newest revision of the parts this screen draws (WIT app-info.revision). */
export const REVISION = 2;

/**
 * The revision the screen tells the plugins it draws (PluginAppInfo `revision`). Behind REVISION until the places of
 * API 2.2 are there too (4rtofl/Gasho.Web#443): a plugin that hears 2 counts on both.
 */
export const TOLD_REVISION: number = 1;

/** Every key of T, each once, in any order: what a record's fields are written as here. */
const fieldsOf =
  <T>() =>
  <const K extends readonly (keyof T & string)[]>(...keys: K & (Exclude<keyof T, K[number]> extends never ? unknown : never)): K =>
    keys;

/** The parts of revision 1, in the order of WIT's variant `part`. */
export const PART_TAGS = [
  "stack",
  "scroll",
  "section",
  "divider",
  "text",
  "markdown",
  "code",
  "diff",
  "image",
  "badge",
  "icon",
  "time",
  "progress",
  "empty",
  "callout",
  "button",
  "link",
  "menu",
  "tabs",
  "disclosure",
  "form",
  "field",
  "select",
  "checkbox",
  "rows",
  "row",
  "table",
  "board",
  "terminal",
  "transcript",
  "message-input",
  "group",
  "session-item",
  "worktree-item",
] as const satisfies readonly PluginPartTag[];

// Every part of the protocol's type is one of PART_TAGS.
type Missing = Exclude<PluginPartTag, (typeof PART_TAGS)[number]>;
const allTags: Missing extends never ? true : Missing = true;
void allTags;

const KNOWN: ReadonlySet<string> = new Set(PART_TAGS);

/** Whether this screen draws the part: one of a newer revision is not. */
export const knownPart = (part: { tag: string }): part is PluginPart => KNOWN.has(part.tag);

/** The variants, records and enums of interface `parts`, by their names in the WIT, the records' fields in camelCase. */
export const WIT_SHAPES = {
  variants: {
    part: [...PART_TAGS],
    "field-value": ["text", "flag"],
    dropped: ["session", "worktree"],
    "event-value": ["none", "text", "flag", "form", "move", "drop"],
  },
  records: {
    tree: fieldsOf<PluginTree>()("nodes"),
    node: fieldsOf<PluginNode>()("part", "key"),
    stack: fieldsOf<PluginStack>()("direction", "gap", "align", "spread", "children"),
    "scroll-area": fieldsOf<PluginScrollArea>()("maxHeight", "child"),
    section: fieldsOf<PluginSection>()("title", "trailing", "children"),
    text: fieldsOf<PluginText>()("text", "style", "tone", "maxLines", "selectable"),
    "code-block": fieldsOf<PluginCodeBlock>()("text", "language", "maxLines"),
    image: fieldsOf<PluginImage>()("src", "alt", "maxWidth"),
    badge: fieldsOf<PluginBadge>()("label", "tone", "icon"),
    time: fieldsOf<PluginTime>()("at", "format"),
    progress: fieldsOf<PluginProgress>()("label", "value"),
    empty: fieldsOf<PluginEmpty>()("title", "body", "action"),
    callout: fieldsOf<PluginCallout>()("tone", "title", "body", "actions"),
    button: fieldsOf<PluginButton>()("label", "action", "style", "icon", "disabled", "confirm"),
    link: fieldsOf<PluginLink>()("label", "url"),
    "menu-item": fieldsOf<PluginMenuItem>()("label", "action", "icon", "danger", "disabled"),
    menu: fieldsOf<PluginMenu>()("label", "icon", "items"),
    tab: fieldsOf<PluginTab>()("id", "label", "badge", "child"),
    tabs: fieldsOf<PluginTabs>()("tabs", "selected", "onChange"),
    disclosure: fieldsOf<PluginDisclosure>()("summary", "open", "children"),
    form: fieldsOf<PluginForm>()("action", "submitLabel", "children"),
    field: fieldsOf<PluginField>()("name", "label", "kind", "value", "placeholder", "onChange"),
    "select-option": fieldsOf<PluginSelectOption>()("value", "label"),
    select: fieldsOf<PluginSelect>()("name", "label", "options", "value", "onChange"),
    checkbox: fieldsOf<PluginCheckbox>()("name", "label", "checked", "switch", "onChange"),
    row: fieldsOf<PluginRow>()("title", "subtitle", "icon", "trailing", "action", "selected"),
    column: fieldsOf<PluginColumn>()("label", "numeric"),
    table: fieldsOf<PluginTable>()("columns", "rows"),
    "board-column": fieldsOf<PluginBoardColumn>()("id", "title", "cards"),
    board: fieldsOf<PluginBoard>()("columns", "onMove"),
    "session-ref": fieldsOf<PluginSessionRef>()("machine", "sessionId"),
    "worktree-ref": fieldsOf<PluginWorktreeRef>()("machine", "path"),
    "message-input": fieldsOf<PluginMessageInput>()("session", "placeholder"),
    group: fieldsOf<PluginGroup>()("id", "title", "icon", "collapsed", "children", "onDrop"),
    "card-move": fieldsOf<PluginCardMove>()("card", "fromColumn", "toColumn", "index"),
    "ui-event": fieldsOf<PluginUiEvent>()("action", "key", "value"),
  },
  enums: {
    direction: ["column", "row"] satisfies PluginStack["direction"][],
    gap: ["none", "small", "medium", "large"] satisfies PluginStack["gap"][],
    align: ["start", "center", "end", "stretch"] satisfies PluginStack["align"][],
    tone: ["neutral", "accent", "success", "warning", "danger"] satisfies PluginText["tone"][],
    "text-style": ["normal", "muted", "strong", "small", "heading"] satisfies PluginText["style"][],
    "time-format": ["relative", "date", "date-time", "time-of-day"] satisfies PluginTime["format"][],
    "button-style": ["primary", "secondary", "ghost", "danger"] satisfies PluginButton["style"][],
    "field-kind": ["text", "multiline", "number", "search"] satisfies PluginField["kind"][],
  },
};

/** The parts of revision 2, in the order of WIT's variant `part` (interface `parts-2`). */
export const PART_TAGS_2 = [
  "stack",
  "split",
  "scroll",
  "section",
  "card",
  "divider",
  "text",
  "markdown",
  "code",
  "diff",
  "image",
  "badge",
  "icon",
  "time",
  "progress",
  "empty",
  "callout",
  "button",
  "link",
  "menu",
  "picker",
  "popover",
  "tabs",
  "disclosure",
  "dialog",
  "form",
  "field",
  "select",
  "checkbox",
  "rows",
  "row",
  "table",
  "board",
  "terminal",
  "transcript",
  "message-input",
  "group",
  "session-item",
  "worktree-item",
  "worktree-tab",
] as const satisfies readonly PluginPartTag2[];

type Missing2 = Exclude<PluginPartTag2, (typeof PART_TAGS_2)[number]>;
const allTags2: Missing2 extends never ? true : Missing2 = true;
void allTags2;

const KNOWN_2: ReadonlySet<string> = new Set(PART_TAGS_2);

/** Whether this screen draws the part of revision 2: one of a newer revision is not. */
export const knownPart2 = (part: { tag: string }): part is PluginPart2 => KNOWN_2.has(part.tag);

/** The variants, records and enums of interface `parts-2`, as WIT_SHAPES. */
export const WIT_SHAPES_2 = {
  variants: {
    part: [...PART_TAGS_2],
    target: ["page", "panel", "session-panel", "worktree-view", "session", "url", "gasho"] satisfies PluginTarget["tag"][],
    press: ["action", "open", "copy"] satisfies PluginPress["tag"][],
    "menu-entry": ["item", "heading", "text", "divider"] satisfies PluginMenuEntry["tag"][],
    "field-value": ["text", "flag"] satisfies PluginFieldValue["tag"][],
    dropped: ["session", "worktree"] satisfies PluginDropped["tag"][],
    "event-value": ["none", "text", "flag", "texts", "task", "form", "move", "drop"] satisfies PluginEventValue["tag"][],
  },
  records: {
    tree: fieldsOf<PluginTree2>()("nodes", "header", "fill"),
    "view-header": fieldsOf<PluginViewHeader>()("title", "subtitle", "icon", "back", "actions"),
    node: fieldsOf<PluginNode2>()("part", "key", "hints"),
    icon: fieldsOf<PluginIcon>()("name", "tone", "label"),
    "session-ref": fieldsOf<PluginSessionRef>()("machine", "sessionId"),
    "worktree-ref": fieldsOf<PluginWorktreeRef>()("machine", "path"),
    place: fieldsOf<PluginPlace>()("id", "params"),
    "session-place": fieldsOf<PluginSessionPlace>()("session", "panel", "params"),
    "worktree-place": fieldsOf<PluginWorktreePlace>()("worktree", "view", "params"),
    confirmation: fieldsOf<PluginConfirmation>()("text", "detail", "button"),
    stack: fieldsOf<PluginStack>()("direction", "gap", "align", "spread", "children"),
    split: fieldsOf<PluginSplit>()("main", "side", "sideFirst", "sideWidth", "mainWidth", "narrow"),
    "scroll-area": fieldsOf<PluginScrollArea2>()("maxHeight", "followEnd", "child"),
    section: fieldsOf<PluginSection2>()("title", "icon", "trailing", "children"),
    card: fieldsOf<PluginCard>()("tone", "press", "menu", "selected", "tooltip", "children"),
    text: fieldsOf<PluginText2>()("text", "style", "tone", "maxLines", "selectable"),
    markdown: fieldsOf<PluginMarkdown>()("text", "images", "links", "onTask"),
    "code-block": fieldsOf<PluginCodeBlock2>()("text", "language", "maxLines", "fromEnd", "tones"),
    image: fieldsOf<PluginImage2>()("src", "alt", "maxWidth", "round", "press"),
    badge: fieldsOf<PluginBadge2>()("label", "tone", "icon", "image", "color", "tooltip", "press", "onRemove"),
    time: fieldsOf<PluginTime2>()("at", "format"),
    progress: fieldsOf<PluginProgress2>()("label", "value", "tone"),
    empty: fieldsOf<PluginEmpty2>()("title", "body", "icon", "actions"),
    callout: fieldsOf<PluginCallout2>()("tone", "icon", "title", "body", "children", "actions"),
    shortcut: fieldsOf<PluginShortcut>()("key", "holdMs"),
    button: fieldsOf<PluginButton2>()("label", "press", "style", "icon", "tooltip", "badge", "pressed", "busy", "disabled", "confirm", "shortcut"),
    link: fieldsOf<PluginLink2>()("label", "icon", "press"),
    "menu-item": fieldsOf<PluginMenuItem2>()("label", "press", "icon", "hint", "checked", "danger", "disabled", "confirm"),
    "menu-text": fieldsOf<PluginMenuText>()("text", "tone"),
    menu: fieldsOf<PluginMenu2>()("label", "icon", "style", "tooltip", "disabled", "entries"),
    "picker-option": fieldsOf<PluginPickerOption>()("value", "label", "hint", "group", "icon", "image", "color", "checked", "disabled"),
    picker: fieldsOf<PluginPicker>()("label", "icon", "style", "tooltip", "disabled", "placeholder", "options", "multiple", "onPick", "onSearch", "onOpen", "onCreate", "busy", "more", "error"),
    popover: fieldsOf<PluginPopover>()("label", "icon", "style", "tooltip", "disabled", "onOpen", "stayOpen", "children"),
    tab: fieldsOf<PluginTab2>()("id", "label", "icon", "badge", "child"),
    tabs: fieldsOf<PluginTabs2>()("tabs", "selected", "onChange"),
    disclosure: fieldsOf<PluginDisclosure2>()("summary", "icon", "image", "trailing", "open", "onToggle", "children"),
    dialog: fieldsOf<PluginDialog>()("title", "wide", "children", "actions", "onClose"),
    submit: fieldsOf<PluginSubmit>()("label", "action", "style", "icon", "disabled", "confirm"),
    form: fieldsOf<PluginForm2>()("children", "submits", "trailing", "submitOn", "disabled", "busy", "reset"),
    field: fieldsOf<PluginField2>()("name", "label", "kind", "value", "placeholder", "hint", "error", "maxLength", "min", "max", "disabled", "autofocus", "keepDraft", "onChange", "onEdit"),
    "select-option": fieldsOf<PluginSelectOption2>()("value", "label", "hint", "group", "disabled"),
    select: fieldsOf<PluginSelect2>()("name", "label", "options", "value", "hint", "error", "disabled", "onChange"),
    checkbox: fieldsOf<PluginCheckbox2>()("name", "label", "checked", "switch", "hint", "disabled", "onChange"),
    row: fieldsOf<PluginRow2>()("icon", "title", "wrap", "subtitle", "meta", "trailing", "children", "press", "menu", "selected", "tooltip"),
    column: fieldsOf<PluginColumn>()("label", "numeric"),
    table: fieldsOf<PluginTable>()("columns", "rows"),
    "board-column": fieldsOf<PluginBoardColumn2>()("id", "title", "icon", "hint", "count", "width", "trailing", "cards"),
    board: fieldsOf<PluginBoard2>()("columns", "onMove"),
    terminal: fieldsOf<PluginTerminal>()("session", "onExit"),
    "message-input": fieldsOf<PluginMessageInput2>()("session", "placeholder", "pickers", "autofocus", "onSent"),
    group: fieldsOf<PluginGroup2>()("id", "title", "icon", "collapsed", "children", "onDrop"),
    "worktree-tab": fieldsOf<PluginWorktreeTab>()("view", "params", "label", "icon", "badge", "tooltip"),
    "task-change": fieldsOf<PluginTaskChange>()("index", "checked"),
    "card-move": fieldsOf<PluginCardMove>()("card", "fromColumn", "toColumn", "index"),
    "ui-event": fieldsOf<PluginUiEvent>()("action", "key", "value"),
  },
  enums: {
    tone: ["neutral", "accent", "success", "warning", "danger", "merged"] satisfies PluginTone2[],
    "button-style": ["primary", "secondary", "ghost", "danger"] satisfies PluginButtonStyle[],
    direction: ["column", "row"] satisfies PluginStack["direction"][],
    gap: ["none", "small", "medium", "large"] satisfies PluginStack["gap"][],
    align: ["start", "center", "end", "stretch"] satisfies PluginStack["align"][],
    "split-narrow": ["side-above", "side-below", "main-only", "side-only"] satisfies PluginSplit["narrow"][],
    "text-style": ["normal", "muted", "strong", "small", "heading", "mono"] satisfies PluginText2["style"][],
    "time-format": ["relative", "date", "date-time", "time-of-day", "remaining", "elapsed"] satisfies PluginTime2["format"][],
    "submit-on": ["button", "enter", "mod-enter"] satisfies PluginForm2["submitOn"][],
    "field-kind": ["text", "multiline", "number", "search", "date"] satisfies PluginField2["kind"][],
  },
};

/** What takes the place of a node a part holds (by its index). */
type Hold<T> = (id: number, place?: string) => T;

/**
 * The value of a part of revision 2 with `hold` of each node it holds in the node's place, in the order it shows them.
 * `place` tells apart what is not told by its order: the tab, or the column of a board, a node is in. What it gives is
 * NodeVals (nodes.ts) of the part's tag.
 */
export function withHeld<T>(part: PluginPart2, hold: Hold<T>): unknown {
  const all = (ids: number[], place?: string) => ids.map((id) => hold(id, place));
  switch (part.tag) {
    case "stack":
    case "popover":
    case "group":
      return { ...part.val, children: all(part.val.children) };
    case "split": {
      const [main, side] = [hold(part.val.main, "main"), hold(part.val.side, "side")];
      return { ...part.val, main, side };
    }
    case "scroll":
      return { ...part.val, child: hold(part.val.child) };
    case "section":
    case "disclosure":
      return { ...part.val, trailing: all(part.val.trailing, "end"), children: all(part.val.children) };
    case "card":
      return { ...part.val, ...(part.val.menu !== undefined ? { menu: hold(part.val.menu, "menu") } : {}), children: all(part.val.children) };
    case "empty":
      return { ...part.val, actions: all(part.val.actions) };
    case "callout":
    case "dialog":
      return { ...part.val, children: all(part.val.children), actions: all(part.val.actions, "end") };
    case "tabs":
      return { ...part.val, tabs: part.val.tabs.map((t) => (t.child !== undefined ? { ...t, child: hold(t.child, t.id) } : t)) };
    case "form":
      return { ...part.val, children: all(part.val.children), trailing: all(part.val.trailing, "end") };
    case "rows":
      return all(part.val);
    case "row":
      return {
        ...part.val,
        ...(part.val.menu !== undefined ? { menu: hold(part.val.menu, "menu") } : {}),
        meta: all(part.val.meta, "meta"),
        trailing: all(part.val.trailing, "end"),
        children: all(part.val.children),
      };
    case "table":
      return { ...part.val, rows: part.val.rows.map((r) => all(r)) };
    case "board":
      return { ...part.val, columns: part.val.columns.map((c) => ({ ...c, trailing: all(c.trailing, `${c.id} end`), cards: all(c.cards, c.id) })) };
    default:
      return (part as { val?: unknown }).val;
  }
}


/** The nodes a part of revision 2 holds, by their index, in the order it shows them. */
export const heldBy = (part: PluginPart2): number[] => {
  const ids: number[] = [];
  withHeld(part, (id) => ids.push(id));
  return ids;
};

/**
 * Why the tree (of revision 2, upgrade.ts) cannot be drawn: a part holds a node that is not before it, or one held
 * already. gasho-daemon sends none such; the screen checks again rather than draw a loop.
 */
export function treeProblem(tree: PluginTree2): string | undefined {
  if (!Array.isArray(tree.nodes)) return "no nodes";
  const held = new Set<number>();
  for (const [i, node] of tree.nodes.entries()) {
    if (!node || typeof node.part !== "object" || node.part === null || typeof node.part.tag !== "string") return `node ${i} has no part`;
    if (!knownPart2(node.part)) continue;
    let ids: number[];
    try {
      ids = heldBy(node.part);
    } catch {
      return `node ${i} (${(node.part as { tag: string }).tag}) lacks fields`;
    }
    for (const c of ids) {
      if (!Number.isInteger(c) || c < 0 || c >= i) return `node ${i} holds ${c}, which is not before it`;
      if (held.has(c)) return `node ${c} is held twice`;
      held.add(c);
    }
  }
  for (const c of tree.header?.actions ?? []) {
    if (!Number.isInteger(c) || c < 0 || c >= tree.nodes.length) return `the header holds ${c}, which is no node`;
    if (held.has(c)) return `node ${c} is held twice`;
    held.add(c);
  }
  return undefined;
}
