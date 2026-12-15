// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The terminals plugins open (the SDK's Terminal, plugin API 1.22): a login shell in a session's folder, which
// gasho-daemon runs with gasho-terminal-host and gasho-hub relays to this connection only. Each Terminal drawn is one
// TerminalConnection: terminal.open when it is drawn, terminal.close when it goes away (the shell goes on), and open
// again on each new connection to gasho-hub, which closes the terminals of the connection before. What the terminal
// writes goes straight to the drawing (TerminalSink), never through the screen's state.
import type { ClientToHub, HubToClient } from "@gasho/protocol";
import { onConnected, onHubMessage, sendToHub } from "./store.ts";

/** What a terminal is doing, as the Terminal shows it. */
export type TerminalStatus =
  | { kind: "opening" }
  | { kind: "open" }
  /** Not opened: the Gasho server or gasho-daemon said why. */
  | { kind: "failed"; error: string }
  /** The shell ended: it exited (`code`), was ended ("終了"), or its working server went away (`error`). */
  | { kind: "exited"; code?: number; error?: string };

/** Where what the terminal writes goes. */
export interface TerminalSink {
  /** `reset`: clear the screen and draw from here. */
  output(data: string, reset: boolean): void;
  status(status: TerminalStatus): void;
}

/** How a terminal talks to gasho-hub (the screen's connection; a test's stand-in). */
export interface TerminalTransport {
  /** False when not connected. */
  send(m: ClientToHub): boolean;
  onMessage(l: (m: HubToClient) => void): () => void;
  /** Called whenever the connection is (again) open. */
  onConnected(l: () => void): () => void;
}

export const hubTransport: TerminalTransport = { send: sendToHub, onMessage: onHubMessage, onConnected };

/** What gasho-hub takes for a terminal's size, and for one input. */
export const COLS = { min: 2, max: 500 } as const;
export const ROWS = { min: 1, max: 200 } as const;
export const INPUT_MAX_BYTES = 64 * 1024;
/** How long terminal.open waits for its answer. */
export const OPEN_TIMEOUT_MS = 20_000;

const clamp = (n: number, r: { min: number; max: number }, fallback: number) =>
  Number.isFinite(n) ? Math.min(r.max, Math.max(r.min, Math.round(n))) : fallback;

/** A terminal's size as gasho-hub takes it. */
export function terminalSize(cols: number, rows: number): { cols: number; rows: number } {
  return { cols: clamp(cols, COLS, 80), rows: clamp(rows, ROWS, 24) };
}

