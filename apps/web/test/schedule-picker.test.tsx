// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The dialog that picks when a message is sent (4rtofl/Gasho.Epic#849): a day of the calendar and a 15-minute slot,
// none before now.
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { SchedulePicker } from "@/components/schedule-message";

const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).getTime();
const now = at(2026, 12, 17, 9, 7);

function picker(initial: number) {
  const onPick = vi.fn();
  render(<SchedulePicker initial={initial} now={now} onClose={() => {}} onPick={onPick} />);
  return onPick;
}

const time = () => screen.getByRole("combobox", { name: "時刻" }) as HTMLSelectElement;
const option = (label: string) => Array.from(time().options).find((o) => o.textContent === label)!;

test("it starts on the time given, and 確定 picks it", () => {
  const onPick = picker(at(2026, 12, 17, 13, 45));
  expect(Number(time().value)).toBe(at(2026, 12, 17, 13, 45));
  expect(screen.getByText("12月17日 13時45分に送信")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "確定" }));
  expect(onPick).toHaveBeenCalledWith(at(2026, 12, 17, 13, 45));
});

test("the slots of today before now and the days before today cannot be picked", () => {
  picker(at(2026, 12, 17, 9, 15));
  expect(option("9:00").disabled).toBe(true);
  expect(option("9:15").disabled).toBe(false);
  expect((screen.getByRole("button", { name: "12月16日" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "12月17日" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "前の月" }) as HTMLButtonElement).disabled).toBe(true);
});

test("another day keeps the hour and minute; on today, a time past is moved to the first slot after now", () => {
  const onPick = picker(at(2026, 12, 18, 8, 30));
  fireEvent.click(screen.getByRole("button", { name: "12月20日" }));
  expect(Number(time().value)).toBe(at(2026, 12, 20, 8, 30));
  fireEvent.click(screen.getByRole("button", { name: "12月17日" }));
  expect(Number(time().value)).toBe(at(2026, 12, 17, 9, 15));
  fireEvent.change(time(), { target: { value: String(at(2026, 12, 17, 22, 0)) } });
  fireEvent.click(screen.getByRole("button", { name: "確定" }));
  expect(onPick).toHaveBeenCalledWith(at(2026, 12, 17, 22, 0));
});
