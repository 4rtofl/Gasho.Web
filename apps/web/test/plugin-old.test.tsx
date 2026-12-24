// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Plugins of the old make (4rtofl/Gasho.Web#446): a web.js, which the screen no longer runs, and no view of a component.
// A Gasho server from before still hands them over, with where their files are.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HubToClient, MachineInfo, PluginInfo, PluginManifest } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { ABSORBED_NOTE } from "@/lib/absorbed-plugins";
import { connectHub, machine, session, type Hub } from "./hub";
import { daemonKit, hubKit, nth, open, readsOf, rendersOf, serverOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

const OLD = "このプラグインは古い作り（web.js）なので、動かせません。新しいバージョンに更新してください。";
const FILES = { js: "/plugins/old/h1/web.js", css: "/plugins/old/h1/web.css" };

/** What was read from the Gasho server, and what was put in the page to be run. */
const fetched: string[] = [];
beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
  fetched.length = 0;
  vi.stubGlobal("fetch", (url: string | URL | Request) => {
    fetched.push(String(url instanceof Request ? url.url : url));
    return Promise.reject(new Error("not in this test"));
  });
});

/** As a Gasho server from before gives a plugin with a web part. */
const withFiles = (info: PluginInfo): PluginInfo => Object.assign(info, { web: FILES });
const old = (manifest: Partial<PluginManifest> = {}, extra: Partial<PluginInfo> = {}): PluginInfo =>
  withFiles({
    id: "old",
    manifest: { id: "old", name: "古い道具", version: "1.0.0", api: "1.30", web: { js: "web.js", css: "web.css" }, ...manifest },
    dev: false,
    enabled: true,
    hash: "h1",
    values: {},
    shared: {},
    ...extra,
  });
/** As a Gasho server that runs none of them either gives one: why in words of its own, nothing of its files. */
const REFUSED = "このプラグインは古い作り（web.js・daemon.js）なので、動かせません。新しいバージョンに更新してください。";
const refused = (id: string, name: string): PluginInfo => ({
  id,
  manifest: { id, name, version: "1.0.0", api: "1.30" },
  dev: false,
  enabled: true,
  error: REFUSED,
  values: {},
  shared: {},
});
/** With a component for its daemon part alone, as git 1.2.0. */
const daemonAlone = () => old({ daemon: { js: "daemon.js" }, wasm: { api: "2.1", daemon: "daemon.wasm", contributes: {} } }, { daemon: { m1: { state: "running", wasm: true } } });

const m1 = (): MachineInfo => machine("m1", [session("s1", { name: "作業", cwd: "/w/s1", worktree: { path: "/w/s1", repo: "/w/repo", branch: "b" } })], { name: "Mac" });
async function start(hash: string, plugins: PluginInfo[], snapshot: object = {}): Promise<Hub> {
  location.hash = hash;
  render(<App />);
  return connectHub({ plugins, machines: [m1()], server: serverOf(), ...snapshot });
}
const settled = () => act(() => new Promise((r) => setTimeout(r, 50)));

// ---- 1. it is not read, and the plugins screen says why ----

test.each([
  ["with a web.js alone", old],
  ["whose component is of the daemon part alone", daemonAlone],
])("1. of a plugin %s, no file is read, and its card says that it needs an update, with the button for it", async (_, make) => {
  const newer = { id: "old", name: "古い道具", version: "2.0.0", api: "2.2", daemon: true, release: "old-v2.0.0", file: "old-2.0.0.tgz", sha256: "", size: 1 };
  await start("#/plugins", [make()], { catalog: { repo: "4rtofl/Gasho.Plugins", checkedAt: 1, plugins: [newer] } });
  await userEvent.click(screen.getByRole("tab", { name: /入れているもの/ }));
  const card = screen.getByRole("button", { name: "古い道具 の詳細を開く" }).closest("li")!;
  expect(card.textContent).toContain(OLD);
  expect(within(card).getByRole("button", { name: /更新/ })).toBeTruthy();
  await settled();
  expect(fetched.filter((u) => u.includes("/plugins/"))).toEqual([]);
  expect(card.textContent).not.toContain("読み込めませんでした");
});

test("1. of one that the Gasho server refuses itself, its words show once", async () => {
  await start("#/plugins", [refused("old", "古い道具")]);
  await userEvent.click(screen.getByRole("tab", { name: /入れているもの/ }));
  const card = screen.getByRole("button", { name: "古い道具 の詳細を開く" }).closest("li")!;
  expect(within(card).getAllByText(/古い作り/).map((e) => e.textContent)).toEqual([REFUSED]);
  await userEvent.click(screen.getByRole("button", { name: "古い道具 の詳細を開く" }));
  expect(within(await screen.findByRole("dialog")).getAllByText(/古い作り/).map((e) => e.textContent)).toEqual([REFUSED]);
});

// ---- 10. its detail ----

test.each([
  ["that the Gasho server refuses, nothing is said of what its manifest leaves out", () => refused("old", "古い道具"), 0],
  ["handed over by a Gasho server from before, both are said", old, 1],
])("10. in the detail of one %s: what it asks of Gasho, and where it runs", async (_, make, said) => {
  await start("#/plugins", [make()]);
  await userEvent.click(screen.getByRole("tab", { name: /入れているもの/ }));
  await userEvent.click(screen.getByRole("button", { name: "古い道具 の詳細を開く" }));
  const detail = within(await screen.findByRole("dialog"));
  for (const text of ["Gasho に頼む操作", "セッションや worktree を操作しません", "動く場所", "画面の中だけ"]) expect(detail.queryAllByText(text)).toHaveLength(said);
});

// ---- how it stands on the working servers (4rtofl/Gasho.Web#447) ----

