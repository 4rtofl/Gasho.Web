// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The places of plugin API 2.2 (4rtofl/Gasho.Web#443) as a real screen lays them out, which the test DOM of
// apps/web/test does not: a page, a panel and a worktree's screen as high as there is room for, a page that stays where
// it is scrolled when its params change, and a home tile that takes no room while its tree is empty.
//
// The test plays gasho-hub's part, and those of the plugin's hub part and daemon part, as plugin-hub-views.spec.ts does.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { ClientToHub, HubToClient, PluginContribution, PluginInfo, PluginNode2, PluginPart2, PluginTree2 } from "@gasho/protocol";
import { fakeSession } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { plugin } from "./plugin-helpers.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const PLUGIN = "e2e-hub";
const SESSION = "0c9d8e7f-6a5b-4c3d-8e2f-1a0b9c8d7e6f";
const FOLDER = "/work/app";
const WIDE = { width: 1280, height: 800 };
const NARROW_WIDTH = 390;

const text = (t: string): PluginPart2 => ({ tag: "text", val: { text: t, style: "normal", tone: "neutral", selectable: false } });
const column = (children: number[]): PluginPart2 => ({ tag: "stack", val: { direction: "column", gap: "small", align: "stretch", spread: false, children } });

/** `n` lines, in a list that scrolls by itself in a view as high as its place. */
function lines(name: string, n: number, fill: boolean): PluginTree2 {
  const nodes: PluginNode2[] = Array.from({ length: n }, (_, i) => ({ part: text(`${name} ${i + 1}`) }));
  nodes.push({ part: column(nodes.map((_, i) => i)), key: "lines" });
  if (fill) nodes.push({ part: { tag: "scroll", val: { followEnd: false, child: n } }, key: "list" });
  return { nodes, fill };
}
const NOTHING: PluginTree2 = { nodes: [], fill: false };

type Contributes = Record<string, PluginContribution[]>;

/** Plays the Gasho server's and the plugin's parts: the view of each place is what `tree` gives for it. */
async function play(context: BrowserContext, contributes: Contributes, tree: (slot: string, params: Record<string, string>) => PluginTree2, machine?: string): Promise<void> {
  const told = (info: PluginInfo): PluginInfo =>
    info.id !== PLUGIN
      ? info
      : {
          ...info,
          manifest: { ...info.manifest, wasm: { api: "2.2", hub: "hub.wasm", daemon: "daemon.wasm", contributes } },
          hub: { state: "running" },
          ...(machine === undefined ? {} : { daemon: { ...info.daemon, [machine]: { state: "running", wasm: true } } }),
        };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((said) => {
      if (typeof said !== "string") return ws.send(said);
      const m = JSON.parse(said) as { type: string; plugins?: PluginInfo[] };
      if (m.type !== "snapshot" && m.type !== "plugins") return ws.send(said);
      ws.send(JSON.stringify({ ...m, ...(m.plugins ? { plugins: m.plugins.map(told) } : {}) }));
    });
    ws.onMessage((said) => {
      const m = typeof said === "string" ? (JSON.parse(said) as ClientToHub) : undefined;
      if (!m || !m.type.startsWith("plugin.view.")) return server.send(said);
      if (m.type !== "plugin.view.render") return;
      const answer: HubToClient = { type: "plugin.view.tree", requestId: m.requestId, revision: 2, tree: tree(m.view.slot, m.view.params ?? {}) };
      ws.send(JSON.stringify(answer));
    });
  });
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not shown");
  return b;
}
const overflows = (l: Locator) => l.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
const treeOf = (page: Page, view: string) => page.locator(`[data-gasho-plugin="${PLUGIN}"][data-gasho-view="${view}"] [data-gasho-tree]`);

/** The view ends where its place does, `margin` at most from it, and what does not fit scrolls in its list alone. */
async function fills(view: Locator, place: Locator, margin: number): Promise<void> {
  await expect(view).toBeVisible();
  const [v, p] = [await box(view), await box(place)];
  expect(p.y + p.height - (v.y + v.height)).toBeGreaterThanOrEqual(-1);
  expect(p.y + p.height - (v.y + v.height)).toBeLessThanOrEqual(margin);
  expect(await overflows(place)).toBe(false);
  expect(await overflows(view.locator('[data-part="scroll"]'))).toBe(true);
}

