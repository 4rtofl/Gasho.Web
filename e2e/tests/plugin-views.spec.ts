// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The views of plugins' daemon parts of plugin API 2 (the Beta feature wasm-plugins, 4rtofl/Gasho.Epic#1175): where
// gasho-daemon runs a plugin's component, the screen draws the bubble over the text selected in an answer from the tree
// the component answers plugin.view.render with, in place of the web part's, sends what is pressed in it
// (plugin.view.event), and draws it anew when told the view changed (plugin.view.invalidate).
//
// The test plays both gasho-hub's part and gasho-daemon's in these: gasho-hub relays them only to a page that says the
// feature, which needs gasho-web 1.110.0 and gasho-daemon 1.110.0 (4rtofl/Gasho.Hub#334), above the versions the tests
// run. So, on the page's connection, it tells the page the feature is enabled and that the plugin e2e-wasm (linked
// before the Gasho server starts, with its web part) runs as a component on the working server, as gasho-hub tells of
// one; and answers the page's plugin.view messages as gasho-daemon would, through gasho-hub, the rest going to gasho-hub.
import type { BrowserContext } from "@playwright/test";
import type { BetaFeature, ClientToHub, HubToClient, PluginContribution, PluginInfo, PluginNode, PluginTree } from "@gasho/protocol";
import { type FakeDaemon, fakeSession, textEntry } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { plugin } from "./plugin-helpers.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const SESSION = "4d1c2b8e-0f3a-4e6b-9c7d-2a5e8f1b3c90";
const FOLDER = "/work/app";
const PLUGIN = "e2e-wasm";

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

/** The bubble of the word-meaning plugin, as its component draws it: a button, and once pressed, the meaning. */
function bubble(meaning: string | undefined): PluginTree {
  const nodes: PluginNode[] = [
    meaning === undefined
      ? { part: { tag: "button", val: { label: "意味を調べる", action: "meaning", style: "ghost", icon: "book-open", disabled: false } }, key: "ask" }
      : { part: { tag: "text", val: { text: meaning, style: "normal", tone: "neutral", selectable: true } }, key: "meaning" },
  ];
  nodes.push({ part: { tag: "stack", val: { direction: "column", gap: "small", align: "stretch", spread: false, children: [0] } } });
  return { nodes };
}

/** What gasho-hub tells of e2e-wasm where gasho-daemon runs its component: its `wasm`, and `wasm` on that machine. */
function asComponent(info: PluginInfo, machine: string): PluginInfo {
  if (info.id !== PLUGIN) return info;
  const contribution: PluginContribution = { id: "meaning", label: "意味を調べる", parts: ["app", "daemon"] };
  return {
    ...info,
    manifest: { ...info.manifest, wasm: { api: "2.0", daemon: "daemon.wasm", contributes: { answerSelection: [contribution] } } },
    daemon: { ...info.daemon, [machine]: { state: "running", wasm: true } },
  };
}

interface Views {
  /** The plugin.view messages the page sent, oldest first. */
  sent: ClientToHub[];
}

/**
 * Plays gasho-hub's and gasho-daemon's parts in the views of e2e-wasm on `d`, on every page of the context: the meaning
 * is drawn once the button was pressed.
 */
async function views(context: BrowserContext, d: FakeDaemon): Promise<Views> {
  const out: Views = { sent: [] };
  let meaning: string | undefined;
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
          ...(m.plugins ? { plugins: m.plugins.map((p) => asComponent(p, d.machineId)) } : {}),
          ...(m.type !== "plugins" ? { beta: { channel: "beta", features: [wasmPlugins], concluded: [] } } : {}),
        }),
      );
    });
    ws.onMessage((text) => {
      const m = typeof text === "string" ? (JSON.parse(text) as ClientToHub) : undefined;
      if (!m || !m.type.startsWith("plugin.view.")) return server.send(text);
      out.sent.push(m);
      if (m.type === "plugin.view.render") tell({ type: "plugin.view.tree", requestId: m.requestId, revision: 1, tree: bubble(meaning) });
      if (m.type === "plugin.view.event" && m.instance) {
        const { instance } = m;
        const word = m.event.key === "ask" ? "どうぞ" : "";
        tell({ type: "plugin.view.result", requestId: m.requestId });
        meaning = `「${word}」は、相手に何かを勧めるときの言葉です。`;
        tell({ type: "plugin.view.invalidate", plugin: PLUGIN, machine: d.machineId, instance });
      }
    });
  });
  return out;
}

/** Selects "どうぞ" in Claude's answer. */
const SELECT_DOUZO = `(() => {
  const walker = document.createTreeWalker(document.querySelector("[data-answer]"), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const at = n.nodeValue.indexOf("どうぞ");
    if (at < 0) continue;
    document.getSelection().setBaseAndExtent(n, at, n, at + 3);
    return;
  }
  throw new Error("回答がありません");
})()`;

test.describe("プラグインの API 2 の view", () => {
  test.use({ hubOptions: { plugins: [plugin(PLUGIN)] } });

  test("component を持つプラグインの吹き出しを木で描き、押すと答えを出す", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({
      name: "mac",
      sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })],
      transcripts: { [SESSION]: [textEntry("user", "こんにちは"), textEntry("assistant", "はい、どうぞ。お使いください。")] },
    });
    const seen = await views(context, d);
    await page.goto(`/#/s/${encodeURIComponent(d.machineId)}/${SESSION}`);
    await expect(page.locator("[data-answer]").getByText("はい、どうぞ。お使いください。")).toBeVisible();

    await test.step("回答の文を選ぶと、daemon の part の木で吹き出しを描き、web.js の吹き出しは出さない", async () => {
      await page.evaluate(SELECT_DOUZO);
      const view = page.locator(`[data-gasho-plugin="${PLUGIN}"][data-gasho-view="meaning"]`);
      await expect(view.getByRole("button", { name: "意味を調べる" })).toBeVisible();
      await expect(page.getByText("web の吹き出し")).toHaveCount(0);
      const render = seen.sent.find((m) => m.type === "plugin.view.render");
      expect(render).toMatchObject({
        plugin: PLUGIN,
        machine: d.machineId,
        view: { slot: "answer-selection", id: "meaning", sessionId: SESSION, selectedText: "どうぞ", textBefore: "はい、", textAfter: "。お使いください。" },
      });
      await page.screenshot({ path: test.info().outputPath("bubble.png") });
    });

    await test.step("押すと ui-event を送り、描き直しの知らせで木を求め直して答えを出す", async () => {
      const view = page.locator(`[data-gasho-plugin="${PLUGIN}"][data-gasho-view="meaning"]`);
      await view.getByRole("button", { name: "意味を調べる" }).click();
      await expect(view.getByText("「どうぞ」は、相手に何かを勧めるときの言葉です。")).toBeVisible();
      const event = seen.sent.find((m) => m.type === "plugin.view.event");
      expect(event).toMatchObject({ plugin: PLUGIN, machine: d.machineId, event: { action: "meaning", key: "ask" } });
      expect(seen.sent.filter((m) => m.type === "plugin.view.render")).toHaveLength(2);
      await page.screenshot({ path: test.info().outputPath("meaning.png") });
    });
  });
});
