// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of the places that belong to no working server (4rtofl/Gasho.Web#386): a plugin's pages, page panels and
// home tiles, which gasho-plugin.json `wasm.contributes` names. The hub part (hub.wasm, run by gasho-plugin-host beside
// the Gasho server) draws them as trees while the Gasho server says it runs (PluginInfo.hub); a plugin with no hub part
// draws them in its daemon part, on the working server the person picks or on each (`machines`). A page with a label is
// an item of the sidebar, read from `contributes` without running any code. While the Beta feature wasm-plugins is off,
// and while neither part runs, the plugin's web part (web.js) draws those places, as before. The sidebar's lists the
// hub part adds to are plugins/hub-lists.tsx.
import { useMemo, useState } from "react";
import type { PluginContribution, PluginInfo, PluginPartKind } from "@gasho/protocol";
import { WASM_PLUGINS } from "@/lib/beta";
import { useAppSelector, useBetaFeature } from "@/lib/store";
import { DaemonViewPart, wasmApiSupported } from "./views";

/** The places of the hub part, by their key in gasho-plugin.json `wasm.contributes`, and their slot (view-context). */
export const HUB_PLACES = {
  page: "page",
  pagePanel: "page-panel",
  homeTile: "home-tile",
  settings: "settings",
} as const;

export type HubPlace = keyof typeof HUB_PLACES;

/** Whether the screen may draw `info`'s views of plugin API 2 at all. */
const usable = (info: PluginInfo, betaOn: boolean) => betaOn && info.enabled && info.manifest.wasm !== undefined && wasmApiSupported(info.manifest.wasm.api);

/** Whether the Gasho server runs the plugin's hub part, whose views the screen then draws (without `machine`). */
export function hubRuns(info: PluginInfo, betaOn: boolean): boolean {
  return usable(info, betaOn) && info.manifest.wasm?.hub !== undefined && info.hub !== undefined;
}

/** The working servers whose gasho-daemon runs the plugin's daemon part as its component, in the order of `machines`. */
export function componentMachines(info: PluginInfo, machines: readonly { id: string }[]): string[] {
  return machines.flatMap((m) => (info.daemon?.[m.id]?.wasm === true ? [m.id] : []));
}

/** Who draws a view of a place of the hub part on this screen. */
export type HubDrawer = { part: "hub" } | { part: "daemon"; machines: "pick" | "each" };

/**
 * Who draws the view `c` of `place`: the first of its `parts` this screen can use (it draws no "app"). Its parts are,
 * when not given, the hub part, or the daemon part for a plugin with none (WIT ui-types.view-context.slot). The hub part
 * is used while the Gasho server runs it; the daemon part while a working server runs its component.
 */
export function drawerOf(info: PluginInfo, c: PluginContribution, betaOn: boolean, machines: readonly { id: string }[]): HubDrawer | undefined {
  const wasm = info.manifest.wasm;
  if (!wasm || !usable(info, betaOn)) return undefined;
  const parts: PluginPartKind[] = c.parts ?? [wasm.hub ? "hub" : "daemon"];
  for (const p of parts) {
    if (p === "hub" && hubRuns(info, betaOn)) return { part: "hub" };
    if (p === "daemon" && wasm.daemon && componentMachines(info, machines).length > 0) return { part: "daemon", machines: c.machines ?? "pick" };
  }
  return undefined;
}

export interface HubView {
  info: PluginInfo;
  view: PluginContribution;
  drawer: HubDrawer;
}

/** The views of `place` the plugins draw as trees, in the plugins' order (by name, as their web parts). */
export function useHubViews(place: HubPlace): HubView[] {
  const on = useBetaFeature(WASM_PLUGINS);
  const plugins = useAppSelector((s) => s.plugins);
  const machines = useAppSelector((s) => s.machines);
  return useMemo(
    () =>
      [...plugins]
        .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"))
        .flatMap((info) =>
          (info.manifest.wasm?.contributes?.[place] ?? []).flatMap((view) => {
            const drawer = drawerOf(info, view, on, machines);
            return drawer ? [{ info, view, drawer }] : [];
          }),
        ),
    [plugins, machines, place, on],
  );
}

/** The plugins whose views draw `place` as trees: their web parts leave that place to them. */
export function useHubTreePlugins(place: HubPlace): ReadonlySet<string> {
  const views = useHubViews(place);
  return useMemo(() => new Set(views.map((v) => v.info.id)), [views]);
}

/** The view `id` of `place` of the plugin, when a tree draws it. */
export function useHubView(place: HubPlace, plugin: string, id: string): HubView | undefined {
  return useHubViews(place).find((v) => v.info.id === plugin && v.view.id === id);
}

/** The items of the sidebar the plugins' pages with a label make (a plugin's web part's items go while they show). */
export function useHubSidebarItems(): HubView[] {
  return useHubViews("page").filter((v) => v.view.label !== undefined);
}

/**
 * A view of a place of the hub part, drawn by its drawer: the hub part; or the daemon part on the working server picked
 * (one of those that run its component), or on each, under its name.
 */
export function HubViewPart({ view, slot, params }: { view: HubView; slot: (typeof HUB_PLACES)[HubPlace]; params: Record<string, string> }) {
  const { info, drawer } = view;
  const where = { slot, id: view.view.id, params };
  const machines = useAppSelector((s) => s.machines);
  const running = useMemo(() => componentMachines(info, machines), [info, machines]);
  const [picked, setPicked] = useState<string>();
  if (drawer.part === "hub") return <DaemonViewPart key={JSON.stringify([slot, view.view.id, params])} info={info} where={where} />;
  const nameOf = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  if (drawer.machines === "each") {
    return (
      <div className="flex flex-col gap-4">
        {running.map((m) => (
          <section key={m} className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">{nameOf(m)}</h2>
            <DaemonViewPart key={JSON.stringify([m, slot, view.view.id, params])} info={info} machine={m} where={where} />
          </section>
        ))}
      </div>
    );
  }
  const machine = picked !== undefined && running.includes(picked) ? picked : running[0];
  if (machine === undefined) return null;
  return (
    <div className="flex flex-col gap-3">
      {running.length > 1 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          working server
          <select
            aria-label="working server"
            value={machine}
            onChange={(e) => setPicked(e.currentTarget.value)}
            className="rounded-lg border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-border-hover"
          >
            {running.map((m) => (
              <option key={m} value={m}>
                {nameOf(m)}
              </option>
            ))}
          </select>
        </label>
      )}
      <DaemonViewPart key={JSON.stringify([machine, slot, view.view.id, params])} info={info} machine={machine} where={where} />
    </div>
  );
}
