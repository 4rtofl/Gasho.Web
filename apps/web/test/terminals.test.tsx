// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The terminals plugins open (lib/terminals.ts), against a stand-in for the connection to gasho-hub.
import type { ClientToHub, HubToClient } from "@gasho/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { endTerminal, inputChunks, TerminalConnection, terminalSize, type TerminalStatus, type TerminalTransport } from "@/lib/terminals";
import { TERMINAL_KEYS, withCtrl } from "@/lib/terminal-keys";

class FakeTransport implements TerminalTransport {
  connected = true;
  sent: ClientToHub[] = [];
  private messages = new Set<(m: HubToClient) => void>();
  private opens = new Set<() => void>();
  send(m: ClientToHub): boolean {
    if (!this.connected) return false;
    this.sent.push(m);
    return true;
  }
  onMessage(l: (m: HubToClient) => void) {
    this.messages.add(l);
    return () => void this.messages.delete(l);
  }
  onConnected(l: () => void) {
    this.opens.add(l);
    return () => void this.opens.delete(l);
  }
  say(m: HubToClient) {
    for (const l of this.messages) l(m);
  }
  reconnect() {
    this.connected = true;
    for (const l of this.opens) l();
  }
  last<K extends ClientToHub["type"]>(type: K): Extract<ClientToHub, { type: K }> {
    const m = this.sent.findLast((x) => x.type === type);
    if (!m) throw new Error(`no ${type} was sent`);
    return m as Extract<ClientToHub, { type: K }>;
  }
  get listeners() {
    return this.messages.size + this.opens.size;
  }
}

const target = { plugin: "shell", machine: "m1", sessionId: "s1" };
const open: TerminalConnection[] = [];

function connect(t = new FakeTransport(), size = { cols: 80, rows: 24 }) {
  const out: [string, boolean][] = [];
  const statuses: TerminalStatus[] = [];
  const c = new TerminalConnection(target, size, { output: (d, r) => out.push([d, r]), status: (s) => statuses.push(s) }, t);
  open.push(c);
  return { c, t, out, statuses };
}

afterEach(() => {
  for (const c of open.splice(0)) c.close();
  vi.useRealTimers();
});

test("it opens the session's terminal at its size, then draws what that terminal writes, and only that", () => {
  const { c, t, out, statuses } = connect();
  expect(t.sent).toEqual([{ type: "terminal.open", requestId: expect.any(String), plugin: "shell", machine: "m1", sessionId: "s1", cols: 80, rows: 24 }]);
  expect(c.status).toEqual({ kind: "opening" });
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  expect(statuses.at(-1)).toEqual({ kind: "open" });
  t.say({ type: "terminal.output", terminal: "T1", data: "screen", reset: true });
  t.say({ type: "terminal.output", terminal: "T2", data: "another browser's" });
  t.say({ type: "terminal.output", terminal: "T1", data: "$ " });
  expect(out).toEqual([
    ["screen", true],
    ["$ ", false],
  ]);
});

test("keys typed while it opens are sent once it is open; a large paste goes in inputs of 64 KB at most", () => {
  const { c, t } = connect();
  c.input("ls\r");
  expect(t.sent.map((m) => m.type)).toEqual(["terminal.open"]);
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  expect(t.last("terminal.input")).toEqual({ type: "terminal.input", terminal: "T1", data: "ls\r" });
  c.input("あ".repeat(30_000));
  const inputs = t.sent.filter((m) => m.type === "terminal.input").slice(1) as Extract<ClientToHub, { type: "terminal.input" }>[];
  expect(inputs.length).toBe(2);
  expect(inputs.map((m) => new TextEncoder().encode(m.data).length).every((n) => n <= 64 * 1024)).toBe(true);
  expect(inputs.map((m) => m.data).join("")).toBe("あ".repeat(30_000));
});

test("a size is sent when it changes, within what gasho-hub takes", () => {
  const { c, t } = connect();
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  c.resize(80, 24);
  expect(t.sent.some((m) => m.type === "terminal.resize")).toBe(false);
  c.resize(1000, 0);
  expect(t.last("terminal.resize")).toEqual({ type: "terminal.resize", terminal: "T1", cols: 500, rows: 1 });
  expect(terminalSize(Number.NaN, 30.4)).toEqual({ cols: 80, rows: 30 });
});

