// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins of plugin API 2.2 for the tests of the places their views show in: what the Gasho server tells of them,
// and what the screen asks for them.
import { waitFor } from "@testing-library/react";
import type { ClientToHub, PluginAnyTree, PluginInfo, ServerInfo } from "@gasho/protocol";
import type { Hub } from "./hub";

/** The Gasho server as it says itself; `wasmApi`: the plugin API 2 it relays. */
export const serverOf = (wasmApi: string | undefined = "2.2"): ServerInfo => ({ version: "0.40.0", update: { canUpdate: false }, ...(wasmApi === undefined ? {} : { wasmApi }) });

type Contributes = Record<string, unknown[]>;
type Manifest = PluginInfo["manifest"];

function plugin(id: string, wasm: object, extra: Partial<PluginInfo>, manifest: Partial<Manifest>): PluginInfo {
  return { id, manifest: { id, name: "道具", version: "1.0.0", api: "1.23", wasm, ...manifest } as Manifest, dev: false, enabled: true, hash: "h1", values: {}, shared: {}, ...extra };
}

/** A plugin with a daemon part, which runs on m1. */
export const daemonKit = (contributes: Contributes, { api = "2.2", id = "kit", ...extra }: Partial<PluginInfo> & { api?: string } = {}, manifest: Partial<Manifest> = {}): PluginInfo =>
  plugin(id, { api, daemon: "daemon.wasm", contributes }, { daemon: { m1: { state: "running", wasm: true } }, ...extra }, manifest);

/** A plugin with a hub part, which runs. */
export const hubKit = (contributes: Contributes, { api = "2.2", id = "kit", ...extra }: Partial<PluginInfo> & { api?: string } = {}, manifest: Partial<Manifest> = {}): PluginInfo =>
  plugin(id, { api, hub: "hub.wasm", contributes }, { hub: { state: "running" }, ...extra }, manifest);

type Sent<T extends ClientToHub["type"]> = Extract<ClientToHub, { type: T }>;
export const sentOf = <T extends ClientToHub["type"]>(hub: { sent: ClientToHub[] }, type: T) => hub.sent.filter((m): m is Sent<T> => m.type === type);
/** The renders asked for the views of a place, oldest first. */
export const rendersOf = (hub: { sent: ClientToHub[] }, slot: string) => sentOf(hub, "plugin.view.render").filter((m) => m.view.slot === slot);
export const readsOf = (hub: { sent: ClientToHub[] }, place: string) => sentOf(hub, "plugin.view.contributions").filter((m) => m.place === place);

/** Waits for the `n`th of what `of` finds, and gives it. */
export async function nth<T>(of: () => T[], n = 1): Promise<T> {
  await waitFor(() => {
    if (of().length < n) throw new Error(`${of().length} of ${n} so far`);
  });
  return of()[n - 1]!;
}

/** Answers what asked for a tree. */
export const give = (hub: Hub, asked: { requestId: string }, tree: PluginAnyTree, revision = 2) => hub.say({ type: "plugin.view.tree", requestId: asked.requestId, revision, tree });

/** The first render of the place, answered with `tree`. */
export async function open(hub: Hub, slot: string, tree: PluginAnyTree, revision = 2) {
  const asked = await nth(() => rendersOf(hub, slot));
  await give(hub, asked, tree, revision);
  return asked;
}