test.describe("プラグインの API 2.2 の、画面を出す場所", () => {
  test.use({ hubOptions: { plugins: [plugin(PLUGIN)] }, viewport: WIDE });

  test("layout が full のページは、余白なしで画面の高さいっぱいに出る", async ({ page, context }) => {
    await play(context, { page: [{ id: "wide", label: "広い", layout: "full" }] }, () => lines("行", 120, true));
    await page.goto(`/#/p/${PLUGIN}/wide`);
    const [view, main] = [treeOf(page, "wide"), page.getByRole("main")];
    await fills(view, main, 1);
    const [v, m] = [await box(view), await box(main)];
    expect(v.x).toBeCloseTo(m.x, 0);
    expect(v.y).toBeCloseTo(m.y, 0);
    expect(v.width).toBeCloseTo(m.width, 0);
  });

  test("fill の木は、パネルと worktree の画面でも高さいっぱいになる", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })] });
    await play(context, { sessionPanel: [{ id: "list", label: "一覧" }], worktreeView: [{ id: "board", label: "板" }] }, (slot) => lines(slot, 120, true), d.machineId);
    const machine = encodeURIComponent(d.machineId);
    await page.goto(`/#/s/${machine}/${SESSION}/p/${PLUGIN}/list`);
    const panel = page.getByRole("region", { name: "一覧" });
    await fills(treeOf(page, "list"), panel, 20);
    await page.goto(`/#/w/${machine}/${encodeURIComponent(FOLDER)}/p/${PLUGIN}/board`);
    await fills(treeOf(page, "board"), page.getByRole("main"), 20);
  });

  test("ページの params が変わっても、スクロールの位置は残る", async ({ page, context }) => {
    await play(context, { page: [{ id: "list", label: "一覧" }] }, (_, params) => lines(`${params.n ?? "0"} 組の行`, 120, false));
    await page.goto(`/#/p/${PLUGIN}/list`);
    await page.getByText("0 組の行 90", { exact: true }).scrollIntoViewIfNeeded();
    const main = page.getByRole("main");
    const at = await main.evaluate((el) => el.scrollTop);
    expect(at).toBeGreaterThan(300);
    for (const n of ["1", "2"]) {
      await page.goto(`/#/p/${PLUGIN}/list?n=${n}`);
      await expect(page.getByText(`${n} 組の行 90`, { exact: true })).toBeInViewport();
      expect(await main.evaluate((el) => el.scrollTop)).toBe(at);
    }
    await page.goBack();
    await expect(page.getByText("1 組の行 90", { exact: true })).toBeInViewport();
  });

  test("空の木のタイルは、ホームで場所を取らない", async ({ page, context }) => {
    const tiles = [
      { id: "empty", label: "空のタイル", after: "waiting", size: "stat" as const },
      { id: "some", label: "数のタイル", after: "waiting", size: "stat" as const },
    ];
    let first = true;
    await play(context, { homeTile: tiles }, () => {
      const tree = first ? NOTHING : lines("数", 1, false);
      first = false;
      return tree;
    });
    await page.goto("/#/");
    const main = page.getByRole("main");
    await expect(main.getByText("数 1", { exact: true })).toBeVisible();
    await expect(main.getByText("空のタイル")).toBeHidden();
    // It is beside the tile that comes before both.
    const [before, tile] = [await box(main.getByRole("button", { name: "「確認待ち」を移動" }).locator("..")), await box(main.getByRole("button", { name: "「数のタイル」を移動" }).locator(".."))];
    expect(tile.width).toBeCloseTo(before.width, 0);
  });

  test("パネルの見出しのボタンは、入らなければ次の行に折り返し、題も残る", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })] });
    const headed = (labels: string[]): PluginTree2 => ({
      nodes: [
        ...labels.map((label) => ({ part: { tag: "button" as const, val: { label, style: "secondary" as const, press: { tag: "action" as const, val: "do" }, disabled: false, busy: false } } })),
        { part: { tag: "text", val: { text: "中身", style: "normal", tone: "neutral", selectable: false } } },
      ],
      header: { title: "Pull request の一覧", subtitle: "4rtofl/demo", actions: labels.map((_, i) => i) },
      fill: false,
    });
    const many = ["見出しだけを出す", "5 秒だけ消す", "すべて読み直す", "閉じたものも出す"];
    await play(context, { sessionPanel: [{ id: "list", label: "一覧" }] }, (_, params) => headed(many.slice(0, Number(params.n ?? "1"))), d.machineId);
    for (const width of [NARROW_WIDTH, WIDE.width]) {
      await page.setViewportSize({ width, height: 800 });
      for (const n of [1, 2, 4]) {
        await page.goto(`/#/s/${encodeURIComponent(d.machineId)}/${SESSION}/p/${PLUGIN}/list?n=${n}`);
        const title = page.getByRole("heading", { name: "Pull request の一覧" });
        await expect(page.getByRole("button", { name: many[n - 1]! })).toBeVisible();
        await expect(page.getByRole("button", { name: many[n] ?? "無い" })).toHaveCount(0);
        expect((await box(title)).width, `${width}px ${n}`).toBeGreaterThanOrEqual(90);
        for (const name of many.slice(0, n)) {
          const button = page.getByRole("button", { name });
          const b = await box(button);
          expect(b.x + b.width, `${width}px ${n} ${name}`).toBeLessThanOrEqual(width - 8);
          await expect(button).toBeInViewport({ ratio: 1 });
        }
        // The text of the panel comes under the head, however many lines it has.
        const last = await box(page.getByRole("button", { name: many[n - 1]! }));
        expect((await box(page.getByText("中身", { exact: true }))).y).toBeGreaterThan(last.y + last.height);
        if (n === 1) expect((await box(title)).y + 40).toBeGreaterThan(last.y + last.height);
      }
    }
  });
});
