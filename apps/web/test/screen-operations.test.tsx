// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The calls of sessions' screen tools in 「最近の操作」 (the Beta feature senju, 4rtofl/Gasho.Epic#782): those of a
// session one after another as one row, 「画面の操作 N 回・<Senju>」, which opens to each call and closes again; cut by a
// record of another session or another kind; one call alone as a row of its own; none of them while the feature is Off.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, MachineHookEvent } from "@gasho/protocol";
import { afterEach, expect, test } from "vitest";
import { HomeView, operationRows, operationText, screenRunText } from "@/views/home";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "senju",
  name: "Senju で画面を見て操作する",
  description: "",
  epic: "4rtofl/Gasho.Epic#782",
  status: "trial",
  default: false,
  requires: { web: "1.0.0", daemon: "1.0.0" },
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (enabled = true) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });

let at = 0;
const op = (event: string, summary: string, sessionId = "s1", machineId = "m1"): MachineHookEvent => ({
  machine: machineId,
  sessionId,
  event,
  at: ++at * 1000,
  summary,
});
const call = (command: string, summary: string, sessionId = "s1") => op(`Gasho:screen.${command}`, summary, sessionId);
const shot = (sessionId = "s1", device = "モックの Senju") => call("screenshot", `${device}: 撮る → 済み`, sessionId);
const input = (sessionId = "s1") => op("Gasho:session.input", "続けて", sessionId);

afterEach(() => {
  at = 0;
  location.hash = "";
});

test("the calls of a session one after another are one row, the latest first", () => {
  const a = shot();
  const b = call("click", "モックの Senju: 押す (120, 340) → 済み");
  const c = call("type_text", "モックの Senju: 打つ「こんにちは」 → 済み");
  const rows = operationRows([input(), a, b, c], true);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual({ kind: "screen", events: [c, b, a] });
  expect(rows[1]).toMatchObject({ kind: "one", event: { event: "Gasho:session.input" } });
});

test("a record of another kind or of another session between them cuts them", () => {
  const rows = operationRows([shot(), shot(), input(), shot(), shot(), shot("s2"), shot("s2"), shot()], true);
  expect(rows.map((r) => (r.kind === "screen" ? `screen ${r.events[0]!.sessionId} ${r.events.length}` : r.event.event.replace(/^Gasho:/, "")))).toEqual([
    "screen.screenshot",
    "screen s2 2",
    "screen s1 2",
    "session.input",
    "screen s1 2",
  ]);
});

test("a record not shown does not cut them", () => {
  const rows = operationRows([shot(), op("Gasho:something.unknown", "x"), shot()], true);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "screen" });
});

test("one call alone is a row of its own, its summary as it is", () => {
  const rows = operationRows([input(), call("wait", "待つ 5 秒"), input()], true);
  expect(rows).toHaveLength(3);
  expect(rows[1]).toMatchObject({ kind: "one", event: { event: "Gasho:screen.wait" } });
  expect(operationText(call("click", "モックの Senju: 押す (120, 340) → 済み"))).toBe("モックの Senju: 押す (120, 340) → 済み");
});

test("a row of calls counts as one of the six", () => {
  const many = Array.from({ length: 40 }, () => shot());
  const ops = [input(), input(), input(), input(), input(), input(), ...many, input(), input(), input(), input(), input()];
  const rows = operationRows(ops, true);
  expect(rows).toHaveLength(6);
  expect(rows[5]).toMatchObject({ kind: "screen" });
  expect(rows[5]!.kind === "screen" && rows[5]!.events).toHaveLength(40);
});

test("a row says the number of calls and the Senju of the latest one, 「ほか」 for more, none for none", () => {
  expect(screenRunText([shot(), shot()])).toBe("画面の操作 2 回・モックの Senju");
  // The latest first: DELL-PC's call is the latest.
  expect(screenRunText([shot("s1", "DELL-PC"), shot("s1", "モックの Senju"), call("devices", "端末の一覧")])).toBe("画面の操作 3 回・DELL-PC ほか");
  expect(screenRunText([call("wait", "待つ 5 秒"), call("devices", "端末の一覧")])).toBe("画面の操作 2 回");
  // Only the name before the first ": " (a drag's summary has another "→").
  expect(screenRunText([call("drag", "DELL-PC: ドラッグ (1, 2) → (3, 4) → 済み"), call("wait", "待つ 1 秒")])).toBe("画面の操作 2 回・DELL-PC");
});

test("Off, the screen tools' calls are not there, and do not cut the others", () => {
  const rows = operationRows([input(), shot(), shot(), input()], false);
  expect(rows).toHaveLength(2);
  expect(rows.every((r) => r.kind === "one" && r.event.event === "Gasho:session.input")).toBe(true);
});

const tile = () => screen.getByRole("heading", { name: "最近の操作" }).closest("section")!;

test("on the home, the row opens to each call with its icon, summary and time, each opening the session, and closes again", async () => {
  const user = userEvent.setup();
  const events = [input(), shot(), call("click", "モックの Senju: 押す (120, 340) → 済み"), call("key", "モックの Senju: キー ctrl+s → 済み")];
  await connectHub({ beta: beta(), machines: [machine("m1", [session("s1", { title: "画面の確かめ" })])], operations: events, events: [] });
  render(<HomeView />);
  const row = within(tile()).getByRole("button", { name: /画面の操作 3 回・モックの Senju/ });
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(within(tile()).queryByText("モックの Senju: 撮る → 済み")).toBeNull();

  await user.click(row);
  expect(row.getAttribute("aria-expanded")).toBe("true");
  const calls = within(within(tile()).getByRole("list", { name: "画面の操作 3 回・モックの Senju" })).getAllByRole("listitem");
  expect(calls.map((li) => li.textContent)).toEqual([
    expect.stringContaining("モックの Senju: キー ctrl+s → 済み"),
    expect.stringContaining("モックの Senju: 押す (120, 340) → 済み"),
    expect.stringContaining("モックの Senju: 撮る → 済み"),
  ]);

  await user.click(within(calls[1]!).getByRole("button"));
  expect(location.hash).toBe("#/s/m1/s1");

  await user.click(row);
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(within(tile()).queryByRole("list", { name: /画面の操作/ })).toBeNull();
});

test("on the home with the feature Off, the calls are not shown", async () => {
  await connectHub({ beta: beta(false), machines: [machine("m1", [session("s1")])], operations: [input(), shot(), shot()], events: [] });
  render(<HomeView />);
  expect(within(tile()).queryByText(/画面の操作/)).toBeNull();
  expect(within(tile()).queryByText(/撮る/)).toBeNull();
  expect(within(tile()).getAllByRole("listitem")).toHaveLength(1);
});