/** Splits keys (a paste) into inputs of at most `max` bytes of UTF-8, without cutting a character. */
export function inputChunks(data: string, max = INPUT_MAX_BYTES): string[] {
  const chunks: string[] = [];
  let chunk = "";
  let bytes = 0;
  for (const ch of data) {
    const cp = ch.codePointAt(0) ?? 0;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + n > max) {
      chunks.push(chunk);
      chunk = "";
      bytes = 0;
    }
    chunk += ch;
    bytes += n;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

let nextRequest = 0;
const requestId = () => `term-${Date.now().toString(36)}-${(++nextRequest).toString(36)}`;

export interface TerminalTarget {
  /** The plugin that opens it (its permission "terminal" is checked by gasho-hub). */
  plugin: string;
  machine: string;
  sessionId: string;
}

/** The terminals drawn on this page, for useTerminalEnd. */
const live = new Set<TerminalConnection>();

/** One Terminal drawn: its terminal of the session's folder, opened again on each connection to gasho-hub. */
export class TerminalConnection {
  readonly target: TerminalTarget;
  private sink: TerminalSink;
  private transport: TerminalTransport;
  private size: { cols: number; rows: number };
  /** The open asked for and not answered yet. */
  private pending: { requestId: string; timer?: ReturnType<typeof setTimeout> } | undefined;
  /** The terminal's id from gasho-hub while it is open on this connection. */
  private terminal: string | undefined;
  /** Keys typed while it was opening: sent once it is open. */
  private queued: string[] = [];
  private current: TerminalStatus = { kind: "opening" };
  /** Closed for good (the Terminal went away). */
  private closed = false;
  private unsubscribe: (() => void)[];

  constructor(target: TerminalTarget, size: { cols: number; rows: number }, sink: TerminalSink, transport: TerminalTransport = hubTransport) {
    this.target = target;
    this.sink = sink;
    this.transport = transport;
    this.size = terminalSize(size.cols, size.rows);
    this.unsubscribe = [transport.onMessage((m) => this.receive(m)), transport.onConnected(() => this.reconnected())];
    live.add(this);
    this.open();
  }

  get status(): TerminalStatus {
    return this.current;
  }

  /** Whether the terminal is open: keys go to the shell. */
  get isOpen(): boolean {
    return this.terminal !== undefined;
  }

  private setStatus(s: TerminalStatus): void {
    this.current = s;
    this.sink.status(s);
  }

  /** Asks gasho-hub to open it (again: after it failed or exited, "開き直す"). Waits for the connection when there is none. */
  open(): void {
    if (this.closed || this.terminal || this.pending) return;
    this.setStatus({ kind: "opening" });
    const id = requestId();
    this.pending = { requestId: id };
    const { plugin, machine, sessionId } = this.target;
    // Not connected: it is asked again once the connection opens (reconnected).
    if (!this.transport.send({ type: "terminal.open", requestId: id, plugin, machine, sessionId, ...this.size })) return;
    this.pending.timer = setTimeout(() => {
      if (this.pending?.requestId !== id) return;
      this.pending = undefined;
      this.queued = [];
      this.setStatus({ kind: "failed", error: "応答がありませんでした。" });
    }, OPEN_TIMEOUT_MS);
  }

  /** gasho-hub closed this page's terminals with the connection before: open again, if it was open or opening. */
  private reconnected(): void {
    if (this.closed) return;
    const wanted = this.terminal !== undefined || this.pending !== undefined;
    this.terminal = undefined;
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = undefined;
    if (wanted) this.open();
  }

  private receive(m: HubToClient): void {
    if (this.closed) return;
    switch (m.type) {
      case "terminal.opened": {
        if (m.requestId !== this.pending?.requestId) return;
        clearTimeout(this.pending.timer);
        this.pending = undefined;
        if (m.error !== undefined || !m.terminal) {
          this.queued = [];
          this.setStatus({ kind: "failed", error: m.error ?? "ターミナルを開けませんでした。" });
          return;
        }
        this.terminal = m.terminal;
        this.setStatus({ kind: "open" });
        for (const q of this.queued.splice(0)) this.input(q);
        return;
      }
      case "terminal.output":
        if (m.terminal === this.terminal) this.sink.output(m.data, m.reset === true);
        return;
      case "terminal.exit":
        if (m.terminal !== this.terminal) return;
        this.terminal = undefined;
        this.queued = [];
        this.setStatus({ kind: "exited", ...(m.code !== undefined ? { code: m.code } : {}), ...(m.error !== undefined ? { error: m.error } : {}) });
        return;
    }
  }

  /** Keys typed (as xterm.js gives them). Dropped while the terminal is neither open nor opening. */
  input(data: string): void {
    if (this.closed || !data) return;
    if (!this.terminal) {
      if (this.pending) this.queued.push(data);
      return;
    }
    for (const chunk of inputChunks(data)) this.transport.send({ type: "terminal.input", terminal: this.terminal, data: chunk });
  }

  /** The size the terminal is drawn at. Sent when it changed. */
  resize(cols: number, rows: number): void {
    const next = terminalSize(cols, rows);
    if (next.cols === this.size.cols && next.rows === this.size.rows) return;
    this.size = next;
    if (this.terminal) this.transport.send({ type: "terminal.resize", terminal: this.terminal, ...next });
  }

  /** Ends the shell ("終了"): every terminal open on it exits. False when it is not open here. */
  end(): boolean {
    if (this.closed || !this.terminal) return false;
    return this.transport.send({ type: "terminal.end", terminal: this.terminal });
  }

  /** The Terminal went away: detach (the shell goes on). */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    live.delete(this);
    for (const u of this.unsubscribe) u();
    const pending = this.pending;
    this.pending = undefined;
    if (pending?.timer !== undefined) {
      // Asked and not answered: what it opens is closed once it is answered.
      clearTimeout(pending.timer);
      const transport = this.transport;
      const stop = transport.onMessage((m) => {
        if (m.type !== "terminal.opened" || m.requestId !== pending.requestId) return;
        done();
        if (m.terminal && m.error === undefined) transport.send({ type: "terminal.close", terminal: m.terminal });
      });
      const timer = setTimeout(() => done(), OPEN_TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        stop();
      };
    }
    if (this.terminal) this.transport.send({ type: "terminal.close", terminal: this.terminal });
    this.terminal = undefined;
  }
}

/**
 * Ends the shell of a session's folder that a Terminal of the plugin shows on this page (useTerminalEnd). An error,
 * for people, when none is open.
 */
export function endTerminal(target: TerminalTarget): { ok: true } | { ok: false; error: string } {
  for (const c of live) {
    const t = c.target;
    if (t.plugin === target.plugin && t.machine === target.machine && t.sessionId === target.sessionId && c.isOpen) {
      if (c.end()) return { ok: true };
      return { ok: false, error: "Gasho サーバーにつながっていません。" };
    }
  }
  return { ok: false, error: "このセッションのターミナルは開いていません。" };
}
