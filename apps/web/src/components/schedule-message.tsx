// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Messages sent at a time chosen from the chat box's ＋ (4rtofl/Gasho.Epic#849):
// the dialog that picks the day and the 15-minute slot, the line over the box while a time is chosen for the message
// being written, and the session's messages gasho-daemon keeps (waiting, or failed with why), which can be moved to
// another time or taken back. gasho-daemon keeps and sends them; nothing here calls an AI.
import { useState } from "react";
import { Dialog } from "radix-ui";
import { CalendarClock, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { MachineInfo, ScheduledMessage, SessionInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { monthWeeks, nextSlot, onDay, sameDay, sendAtLabel, slotsOfDay, untilLabel } from "@/lib/schedule";
import { sendCommand } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** "9:00" of a slot, in this device's time zone. */
const slotLabel = (at: number) => {
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * "12月26日 2時45分に送信（3時間10分後）" (4rtofl/Gasho.Epic#1783). How long until then goes on as time passes, which a
 * screen reader is not to read out each time (the texts are in regions it reads out).
 */
function SendAt({ at }: { at: number }) {
  const now = useNow();
  return (
    <>
      {`${sendAtLabel(at)}に送信`}
      <span aria-live="off">{`（${untilLabel(at, now)}）`}</span>
    </>
  );
}

/**
 * The dialog that picks when to send: a calendar of days and the 15-minute slots of the day picked, starting on
 * `initial`. A day and a slot before `now` cannot be picked.
 */
export function SchedulePicker({
  initial,
  now,
  title = "メッセージを予約",
  onClose,
  onPick,
}: {
  initial: number;
  now: number;
  title?: string;
  onClose: () => void;
  onPick: (at: number) => void;
}) {
  const [at, setAt] = useState(initial);
  const [month, setMonth] = useState(initial);
  const earliest = nextSlot(now);
  const firstMonth = new Date(now);
  firstMonth.setDate(1);
  firstMonth.setHours(0, 0, 0, 0);
  const shownMonth = new Date(month);
  const canGoBack = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1).getTime() > firstMonth.getTime();
  const moveMonth = (by: number) => setMonth(new Date(shownMonth.getFullYear(), shownMonth.getMonth() + by, 1).getTime());
  // A day before today cannot be picked; on today, only the slots after now.
  const pickDay = (day: number) => {
    const moved = onDay(at, day);
    setAt(moved >= earliest ? moved : Math.max(earliest, slotsOfDay(day).find((s) => s >= earliest) ?? earliest));
  };
  const slots = slotsOfDay(at);
  const past = at < earliest;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content className={cn(DIALOG_PANEL, "w-[min(22rem,calc(100vw-2rem))] space-y-4")}>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <Dialog.Title className="text-base font-semibold tracking-tight">{title}</Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground">
                選んだ日時に、gasho-daemon がこのセッションへ送ります。画面を閉じていても送られます。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="閉じる">
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="前の月"
                disabled={!canGoBack}
                onClick={() => moveMonth(-1)}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-raised disabled:opacity-30"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="text-sm font-medium">{`${shownMonth.getFullYear()}年${shownMonth.getMonth() + 1}月`}</span>
              <button
                type="button"
                aria-label="次の月"
                onClick={() => moveMonth(1)}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-raised"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
            <table role="grid" aria-label="日付" className="w-full table-fixed text-center text-sm">
              <thead>
                <tr>
                  {WEEKDAYS.map((w) => (
                    <th key={w} className="pb-1 text-xs font-normal text-muted-foreground">
                      {w}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthWeeks(month).map((week, i) => (
                  <tr key={i}>
                    {week.map((day, j) => {
                      if (day === null) return <td key={j} />;
                      const before = day < startOfDay(now);
                      const on = sameDay(day, at);
                      const d = new Date(day);
                      return (
                        <td key={j} className="p-0.5">
                          <button
                            type="button"
                            disabled={before}
                            aria-pressed={on}
                            aria-label={`${d.getMonth() + 1}月${d.getDate()}日`}
                            onClick={() => pickDay(day)}
                            className={cn(
                              "h-8 w-full rounded-lg tabular-nums disabled:opacity-30",
                              on ? "bg-primary text-primary-foreground" : "hover:bg-surface-raised",
                            )}
                          >
                            {d.getDate()}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <span className="shrink-0 text-muted-foreground">時刻</span>
            <select
              aria-label="時刻"
              value={at}
              onChange={(e) => setAt(Number(e.target.value))}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 tabular-nums"
            >
              {slots.map((slot) => (
                <option key={slot} value={slot} disabled={slot < earliest}>
                  {slotLabel(slot)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm" aria-live="polite">
            {past ? "過ぎた日時は選べません。" : <SendAt at={at} />}
          </p>
          <div className="flex justify-end gap-2">
            <Dialog.Close asChild>
              <button type="button" className={BUTTON_SECONDARY}>
                やめる
              </button>
            </Dialog.Close>
            <button type="button" className={BUTTON_PRIMARY} disabled={past} onClick={() => onPick(at)}>
              確定
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The local midnight of the day of `at`. */
function startOfDay(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** The line over the box while the message being written is to be sent at `at`: change the time, or send it at once. */
export function ChosenSendAt({ at, onChange, onClear }: { at: number; onChange: () => void; onClear: () => void }) {
  return (
    <div role="status" className="mb-1.5 flex items-center gap-2 rounded-xl bg-sky-500/10 px-3 py-1.5 text-xs text-sky-700 dark:text-sky-300">
      <CalendarClock className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        <SendAt at={at} />
      </span>
      <button type="button" onClick={onChange} className="rounded-md px-1.5 py-0.5 hover:bg-sky-500/15">
        変更
      </button>
      <button type="button" aria-label="予約をやめる" onClick={onClear} className="rounded-md p-0.5 hover:bg-sky-500/15">
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * The session's messages gasho-daemon keeps, over its box: each waiting one with its time, each failed one with why;
 * 変更 picks another time (a failed one waits again), 取り消し takes it back.
 */
export function ScheduledMessages({
  machine,
  session,
  now,
  onError,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  now: () => number;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState<ScheduledMessage>();
  const [busy, setBusy] = useState<string>();
  const mine = (machine.scheduledMessages ?? []).filter((m) => m.sessionId === session.sessionId);
  if (mine.length === 0 && !editing) return null;
  const send = async (id: string, cmd: Parameters<typeof sendCommand>[1], failed: string) => {
    setBusy(id);
    const r = await sendCommand(machine.id, cmd);
    setBusy(undefined);
    if (!r.ok) onError(r.error ?? failed);
  };
  return (
    <>
      <ul aria-label="予約したメッセージ" className="mb-1.5 space-y-1">
        {mine.map((m) => (
          <li
            key={m.id}
            className={cn(
              "flex items-start gap-2 rounded-xl px-3 py-1.5 text-xs",
              m.state === "failed" ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : "bg-sky-500/10 text-sky-700 dark:text-sky-300",
            )}
          >
            <CalendarClock className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block">
                {m.state === "failed" ? `${sendAtLabel(m.sendAt)}の予約は失敗しました` : <SendAt at={m.sendAt} />}
              </span>
              {m.state === "failed" && m.error && <span className="block">{m.error}</span>}
              <span className="block truncate text-muted-foreground">{m.text}</span>
            </span>
            <button
              type="button"
              disabled={busy === m.id}
              onClick={() => setEditing(m)}
              className="shrink-0 rounded-md px-1.5 py-0.5 hover:bg-white/10 disabled:opacity-40"
            >
              変更
            </button>
            <button
              type="button"
              disabled={busy === m.id}
              onClick={() => void send(m.id, { type: "schedule.cancel", id: m.id }, "取り消せませんでした。")}
              className="shrink-0 rounded-md px-1.5 py-0.5 hover:bg-white/10 disabled:opacity-40"
            >
              {m.state === "failed" ? "消す" : "取り消し"}
            </button>
          </li>
        ))}
      </ul>
      {editing && (
        <SchedulePicker
          title="予約の日時を変更"
          initial={editing.sendAt > now() ? editing.sendAt : nextSlot(now())}
          now={now()}
          onClose={() => setEditing(undefined)}
          onPick={(at) => {
            const id = editing.id;
            setEditing(undefined);
            void send(id, { type: "schedule.edit", id, sendAt: at }, "日時を変えられませんでした。");
          }}
        />
      )}
    </>
  );
}
