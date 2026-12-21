// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins' hub parts of plugin API 2 (the Beta feature wasm-plugins, 4rtofl/Gasho.Epic#1176): where the
// Gasho server runs a plugin's hub part (PluginInfo.hub), the sidebar has the items of the pages with a label in
// gasho-plugin.json `wasm.contributes`, the page is drawn from the tree the hub part answers plugin.view.render with,
// what is pressed in it goes to the hub part (plugin.view.event without a machine), and the sidebar's sessions are in
// the groups of the tree it answers plugin.view.contributions with, drawn as Gasho's own rows; the web part's item,
// page and list are left out.
//
// The test plays gasho-hub's part in these, and its hub part's (gasho-plugin-host's): the Go gasho-hub of the tests
// has no gasho-plugin-host yet (4rtofl/Gasho.Hub#335, 4rtofl/Gasho.Daemon#345, which test that way themselves). So, on
// the page's connection, it tells the page the feature is enabled and that the plugin e2e-hub (linked before the Gasho
// server starts, with its web part) has a hub part the Gasho server runs, as gasho-hub tells of one; and answers the
// page's plugin.view messages without a machine as gasho-hub would with the hub part's answers, the rest going to
// gasho-hub. What it says is typed by the protocol, so that a change of the protocol's shape shows in the typecheck.
import type { BrowserContext } from "@playwright/test";
import type { BetaFeature, ClientToHub, HubToClient, PluginInfo, PluginNode, PluginTree } from "@gasho/protocol";
import { type FakeDaemon, fakeSession } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { plugin, sidebar } from "./plugin-helpers.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const SESSION_A = "6a2f0c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const SESSION_B = "7b3e1d2f-4c5e-4f60-9b0c-1d2e3f4a5b6c";
const PLUGIN = "e2e-hub";

const wasmPlugins: BetaFeature = {
  id: "wasm-plugins",
  name: "wasm のプラグイン",
  description: "",
  epic: "4rtofl/Gasho.Epic#1175",
  status: "trial",
  default: true,
  requires: {},
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
};

/** The page of the hub part: how many times its button was pressed, and the button. */
function page(pressed: number): PluginTree {
  const nodes: PluginNode[] = [
    { part: { tag: "text", val: { text: `押した回数は ${pressed} 回`, style: "normal", tone: "neutral", selectable: false } }, key: "count" },
    { part: { tag: "button", val: { label: "数える", action: "count", style: "primary", disabled: false } }, key: "press" },
    { part: { tag: "stack", val: { direction: "column", gap: "small", align: "start", spread: false, children: [0, 1] } } },
  ];
  return { nodes };
}

/** The sidebar's sessions in the hub part's group: B, then A. */
function categories(machine: string): PluginTree {
  const nodes: PluginNode[] = [
    { part: { tag: "session-item", val: { machine, sessionId: SESSION_B } } },
    { part: { tag: "session-item", val: { machine, sessionId: SESSION_A } } },
    { part: { tag: "group", val: { id: `${machine}/work`, title: "hub の見出し", collapsed: false, children: [0, 1] } }, key: "work" },
    { part: { tag: "stack", val: { direction: "column", gap: "none", align: "stretch", spread: false, children: [2] } } },
  ];
  return { nodes };
}

/** What gasho-hub tells of e2e-hub while it runs its hub part: its `wasm`, and `hub`. */
function withHubPart(info: PluginInfo): PluginInfo {
  if (info.id !== PLUGIN) return info;
  return {
    ...info,
    manifest: {
      ...info.manifest,
      wasm: {
        api: "2.0",
        hub: "hub.wasm",
        contributes: {
          page: [{ id: "count", label: "数える", icon: "list" }],
          sessionCategories: [{ id: "session-categories", hideSessionTabs: true }],
        },
      },
    },
    hub: { state: "running" },
  };
}

interface Views {
  /** The plugin.view messages the page sent, oldest first. */
  sent: ClientToHub[];
}