test.each([
  ["that cannot run", () => old({ daemon: { js: "daemon.js" } }, { daemon: { m1: { state: "running" } } }), "古い道具", 0],
  ["that Gasho took in, whose detail says another thing,", () => old({ id: "pondering", name: "Pondering", daemon: { js: "daemon.js" } }, { id: "pondering", daemon: { m1: { state: "running" } } }), "Pondering", 1],
])("the detail of one %s says how it stands on the working servers or not", async (_, make, name, said) => {
  await start("#/plugins", [make()]);
  await userEvent.click(screen.getByRole("tab", { name: /入れているもの/ }));
  await userEvent.click(screen.getByRole("button", { name: `${name} の詳細を開く` }));
  const detail = within(await screen.findByRole("dialog"));
  expect(detail.queryAllByText(OLD)).toHaveLength(1 - said);
  expect(detail.queryAllByRole("list", { name: "working server ごとの状態" })).toHaveLength(said);
});

// ---- 2. its links ----

test.each([
  ["a page", "#/p/old/list"],
  ["a panel beside a page", "#/p/old/list/p/item"],
  ["a session's panel", "#/s/m1/s1/p/old/item"],
  ["a worktree's screen", "#/w/m1/%2Fw%2Fs1/p/old/board"],
])("2. a link to %s of it says the same", async (_, hash) => {
  await start(hash, [old()]);
  expect((await screen.findAllByText(OLD)).length).toBeGreaterThan(0);
});

// ---- 3. the others ----

test("3. beside one, the views of another plugin's component show as before, also as a Gasho server tells of events", async () => {
  const kit = daemonKit({ sessionPanel: [{ id: "list", label: "一覧" }], sessionHeader: [{ id: "session-header" }] });
  const event = { plugin: "old", machine: "m1", topic: "progress", data: 10 };
  const hub = await start("#/s/m1/s1/p/kit/list", [old(), kit], { pluginEvents: [event] });
  await hub.say({ type: "plugin.event", event } as unknown as HubToClient);
  await open(hub, "session-panel", tree2((t) => t.text("本文")));
  expect(await screen.findByText("本文")).toBeTruthy();
  await nth(() => readsOf(hub, "session-header"));
  expect(screen.queryByText(OLD)).toBeNull();
});

// ---- 6. what its web part left on this device ----

test("6. what web parts kept on this device, also what cannot be read, stands in the way of nothing", async () => {
  const left = { "gasho.plugin.old.view": "{", "gasho.plugin.kit.dense": "not json", "gasho.plugin.kit": "[]", "gasho.plugin.": "null" };
  for (const [k, v] of Object.entries(left)) localStorage.setItem(k, v);
  const kit = hubKit({ page: [{ id: "list", label: "一覧" }] }, {}, { settings: { dense: { label: "つめる", scope: "browser", type: "boolean", default: false } } });
  const hub = await start("#/p/kit/list", [old(), kit]);
  const asked = await open(hub, "page", tree2((t) => t.text("本文")));
  expect(await screen.findByText("本文")).toBeTruthy();
  expect(asked.view.app.settings).toEqual({ dense: false });
  for (const [k, v] of Object.entries(left)) expect(localStorage.getItem(k)).toBe(v);
});

// ---- 7. one with both ----

test("7. of a plugin with a web.js and views of its component, the views show, and nothing asks for an update", async () => {
  const both = withFiles(hubKit({ page: [{ id: "list", label: "一覧" }] }, {}, { web: { js: "web.js" } }));
  const hub = await start("#/p/kit/list", [both]);
  await open(hub, "page", tree2((t) => t.text("本文")));
  expect(await screen.findByText("本文")).toBeTruthy();
  location.hash = "#/plugins";
  await userEvent.click(await screen.findByRole("tab", { name: /入れているもの/ }));
  expect(screen.getByRole("button", { name: "道具 の詳細を開く" })).toBeTruthy();
  expect(screen.queryByText(OLD)).toBeNull();
  await settled();
  expect(fetched.filter((u) => u.includes("/plugins/"))).toEqual([]);
});

// ---- 8. those Gasho took in ----

test.each([
  ["before", () => old({ id: "pondering", name: "Pondering" }, { id: "pondering" })],
  ["now, which refuses it itself", () => refused("pondering", "Pondering")],
])("8. one that Gasho took in is asked to be removed, as before, not to be updated (a Gasho server from %s)", async (_, make) => {
  await start("#/plugins", [make()]);
  await userEvent.click(screen.getByRole("tab", { name: /入れているもの/ }));
  await waitFor(() => expect(screen.getByText(ABSORBED_NOTE)).toBeTruthy());
  expect(screen.queryByText(/古い作り/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Pondering の詳細を開く" }));
  expect(within(await screen.findByRole("dialog")).getByText(ABSORBED_NOTE)).toBeTruthy();
  expect(screen.queryByText(/古い作り/)).toBeNull();
});

// ---- 9. the settings of this device ----

test("9. what was set on this device while the plugin had a web.js is told to its component", async () => {
  // A plugin of its own: what is read of this device is kept as long as the page.
  localStorage.setItem("gasho.plugin.set.dense", "true");
  const settings: PluginManifest["settings"] = { dense: { label: "つめる", scope: "browser", type: "boolean", default: false } };
  const hub = await start("#/p/set/list", [old({ id: "set", name: "道具", settings }, { id: "set" })]);
  expect(rendersOf(hub, "page")).toHaveLength(0);
  await hub.say({ type: "plugins", plugins: [hubKit({ page: [{ id: "list", label: "一覧" }] }, { id: "set", hash: "h2" }, { version: "2.0.0", settings })] });
  expect((await nth(() => rendersOf(hub, "page"))).view.app.settings).toEqual({ dense: true });
});
