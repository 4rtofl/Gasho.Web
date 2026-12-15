// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What changed in a working server's sessions (machine.sessions, gasho-hub's docs/sessions.md), as the store takes it.
import type { SessionInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { getAppState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

const sessionsOf = (id: string) => getAppState().machines.find((m) => m.id === id)?.sessions ?? [];

test("a change replaces only the sessions it names, at once, and the rest stay as they were", async () => {
  const hub = await connectHub({
    machines: [machine("m1", [session("s1", { status: "busy" }), session("s2")], { sessionsSeq: 0 }), machine("m2", [session("s3")], { sessionsSeq: 0 })],
  });
  expect(hub.sent).toContainEqual(expect.objectContaining({ type: "features", features: ["machine.sessions"] }));
  const [m1, m2] = getAppState().machines;

  const request = { id: "perm-1", toolName: "Bash", input: "{}", at: 0 };
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 1, ids: ["s1", "s2"], sessions: [session("s1", { status: "waiting", permissionRequests: [request] })] });
  const [s1, s2] = sessionsOf("m1");
  expect(s1).toMatchObject({ status: "waiting", permissionRequests: [request] });
  expect(s2).toBe(m1?.sessions[1]);
  expect(getAppState().machines[1]).toBe(m2);
  expect(getAppState().machines[0]?.sessionsSeq).toBe(1);

  // Gone, added and moved: the list's order is the ids'.
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 2, ids: ["s4", "s2"], sessions: [session("s4")] });
  expect(sessionsOf("m1").map((s) => s.sessionId)).toEqual(["s4", "s2"]);
  expect(sessionsOf("m1")[1]).toBe(s2);

  // As in a whole machine (4rtofl/Gasho.Epic#46): a worktree that does not say its repository is left out.
  const noRepo = { path: "/w/broken-tree" } as SessionInfo["worktree"];
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 3, ids: ["s4", "s2"], sessions: [session("s4", { worktree: noRepo })] });
  expect(sessionsOf("m1")[0]).not.toHaveProperty("worktree");
  expect(sessionsOf("m1")[1]).toBe(s2);
});

test("a change missed is asked for again once, and the machine that comes puts the list right", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1")], { sessionsSeq: 3 })] });
  const asked = () => hub.sent.filter((m) => m.type === "machine.get");

  await hub.say({ type: "machine.sessions", machine: "m1", seq: 5, ids: ["s1", "s2"], sessions: [session("s2")] });
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 6, ids: ["s1", "s2"], sessions: [session("s2", { status: "busy" })] });
  expect(asked()).toEqual([{ type: "machine.get", machine: "m1" }]);
  expect(sessionsOf("m1").map((s) => s.sessionId)).toEqual(["s1"]);

  await hub.say({ type: "machine", machine: machine("m1", [session("s1"), session("s2", { status: "busy" })], { sessionsSeq: 6 }) });
  // One already in the machine is passed over; the next one is taken.
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 6, ids: ["s1"], sessions: [] });
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 7, ids: ["s1", "s2"], sessions: [session("s1", { status: "busy" })] });
  expect(sessionsOf("m1").map((s) => [s.sessionId, s.status])).toEqual([
    ["s1", "busy"],
    ["s2", "busy"],
  ]);

  // An id without its session cannot be put together: asked for again too.
  await hub.say({ type: "machine.sessions", machine: "m1", seq: 8, ids: ["s1", "s9"], sessions: [] });
  expect(asked()).toHaveLength(2);
});

test("from an older Gasho server, without sessionsSeq, the whole machine is taken as before", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1")])] });
  await hub.say({ type: "machine", machine: machine("m1", [session("s1", { status: "busy" }), session("s2")]) });
  expect(sessionsOf("m1").map((s) => [s.sessionId, s.status])).toEqual([
    ["s1", "busy"],
    ["s2", "idle"],
  ]);
  expect(hub.sent.some((m) => m.type === "machine.get")).toBe(false);
});