/** Plays gasho-hub's and the hub part's parts in the views of e2e-hub, on every page of the context. */
async function views(context: BrowserContext, d: FakeDaemon): Promise<Views> {
  const out: Views = { sent: [] };
  let pressed = 0;
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    const tell = (m: HubToClient) => ws.send(JSON.stringify(m));
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; plugins?: PluginInfo[] };
      if (m.type !== "snapshot" && m.type !== "beta" && m.type !== "plugins") return ws.send(text);
      ws.send(
        JSON.stringify({
          ...m,
          ...(m.plugins ? { plugins: m.plugins.map(withHubPart) } : {}),
          ...(m.type !== "plugins" ? { beta: { channel: "beta", features: [wasmPlugins], concluded: [] } } : {}),
        }),
      );
    });
    ws.onMessage((text) => {
      const m = typeof text === "string" ? (JSON.parse(text) as ClientToHub) : undefined;
      if (!m || !m.type.startsWith("plugin.view.")) return server.send(text);
      out.sent.push(m);
      if (m.type === "plugin.view.render") tell({ type: "plugin.view.tree", requestId: m.requestId, revision: 1, tree: page(pressed) });
      if (m.type === "plugin.view.contributions" && m.place === "session-categories") {
        tell({ type: "plugin.view.tree", requestId: m.requestId, revision: 1, tree: categories(d.machineId) });
      }
      if (m.type === "plugin.view.event" && m.instance) {
        pressed += 1;
        tell({ type: "plugin.view.result", requestId: m.requestId });
        tell({ type: "plugin.view.invalidate", plugin: PLUGIN, instance: m.instance });
      }
    });
  });
  return out;
}

test.describe("プラグインの API 2 の hub の part の view", () => {
  test.use({ hubOptions: { plugins: [plugin(PLUGIN)] } });

  test("hub の part を持つプラグインのページとサイドバーの一覧を木で描き、押せる", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({
      name: "mac",
      sessions: [fakeSession({ sessionId: SESSION_A, cwd: "/work/a", name: "作業 A" }), fakeSession({ sessionId: SESSION_B, cwd: "/work/b", name: "作業 B" })],
    });
    const seen = await views(context, d);
    await page.goto("/#/");

    await test.step("サイドバーに、contributes のページの項目と、hub の part の見出しでセッションが並ぶ", async () => {
      const nav = await sidebar(page);
      await expect(nav.getByRole("button", { name: "数える" })).toBeVisible();
      await expect(nav.getByText("hub の見出し")).toBeVisible();
      await expect(nav.getByRole("button", { name: /作業 B/ })).toBeVisible();
      await expect(nav.getByRole("button", { name: /作業 A/ })).toBeVisible();
      // The web part's item and list are not there.
      await expect(nav.getByRole("button", { name: "web の一覧" })).toHaveCount(0);
      await expect(nav.getByText("web のすべて")).toHaveCount(0);
      const asked = seen.sent.find((m) => m.type === "plugin.view.contributions");
      expect(asked).toMatchObject({ plugin: PLUGIN, place: "session-categories" });
      expect(asked && "machine" in asked).toBe(false);
      await page.screenshot({ path: test.info().outputPath("sidebar.png") });
    });

    await test.step("サイドバーの項目を押すと hub の part のページの木を描き、ボタンを押すと hub の part に届いて描き直す", async () => {
      const nav = await sidebar(page);
      await nav.getByRole("button", { name: "数える" }).click();
      await expect(page).toHaveURL(/#\/p\/e2e-hub\/count$/);
      const view = page.locator(`[data-gasho-plugin="${PLUGIN}"][data-gasho-view="count"]`);
      await expect(view.getByText("押した回数は 0 回")).toBeVisible();
      await expect(page.getByText("web のページ")).toHaveCount(0);
      const render = seen.sent.find((m) => m.type === "plugin.view.render");
      expect(render).toMatchObject({ plugin: PLUGIN, view: { slot: "page", id: "count" } });
      expect(render && "machine" in render).toBe(false);

      await view.getByRole("button", { name: "数える" }).click();
      await expect(view.getByText("押した回数は 1 回")).toBeVisible();
      const event = seen.sent.find((m) => m.type === "plugin.view.event");
      expect(event).toMatchObject({ plugin: PLUGIN, event: { action: "count", key: "press" } });
      expect(event && "machine" in event).toBe(false);
      await page.screenshot({ path: test.info().outputPath("page.png") });
    });

    await test.step("サイドバーの一覧のセッションを押すと、そのセッションが開く", async () => {
      const nav = await sidebar(page);
      await nav.getByRole("button", { name: /作業 B/ }).click();
      await expect(page).toHaveURL(new RegExp(`#/s/${encodeURIComponent(d.machineId)}/${SESSION_B}$`));
    });
  });
});
