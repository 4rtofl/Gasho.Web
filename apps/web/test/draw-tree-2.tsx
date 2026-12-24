// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Draws trees of revision 2 for the tests, with a clock the test moves (tick), and keeps the ui-events they send.
import { act, render } from "@testing-library/react";
import type { PluginInfo, PluginTree2, PluginUiEvent } from "@gasho/protocol";
import { vi } from "vitest";
import { PluginScope } from "@/plugins/parts";
import { TreeView, type TreeHost } from "@/plugins/tree";

export const plugin = (permissions: PluginInfo["manifest"]["permissions"] = ["session.input", "terminal"]): PluginInfo => ({
  id: "wasm-demo",
  manifest: { id: "wasm-demo", name: "Wasm デモ", version: "1.0.0", api: "1.21", permissions, wasm: { api: "2.2", daemon: "daemon.wasm" } },
  dev: false,
  enabled: true,
  hash: "h1",
  values: {},
  shared: {},
});

export const HOST: TreeHost = { plugin: "wasm-demo", view: "main" };

/** Lets `ms` pass, with what is due by then and what follows from it. */
export async function tick(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

type Handler = (event: PluginUiEvent) => void | Promise<void>;

/**
 * Draws `tree`. `sent`: the events so far. `again` draws another tree of the same view. `scoped`: in the plugin's scope
 * (needed by Gasho's own parts, after connectHub).
 */
export function draw2(tree: PluginTree2, { handle, host = HOST, scoped = false }: { handle?: Handler; host?: TreeHost; scoped?: boolean } = {}) {
  const sent: PluginUiEvent[] = [];
  let answer = handle;
  const onEvent = (event: PluginUiEvent) => {
    sent.push(event);
    return answer?.(event);
  };
  const of = (t: PluginTree2) => {
    const view = <TreeView tree={t} revision={2} host={host} onEvent={onEvent} />;
    return scoped ? <PluginScope id="wasm-demo">{view}</PluginScope> : view;
  };
  const drawn = render(of(tree));
  return {
    ...drawn,
    sent,
    again: (t: PluginTree2) => drawn.rerender(of(t)),
    answer: (h: Handler | undefined) => {
      answer = h;
    },
  };
}

/** An answer a test gives when it is ready. */
export function later(): { handle: Handler; ok: () => Promise<void>; fail: (why: string) => Promise<void> } {
  let resolve: () => void = () => {};
  let reject: (e: Error) => void = () => {};
  return {
    handle: () =>
      new Promise<void>((yes, no) => {
        resolve = yes;
        reject = no;
      }),
    ok: () => act(async () => resolve()),
    fail: (why) => act(async () => reject(new Error(why))),
  };
}

export const action = (val: string) => ({ tag: "action" as const, val });
