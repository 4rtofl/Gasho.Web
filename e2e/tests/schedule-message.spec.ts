// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Messages sent at a time chosen from the chat box's ＋ (the Beta feature scheduled-messages, 4rtofl/Gasho.Epic#849).
// The gasho-hub the tests run may be older than the one that relays them (4rtofl/Gasho.Hub#298): the page's socket
// is wrapped, telling the page that the feature is enabled and that the working server keeps scheduled messages
// (canScheduleMessages, scheduledMessages), and answering the schedule.* commands as gasho-daemon would.
import type { BrowserContext, Page } from "@playwright/test";
import type { BetaFeature, MachineInfo, ScheduledMessage } from "@gasho/protocol";
import { chatBox, expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET } from "./screen.ts";
import { openSession, SESSION_ID } from "./session-helpers.ts";

// The screen picks and shows times in its own time zone; gasho-daemon is told the instant.
test.use({ timezoneId: "Asia/Tokyo" });

type Sent = { type: string; id?: string; sessionId?: string; text?: string; sendAt?: number };

/** What the page sees of the working server and what it sent: the scheduled messages can be changed and pushed. */
interface Scheduled {
  sent: Sent[];
  push: (messages: ScheduledMessage[]) => void;
}

async function scheduledMessages(context: BrowserContext, enabled: boolean, messages: ScheduledMessage[] = []): Promise<Scheduled> {
  const feature: BetaFeature = {
    id: "scheduled-messages",
    name: "メッセージの予約",
    description: "",
    epic: "4rtofl/Gasho.Epic#849",
    status: "trial",
    default: false,
    requires: {},
    on: enabled,
    chosen: true,
    enabled,
    missing: [],
  };
  const sent: Sent[] = [];
  let list = messages;
  let last: MachineInfo | undefined;
  let toPage: ((text: string) => void) | undefined;
  const told = (m: MachineInfo): MachineInfo => (enabled ? { ...m, canScheduleMessages: true, scheduledMessages: list } : m);
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    toPage = (text) => ws.send(text);
    ws.onMessage((text) => {
      if (typeof text === "string") {
        const m = JSON.parse(text) as Sent & { requestId?: string };
        if (m.type.startsWith("schedule.")) {
          sent.push(m);
          ws.send(JSON.stringify({ type: "command.result", requestId: m.requestId, result: { ok: true, ...(m.type === "schedule.create" ? { scheduledId: "sm-1" } : {}) } }));
          return;
        }
      }
      server.send(text);
    });
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; machines?: MachineInfo[]; machine?: MachineInfo };
      if (m.type === "snapshot") {
        last = m.machines?.[0] ?? last;
        return ws.send(JSON.stringify({ ...m, machines: m.machines?.map(told), beta: { channel: "beta", features: [feature], concluded: [] } }));
      }
      if (m.type === "beta") return ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
      if (m.type === "machine" && m.machine) {
        last = m.machine;
        return ws.send(JSON.stringify({ ...m, machine: told(m.machine) }));
      }
      ws.send(text);
    });
  });
  return {
    sent,
    push: (next) => {
      list = next;
      if (last) toPage?.(JSON.stringify({ type: "machine", machine: told(last) }));
    },
  };
}

const plus = (page: Page) => page.getByRole("button", { name: "メニュー" });
const picker = (page: Page) => page.getByRole("dialog", { name: /メッセージを予約|予約の日時を変更/ });

