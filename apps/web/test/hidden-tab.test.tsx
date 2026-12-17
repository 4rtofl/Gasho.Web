// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A page that is not on screen (a tab behind others, a web app in the background; 4rtofl/Gasho.Epic#931): React's hooks
// are told of the Gasho server's messages at most once a second, and at once when the page is seen again, while what
// runs outside React (the app icon's badge, the replies to the plugins' requests) is told of each at once.
import { act, render, screen } from "@testing-library/react";
import type { SessionInfo } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { startPush } from "@/lib/push";
import { getAppState, HIDDEN_VIEW_INTERVAL_MS, subscribeAppState, useAppSelector } from "@/lib/store";
import { callPlugin, useRequestFor } from "@/plugins/requests";
import { connectHub, machine, session, type Hub } from "./hub";

vi.mock("@/App", async (o) => {
  const actual = await o<typeof import("@/App")>();
  return { ...actual, App: vi.fn(actual.App) };
});

let visibility: DocumentVisibilityState = "visible";
/** Puts the page on screen or off it, as the browser does when its tab is chosen or another one is. */
function show(v: DocumentVisibilityState): void {
  visibility = v;
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { get: () => visibility, configurable: true });
  Object.defineProperty(document, "hidden", { get: () => visibility === "hidden", configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  delete (document as { visibilityState?: unknown }).visibilityState;
  delete (document as { hidden?: unknown }).hidden;
  vi.mocked(App).mockClear();
});

const NAMES = 20;
/** Twenty sessions in worktrees of their own, as the screen meets them; s5 is the one that changes. */
const sessions = (): SessionInfo[] =>
  Array.from({ length: NAMES }, (_, i) => session(`s${i}`, { name: `作業 ${i}`, cwd: `/w/t${i}`, worktree: { path: `/w/t${i}`, repo: "/w/repo", branch: `feat/${i}` } }));

/** Tells the page that s5 has another name and other tokens, as the Gasho server does (machine.sessions). */
function changeS5(hub: Hub, seq: number): Promise<void> {
  const s5 = session("s5", { name: `変えた ${seq}`, cwd: "/w/t5", worktree: { path: "/w/t5", repo: "/w/repo", branch: "feat/5" }, tokens: { input: 1, output: seq, cacheWrite: 0, cacheRead: 0 } });
  return hub.say({ type: "machine.sessions", machine: "m1", seq, ids: sessions().map((s) => s.sessionId), sessions: [s5] });
}

/** When App was drawn, from now on. */
function drawsOfApp(): number[] {
  const at: number[] = [];
  const draw = vi.mocked(App).getMockImplementation();
  vi.mocked(App).mockImplementation((...a) => {
    at.push(Date.now());
    return draw!(...a);
  });
  return at;
}

test("off screen, ten changes of a session draw App at most once a second, and the latest shows as soon as the page is seen", async () => {
  location.hash = "#/";
  render(<App />);
  const hub = await connectHub({ machines: [machine("m1", sessions(), { sessionsSeq: 0 })] });
  expect(screen.getAllByText("作業 5").length).toBeGreaterThan(0);

  // On screen, each change is drawn at once (as before).
  const shown = drawsOfApp();
  await changeS5(hub, 1);
  await changeS5(hub, 2);
  expect(shown.length).toBeGreaterThanOrEqual(2);
  expect(screen.getAllByText("変えた 2").length).toBeGreaterThan(0);

  vi.useFakeTimers();
  // Past the interval: the first change off screen is not held back by the last drawing on screen.
  await act(() => vi.advanceTimersByTimeAsync(HIDDEN_VIEW_INTERVAL_MS));
  show("hidden");
  const at = drawsOfApp();
  const start = Date.now();
  // Ten changes, five a second (as gasho-hub sends them at most).
  for (let seq = 3; seq <= 12; seq++) {
    await changeS5(hub, seq);
    await act(() => vi.advanceTimersByTimeAsync(200));
  }
  // The state itself is up to date.
  expect(getAppState().machines[0]?.sessions.find((s) => s.sessionId === "s5")?.name).toBe("変えた 12");
  // In the two seconds, App was drawn at most once a second (at 0, 1 and 2 s), not for each of the ten.
  expect(at.length).toBeGreaterThan(0);
  expect(at.length).toBeLessThanOrEqual(Math.floor((Date.now() - start) / HIDDEN_VIEW_INTERVAL_MS) + 1);
  for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(HIDDEN_VIEW_INTERVAL_MS);

  // One more just after the last drawing: held back while off screen...
  await changeS5(hub, 13);
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.queryAllByText("変えた 13")).toHaveLength(0);
  // ...and drawn as soon as the page is seen again, without waiting for the rest of the second.
  const before = at.length;
  show("visible");
  expect(at.length).toBe(before + 1);
  expect(screen.getAllByText("変えた 13").length).toBeGreaterThan(0);

  // On screen again, each change is drawn at once.
  await changeS5(hub, 14);
  expect(screen.getAllByText("変えた 14").length).toBeGreaterThan(0);
});

