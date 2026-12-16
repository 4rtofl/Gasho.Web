// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The home takes from the state only what it shows (useAppSelector, 4rtofl/Gasho.Web#304): the messages about other
// things (the hooks' events other than Gasho's, the conversations of sessions) draw it not again, and those it shows
// (an instruction sent from Gasho, a working server's memory) change its tiles as before.
import { render, screen, within } from "@testing-library/react";
import { Profiler } from "react";
import type { MachineHookEvent, TranscriptEntry } from "@gasho/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { getAppState, transcriptKey } from "@/lib/store";
import { HomeView } from "@/views/home";
import { connectHub, machine, session } from "./hub";

const GB = 1024 ** 3;
const HOUR = 3_600_000;

afterEach(() => {
  location.hash = "";
});

const op = (event: string, at: number, sessionId = "s1", extra: Partial<MachineHookEvent> = {}): MachineHookEvent => ({
  machine: "m1",
  sessionId,
  event,
  at,
  ...extra,
});
const said = (uuid: string, text: string): TranscriptEntry => ({ uuid, role: "assistant", blocks: [{ type: "text", text }] });

const operationsTile = () => screen.getByRole("heading", { name: "最近の操作" }).closest("section")!;
const memoryTile = () => screen.getByRole("heading", { name: "メモリ" }).closest("section")!;
const sentCard = () => screen.getByRole("group", { name: /^送った指示：/ });
// The trend (the sparkline): its label and line change as the counts of the steps do.
const sentTrendShown = () => {
  const svg = sentCard().querySelector('svg[aria-label^="送った指示 の推移"]');
  return { label: svg?.getAttribute("aria-label"), line: svg?.querySelector("path")?.getAttribute("d") };
};

test("on the home, the hooks' events other than Gasho's and the conversations of sessions draw HomeView not again", async () => {
  const now = Date.now();
  const hub = await connectHub({
    machines: [machine("m1", [session("s1", { name: "作業" }), session("s2", { name: "ほかの作業" })], { name: "Ubuntu" })],
    memory: { m1: { used: 8 * GB, total: 16 * GB } },
    operations: [op("Gasho:session.input", now - 5 * HOUR, "s1", { summary: "始めて" })],
    sentAt: [now - 5 * HOUR],
    events: [],
  });
  // The conversation of another session, read with its turns (as its screen does): what comes for it changes the state.
  await hub.say({
    type: "transcript.page",
    machine: "m1",
    sessionId: "s2",
    entries: [said("e1", "最初")],
    start: 0,
    total: 1,
    turns: [{ index: 0, uuid: "e1", prompt: "最初" }],
  });
  const drawn = vi.fn();
  render(
    <Profiler id="home" onRender={drawn}>
      <HomeView />
    </Profiler>,
  );
  expect(screen.getByText("ホーム")).toBeTruthy();
  drawn.mockClear();
  const before = getAppState();

  for (let i = 0; i < 5; i++) {
    await hub.say({ type: "event", event: op("PreToolUse", now + i, "s1", { toolName: "Bash" }) });
    await hub.say({ type: "event", event: op("PostToolUse", now + i, "s1", { toolName: "Bash" }) });
  }
  await hub.say({ type: "transcript.append", machine: "m1", sessionId: "s2", entries: [said("e2", "続き")] });
  await hub.say({ type: "transcript.turn", machine: "m1", sessionId: "s2", turn: { index: 1, uuid: "e2", prompt: "続けて" } });

  // The messages did change the state (the events kept, the other session's conversation and turns)…
  const after = getAppState();
  expect(after.events).toHaveLength(10);
  expect(after.operations).toBe(before.operations);
  expect(after.transcripts[transcriptKey("m1", "s2")]).not.toBe(before.transcripts[transcriptKey("m1", "s2")]);
  expect(after.transcripts[transcriptKey("m1", "s2")]?.entries).toHaveLength(2);
  expect(after.transcripts[transcriptKey("m1", "s2")]?.turns).toHaveLength(2);
  // …but nothing of the home was drawn again.
  expect(drawn).not.toHaveBeenCalled();
});

test("on the home, an instruction sent from Gasho changes the recent operations and the trend of the instructions sent, and a server's memory its meter", async () => {
  const now = Date.now();
  const hub = await connectHub({
    machines: [machine("m1", [session("s1", { name: "作業" })], { name: "Ubuntu" })],
    memory: { m1: { used: 8 * GB, total: 16 * GB } },
    operations: [op("Gasho:session.input", now - 5 * HOUR, "s1", { summary: "始めて" })],
    sentAt: [now - 5 * HOUR],
    events: [],
  });
  render(<HomeView />);
  expect(sentCard().getAttribute("aria-label")).toBe("送った指示：1");
  const trend = sentTrendShown();
  expect(trend.label).toBe("送った指示 の推移：0 から 0");
  expect(trend.line).toBeTruthy();
  expect(within(operationsTile()).getByText("始めて")).toBeTruthy();
  expect(within(operationsTile()).queryByText("テストを足して")).toBeNull();
  expect(within(memoryTile()).getByText("50%")).toBeTruthy();

  await hub.say({ type: "event", event: op("Gasho:session.input", now, "s1", { summary: "テストを足して" }) });
  expect(sentCard().getAttribute("aria-label")).toBe("送った指示：2");
  expect(sentTrendShown().label).toBe("送った指示 の推移：0 から 1");
  expect(sentTrendShown().line).not.toBe(trend.line);
  expect(within(operationsTile()).getByText("テストを足して")).toBeTruthy();

  await hub.say({ type: "machine.memory", machine: "m1", memory: { used: 13.6 * GB, total: 16 * GB } });
  expect(within(memoryTile()).getByText("85%")).toBeTruthy();
  expect(within(memoryTile()).queryByText("50%")).toBeNull();
});
