// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The chat box's "＋" menu (4rtofl/Gasho.Epic#849): without items given, the attach button stays as it was; with any,
// "＋" opens a menu of "ファイルを添付" and those items, in that order.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, expect, test, vi } from "vitest";
import { PromptInput, type PromptMenuItem } from "@/components/ui/prompt-input";

beforeAll(() => {
  // The test DOM sends selectionchange as the selection is set, within CodeMirror's update (a browser sends it later).
  document.addEventListener("selectionchange", (e) => e.stopImmediatePropagation(), true);
});

const menuButton = () => screen.queryByRole("button", { name: "メニュー" });
const menu = () => screen.queryByRole("menu", { name: "メニュー" });
const items = () => Array.from(menu()?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
/** The file picker of the box, which the attach button and the menu's "ファイルを添付" open. */
const filePicker = () => document.querySelector<HTMLInputElement>("input[type=file]")!;

function box(menuItems?: PromptMenuItem[], props: Partial<Parameters<typeof PromptInput>[0]> = {}) {
  return render(<PromptInput onSend={() => {}} menuItems={menuItems} {...props} />);
}

test("without items, the attach button is there as before, and no ＋", () => {
  box();
  expect((screen.getByRole("button", { name: "ファイルを添付" }) as HTMLButtonElement).disabled).toBe(false);
  expect(menuButton()).toBeNull();
});

test("with items, ＋ takes the attach button's place and opens ファイルを添付 first, then the items in order", async () => {
  box([
    { id: "a", label: "メッセージを予約", onSelect: () => {} },
    { id: "b", label: "アカウントを切り替え", onSelect: () => {} },
  ]);
  expect(screen.queryByRole("button", { name: "ファイルを添付" })).toBeNull();
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(items().map((i) => i.textContent)).toEqual(["ファイルを添付", "メッセージを予約", "アカウントを切り替え"]);
  expect(menuButton()?.getAttribute("aria-expanded")).toBe("true");
});

test("choosing an item runs it and closes the menu", async () => {
  const onSelect = vi.fn();
  box([{ id: "a", label: "メッセージを予約", onSelect }]);
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  fireEvent.click(screen.getByRole("menuitem", { name: "メッセージを予約" }));
  expect(onSelect).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(menu()).toBeNull());
});

test("ファイルを添付 in the menu opens the file picker", async () => {
  box([{ id: "a", label: "メッセージを予約", onSelect: () => {} }]);
  const click = vi.spyOn(filePicker(), "click").mockImplementation(() => {});
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  fireEvent.click(screen.getByRole("menuitem", { name: "ファイルを添付" }));
  expect(click).toHaveBeenCalledTimes(1);
});

test("an item that cannot be chosen says why, and choosing it does nothing", async () => {
  const onSelect = vi.fn();
  box([{ id: "a", label: "メッセージを予約", disabledReason: "この gasho-daemon は予約できません", onSelect }]);
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  const item = items()[1]!;
  expect(item?.getAttribute("aria-disabled")).toBe("true");
  expect(item?.textContent).toContain("この gasho-daemon は予約できません");
  fireEvent.click(item);
  expect(onSelect).not.toHaveBeenCalled();
  expect(menu()).not.toBeNull();
});

test("the keys move through the menu: ↓ and Enter choose the next item, Esc closes it", async () => {
  const onSelect = vi.fn();
  box([{ id: "a", label: "メッセージを予約", onSelect }]);
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  fireEvent.keyDown(menu()!, { key: "ArrowDown" });
  fireEvent.keyDown(menu()!, { key: "Enter" });
  expect(onSelect).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(menu()).toBeNull());

  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  fireEvent.keyDown(menu()!, { key: "Escape" });
  await waitFor(() => expect(menu()).toBeNull());
  expect(onSelect).toHaveBeenCalledTimes(1);
});

test("in shell mode, ファイルを添付 in the menu says why it cannot be chosen", async () => {
  box([{ id: "a", label: "メッセージを予約", onSelect: () => {} }], { shell: true, draft: shellDraft() });
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(items()[0]?.getAttribute("aria-disabled")).toBe("true");
  expect(items()[0]?.textContent).toContain("シェルのコマンドには添付できません");
});

test("a box without attachments shows only the items given", async () => {
  box([{ id: "a", label: "メッセージを予約", onSelect: () => {} }], { allowAttachments: false });
  fireEvent.click(menuButton()!);
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(items().map((i) => i.textContent)).toEqual(["メッセージを予約"]);
});

/** A box whose text is a shell command ("!"). */
function shellDraft() {
  const value = { text: "!ls", attachments: [], history: [] };
  return { get: () => value, set: () => {}, subscribe: () => () => {} };
}
