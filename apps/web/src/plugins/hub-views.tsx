// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of the places that belong to no working server (4rtofl/Gasho.Web#386): a plugin's pages, page panels and
// home tiles, which gasho-plugin.json `wasm.contributes` names. The hub part (hub.wasm, run by gasho-plugin-host beside
// the Gasho server) draws them as trees while the Gasho server says it runs (PluginInfo.hub, in state running); a
// plugin with no hub part draws them in its daemon part, on the working server the person picks or on each
// (`machines`). A page with a label is an item of the sidebar, read from `contributes` without running any code. While
// neither part runs (also with a Gasho server that runs no hub part, and says no PluginInfo.hub), the plugin's web part
// (web.js) draws those places, as before. The sidebar's lists the hub part adds to are plugins/hub-lists.tsx.
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PluginContribution, PluginInfo, PluginPartKind } from "@gasho/protocol";
import { useAppSelector } from "@/lib/store";
import { cn } from "@/lib/utils";
import { contributed } from "./contributed";
import { wasmApiSupported } from "./definition";
import { FullPage, type ViewFrame } from "./tree";
import { OVER_MARGINS } from "./tree/looks";
import { DaemonViewPart, runsComponent, whyStill, type ViewWhere } from "./views";

/** The places of the hub part, by their key in gasho-plugin.json `wasm.contributes`, and their slot (view-context). */
export const HUB_PLACES = {
  page: "page",
  pagePanel: "page-panel",
  homeTile: "home-tile",
  settings: "settings",
} as const;

export type HubPlace = keyof typeof HUB_PLACES;

/** Whether the screen may draw `info`'s views of plugin API 2 at all. */
const usable = (info: PluginInfo) => info.enabled && info.manifest.wasm !== undefined && wasmApiSupported(info.manifest.wasm.api);

/** The plugins whose hub part was seen to run, by their ids. */
const ran = new Set<string>();

/**
 * Whether the Gasho server runs the plugin's hub part, whose views the screen then draws (without `machine`): it says so
 * (PluginInfo.hub) also while the part starts or after it failed, when it answers nothing. One that ran and starts again
 * (gasho-plugin-host ended, or the plugin was updated) is as it was before, so that its views stay on the screen
 * (views.tsx runsComponent does so for a daemon part).
 */
export function hubRuns(info: PluginInfo): boolean {
  const state = usable(info) && info.manifest.wasm?.hub !== undefined ? info.hub?.state : undefined;
  if (state === "running") ran.add(info.id);
  else if (state !== "stopped") ran.delete(info.id);
  return ran.has(info.id);
}

/** The working servers whose gasho-daemon runs the plugin's daemon part as its component, in the order of `machines`. */
export function componentMachines(info: PluginInfo, machines: readonly { id: string }[]): string[] {
  return machines.flatMap((m) => (runsComponent(info, m.id) ? [m.id] : []));
}

/** Who draws a view of a place of the hub part on this screen. */
export type HubDrawer = { part: "hub" } | { part: "daemon"; machines: "pick" | "each" };

/**
 * Who draws the view `c` of `place`: the first of its `parts` this screen can use (it draws no "app"). Its parts are,
 * when not given, the hub part, or the daemon part for a plugin with none (WIT ui-types.view-context.slot). The hub part
 * is used while the Gasho server runs it (hubRuns); the daemon part while a working server runs its component.
 */
export function drawerOf(info: PluginInfo, c: PluginContribution, machines: readonly { id: string }[]): HubDrawer | undefined {
  const wasm = info.manifest.wasm;
  if (!wasm || !usable(info)) return undefined;
  const parts: PluginPartKind[] = c.parts ?? [wasm.hub ? "hub" : "daemon"];
  for (const p of parts) {
    if (p === "hub" && hubRuns(info)) return { part: "hub" };
    if (p === "daemon" && wasm.daemon && componentMachines(info, machines).length > 0) return { part: "daemon", machines: c.machines ?? "pick" };
  }
  return undefined;
}

/** Why nothing draws `view` (of a page or a page's panel) now, of a plugin without a web part (views.tsx whyStill). */
export function whyNoHubView(info: PluginInfo, view: PluginContribution): string | undefined {
  const parts = view.parts ?? [info.manifest.wasm?.hub ? "hub" : "daemon"];
  return whyStill([...(parts.includes("hub") ? [info.hub] : []), ...(parts.includes("daemon") ? Object.values(info.daemon ?? {}) : [])]);
}

export interface HubView {
  info: PluginInfo;
  view: PluginContribution;
  drawer: HubDrawer;
}

/** The views of `place` the plugins draw as trees, in the plugins' order (by name, as their web parts). */
export function useHubViews(place: HubPlace): HubView[] {
  const plugins = useAppSelector((s) => s.plugins);
  const machines = useAppSelector((s) => s.machines);
  return useMemo(
    () =>
      [...plugins]
        .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "ja"))
        .flatMap((info) =>
          contributed(info, place).flatMap((view) => {
            const drawer = drawerOf(info, view, machines);
            return drawer ? [{ info, view, drawer }] : [];
          }),
        ),
    [plugins, machines, place],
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

