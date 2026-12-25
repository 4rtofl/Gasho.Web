// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The dialog that picks when a message is sent (4rtofl/Gasho.Epic#849): a day of the calendar and a 15-minute slot,
// none before now. There and in the lines over the chat box, the time is followed by how long until it, which goes on
// as time passes (4rtofl/Gasho.Epic#1783).
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ScheduledMessage } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChosenSendAt, ScheduledMessages, SchedulePicker } from "@/components/schedule-message";
import { machine, session } from "./hub";

const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).getTime();
const now = at(2026, 12, 17, 9, 7);

beforeEach(() => {
  vi.useFakeTimers({ now });
});
afterEach(() => {
  vi.useRealTimers();
});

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
  expect(screen.getByRole("dialog").textContent).toContain("12月17日 13時45分に送信（4時間38分後）");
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

test("the picker, the line over the box and the list say how long until the time, less as time passes; a failed one does not", () => {
  const sendAt = at(2026, 12, 17, 12, 15);
  const kept = (id: string, extra: Partial<ScheduledMessage> = {}): ScheduledMessage => ({ id, sessionId: "s1", text: id, sendAt, createdAt: 0, state: "waiting", ...extra });
  const s = session("s1");
  const m = machine("m", [s], { scheduledMessages: [kept("w1"), kept("f1", { state: "failed", sendAt: at(2026, 12, 17, 8, 0) })] });
  picker(sendAt);
  render(<ChosenSendAt at={sendAt} onChange={() => {}} onClear={() => {}} />);
  render(<ScheduledMessages machine={m} session={s} now={Date.now} onError={() => {}} />);
  // The dialog hides the rest of the page from the accessibility tree.
  const [waiting, failed] = screen.getAllByRole("listitem", { hidden: true });
  const chosen = screen.getByRole("status", { hidden: true });
  const says = (until: string) => {
    for (const where of [screen.getByRole("dialog"), chosen, waiting!]) expect(where.textContent).toContain(`12月17日 12時15分に送信（${until}）`);
    expect(failed!.textContent).toContain("12月17日 8時00分の予約は失敗しました");
    expect(failed!.textContent).not.toMatch(/後）|まもなく/);
  };
  says("3時間8分後");
  act(() => vi.advanceTimersByTime(60_000));
  says("3時間7分後");
  act(() => vi.advanceTimersByTime(3 * 3600_000 + 7 * 60_000));
  expect(chosen.textContent).toContain("12月17日 12時15分に送信（まもなく）");
});
