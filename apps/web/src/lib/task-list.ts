// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The checkboxes of GitHub's task lists that a plugin's Markdown lets be pressed (GitHubMarkdown's onTaskToggle): which
// item each one is, and where its "[ ]" is in the text, so that a press changes those three characters and no others.
// Found on the elements left once GITHUB_HTML ran, by where their <li> starts in the text: an <li> or <input> written as
// HTML starts with "<" there, so it is never taken for an item.
import type { ExtraProps } from "react-markdown";

type Element = NonNullable<ExtraProps["node"]>;

/** How a task list item starts, at its bullet: "- [ ]", "* [x]", "1. [X]", "2) [ ]". */
const ITEM = /(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ xX]\]/y;

const isElement = (node: unknown): node is Element => (node as { type?: unknown } | null)?.type === "element";

function eachElement(children: readonly unknown[], each: (el: Element) => void): void {
  for (const child of children) {
    if (!isElement(child)) continue;
    each(child);
    eachElement(child.children, each);
  }
}

/** The checkbox remark-gfm puts first in a task list item's <li>, or first in the <p> first in it when the list is loose. */
function checkboxOf(li: Element): Element | undefined {
  const first = (el: Element) => el.children.find(isElement);
  const head = first(li);
  const box = head?.tagName === "p" ? first(head) : head;
  return box?.tagName === "input" && box.properties.type === "checkbox" ? box : undefined;
}

/**
 * A rehype plugin, after GITHUB_HTML: gives each checkbox of a task list its item's place among them, in the order the
 * items are written (dataTaskIndex; footnotes are drawn at the end but counted where they are written), and where the
 * item's "[" is in the text (dataTaskAt).
 */
export function rehypeTaskItems() {
  return (tree: { children: readonly unknown[] }, file: { value: unknown }) => {
    const text = String(file.value);
    const items: { box: Element; at: number }[] = [];
    eachElement(tree.children, (el) => {
      const start = el.tagName === "li" ? el.position?.start.offset : undefined;
      const box = start === undefined ? undefined : checkboxOf(el);
      if (start === undefined || !box) return;
      ITEM.lastIndex = start;
      const found = ITEM.exec(text);
      if (found) items.push({ box, at: start + found[0].length - 3 });
    });
    items.sort((a, b) => a.at - b.at);
    items.forEach(({ box, at }, index) => {
      box.properties.dataTaskIndex = index;
      box.properties.dataTaskAt = at;
    });
  };
}

/** `text` with the item whose "[" is at `at` checked ("[x]") or not ("[ ]"). */
export function withTask(text: string, at: number, checked: boolean): string {
  return `${text.slice(0, at + 1)}${checked ? "x" : " "}${text.slice(at + 2)}`;
}
