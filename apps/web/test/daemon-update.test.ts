// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "@gasho/protocol";
import { changesUrl, compareVersions, needsReinstall, newerPublished, pendingWork, trialLabel, updateOutcome, updateTo, updateToTell } from "../src/lib/daemon-update.ts";

const machine = (o: Partial<MachineInfo>): MachineInfo => ({ id: "m", name: "ubuntu", connected: true, lastSeen: 0, sessions: [], ...o });

test("versions compare part by part, as numbers", () => {
  assert.equal(compareVersions("0.10.0", "0.9.9"), 1);
  assert.equal(compareVersions("0.15.0", "0.15.0"), 0);
  assert.equal(compareVersions("0.14.2", "0.15.0"), -1);
  assert.equal(compareVersions("1.0", "1.0.0"), 0);
});

test("an update is offered only for a newer version, to a connected gasho-daemon that can take it and is not updating", () => {
  const latest = { daemon: "0.16.0", checkedAt: 1 };
  const can = { canUpdate: true };
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: can }), latest), "0.16.0");
  assert.equal(updateTo(machine({ daemonVersion: "0.16.0", update: can }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.17.0", update: can }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: can, connected: false }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: { canUpdate: false } }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.14.0" }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: { canUpdate: true, progress: { version: "0.16.0", step: "check", at: 1 } } }), latest), undefined);
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: can }), undefined), undefined);
  // On trial after an update, it can be updated again; one that went back by itself is offered, but not told of.
  const trial = { canUpdate: true, progress: { version: "0.15.0", step: "trial" as const, at: 1 } };
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: trial }), latest), "0.16.0");
  const back = { canUpdate: true, rolledBack: { from: "0.16.0", to: "0.15.0", at: 1 } };
  assert.equal(updateTo(machine({ daemonVersion: "0.15.0", update: back }), latest), "0.16.0");
  assert.equal(updateToTell(machine({ daemonVersion: "0.15.0", update: back }), latest), undefined);
  assert.equal(updateToTell(machine({ daemonVersion: "0.15.0", update: can }), latest), "0.16.0");
  // Published, but not updatable from Gasho: the row still says so.
  assert.ok(newerPublished(machine({ daemonVersion: "0.14.0" }), latest));
  assert.ok(!newerPublished(machine({ daemonVersion: "0.16.0" }), latest));
});

test("a TypeScript gasho-daemon (0.x) is not offered a Rust one (1.x): npm has none, so it is installed again", () => {
  const can = { canUpdate: true };
  const rust = { daemon: "1.0.2", checkedAt: 1 };
  assert.equal(updateTo(machine({ daemonVersion: "0.41.0", update: can }), rust), undefined);
  assert.equal(updateToTell(machine({ daemonVersion: "0.41.0", update: can }), rust), undefined);
  assert.ok(needsReinstall(machine({ daemonVersion: "0.41.0", update: can }), rust));
  assert.ok(needsReinstall(machine({ daemonVersion: "0.21.1" }), rust));
  // Still published: the sidebar and the row say so.
  assert.ok(newerPublished(machine({ daemonVersion: "0.41.0", update: can }), rust));
  // Between Rust versions, and between TypeScript ones, as before.
  assert.equal(updateTo(machine({ daemonVersion: "1.0.1", update: can }), rust), "1.0.2");
  assert.ok(!needsReinstall(machine({ daemonVersion: "1.0.1", update: can }), rust));
  assert.ok(!needsReinstall(machine({ daemonVersion: "0.40.0", update: can }), { daemon: "0.41.0", checkedAt: 1 }));
  assert.ok(!needsReinstall(machine({ update: can }), rust));
  assert.ok(!needsReinstall(machine({ daemonVersion: "0.41.0", update: can }), undefined));
});

test("a working server's row says how long its trial takes, as gasho-daemon set it (GASHO_DAEMON_PROBATION_MS)", () => {
  assert.match(trialLabel(60_000), /（1分ほど。/);
  assert.match(trialLabel(20_000), /（20秒ほど。/);
  // A length the Gasho server does not pass on (over an hour): no length rather than a wrong one.
  assert.doesNotMatch(trialLabel(undefined), /ほど/);
});

