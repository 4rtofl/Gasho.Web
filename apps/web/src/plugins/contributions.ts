// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What plugins put in the lists of Gasho's own (WIT ui.contributions): asked for by its place, with the session or the
// worktree it is for, again when the plugin says that it changed (plugin.view.refresh), when what it is told changed,
// and when the connection, or the working server, comes back. While the working server is away, or the hub part starts
// again, the last one stays, also when what was asked of it then failed; so it does while the page is out of sight,
// which asks for none (a plugin may read from the network for each), and once when it is seen again.
import { useEffect, useMemo, useState } from "react";
import type { PluginAnyTree, PluginInfo } from "@gasho/protocol";
import { onConnected, onHubMessage } from "@/lib/store";
import { appInfoOf, useAppInfoKey, usePageSeen, useRelays22 } from "./app-info";
import { ask, newId, onMachine, Origin } from "./origin";
import { TREE_MS, useComponentThere, useReturns, useSessionKey, useWhyAway } from "./views";

export interface ContributionPlace {
  place: string;
  /** The working server whose daemon part gives it; none for the hub part. */
  machine?: string;
  sessionId?: string;
  worktree?: string;
}

/** A tree of the plugin for the place, and the revision of its parts; `error` when none came. */
export interface Contribution {
  tree?: PluginAnyTree;
  revision?: number;
  error?: string;
}

export function useContribution(info: PluginInfo, { place, machine, sessionId, worktree }: ContributionPlace): Contribution & { origin: Origin; offline: boolean; away: string; returns: number } {
  const plugin = info.id;
  const full = useRelays22();
  const app = useAppInfoKey(info);
  const session = useSessionKey(machine, sessionId);
  const there = useComponentThere(info, machine);
  const away = useWhyAway(info, machine);
  const { returns, came } = useReturns();
  const seen = usePageSeen();
  const origin = useMemo(
    () => new Origin({ plugin, place, ...onMachine(machine), ...(sessionId !== undefined ? { sessionId } : {}), ...(worktree !== undefined ? { worktree } : {}) }),
    [plugin, place, machine, sessionId, worktree],
  );
  // Another version of the hub part may give others; a working server's says so itself (plugin.view.refresh).
  const version = machine === undefined ? info.hash : undefined;
  // `error`: why none came, the last time; the tree is then the one before.
  const [got, setGot] = useState<Contribution>({});
  // What waited for an answer is told that the part ended before the page is: that is no answer of the plugin's.
  if (!there && got.error !== undefined && got.tree) setGot({ tree: got.tree, revision: got.revision! });
  useEffect(() => origin.show(), [origin]);
  useEffect(() => {
    if (!there || !seen) return;
    let asked = 0;
    let live = true;
    const read = async () => {
      const n = ++asked;
      const { plugin: _, instance: __, ...at } = origin.at;
      // Without the connection the last one stays: it is asked for again once there is one.
      const lost = Symbol();
      const r = await ask({ type: "plugin.view.contributions", requestId: newId("c"), plugin, ...at, place: origin.at.place!, app: appInfoOf(app, full) }, "plugin.view.tree", TREE_MS).catch(() => lost);
      if (typeof r === "symbol" || !live || n !== asked) return;
      if (r?.tree) {
        setGot({ tree: r.tree, revision: r.revision ?? 1 });
        came();
      } else setGot(({ error: _, ...last }) => ({ ...last, error: r?.error ?? "プラグインの一覧が届きませんでした。" }));
    };
    void read();
    const stop = onHubMessage((m) => {
      if (m.type === "plugin.view.refresh" && m.plugin === plugin && m.machine === machine) void read();
    });
    const stopConnected = onConnected(() => void read());
    return () => {
      live = false;
      stop();
      stopConnected();
    };
  }, [origin, plugin, machine, there, seen, app, full, session, came, version]);
  return { ...(got.error !== undefined ? { error: got.error } : got), origin, offline: !there, away, returns };
}
