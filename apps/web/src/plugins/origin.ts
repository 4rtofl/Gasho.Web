// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where a tree of a plugin comes from: the view, or the place of Gasho's own that a contribution goes to. What the
// person does in it goes there (plugin.view.event), and what the plugin asks of the screen (WIT ui-types.screen) comes
// from there, as the answer (plugin.view.result) or later (plugin.view.screen). What it asks is done also when the view
// is gone by then, but for going to another screen: not once the person went to one themselves since they did what it
// answers.
import type { ClientToHub, PluginScreenAction, PluginUiEvent } from "@gasho/protocol";
import { addNotice } from "@/lib/notices";
import { showNotice } from "@/lib/notice";
import { go, hrefOf, pageOf, parseHash, type Route } from "@/lib/route";
import { movedSession } from "@/lib/sessions";
import { getAppState, LOST, onDisconnected, onHubMessage, sendToHub } from "@/lib/store";
import { endTerminal } from "@/lib/terminals";
import { copyToClipboard } from "@/lib/utils";
import { keep } from "./app-info";
import { sendFromPlugin } from "./conversation";
import { NoAnswer, noticeFailure } from "./tree/scope";
import { gashoRoute } from "./tree/target";

/** How long gasho-hub may take to answer for an event (gasho-daemon ends a handler after 60 s). */
const EVENT_MS = 75_000;