test("the inputs to send and the permission requests an update would affect are counted; questions read from the screen are not", () => {
  const s = { cwd: "/r", status: "idle" as const, rcMode: "server" as const, prLinks: [] };
  const m = machine({
    sessions: [
      { ...s, sessionId: "a", pendingInputs: 2, permissionRequests: [{ id: "p1", toolName: "Bash", input: "{}", at: 1 }] },
      { ...s, sessionId: "b", permissionRequests: [{ id: "question:1", toolName: "AskUserQuestion", input: "{}", at: 1 }] },
    ],
  });
  assert.deepEqual(pendingWork(m), { inputs: 2, requests: 1 });
  assert.equal(changesUrl("0.15.0", "0.16.0"), "https://github.com/4rtofl/Gasho/compare/daemon-v0.15.0...daemon-v0.16.0");
});

test("the changes of gasho-daemon are 4rtofl/Gasho's for 0.x, Gasho.Daemon's for 1.x and later, and the newer release's between them", () => {
  assert.equal(changesUrl("0.40.0", "0.41.0"), "https://github.com/4rtofl/Gasho/compare/daemon-v0.40.0...daemon-v0.41.0");
  assert.equal(changesUrl("1.0.2", "1.1.0"), "https://github.com/4rtofl/Gasho.Daemon/compare/daemon-v1.0.2...daemon-v1.1.0");
  assert.equal(changesUrl("1.9.0", "2.0.0"), "https://github.com/4rtofl/Gasho.Daemon/compare/daemon-v1.9.0...daemon-v2.0.0");
  // Going back within the Rust versions.
  assert.equal(changesUrl("1.1.0", "1.0.2"), "https://github.com/4rtofl/Gasho.Daemon/compare/daemon-v1.1.0...daemon-v1.0.2");
  // From the TypeScript gasho-daemon to the Rust one, and back: two repositories, which GitHub cannot compare.
  assert.equal(changesUrl("0.41.0", "1.0.2"), "https://github.com/4rtofl/Gasho.Daemon/releases/tag/daemon-v1.0.2");
  assert.equal(changesUrl("1.0.2", "0.41.0"), "https://github.com/4rtofl/Gasho.Daemon/releases/tag/daemon-v1.0.2");
});

test("「すべて更新」 waits for a working server's update until it runs the new version, fails, or the working server goes", () => {
  const progress = (step: "install" | "restart" | "trial") => ({ canUpdate: true, progress: { version: "0.16.0", step, at: 1 } });
  // Answered before its state says it started: still to come.
  assert.equal(updateOutcome(machine({ daemonVersion: "0.15.0", update: { canUpdate: true } }), "0.16.0", undefined, false), "running");
  assert.equal(updateOutcome(machine({ daemonVersion: "0.15.0", update: progress("install") }), "0.16.0", undefined, true), "running");
  // Restarting: away until it connects again.
  assert.equal(updateOutcome(machine({ connected: false, daemonVersion: "0.15.0", update: progress("restart") }), "0.16.0", undefined, true), "running");
  // Back with the new version, on trial or past it.
  assert.equal(updateOutcome(machine({ daemonVersion: "0.16.0", update: progress("trial") }), "0.16.0", undefined, true), "done");
  assert.equal(updateOutcome(machine({ daemonVersion: "0.16.0", update: { canUpdate: true } }), "0.16.0", undefined, false), "done");
  // Its progress seen and gone, as when it went back by itself.
  assert.equal(updateOutcome(machine({ daemonVersion: "0.15.0", update: { canUpdate: true } }), "0.16.0", undefined, true), "done");
  // A failure since it was started; the one shown before does not count.
  const failed = { canUpdate: true, failed: { version: "0.16.0", error: "npm error", at: 5 } };
  assert.equal(updateOutcome(machine({ daemonVersion: "0.15.0", update: failed }), "0.16.0", undefined, false), "failed");
  assert.equal(updateOutcome(machine({ daemonVersion: "0.15.0", update: failed }), "0.16.0", 5, false), "running");
  assert.equal(updateOutcome(undefined, "0.16.0", undefined, true), "gone");
});
