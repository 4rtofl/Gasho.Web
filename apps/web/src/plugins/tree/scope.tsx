// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the parts of a view share: what the screen keeps of it (state.ts), how what the person did is sent, and the
// popover they are in.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PluginEventValue, PluginUiEvent } from "@gasho/protocol";
import { addNotice } from "@/lib/notices";
import { getAppState } from "@/lib/store";
import type { TreeNode } from "./nodes";
import type { ViewState } from "./state";

export interface ViewScope {
  state: ViewState;
  /** The revision the tree was given in (upgrade.ts): the few looks of revision 1 that revision 2 changed. */
  revision: number;
  /** Rejects with why it failed, for the person. */
  send: (event: PluginUiEvent) => Promise<void>;
  /** The view is not there to be told now (its working server is away): nothing is pressed or sent. */
  offline: boolean;
  /** Why it is not, while it is offline. */
  away: string | undefined;
  /** How many times what the view was told may have been lost (views.tsx useReturns), and a new tree came after that. */
  returns: number;
}

export const Scope = createContext<ViewScope | undefined>(undefined);

export function useScope(): ViewScope {
  const s = useContext(Scope);
  if (!s) throw new Error("a part of a plugin's tree is drawn outside it");
  return s;
}

/** The popover the parts are in: `done` closes it, once a press or a form in it was done, unless it stays open. */
export const Within = createContext<{ done: () => void }>({ done: () => {} });

export const NONE: PluginEventValue = { tag: "none" };

/** How long what the person did may take before a spinner shows it. */
const SLOW_MS = 300;

export interface Sending {
  /**
   * Sends the event: true once the plugin handled it. While one is on its way, no other is sent (undefined); nothing is
   * while the view is offline (false).
   */
  send: (event: PluginUiEvent) => Promise<boolean | undefined>;
  /** Whether one is on its way, now. */
  going: () => boolean;
  busy: boolean;
  /** Busy for long enough to show it. */
  slow: boolean;
  /** Why the last one failed. */
  error: string | undefined;
  setError: (why: string | undefined) => void;
}

/** No answer came for what was sent: whether it was done is not known. */
export class NoAnswer extends Error {
  constructor(why = "応答がありませんでした。") {
    super(why);
  }
}

/** Tells the person why something of the plugin failed, where no part of a view says so: whose it is comes first. */
export function noticeFailure(plugin: string, why: string): void {
  const name = getAppState().plugins.find((p) => p.id === plugin)?.manifest.name ?? plugin;
  addNotice({ message: `${name}：${why}`, tone: "error" });
}

/**
 * What a part may send: one at a time, with why it failed. That is beside the part, or in a notice once the part is gone.
 * `tells`: it only tells the plugin what shows already (a tab, what is open), so that its failure is no matter by then;
 * nor is that no answer came, which says nothing of what was done.
 */
export function useSend({ tells = false } = {}): Sending {
  const scope = useScope();
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string>();
  const going = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  const send = useCallback(
    async (event: PluginUiEvent) => {
      if (going.current) return undefined;
      if (scope.offline) return false;
      going.current = true;
      if (alive.current) {
        setBusy(true);
        setError(undefined);
      }
      try {
        await scope.send(event);
        return true;
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (alive.current) setError(why);
        else if (!tells && !(e instanceof NoAnswer)) noticeFailure(scope.state.host.plugin, why);
        return false;
      } finally {
        going.current = false;
        if (alive.current) setBusy(false);
      }
    },
    [scope, tells],
  );
  const isGoing = useCallback(() => going.current, []);
  return useMemo(() => ({ send, going: isGoing, busy, slow: busy && slow, error, setError }), [send, isGoing, busy, slow, error]);
}

/**
 * Tells what the person made of a part that shows it already (the tab, whether it is open), one at a time: what they
 * changed it to while one was on its way is told after it, only the last, unless it is the one just told.
 */
export function useTold<T>(tell: (value: T) => Promise<unknown>): (value: T) => void {
  const latest = useRef(tell);
  useLayoutEffect(() => {
    latest.current = tell;
  });
  return useMemo(() => {
    let going = false;
    let last: T;
    const send = async (value: T) => {
      going = true;
      await latest.current(value);
      going = false;
      if (!Object.is(last, value)) void send(last);
    };
    return (value: T) => {
      last = value;
      if (!going) void send(value);
    };
  }, []);
}

/**
 * Calls `then` when the view may be told again, after it was offline, the connection was lost or it was made anew: it may
 * know nothing of what was done meanwhile, or just before.
 */
export function useBack(then: () => void): void {
  const { offline, returns } = useScope();
  const last = useRef({ offline, returns });
  useEffect(() => {
    const back = !offline && (last.current.offline || last.current.returns !== returns);
    if (!offline) last.current = { offline, returns };
    else last.current.offline = true;
    if (back) then();
  }, [offline, returns]);
}

/** Why what the person confirmed while the view went offline was not sent. */
export const notSent = (away: string | undefined): string => `送れませんでした。${away ?? ""}`;

/** The value of a node that is the person's to change, as it shows (state.ts). */
export function useInput<T extends string | boolean>(node: TreeNode): T {
  const { state } = useScope();
  return useSyncExternalStore(
    useCallback((l) => state.subscribe(node.id, l), [state, node.id]),
    () => state.input<T>(node),
  );
}

/** Why the field cannot be sent, as the screen found (state.ts). */
export function useProblem(node: TreeNode): string | undefined {
  const { state } = useScope();
  return useSyncExternalStore(
    useCallback((l) => state.subscribe(node.id, l), [state, node.id]),
    () => state.problem(node.id),
  );
}

/** How the person looks at a node: what is open, the tab; `base` as the plugin gives it. */
export function useLook<T>(node: TreeNode, base: T): [T, (value: T) => void] {
  const { state } = useScope();
  const value = useSyncExternalStore(
    useCallback((l) => state.subscribe(node.id, l), [state, node.id]),
    () => state.look(node.id, base),
  );
  return [value, useCallback((v: T) => state.setLook(node.id, base, v), [state, node.id, base])];
}

/** Why something failed, beside it. */
export function Failure({ error }: { error?: string | undefined }) {
  if (error === undefined) return null;
  return (
    <p role="alert" className="px-1 pt-0.5 text-xs text-red-600 dark:text-red-400">
      {error}
    </p>
  );
}
