// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Gasho server as the screen's store meets it (GET /api/me, then the WebSocket of /ws/client), for the tests that
// draw the parts: a test says what the Gasho server tells the page, and reads what the parts sent it. The store itself
// runs as it does in the browser.
import { act } from "@testing-library/react";
import type { ClientToHub, CommandResult, HubToClient, MachineInfo, SessionCommand, SessionInfo } from "@gasho/protocol";
import { afterEach, vi } from "vitest";
import { becomeUnregistered, start } from "@/lib/store";

type Snapshot = Extract<HubToClient, { type: "snapshot" }>;
/** A command for a working server, as the page sends it. */
export type SentCommand = SessionCommand & { requestId: string; machine: string };

export const session = (sessionId: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  sessionId,
  cwd: "/repo",
  status: "idle",
  rcMode: "server",
  prLinks: [],
  managed: true,
  ...extra,
});

export const machine = (id: string, sessions: SessionInfo[] = [], extra: Partial<MachineInfo> = {}): MachineInfo => ({
  id,
  name: id,
  connected: true,
  lastSeen: 0,
  sessions,
  ...extra,
});

let sockets: FakeSocket[] = [];

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = FakeSocket.CONNECTING;
  sent: ClientToHub[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;

  constructor(readonly url: string) {
    sockets.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientToHub);
  }

  close(): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code: 1000 });
  }
}

/** What the Gasho server answers itself, with server.result. */
const SERVER_REQUESTS = new Set<string>(["hub.update", "defaultAgent.set", "defaultEffort.set", "agentDefault.set", "homeNotificationKinds.set", "worktree.name", "sidebarItems.set", "senju.policy.set", "heading.add"]);

/**
 * The trial features of the Beta features (4rtofl/Gasho.Epic#262) as a Gasho server older than 4rtofl/Gasho.Epic#1016
 * told them, on the Stable channel: every one of them Off. The page keeps them shown all the same (4rtofl/Gasho.Web#384):
 * it reads none of this.
 */
export const OLD_BETA_OFF = {
  channel: "stable",
  features: [
    "sidebar-items",
    "unified-accounts",
    "prompt-tools",
    "qwen-code",
    "worktree-remove-background",
    "session-tab-pin",
    "reactions",
    "senju",
    "reply-data-table",
    "chat-attachments",
    "session-account-switch",
    "scheduled-messages",
    "tab-question-bubble",
    "plugin-session-run",
    "antigravity-usage",
    "tab-shortcuts",
  ].map((id) => ({ id, name: id, description: "", epic: "4rtofl/Gasho.Epic#262", status: "trial", default: true, requires: {}, on: false, chosen: true, enabled: false, missing: [] })),
  concluded: [],
};

/** What a Gasho server says: also what an older one said and the page no longer reads (the Beta features: `beta`). */
type Said = HubToClient | { type: "beta"; beta: unknown };

export interface Hub {
  /** The URL the page's WebSocket was opened to. */
  readonly url: string;
  /** Every message the page sent, in order. */
  readonly sent: ClientToHub[];
  /** The commands for working servers among them (not those the Gasho server answers itself, such as worktree.name). */
  commands(): SentCommand[];
  /** Tells the page something, as the Gasho server does, on the connection open now (after reopen(), the new one). */
  say(m: Said): Promise<void>;
  /**
   * Answers a request as the Gasho server does: a command for a working server, a plugin's command (plugin.result) or
   * one the Gasho server answers itself (server.result). The last one sent, unless one is given.
   */
  answer(result: CommandResult, request?: ClientToHub): Promise<void>;
  /** How many connections the page has made. */
  connections(): number;
  /** Closes the page's connection, as a network that lost it. */
  drop(): void;
  /**
   * Opens the connection the page makes again after drop() (its back-off is 1 s): what the page sent on it. The functions
   * above but say keep to the first one.
   */
  reopen(): Promise<ClientToHub[]>;
}

/** The stand-in's HTTP: GET /api/devices lists none, and the rest is answered as GET /api/me. */
const standIn: typeof globalThis.fetch = async (input) =>
  new URL(String(input), location.href).pathname === "/api/devices" ? Response.json([]) : Response.json({ id: "browser", kind: "browser", name: "test", createdAt: 0 });

/**
 * Registers this browser with the stand-in, connects to it, and has it send `snapshot` (no machines unless given; null:
 * nothing comes over the connection it opened).
 * `fetch` answers the page's HTTP requests in place of the stand-in's (standIn).
 */
export async function connectHub(snapshot: (Partial<Omit<Snapshot, "type">> & { beta?: unknown }) | null = {}, fetch?: typeof globalThis.fetch): Promise<Hub> {
  vi.stubGlobal("fetch", fetch ?? standIn);
  vi.stubGlobal("WebSocket", FakeSocket);
  await act(() => start());
  const socket = sockets.at(-1);
  if (!socket) throw new Error("the store did not connect");
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  let open = socket;
  const say = (m: Said) =>
    act(async () => {
      open.onmessage?.({ data: JSON.stringify(m) });
    });
  const commands = () =>
    socket.sent.filter((m): m is ClientToHub & SentCommand => "machine" in m && "requestId" in m && m.type !== "plugin.request" && !SERVER_REQUESTS.has(m.type));
  if (snapshot) await say({ type: "snapshot", machines: [], notifications: [], events: [], ...snapshot });
  return {
    url: socket.url,
    sent: socket.sent,
    commands,
    say,
    connections: () => sockets.length,
    drop: () => act(() => socket.close()),
    async reopen() {
      const next = await vi.waitFor(
        () => {
          const s = sockets.at(-1);
          if (!s || s === socket) throw new Error("the store has not connected again");
          return s;
        },
        { timeout: 3000 },
      );
      act(() => {
        next.readyState = FakeSocket.OPEN;
        next.onopen?.();
      });
      open = next;
      return next.sent;
    },
    answer(result, request = socket.sent.findLast((m) => "requestId" in m)) {
      if (!request || !("requestId" in request)) throw new Error("no request was sent");
      const { requestId } = request;
      if (SERVER_REQUESTS.has(request.type)) return say({ type: "server.result", requestId, result });
      if (!("machine" in request) || request.machine === undefined) return say({ type: "plugin.result", requestId, result });
      return say({ type: "command.result", requestId, machine: request.machine, result });
    },
  };
}

/**
 * The page's fetch (connectHub's `fetch`), with gasho-web answering /web/update with `web()` (a status and a body) and
 * recording the versions posted to it; anything else is answered as the stand-in does.
 */
export function pageFetch(web: () => { status: number; body: unknown }, posted: unknown[]): typeof globalThis.fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "/web/update") {
      if (init?.method === "POST") {
        posted.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true });
      }
      const { status, body } = web();
      return Response.json(body, { status });
    }
    return standIn(input, init);
  };
}

afterEach(() => {
  // Forgets the connection and what came over it, for the next test of the file.
  becomeUnregistered();
  sockets = [];
  vi.unstubAllGlobals();
});