/** "12月18日 9時00分" of `at`, in Tokyo's time. */
function tokyoLabel(at: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.month}月${p.day}日 ${Number(p.hour)}時${p.minute}分`;
}

test("＋ に「メッセージを予約」が出て、選んだ日時に送る予約を gasho-daemon に送る。送信のボタンは「予約」になる", async ({ page, hub, context }) => {
  const scheduled = await scheduledMessages(context, true);
  const daemon = await openSession(page, hub);
  await expect(chatBox(page)).toBeVisible();

  await plus(page).click();
  const menu = page.getByRole("menu", { name: "メニュー" });
  await expect(menu.getByRole("menuitem")).toHaveText(["ファイルを添付", "メッセージを予約"]);
  await page.screenshot({ path: test.info().outputPath("schedule-plus-menu.png") });
  await menu.getByRole("menuitem", { name: "メッセージを予約" }).click();

  // The session tells no usage limits: the next 15-minute slot from now. A day before today cannot be picked.
  const dialog = picker(page);
  await expect(dialog).toBeVisible();
  const before = Date.now();
  await expect(dialog.getByRole("combobox", { name: "時刻" })).toBeVisible();
  const yesterday = new Date(before - 24 * 3600_000);
  if (yesterday.getMonth() === new Date(before).getMonth()) {
    await expect(dialog.getByRole("button", { name: `${yesterday.getMonth() + 1}月${yesterday.getDate()}日`, exact: true })).toBeDisabled();
  }
  await page.screenshot({ path: test.info().outputPath("schedule-picker.png") });
  await dialog.getByRole("button", { name: "確定" }).click();
  await expect(dialog).toBeHidden();

  const chosen = page.getByRole("status").filter({ hasText: "に送信" });
  await expect(chosen).toBeVisible();
  await chatBox(page).fill("続きをお願いします");
  const schedule = page.getByRole("button", { name: "予約", exact: true });
  await expect(schedule).toBeEnabled();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath("schedule-chosen.png") });
  await schedule.click();
  await expect.poll(() => scheduled.sent.length).toBe(1);
  const create = scheduled.sent[0]!;
  expect(create).toMatchObject({ type: "schedule.create", sessionId: SESSION_ID, text: "続きをお願いします" });
  // An instant: a 15-minute slot after the time the dialog opened, said in Tokyo's time.
  expect(create.sendAt! % (15 * 60_000)).toBe(0);
  expect(create.sendAt!).toBeGreaterThan(before - 60_000);
  expect(create.sendAt! - before).toBeLessThanOrEqual(16 * 60_000);
  await expect(chatBox(page)).toHaveEditorText("");
  await expect(chosen).toBeHidden();
  // Not sent at once: nothing typed into the session.
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(0);
  await expect(page.getByRole("button", { name: "送信", exact: true })).toBeVisible();

  // gasho-daemon tells it back: shown over the box with its time.
  scheduled.push([{ id: "sm-1", sessionId: SESSION_ID, text: "続きをお願いします", sendAt: create.sendAt!, createdAt: before, state: "waiting" }]);
  const rows = page.getByRole("list", { name: "予約したメッセージ" }).getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${tokyoLabel(create.sendAt!)}に送信`);
});

test("予約の日時を変更すると schedule.edit、取り消すと schedule.cancel を送る。失敗した予約は理由が出る", async ({ page, hub, context }) => {
  const sendAt = Date.now() + 3 * 3600_000 - ((Date.now() + 3 * 3600_000) % (15 * 60_000));
  const scheduled = await scheduledMessages(context, true, [
    { id: "w1", sessionId: SESSION_ID, text: "朝に読んで", sendAt, createdAt: 0, state: "waiting" },
    {
      id: "f1",
      sessionId: SESSION_ID,
      text: "止まっていた",
      sendAt: sendAt - 24 * 3600_000,
      createdAt: 0,
      state: "failed",
      error: "gasho-daemon が止まっていたあいだに送る時刻を過ぎたので、送りませんでした",
    },
    { id: "o1", sessionId: "another", text: "ほかのセッション", sendAt, createdAt: 0, state: "waiting" },
  ]);
  await openSession(page, hub);
  const rows = page.getByRole("list", { name: "予約したメッセージ" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`${tokyoLabel(sendAt)}に送信`);
  await expect(rows.nth(1)).toContainText("gasho-daemon が止まっていたあいだに送る時刻を過ぎたので、送りませんでした");
  await page.screenshot({ path: test.info().outputPath("schedule-list.png") });

  await rows.nth(0).getByRole("button", { name: "変更" }).click();
  const dialog = picker(page);
  await expect(dialog).toBeVisible();
  const time = dialog.getByRole("combobox", { name: "時刻" });
  const options = await time.locator("option:not([disabled])").evaluateAll((os) => os.map((o) => Number(o.getAttribute("value"))));
  const later = options.find((o) => o > sendAt) ?? options.at(-1)!;
  await time.selectOption(String(later));
  await dialog.getByRole("button", { name: "確定" }).click();
  await expect.poll(() => scheduled.sent.at(-1)).toEqual(expect.objectContaining({ type: "schedule.edit", id: "w1", sendAt: later }));

  await rows.nth(1).getByRole("button", { name: "消す" }).click();
  await expect.poll(() => scheduled.sent.at(-1)).toEqual(expect.objectContaining({ type: "schedule.cancel", id: "f1" }));
  await rows.nth(0).getByRole("button", { name: "取り消し" }).click();
  await expect.poll(() => scheduled.sent.at(-1)).toEqual(expect.objectContaining({ type: "schedule.cancel", id: "w1" }));

  scheduled.push([]);
  await expect(rows).toHaveCount(0);
});

test("Beta 機能 scheduled-messages が Off なら、＋ は出ず、今までどおりクリップのボタン", async ({ page, hub, context }) => {
  await scheduledMessages(context, false);
  await openSession(page, hub);
  await expect(chatBox(page)).toBeVisible();
  await expect(plus(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toBeVisible();
});
