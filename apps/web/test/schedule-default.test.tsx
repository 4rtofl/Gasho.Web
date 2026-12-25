// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The time that ＋'s 「メッセージを予約」 starts on, in the session's screen (4rtofl/Gasho.Epic#1783): from the usage
// limits its footer shows, which the Gasho server tells by account, also where the session itself tells none.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AgentAccount, AntigravityUsage, MachineInfo, PlanLimits, PlanUsage } from "@gasho/protocol";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

const at = (d: number, h: number, mi: number) => new Date(2026, 11, d, h, mi).getTime();
const now = at(17, 9, 7);

beforeAll(() => {
  // The test DOM sends selectionchange as the selection is set, within CodeMirror's update (a browser sends it later).
  document.addEventListener("selectionchange", (e) => e.stopImmediatePropagation(), true);
});
beforeEach(() => {
  location.hash = "";
  vi.useFakeTimers({ now, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const home: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const work: AgentAccount = { id: "a1", status: "available", email: "work@example.com", default: false };
const reads: Partial<MachineInfo> = { canScheduleMessages: true, canReadUsage: true, canReadAccountUsage: true, canReadAntigravityUsage: true };

/** The time picked first once 「メッセージを予約」 is chosen in the session `id`. */
async function startsOn(id: string): Promise<number> {
  render(<SessionView machine="m" sessionId={id} onSessionAction={() => {}} onAskTrust={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "メッセージを予約" }));
  const time = await screen.findByRole<HTMLSelectElement>("combobox", { name: "時刻" });
  const picked = Number(time.value);
  cleanup();
  return picked;
}

test("in a session of Antigravity, the slot after the reset of its model's group, which its account's usage tells", async () => {
  const antigravity: AntigravityUsage = {
    at: now,
    groups: [
      { name: "Claude and GPT models", models: ["Claude Opus 5.5"], fiveHour: { percent: 100, resetsAt: at(17, 13, 50) }, weekly: { percent: 100, resetsAt: at(20, 0, 0) } },
      { name: "Gemini Models", models: ["Gemini 4 Neon"], fiveHour: { percent: 12, resetsAt: at(17, 11, 20) }, weekly: { percent: 40, resetsAt: at(19, 4, 0) } },
    ],
  };
  const m = machine("m", [session("g", { agent: "antigravity", model: "gemini-4-neon" }), session("c", { agent: "antigravity", model: "claude-opus-5-5" })], {
    ...reads,
    agents: {
      antigravity: {
        status: "available",
        canLaunch: true,
        models: [
          { id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: [] },
          { id: "claude-opus-5-5", name: "Claude Opus 5.5", efforts: [] },
        ],
      },
    },
    accounts: { antigravity: { accounts: [home] } },
  });
  const hub = await connectHub({ machines: [m] });
  // Not read yet: from now.
  expect(await startsOn("g")).toBe(at(17, 9, 15));
  await hub.say({ type: "machine.usage", machine: "m", agent: "antigravity", account: "home", usage: { antigravity } });
  expect(await startsOn("g")).toBe(at(17, 11, 30));
  expect(await startsOn("c")).toBe(at(20, 0, 15));
});

test("in a session of Claude Code that tells no usage, the slot after the reset its account's usage tells, not another account's", async () => {
  const limits = (h: number, mi: number): PlanLimits => ({ fiveHour: { percent: 30, resetsAt: at(17, h, mi) }, at: now - 60_000 });
  const m = machine(
    "m",
    [session("new"), session("told", { limits: limits(12, 40) }), session("work", { account: "a1" }), session("work-told", { account: "a1", limits: limits(10, 5) })],
    { ...reads, accounts: { claude: { accounts: [home, work] } } },
  );
  const hub = await connectHub({ machines: [m] });
  // By the status line of another session with the same account.
  expect(await startsOn("new")).toBe(at(17, 12, 45));
  expect(await startsOn("work")).toBe(at(17, 10, 15));
  // By get_usage, read with the account since.
  const usage: PlanUsage = { at: now, available: true, account: "a1", fiveHour: { percent: 100, resetsAt: at(17, 10, 5) }, sevenDay: { percent: 100, resetsAt: at(18, 6, 0) }, models: [] };
  await hub.say({ type: "machine.usage", machine: "m", agent: "claude", account: "a1", usage: { usage } });
  expect(await startsOn("work")).toBe(at(18, 6, 15));
  expect(await startsOn("new")).toBe(at(17, 12, 45));
});

test("with only another account's usage known, the first slot after now", async () => {
  const m = machine("m", [session("new"), session("work", { account: "a1", limits: { fiveHour: { percent: 30, resetsAt: at(17, 10, 5) }, at: now } })], {
    ...reads,
    accounts: { claude: { accounts: [home, work] } },
  });
  await connectHub({ machines: [m] });
  expect(await startsOn("new")).toBe(at(17, 9, 15));
});