let seq = 0;
export const newId = (what: string) => `${what}${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Sends `msg` and waits for the answer of its requestId, of the type `answer`; undefined when none came in `ms`. Rejects
 * (NoAnswer) when none can come: there is no connection to the Gasho server, or it was lost, and the answer with it.
 */
export function ask<T extends "plugin.view.tree" | "plugin.view.result">(msg: ClientToHub & { requestId: string }, answer: T, ms: number) {
  type Answer = Extract<Parameters<Parameters<typeof onHubMessage>[0]>[0], { type: T }>;
  return new Promise<Answer | undefined>((resolve, reject) => {
    const stopAnswers = onHubMessage((m) => {
      if (m.type !== answer || (m as { requestId?: string }).requestId !== msg.requestId) return;
      stop();
      resolve(m as Answer);
    });
    const stopLost = onDisconnected(() => {
      stop();
      reject(new NoAnswer(LOST));
    });
    const timer = setTimeout(() => {
      stop();
      resolve(undefined);
    }, ms);
    const stop = () => {
      stopAnswers();
      stopLost();
      clearTimeout(timer);
    };
    if (!sendToHub(msg)) {
      stop();
      reject(new NoAnswer("Gasho サーバーにつながっていません。"));
    }
  });
}

/** The `machine` of a plugin.view.* message: the daemon part's working server; none for the hub part. */
export const onMachine = (machine: string | undefined): { machine?: string } => (machine === undefined ? {} : { machine });

/** The id a session of `machine` goes on under by now: /clear gives it a new one. */
export const sessionNow = (machine: string, sessionId: string): string =>
  movedSession(
    getAppState().machines.find((m) => m.id === machine),
    sessionId,
  )?.sessionId ?? sessionId;

/** The screen at `hash`, of its session under the id it has by now: who was there before /clear is where they were. */
function routeNow(hash: string): Route {
  const r = parseHash(hash);
  return r.name === "session" ? { ...r, sessionId: sessionNow(r.machine, r.sessionId) } : r;
}

/** Where the person was when they did something: what the plugin itself opened since does not count as having left. */
interface Since {
  hash: string;
}

export interface OriginAt {
  plugin: string;
  /** The daemon part's working server; none for the hub part. */
  machine?: string;
  /** A view (the screen's id of it), or a contribution to `place`. */
  instance?: string;
  place?: string;
  /** The session it is for; of a view, as it is told of it last (`follow`). */
  sessionId?: string;
  worktree?: string;
}

const PANEL_ACTIONS: ReadonlySet<string> = new Set(["open-panel", "replace-panel", "close-panel"]);

export class Origin {
  /** Whether it shows. */
  open = false;
  private readonly listeners = new Set<() => void>();
  /** The last thing the person did in it. */
  private last: Since | undefined;
  /** Those not answered yet. */
  private readonly waiting = new Set<Since>();

  constructor(readonly at: OriginAt) {}

  /** While it shows: what the plugin asks of the screen later comes here. */
  show(): () => void {
    this.set(true);
    const { instance } = this.at;
    if (instance !== undefined) origins.set(instance, this);
    return () => {
      this.set(false);
      if (instance === undefined) return;
      // What was on its way when it closed still comes: the last few are remembered.
      origins.delete(instance);
      origins.set(instance, this);
      const closed = [...origins].filter(([, o]) => !o.open);
      for (const [id] of closed.slice(0, Math.max(0, closed.length - CLOSED))) origins.delete(id);
    };
  }

  /** The view is told of its session under this id from now on. */
  follow(sessionId: string | undefined): void {
    if (sessionId !== undefined) this.at.sessionId = sessionId;
  }

  private set(open: boolean): void {
    this.open = open;
    for (const l of [...this.listeners]) l();
  }

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }

  /** Tells the plugin what the person did, and does what it answers; rejects with why it failed. */
  async send(event: PluginUiEvent): Promise<void> {
    const { plugin, machine, instance, place, sessionId, worktree } = this.at;
    const since: Since = { hash: location.hash };
    this.last = since;
    this.waiting.add(since);
    try {
      const r = await ask(
        {
          type: "plugin.view.event",
          requestId: newId("e"),
          plugin,
          ...onMachine(machine),
          ...(instance !== undefined ? { instance } : {}),
          ...(place !== undefined ? { place } : {}),
          ...(sessionId !== undefined ? { sessionId } : {}),
          ...(place !== undefined && worktree !== undefined ? { worktree } : {}),
          event,
        },
        "plugin.view.result",
        EVENT_MS,
      );
      if (!r) throw new NoAnswer();
      if (r.error !== undefined) throw new Error(r.error);
      if (r.screen) this.act(r.screen, since);
    } finally {
      this.waiting.delete(since);
    }
  }

  /** Does on the screen what the plugin asked, in order. `since`: when the person did what it is for. */
  act(actions: readonly PluginScreenAction[], since: Since | undefined = this.last): void {
    for (const a of actions) {
      if (!moves(a)) this.do(a);
      else if (!this.left(a, since)) {
        const before = hrefOf(routeNow(location.hash));
        this.go(a);
        for (const s of new Set([...this.waiting, this.last, since])) if (s && hrefOf(routeNow(s.hash)) === before) s.hash = location.hash;
      }
    }
  }

  /** Whether the person went to another screen since; to another panel, for what is about the panel. */
  private left(a: PluginScreenAction, since: Since | undefined): boolean {
    if (!since) return !this.open;
    if (since.hash === location.hash) return false;
    const [then, now] = [routeNow(since.hash), routeNow(location.hash)];
    return PANEL_ACTIONS.has(a.type) ? hrefOf(then) !== hrefOf(now) : pageOf(then) !== pageOf(now);
  }

  private go(a: Moving): void {
    const { plugin, machine, sessionId: of } = this.at;
    const sessionId = of !== undefined && machine !== undefined ? sessionNow(machine, of) : of;
    const now = parseHash(location.hash);
    switch (a.type) {
      case "open-page":
        return go({ name: "plugin", plugin, page: a.page, params: a.params });
      case "replace-page": {
        const here = now.name === "plugin" && now.plugin === plugin ? now : undefined;
        // The panel beside it stays, when it is the same page.
        return go({ name: "plugin", plugin, page: a.page, params: a.params, ...(here?.panel && here.page === a.page ? { panel: here.panel } : {}) }, { replace: here !== undefined });
      }
      case "open-panel":
      case "replace-panel": {
        const panel = { id: a.panel, params: a.params };
        if (sessionId !== undefined && machine !== undefined) return go({ name: "session", machine, sessionId, panel: { kind: "plugin", plugin, ...panel } }, { replace: a.type === "replace-panel" });
        // Beside the plugin's page, or in its place on a phone (P19).
        if (sessionId === undefined && now.name === "plugin" && now.plugin === plugin) go({ ...now, panel }, { replace: a.type === "replace-panel" || now.panel !== undefined });
        return;
      }
      case "close-panel":
        if (sessionId !== undefined && machine !== undefined) go({ name: "session", machine, sessionId });
        else if (sessionId === undefined && now.name === "plugin" && now.panel) go({ name: "plugin", plugin: now.plugin, page: now.page, params: now.params });
        return;
      case "open-session":
        return go({ name: "session", machine: a.machine, sessionId: a.sessionId });
      case "open-session-panel":
        return go({ name: "session", machine: a.machine, sessionId: a.sessionId, panel: { kind: "plugin", plugin, id: a.panel, params: a.params } });
      case "open-worktree-view":
      case "replace-worktree-view": {
        const here = now.name === "worktree" && now.machine === a.machine && now.path === a.path && now.view?.plugin === plugin;
        return go({ name: "worktree", machine: a.machine, path: a.path, view: { plugin, id: a.view, params: a.params } }, { replace: a.type === "replace-worktree-view" && here });
      }
      case "open-gasho":
        return go(gashoRoute(a.name, plugin));
    }
  }

  private do(a: Exclude<PluginScreenAction, Moving>): void {
    const { plugin } = this.at;
    switch (a.type) {
      case "open-url":
        if (/^https:\/\//i.test(a.url)) window.open(a.url, "_blank", "noopener,noreferrer");
        break;
      case "toast":
        showNotice(a.message);
        break;
      case "copy-text":
        void copyToClipboard(a.text);
        break;
      case "keep":
        keep(plugin, a.name, a.value);
        break;
      case "notify":
        this.notify(a);
        break;
      case "end-terminal": {
        const r = endTerminal({ plugin, machine: a.machine, sessionId: a.sessionId });
        if (!r.ok) this.failed(r.error);
        break;
      }
      case "send-input": {
        const info = getAppState().plugins.find((p) => p.id === plugin);
        if (!info) break;
        void sendFromPlugin(info, { machine: a.machine, sessionId: a.sessionId, text: a.text }).then((r) => {
          if (!r.ok) this.failed(r.error);
          else if (r.data.warning) addNotice({ message: r.data.warning, tone: "warning" });
        });
        break;
      }
      default:
        // Of a newer version.
        break;
    }
  }

  private notify({ message, tone, detail, action }: Extract<PluginScreenAction, { type: "notify" }>): void {
    addNotice({
      message,
      tone,
      ...(detail !== undefined ? { detail } : {}),
      ...(action
        ? {
            action: {
              label: action.label,
              run: () => void this.send({ action: action.action, value: { tag: "none" } }).catch((e: unknown) => this.failed(e instanceof Error ? e.message : String(e))),
              open: () => this.open,
              subscribe: (l) => this.subscribe(l),
            },
          }
        : {}),
    });
  }

  /** Tells the person what went wrong: the plugin does not hear of it. */
  private failed(why: string): void {
    noticeFailure(this.at.plugin, why);
  }
}

/** What goes to another screen, or to another panel of it. */
type Moving = Extract<PluginScreenAction, { type: `open-${"page" | "panel" | "session" | "session-panel" | "worktree-view" | "gasho"}` | `replace-${string}` | "close-panel" }>;
const MOVING: ReadonlySet<string> = new Set<Moving["type"]>([
  "open-page",
  "open-panel",
  "open-session",
  "open-session-panel",
  "open-worktree-view",
  "open-gasho",
  "replace-page",
  "replace-panel",
  "replace-worktree-view",
  "close-panel",
]);
const moves = (a: PluginScreenAction): a is Moving => MOVING.has(a.type);

/** The views that show, and the last ones that did, by the screen's id of them. */
const origins = new Map<string, Origin>();
const CLOSED = 100;

onHubMessage((m) => {
  if (m.type !== "plugin.view.screen") return;
  const origin = origins.get(m.instance);
  if (origin?.at.plugin === m.plugin && origin.at.machine === m.machine) origin.act(m.actions);
});
