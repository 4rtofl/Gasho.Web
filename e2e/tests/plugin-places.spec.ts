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
import { fakeSession, textEntry } from "../harness/index.ts";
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

  test("layout が full のページは、幅の限りなしで画面の高さいっぱいに出て、まわりにふつうのページと同じ余白が付く", async ({ page, context }) => {
    await play(context, { page: [{ id: "wide", label: "広い", layout: "full" }] }, () => lines("行", 120, true));
    await page.goto(`/#/p/${PLUGIN}/wide`);
    const [view, place] = [treeOf(page, "wide"), page.locator('[data-gasho-page="full"]')];
    for (const [width, margin] of [[WIDE.width, 24], [NARROW_WIDTH, 16]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => Math.round((await box(view)).x - (await box(place)).x)).toBe(margin);
      await fills(view, place, margin + 1);
      const [v, p] = [await box(view), await box(place)];
      expect(v.y - p.y).toBeCloseTo(margin, 0);
      expect(p.width - v.width).toBeCloseTo(margin * 2, 0);
      expect(p.y + p.height - (v.y + v.height)).toBeCloseTo(margin, 0);
    }
  });

  test("full のページの根が split なら、並ぶときはそれぞれの側の内側に余白が付いて線で分かれ、狭いときはまわりの余白に戻る", async ({ page, context }) => {
    for (const [i, [narrow, fill]] of ([["side-above", true], ["main-only", true], ["side-below", false]] as const).entries()) {
      const id = `split${i}`;
      await play(context, { page: [{ id, label: "分ける", layout: "full" }] }, () => {
        const nodes: PluginNode2[] = [{ part: text("側の行") }, { part: column([0]), key: "side" }, { part: text("本文の行") }, { part: column([2]), key: "main" }];
        nodes.push({ part: { tag: "split", val: { main: 3, side: 1, sideFirst: true, sideWidth: 300, narrow } }, key: "split" });
        return { nodes, fill };
      });
      await page.setViewportSize(WIDE);
      await page.goto(`/#/p/${PLUGIN}/${id}`);
      const place = page.locator('[data-gasho-page="full"]');
      const [side, main] = [page.locator('[data-part="stack"]', { hasText: "側の行" }).last(), page.locator('[data-part="stack"]', { hasText: "本文の行" }).last()];
      await expect(main).toBeVisible();
      const [p, l, r] = [await box(place), await box(side), await box(main)];
      expect(l.x - p.x).toBeCloseTo(16, 0);
      expect(l.y - p.y).toBeCloseTo(16, 0);
      expect(l.x + l.width).toBeCloseTo(p.x + 300 - 16, 0);
      expect(r.x - (p.x + 300)).toBeGreaterThanOrEqual(16);
      expect(r.x - (p.x + 300)).toBeLessThanOrEqual(17);
      expect(p.x + p.width - (r.x + r.width)).toBeCloseTo(16, 0);
      // The line goes from the top to the bottom, however little there is beside it.
      const pane = page.locator("[data-pane=main]");
      await expect(pane).toHaveCSS("border-left-width", "1px");
      expect((await box(pane)).height).toBeCloseTo(p.height, 0);

      await page.setViewportSize({ width: NARROW_WIDTH, height: 800 });
      await expect(page.locator('[data-part="split"]')).toHaveAttribute("data-narrow", narrow);
      const [q, m] = [await box(place), await box(main)];
      expect(m.x - q.x).toBeCloseTo(16, 0);
      expect(q.width - m.width).toBeCloseTo(32, 0);
      if (narrow === "main-only") {
        await expect(side).toHaveCount(0);
        expect(m.y - q.y).toBeCloseTo(16, 0);
      } else {
        const above = narrow === "side-above" ? await box(side) : m;
        expect(above.y - q.y).toBeCloseTo(16, 0);
      }
      await context.unrouteAll();
      await page.goto("about:blank");
    }
  });

  test("ページの見出しは、題と説明の場所が 256px に満たなくなるとき、ボタンを下の行に回す", async ({ page, context }) => {
    const labels = ["すべて読み直す", "閉じる"];
    const headed: PluginTree2 = {
      nodes: [
        ...labels.map((label) => ({ part: { tag: "button" as const, val: { label, style: "secondary" as const, press: { tag: "action" as const, val: "do" }, disabled: false, busy: false } } })),
        { part: text("中身") },
      ],
      header: { title: "Pull request の一覧", subtitle: "自分が関わる Pull request を、待っている人とチェックの結果で分けて並べます。", icon: { name: "git-pull-request", tone: "neutral" }, back: { tag: "gasho", val: "home" }, actions: [0, 1] },
      fill: false,
    };
    await play(context, { page: [{ id: "plain", label: "ふつう" }, { id: "wide", label: "広い", layout: "full" }] }, () => headed);
    for (const id of ["plain", "wide"]) {
      await page.goto(`/#/p/${PLUGIN}/${id}`);
      const title = page.getByRole("heading", { name: "Pull request の一覧" });
      const button = page.getByRole("button", { name: labels[0]! });
      for (const [width, below] of [[WIDE.width, false], [NARROW_WIDTH, true], [320, true]] as const) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(async () => (await box(button)).y > (await box(title)).y + 24, `${id} ${width}px`).toBe(below);
        const [t, b] = [await box(title), await box(button)];
        if (width !== 320) expect(t.width, `${id} ${width}px`).toBeGreaterThanOrEqual(256);
        // The way back and the icon stay beside the title.
        const back = await box(page.getByRole("link", { name: "戻る" }));
        expect(Math.abs(back.y - t.y), `${id} ${width}px`).toBeLessThan(16);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
      }
    }
  });

  test("ページの見出しは、短い題ならスマホの幅でもボタンを横に残し、長い題でもつぶさない", async ({ page, context }) => {
    const button = (label: string): PluginNode2 => ({ part: { tag: "button", val: { label, style: "secondary", press: { tag: "action", val: "do" }, disabled: false, busy: false } } });
    const headed = (title: string): PluginTree2 => ({ nodes: [button("名前を変える"), { part: text("中身") }], header: { title, back: { tag: "gasho", val: "home" }, actions: [0] }, fill: false });
    await play(context, { page: [{ id: "plain", label: "ふつう" }, { id: "wide", label: "広い", layout: "full" }] }, (_, { title = "" }) => headed(title));
    await page.setViewportSize({ width: NARROW_WIDTH, height: 800 });
    for (const id of ["plain", "wide"]) {
      for (const [title, below] of [["新しい会議", false], ["レビューを頼まれた Pull request と自分の Pull request", true]] as const) {
        await page.goto(`/#/p/${PLUGIN}/${id}?title=${encodeURIComponent(title)}`);
        const heading = page.getByRole("heading", { name: title });
        await expect(heading).toBeVisible();
        const [t, b] = [await box(heading), await box(page.getByRole("button", { name: "名前を変える" }))];
        if (below) {
          expect(b.y, `${id} ${title}`).toBeGreaterThanOrEqual(t.y + t.height);
          expect(b.x, `${id} ${title}`).toBeLessThan(40);
          // The title has the whole line, not 256px of it.
          expect(t.width, `${id} ${title}`).toBeGreaterThan(300);
        } else expect(Math.abs(b.y + b.height / 2 - (t.y + t.height / 2)), `${id} ${title}`).toBeLessThan(6);
      }
    }
  });

  test("セッションの横のパネルの見出しで、プラグインのボタンと「✕」の上がそろう", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })] });
    const headed: PluginTree2 = {
      nodes: [{ part: { tag: "button", val: { label: "読み直す", style: "secondary", press: { tag: "action", val: "do" }, disabled: false, busy: false } } }, { part: text("中身") }],
      header: { title: "変更", subtitle: "feat/1-a", actions: [0] },
      fill: false,
    };
    await play(context, { sessionPanel: [{ id: "list", label: "変更" }] }, () => headed, d.machineId);
    await page.goto(`/#/s/${encodeURIComponent(d.machineId)}/${SESSION}/p/${PLUGIN}/list`);
    const panel = page.getByRole("region", { name: "変更" });
    await expect(panel.getByRole("button", { name: "読み直す" })).toBeVisible();
    const [button, close] = [await box(panel.getByRole("button", { name: "読み直す" })), await box(panel.getByRole("button", { name: "閉じる" }))];
    expect(Math.abs(button.y - close.y)).toBeLessThanOrEqual(1);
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

  test("広い画面の入力欄は、会話と同じ 768px までの幅で中央に置き、狭い画面では幅いっぱいになる", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })], transcripts: { [SESSION]: [textEntry("user", "こんにちは"), textEntry("assistant", "はい、どうぞ。会話と入力欄の左右の端がそろいます。".repeat(8))] } });
    const session = { machine: d.machineId, sessionId: SESSION };
    await play(context, { page: [{ id: "chat", label: "会話", layout: "full" }] }, () => ({
      nodes: [{ part: { tag: "transcript", val: session } }, { part: { tag: "message-input", val: { session, pickers: false, autofocus: false } } }, { part: column([0, 1]) }],
      fill: true,
    }));
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto(`/#/p/${PLUGIN}/chat`);
    const [view, talk, input] = [treeOf(page, "chat"), page.locator('[data-part="transcript"] .chat-text'), page.locator('[data-part="message-input"]')];
    await expect(input.getByRole("textbox")).toBeVisible();
    for (const [width, most] of [[1920, 768], [NARROW_WIDTH, NARROW_WIDTH - 32]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => Math.round((await box(input)).width)).toBe(most);
      const [v, t, i] = [await box(view), await box(talk), await box(input)];
      expect(i.x + i.width / 2).toBeCloseTo(v.x + v.width / 2, 0);
      // With no more room than that, the conversation has a margin of its own. It leaves its scrollbar out of its middle.
      if (width > most + 100) expect(Math.abs(i.x - t.x)).toBeLessThanOrEqual(8);
      await page.screenshot({ path: test.info().outputPath(`chat-${width}.png`) });
    }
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

  test("セッションのパネルの一覧から 1 件か別のパネルを開いて「戻る」と一覧に戻り、ヘッダーのボタンは履歴を増やさない", async ({ page, hub, context }) => {
    const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: FOLDER, name: "作業" })] });
    const link = (label: string, id: string, params: [string, string][]): PluginPart2 => ({ tag: "button", val: { label, style: "secondary", press: { tag: "open", val: { tag: "panel", val: { id, params } } }, disabled: false, busy: false } });
    const list = [link("17 番を開く", "issues", [["number", "17"]]), link("PR を開く", "pulls", [])];
    await play(
      context,
      { sessionPanel: [{ id: "issues", label: "Issue" }, { id: "pulls", label: "PR" }] },
      (_, params) => ({ nodes: params.number ? [{ part: link(`${params.number} 番の中身`, "issues", [["number", params.number]]) }] : [...list.map((part) => ({ part })), { part: column([0, 1]) }], fill: false }),
      d.machineId,
    );
    const session = `/#/s/${encodeURIComponent(d.machineId)}/${SESSION}`;
    const steps = () => page.evaluate("history.length");
    for (const width of [WIDE.width, NARROW_WIDTH]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(session);
      await page.goto(`${session}/p/${PLUGIN}/issues`);
      const one = page.getByRole("link", { name: "17 番の中身" });
      await page.getByRole("link", { name: "17 番を開く" }).click();
      await expect(one).toHaveAttribute("aria-current", "true");
      // What is open already takes no step more.
      const length = await steps();
      await one.click();
      expect(await steps()).toBe(length);
      await page.goBack();
      await expect(page.getByRole("link", { name: "17 番を開く" })).toBeVisible();
      await page.getByRole("link", { name: "PR を開く" }).click();
      await expect(page).toHaveURL(new RegExp(`/p/${PLUGIN}/pulls$`));
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/p/${PLUGIN}/issues$`));
    }
    await page.setViewportSize(WIDE);
    const length = await steps();
    for (const [label, id] of [["PR", "pulls"], ["Issue", "issues"]] as const) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/p/${PLUGIN}/${id}$`));
    }
    expect(await steps()).toBe(length);
  });

  test("下端に付いていくリストは、下の欄が出て枠が縮んでも下端のままで、上へ動かしたあとは動かない", async ({ page, context, isMobile }) => {
    // A list over a field, which the page shows only once the list was drawn.
    await play(context, { page: [{ id: "wide", label: "広い", layout: "full" }] }, (_, params) => {
      const { nodes } = lines("発言", Number(params.n ?? "60"), false);
      const list = nodes.push({ part: { tag: "scroll", val: { followEnd: true, child: nodes.length - 1 } }, key: "list" }) - 1;
      const under = nodes.push({ part: { tag: "field", val: { name: "text", kind: "multiline", label: "発言する", value: "", keepDraft: false, disabled: false, autofocus: false, lines: 3 } } as unknown as PluginPart2, key: "say" }) - 1;
      nodes.push({ part: column(params.field ? [list, under] : [list]) });
      return { nodes, fill: true };
    });
    const list = page.locator('[data-part="scroll"]');
    const fromEnd = () => list.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
    await page.setViewportSize({ width: NARROW_WIDTH, height: 800 });
    await page.goto(`/#/p/${PLUGIN}/wide`);
    await expect(page.getByText("発言 60", { exact: true })).toBeInViewport();
    const before = (await box(list)).height;
    await page.goto(`/#/p/${PLUGIN}/wide?field=1`);
    await expect(page.getByRole("textbox", { name: "発言する" })).toBeVisible();
    expect((await box(list)).height).toBeLessThan(before);
    await expect.poll(fromEnd).toBe(0);
    // By the size of the window, and in the same frame as a scroll event not told yet.
    for (const height of [500, 700, 420]) {
      await page.setViewportSize({ width: NARROW_WIDTH, height });
      await expect.poll(fromEnd).toBe(0);
    }
    await list.evaluate((el) => {
      el.scrollTop -= 1;
      el.scrollTop += 1;
      el.style.maxHeight = `${el.clientHeight - 79}px`;
    });
    await expect.poll(fromEnd).toBe(0);
    // Higher and lower again before the page is drawn: being higher moves it up, as nobody did. Told of the scroll
    // before the new size, as Safari does, and once more: by us, then by the browser itself.
    await list.evaluate((el) => {
      const height = el.clientHeight;
      el.style.maxHeight = `${height + 60}px`;
      void el.scrollTop;
      el.style.maxHeight = `${height - 60}px`;
      el.dispatchEvent(new Event("scroll"));
      el.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(fromEnd).toBe(0);
    await page.goto(`/#/p/${PLUGIN}/wide?field=1&n=70`);
    await expect(page.getByText("発言 70", { exact: true })).toBeInViewport();
    await expect.poll(fromEnd).toBe(0);

    // No wheel can be turned on a phone.
    if (isMobile) await list.evaluate((el) => void (el.scrollTop -= 200));
    else {
      await list.hover();
      await page.mouse.wheel(0, -200);
    }
    await expect.poll(fromEnd).toBeGreaterThan(100);
    const top = await list.evaluate((el) => el.scrollTop);
    await list.evaluate((el) => void (el.style.maxHeight = `${el.clientHeight - 40}px`));
    await page.waitForTimeout(200);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(top);
  });
});