test("why it was not opened shows, and it opens again when asked", () => {
  const { c, t, statuses } = connect();
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", error: "権限がありません" });
  expect(statuses.at(-1)).toEqual({ kind: "failed", error: "権限がありません" });
  c.input("x");
  expect(t.sent.filter((m) => m.type === "terminal.input")).toEqual([]);
  c.open();
  expect(t.sent.filter((m) => m.type === "terminal.open").length).toBe(2);
  expect(statuses.at(-1)).toEqual({ kind: "opening" });
});

test("an open without an answer fails after a while", () => {
  vi.useFakeTimers();
  const { statuses } = connect();
  vi.advanceTimersByTime(20_000);
  expect(statuses.at(-1)).toEqual({ kind: "failed", error: "応答がありませんでした。" });
});

test("when the shell exits, it says how, and takes no more keys", () => {
  const { c, t, statuses } = connect();
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  t.say({ type: "terminal.exit", terminal: "T1", code: 0 });
  expect(statuses.at(-1)).toEqual({ kind: "exited", code: 0 });
  c.input("x");
  expect(c.isOpen).toBe(false);
  expect(t.sent.filter((m) => m.type === "terminal.input")).toEqual([]);
});

test("on a new connection to gasho-hub, it opens again (gasho-hub closed the one before), and draws anew", () => {
  const { t, out } = connect();
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  t.connected = false;
  t.reconnect();
  const again = t.last("terminal.open");
  expect(t.sent.filter((m) => m.type === "terminal.open").length).toBe(2);
  expect(t.sent.some((m) => m.type === "terminal.close")).toBe(false);
  t.say({ type: "terminal.opened", requestId: again.requestId, machine: "m1", terminal: "T9" });
  t.say({ type: "terminal.output", terminal: "T1", data: "old" });
  t.say({ type: "terminal.output", terminal: "T9", data: "screen", reset: true });
  expect(out).toEqual([["screen", true]]);
});

test("opened while not connected, it is asked once the connection opens", () => {
  const t = new FakeTransport();
  t.connected = false;
  connect(t);
  expect(t.sent).toEqual([]);
  t.reconnect();
  expect(t.sent.map((m) => m.type)).toEqual(["terminal.open"]);
});

test("closing detaches (the shell goes on) and stops listening; an answer after it closes what it opened", () => {
  const { c, t } = connect();
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  c.close();
  expect(t.last("terminal.close")).toEqual({ type: "terminal.close", terminal: "T1" });
  expect(t.listeners).toBe(0);
  expect(t.sent.some((m) => m.type === "terminal.end")).toBe(false);

  const late = connect(t);
  const asked = t.last("terminal.open");
  late.c.close();
  t.say({ type: "terminal.opened", requestId: asked.requestId, machine: "m1", terminal: "T2" });
  expect(t.last("terminal.close")).toEqual({ type: "terminal.close", terminal: "T2" });
  expect(late.out).toEqual([]);
  expect(t.listeners).toBe(0);
});

test("endTerminal ends the shell through the plugin's terminal of that session open on this page", () => {
  expect(endTerminal(target)).toEqual({ ok: false, error: "このセッションのターミナルは開いていません。" });
  const { t } = connect();
  expect(endTerminal(target).ok).toBe(false);
  t.say({ type: "terminal.opened", requestId: t.last("terminal.open").requestId, machine: "m1", terminal: "T1" });
  expect(endTerminal({ ...target, plugin: "other" }).ok).toBe(false);
  expect(endTerminal(target)).toEqual({ ok: true });
  expect(t.last("terminal.end")).toEqual({ type: "terminal.end", terminal: "T1" });
});

test("inputChunks does not cut a character", () => {
  expect(inputChunks("ab😀c", 5)).toEqual(["ab", "😀c"]);
  expect(inputChunks("")).toEqual([]);
});

test("Ctrl with a key sends its control character", () => {
  expect(withCtrl("c")).toBe("\x03");
  expect(withCtrl("C")).toBe("\x03");
  expect(withCtrl("[")).toBe("\x1b");
  expect(withCtrl("?")).toBe("\x7f");
  expect(withCtrl("1")).toBeUndefined();
  expect(withCtrl("ab")).toBeUndefined();
  expect(TERMINAL_KEYS.map((k) => k.label)).toEqual(expect.arrayContaining(["Esc", "Tab", "Ctrl", "←", "↑", "↓", "→", "|", "~", "/", "-"]));
});