interface HubViewPartProps {
  view: HubView;
  slot: (typeof HUB_PLACES)[HubPlace];
  params: Record<string, string>;
  /** Told what the view asks of its place (TreeView); of a view on each working server, whether there is any. */
  onFrame?: (frame: ViewFrame | undefined) => void;
}

/**
 * A view of a place of the hub part, drawn by its drawer: the hub part; or the daemon part on the working server picked
 * (one of those that run its component), or on each, under its name.
 */
export function HubViewPart({ view, slot, params, onFrame }: HubViewPartProps) {
  const { info, drawer } = view;
  const where = { slot, id: view.view.id, params };
  const machines = useAppSelector((s) => s.machines);
  const running = useMemo(() => componentMachines(info, machines), [info, machines]);
  const [picked, setPicked] = useState<string>();
  const shown = useRef<string>(undefined);
  const full = useContext(FullPage);
  if (drawer.part === "hub") return <DaemonViewPart info={info} where={where} onFrame={onFrame} />;
  const nameOf = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  if (drawer.machines === "each") return <OnEach info={info} machines={running} nameOf={nameOf} where={where} onFrame={onFrame} />;
  // Until one is picked, the first that is there; it stays the one shown when it goes away, or another comes.
  const stays = [picked, shown.current].find((m) => m !== undefined && running.includes(m));
  const machine = stays ?? running.find((m) => info.daemon?.[m]?.wasm === true) ?? running[0];
  shown.current = machine;
  if (machine === undefined) return null;
  return (
    <div className="flex min-h-0 flex-col gap-3 has-[[data-gasho-fill]]:h-full">
      {running.length > 1 && (
        <label className={cn("flex shrink-0 items-center gap-2 text-xs text-muted-foreground", OVER_MARGINS)}>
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
      <FullPage.Provider value={full && running.length > 1 ? "under" : full}>
        <Picked key={machine} info={info} machine={machine} where={where} onFrame={onFrame} alone={running.length === 1} />
      </FullPage.Provider>
    </div>
  );
}

/** The view on the working server picked. With others to pick (not `alone`), the place is not empty. */
function Picked({ info, machine, where, onFrame, alone }: { info: PluginInfo; machine: string; where: ViewWhere; onFrame: HubViewPartProps["onFrame"]; alone: boolean }) {
  const tell = useCallback((frame: ViewFrame | undefined) => onFrame?.(frame && !alone ? { ...frame, empty: false } : frame), [onFrame, alone]);
  return <DaemonViewPart info={info} machine={machine} where={where} onFrame={onFrame && tell} />;
}

/** The view on each of `machines`, under its name; one that has nothing to show there is left out. */
function OnEach({ info, machines, nameOf, where, onFrame }: { info: PluginInfo; machines: string[]; nameOf: (id: string) => string; where: ViewWhere; onFrame: HubViewPartProps["onFrame"] }) {
  const [empty, setEmpty] = useState<ReadonlySet<string>>(new Set());
  const none = machines.length > 0 && machines.every((m) => empty.has(m));
  useLayoutEffect(() => onFrame?.({ fill: false, empty: none }), [onFrame, none]);
  useLayoutEffect(() => () => onFrame?.(undefined), [onFrame]);
  return (
    // Each is one of several in the page, whose margins stay around them all.
    <FullPage.Provider value={undefined}>
      <div className="flex flex-col gap-4">
        {machines.map((m) => (
          <OnOne key={m} info={info} machine={m} name={nameOf(m)} where={where} empty={empty.has(m)} setEmpty={setEmpty} />
        ))}
      </div>
    </FullPage.Provider>
  );
}

function OnOne({
  info,
  machine,
  name,
  where,
  empty,
  setEmpty,
}: {
  info: PluginInfo;
  machine: string;
  name: string;
  where: ViewWhere;
  empty: boolean;
  setEmpty: (change: (now: ReadonlySet<string>) => ReadonlySet<string>) => void;
}) {
  const onFrame = useCallback(
    (frame: ViewFrame | undefined) =>
      setEmpty((now) => {
        const is = frame?.empty === true;
        if (now.has(machine) === is) return now;
        const next = new Set(now);
        if (is) next.add(machine);
        else next.delete(machine);
        return next;
      }),
    [machine, setEmpty],
  );
  return (
    <section hidden={empty} className={empty ? undefined : "flex flex-col gap-2"}>
      <h2 className="text-sm font-medium text-muted-foreground">{name}</h2>
      <DaemonViewPart info={info} machine={machine} where={where} onFrame={onFrame} ownHead />
    </section>
  );
}
