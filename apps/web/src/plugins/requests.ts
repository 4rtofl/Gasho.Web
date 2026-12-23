// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The calls of plugins' web parts to their daemon parts (docs/plugins.md, P7). useRequest keeps each result while the
// page is open, shared by every part that asks the same (a home tile and a panel read one list), keeps the last result
// when a call fails (when a part shown calls again: request-entry.ts), and calls again when the connection to the Gasho
// server comes back. A plugin's hot reload does not touch any of it. callPlugin calls once (useCall, for `write` methods).
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { RequestOptions, RequestState, RequestTarget } from "@gasho/plugin-sdk";
import type { ClientToHub } from "@gasho/protocol";
import { getAppState, onConnected, onHubMessage, sendToHub } from "@/lib/store";
import { type Entry, settle, wantsRead } from "./request-entry";

/** A little longer than the Gasho server waits for the longest method (120 s). */
const CALL_MS = 130_000;

type PluginRequest = Extract<ClientToHub, { type: "plugin.request" }>;

interface Waiting {
  msg: PluginRequest;
  resolve: (r: { result?: unknown; error?: string; unknown?: true }) => void;
  timer?: ReturnType<typeof setTimeout>;
  /** A read, asked again on a new connection; a write is not (it may have run). */
  again: boolean;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const waiting = new Map<string, Waiting>();
/** The reads on their way that reload() asked for meanwhile (keys of `entries`): made once more when they end. */
const askedAgain = new Set<string>();
/** The reads sent in the code that runs now, before anything else can happen (keys of `entries`). */
const justSent = new Set<string>();
let seq = 0;

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Ends a call without an answer in time, counted from now. */
function startTimer(id: string, w: Waiting): void {
  clearTimeout(w.timer);
  w.timer = setTimeout(() => {
    // Not connected: a read is asked again once connected, and its time counts from then.
    if (w.again && !getAppState().connected) return;
    waiting.delete(id);
    w.resolve({ error: "応答がありませんでした。" });
  }, CALL_MS);
}

onHubMessage((m) => {
  if (m.type !== "plugin.response") return;
  const w = waiting.get(m.requestId);
  if (!w) return;
  waiting.delete(m.requestId);
  clearTimeout(w.timer);
  w.resolve(typeof m.error === "string" ? { error: m.error } : { result: m.result });
});

// The Gasho server forgets the calls of a connection that closed.
onConnected(() => {
  for (const [id, w] of waiting) {
    if (w.again) {
      sendToHub(w.msg);
      startTimer(id, w);
      continue;
    }
    waiting.delete(id);
    clearTimeout(w.timer);
    w.resolve({ error: "Gasho サーバーとの接続が切れたので、結果が分かりません。", unknown: true });
  }
});

/** Calls a method of a plugin's daemon part once. `again`: a read, which waits for the connection and is asked again. */
export function callPlugin(
  plugin: string,
  t: RequestTarget & { summary?: string },
  again = false,
): Promise<{ result?: unknown; error?: string; unknown?: true }> {
  return new Promise((resolve) => {
    const requestId = `p${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const msg: PluginRequest = {
      type: "plugin.request",
      requestId,
      plugin,
      machine: t.machine,
      method: t.method,
      ...(t.sessionId !== undefined ? { sessionId: t.sessionId } : {}),
      ...(t.params !== undefined ? { params: t.params } : {}),
      ...(t.summary ? { summary: t.summary } : {}),
    };
    const w: Waiting = { msg, resolve, again };
    waiting.set(requestId, w);
    startTimer(requestId, w);
    if (!sendToHub(msg) && !again) {
      waiting.delete(requestId);
      clearTimeout(w.timer);
      resolve({ error: "Gasho サーバーにつながっていません。" });
    }
  });
}

const keyOf = (plugin: string, t: RequestTarget): string => JSON.stringify([plugin, t.machine, t.sessionId ?? "", t.method, t.params ?? null]);

/**
 * Reads, unless the same read is on its way. `asked`: by reload(), which may follow a change that read does not have yet,
 * so it is made once more when it ends. Not when it was only just sent: the parts of a screen that share a read all call
 * reload() after one change.
 */
function load(plugin: string, t: RequestTarget, key: string, asked = false): void {
  const cur = entries.get(key);
  if (cur?.loading) {
    if (asked && !justSent.has(key)) askedAgain.add(key);
    return;
  }
  entries.set(key, { ...cur, loading: true, error: undefined });
  justSent.add(key);
  queueMicrotask(() => justSent.delete(key));
  emit();
  void callPlugin(plugin, t, true).then((r) => {
    entries.set(key, settle(entries.get(key), r, Date.now()));
    if (askedAgain.delete(key)) load(plugin, t, key);
    else emit();
  });
}

/** useRequest of plugin `plugin`. */
export function useRequestFor<T>(plugin: string, target: RequestTarget | undefined, opts: RequestOptions = {}): RequestState<T> {
  const key = target ? keyOf(plugin, target) : undefined;
  const entry = useSyncExternalStore(subscribe, () => (key ? entries.get(key) : undefined));
  const targetRef = useRef(target);
  targetRef.current = target;
  const { staleSeconds, refreshSeconds } = opts;

  useEffect(() => {
    const t = targetRef.current;
    if (!key || !t) return;
    if (wantsRead(entries.get(key), staleSeconds, Date.now())) load(plugin, t, key);
  }, [plugin, key, staleSeconds]);

  useEffect(() => {
    if (!key || !refreshSeconds || refreshSeconds <= 0) return;
    const timer = setInterval(() => {
      const t = targetRef.current;
      if (t && document.visibilityState === "visible") load(plugin, t, key);
    }, refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [plugin, key, refreshSeconds]);

  const reload = useCallback(() => {
    const t = targetRef.current;
    if (key && t) load(plugin, t, key, true);
  }, [plugin, key]);

  return {
    data: entry?.data as T | undefined,
    error: entry?.error,
    // Asked for but not read yet: loading (the effect calls once the part is on screen).
    loading: entry ? entry.loading : key !== undefined,
    at: entry?.at,
    reload,
  };
}
