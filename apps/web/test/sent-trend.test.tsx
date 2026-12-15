// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The instructions sent from Gasho, as the home screen counts them ("送った指示", sentTrend of views/home.tsx): from
// the times a Gasho server tells (sentAt) with the latest operations only, as from the operations of 48 hours an older
// one sends (4rtofl/Gasho.Epic#45).
import type { MachineHookEvent } from "@gasho/protocol";
import { expect, test } from "vitest";
import { getAppState, MAX_OPERATIONS } from "@/lib/store";
import { sentTrend } from "@/views/home";
import { connectHub } from "./hub";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 8, 3, 0, 0);
const op = (event: string, at: number): MachineHookEvent => ({ machine: "m", sessionId: "s", event, at });

// Of the last 48 hours: one of the 24 hours before, six of the last 24 hours, among other operations.
const inputs = [30, 23.5, 21, 15, 9, 1].map((h) => NOW - h * HOUR);
const operations = [
  ...inputs.map((at) => op("Gasho:session.input", at)),
  ...Array.from({ length: 30 }, (_, i) => op("Gasho:session.rename", NOW - 50 * 60_000 + i * 60_000)),
].sort((a, b) => a.at - b.at);
const latest = operations.slice(-20);

test("counted from the times the Gasho server tells, the steps and the 24 hours before are those counted among the operations of 48 hours", () => {
  expect(sentTrend(operations, undefined, NOW)).toMatchObject({ total: 5, trend: [1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1], previous: 1 });
  // As the screen's clock goes on, the steps move: they still agree.
  for (const now of [NOW, NOW + 90 * 60_000, NOW + 5 * HOUR, NOW + 25 * HOUR]) {
    expect(sentTrend(latest, inputs, now)).toEqual(sentTrend(operations, undefined, now));
  }
});

test("the 24 hours before are left out when the most kept are on hand and do not reach back 48 hours", () => {
  const many = Array.from({ length: MAX_OPERATIONS }, (_, i) => NOW - 10 * HOUR + i);
  expect(sentTrend(many.map((at) => op("Gasho:session.input", at)), undefined, NOW).previous).toBeUndefined();
  expect(sentTrend(latest, many, NOW).previous).toBeUndefined();
  expect(sentTrend(latest, many.slice(1), NOW).previous).toBe(0);
});

test("the page asks for the latest operations, keeps the times the Gasho server tells, and adds the instructions sent since", async () => {
  const hub = await connectHub({ operations: latest, sentAt: inputs });
  expect(hub.url).toBe("ws://gasho.test/ws/client?operations=latest");
  expect(getAppState().sent).toEqual(inputs);
  await hub.say({ type: "event", event: op("Gasho:session.input", NOW + 1) });
  await hub.say({ type: "event", event: op("Gasho:session.rename", NOW + 2) });
  expect(getAppState().sent).toEqual([...inputs, NOW + 1]);
  expect(getAppState().operations.slice(-2).map((e) => e.at)).toEqual([NOW + 1, NOW + 2]);
});

test("from an older Gasho server, which tells no times, the instructions are counted among the operations", async () => {
  const hub = await connectHub({ operations });
  expect(getAppState().sent).toBeUndefined();
  await hub.say({ type: "event", event: op("Gasho:session.input", NOW + 1) });
  expect(getAppState().sent).toBeUndefined();
  const { operations: kept, sent } = getAppState();
  expect(sentTrend(kept, sent, NOW + 2).total).toBe(6);
});