test("a part with useAppSelector is drawn at most once a second off screen, and those outside React are told of each change at once", async () => {
  const hub = await connectHub({ machines: [machine("m1", sessions(), { sessionsSeq: 0 })] });
  const drawn: string[] = [];
  function S5() {
    const name = useAppSelector((s) => s.machines[0]?.sessions.find((x) => x.sessionId === "s5")?.name);
    drawn.push(name ?? "");
    return <p>{name}</p>;
  }
  render(<S5 />);
  const told = vi.fn();
  const stop = subscribeAppState(told);
  try {
    vi.useFakeTimers();
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_VIEW_INTERVAL_MS));
    show("hidden");
    drawn.length = 0;
    for (let seq = 1; seq <= 5; seq++) await changeS5(hub, seq);
    // Outside React: one call for each message, at once.
    expect(told).toHaveBeenCalledTimes(5);
    // The part: once for the five (the first at once, past the interval), then nothing until a second has gone by.
    expect(drawn.length).toBeLessThanOrEqual(1);
    await changeS5(hub, 6);
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_VIEW_INTERVAL_MS));
    expect(drawn.at(-1)).toBe("変えた 6");
    expect(drawn.length).toBeLessThanOrEqual(2);
    expect(screen.getByText("変えた 6")).toBeTruthy();
  } finally {
    stop();
  }
});

test("off screen, the app icon's badge follows the sessions that wait, at once", async () => {
  const setAppBadge = vi.fn(async () => {});
  const clearAppBadge = vi.fn(async () => {});
  Object.defineProperty(navigator, "setAppBadge", { value: setAppBadge, configurable: true });
  Object.defineProperty(navigator, "clearAppBadge", { value: clearAppBadge, configurable: true });
  try {
    startPush();
    const hub = await connectHub({ machines: [machine("m1", [session("s1"), session("s2")], { sessionsSeq: 0 })] });
    vi.useFakeTimers();
    show("hidden");
    await hub.say({ type: "machine.sessions", machine: "m1", seq: 1, ids: ["s1", "s2"], sessions: [session("s1", { status: "waiting" })] });
    expect(setAppBadge).toHaveBeenLastCalledWith(1);
    await hub.say({ type: "machine.sessions", machine: "m1", seq: 2, ids: ["s1", "s2"], sessions: [session("s2", { status: "waiting" })] });
    expect(setAppBadge).toHaveBeenLastCalledWith(2);
    clearAppBadge.mockClear();
    await hub.say({ type: "machine.sessions", machine: "m1", seq: 3, ids: ["s1", "s2"], sessions: [session("s1"), session("s2")] });
    expect(clearAppBadge).toHaveBeenCalledOnce();
  } finally {
    delete (navigator as { setAppBadge?: unknown }).setAppBadge;
    delete (navigator as { clearAppBadge?: unknown }).clearAppBadge;
  }
});

test("off screen, the replies to the plugins' requests arrive at once, to callPlugin and to the parts with useRequest", async () => {
  const hub = await connectHub({ machines: [machine("m1")] });
  function Tasks() {
    const { data, loading } = useRequestFor<string[]>("tasks", { machine: "m1", method: "list" });
    return <p>{loading ? "読み込み中" : (data ?? []).join("、")}</p>;
  }
  render(<Tasks />);
  vi.useFakeTimers();
  show("hidden");
  const asked = hub.sent.findLast((m) => m.type === "plugin.request");
  expect(asked).toMatchObject({ plugin: "tasks", machine: "m1", method: "list" });
  await hub.say({ type: "plugin.response", requestId: (asked as { requestId: string }).requestId, result: ["洗う", "干す"] });
  expect(screen.getByText("洗う、干す")).toBeTruthy();

  const call = callPlugin("tasks", { machine: "m1", method: "add", params: { name: "畳む" } });
  const sent = hub.sent.findLast((m) => m.type === "plugin.request");
  await hub.say({ type: "plugin.response", requestId: (sent as { requestId: string }).requestId, result: { ok: true } });
  await expect(call).resolves.toEqual({ result: { ok: true } });
});
