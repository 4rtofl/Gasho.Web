// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { offsetBelow, RepoFilter } from "@/components/repo-filter";
import type { RepoChoice } from "@/lib/sessions";

// An iPhone 15's window (659 high), the button of the menu 24 high.
const H = 659;
const at = (top: number) => ({ bottom: top + 24 });

test("メニューがボタンの下に収まるときは、ボタンの 4px 下に開く", () => {
  expect(offsetBelow(at(100), 407, H)).toBe(4);
  // Just room: 659 - 8 - 240 = 411 = 407 + 4. 1px lower, the gap narrows first, then the menu moves up.
  expect(offsetBelow(at(216), 407, H)).toBe(4);
  expect(offsetBelow(at(217), 407, H)).toBe(3);
  expect(offsetBelow(at(222), 407, H)).toBe(-2);
});

test("収まらないときは、下端が画面の端から 8px になるまで、ボタンに重ねて上へずらす（4rtofl/Gasho.Web#135）", () => {
  // Below the button at 298 (bottom 322): 659 - 8 - 322 = 329 of room, 78 short.
  const offset = offsetBelow(at(298), 407, H);
  expect(offset).toBe(-78);
  expect(322 + offset + 407).toBe(H - 8);
});

test("それでも収まらないときは、上端を画面の端から 8px に留める（そこからはリポジトリの枠が縮む）", () => {
  const offset = offsetBelow(at(298), 700, H);
  expect(322 + offset).toBe(8);
});

const choices = ["gasho", "notes"].map((name) => ({ key: `m/${name}`, name, machine: { name: "m" } }) as unknown as RepoChoice);

function renderFilter(onPick = vi.fn()) {
  render(<RepoFilter choices={choices} picked={[]} onPick={onPick} onRegister={() => {}} machineNames={false} nested onNest={() => {}} />);
  return onPick;
}

test("ボタンを押して開いたメニューがボタンに重なっても、その指をボタンの上で離したときは、下の行を選ばない", async () => {
  const onPick = renderFilter();
  const user = userEvent.setup();
  // jsdom lays nothing out: the button and every row are at (0, 0), where the pointer is pressed and released.
  await user.pointer({ keys: "[MouseLeft>]", target: screen.getByRole("button", { name: "リポジトリで絞り込む" }) });
  const row = await screen.findByRole("menuitemcheckbox", { name: "gasho" });
  await user.pointer({ keys: "[/MouseLeft]", target: row });
  expect(onPick).not.toHaveBeenCalled();
  expect(screen.getByRole("menu")).toBeTruthy();
  // A press of its own on the row checks it.
  await user.click(row);
  expect(onPick).toHaveBeenCalledWith(["m/gasho"]);
});

test("ボタンを押したまま行まで滑らせて離すと、その行を選ぶ", async () => {
  const onPick = renderFilter();
  const user = userEvent.setup();
  await user.pointer({ keys: "[MouseLeft>]", target: screen.getByRole("button", { name: "リポジトリで絞り込む" }) });
  const row = await screen.findByRole("menuitemcheckbox", { name: "notes" });
  await user.pointer({ keys: "[/MouseLeft]", target: row, coords: { clientX: 100, clientY: 200 } });
  expect(onPick).toHaveBeenCalledWith(["m/notes"]);
});
