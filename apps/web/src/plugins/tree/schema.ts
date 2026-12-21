// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The shapes of WIT gasho:plugin@2.0.0's interface `parts` (revision 1) that the screen draws, as values: what tells a
// part of this revision from one of a newer revision (PART_TAGS), and what test/plugin-tree-wit.test.ts holds to the WIT
// (WIT_SHAPES). Each record's fields are checked against the protocol's types (packages/protocol/src/parts.ts) here, so
// that the types, these shapes and the WIT agree.
import type {
  PluginBadge,
  PluginBoard,
  PluginBoardColumn,
  PluginButton,
  PluginCallout,
  PluginCardMove,
  PluginCheckbox,
  PluginCodeBlock,
  PluginColumn,
  PluginDisclosure,
  PluginEmpty,
  PluginField,
  PluginForm,
  PluginGroup,
  PluginImage,
  PluginLink,
  PluginMenu,
  PluginMenuItem,
  PluginMessageInput,
  PluginNode,
  PluginPart,
  PluginPartTag,
  PluginProgress,
  PluginRow,
  PluginScrollArea,
  PluginSection,
  PluginSelect,
  PluginSelectOption,
  PluginSessionRef,
  PluginStack,
  PluginTab,
  PluginTable,
  PluginTabs,
  PluginText,
  PluginTime,
  PluginTree,
  PluginUiEvent,
  PluginWorktreeRef,
} from "@gasho/protocol";

/** The newest revision of the parts this screen draws (WIT app-info.revision). */
export const REVISION = 1;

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

/** The nodes a part holds (by their index), in the order it shows them. */
export function childrenOf(part: PluginPart): number[] {
  switch (part.tag) {
    case "stack":
    case "section":
    case "disclosure":
    case "form":
    case "group":
      return [...(part.tag === "section" ? part.val.trailing : []), ...part.val.children];
    case "scroll":
      return [part.val.child];
    case "empty":
      return part.val.action !== undefined ? [part.val.action] : [];
    case "callout":
      return part.val.actions;
    case "tabs":
      return part.val.tabs.map((t) => t.child);
    case "rows":
      return part.val;
    case "row":
      return part.val.trailing;
    case "table":
      return part.val.rows.flat();
    case "board":
      return part.val.columns.flatMap((c) => c.cards);
    default:
      return [];
  }
}

/**
 * Why the tree cannot be drawn: a part holds a node that is not before it, or one held already.
 * gasho-daemon sends none such; the screen checks again rather than draw a loop.
 */
export function treeProblem(tree: PluginTree): string | undefined {
  if (!Array.isArray(tree.nodes)) return "no nodes";
  const held = new Set<number>();
  for (const [i, node] of tree.nodes.entries()) {
    if (!node || typeof node.part !== "object" || node.part === null || typeof node.part.tag !== "string") return `node ${i} has no part`;
    if (!knownPart(node.part)) continue;
    for (const c of childrenOf(node.part)) {
      if (!Number.isInteger(c) || c < 0 || c >= i) return `node ${i} holds ${c}, which is not before it`;
      if (held.has(c)) return `node ${c} is held twice`;
      held.add(c);
    }
  }
  return undefined;
}
