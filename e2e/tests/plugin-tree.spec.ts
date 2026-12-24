// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// How the parts of revision 2 (plugin API 2.2, 4rtofl/Gasho.Web#442) lie on a real screen, which the test DOM of
// apps/web/test does not lay out: a split beside and one above the other, what takes the height that is left, a list
// that follows its end, and where a page is scrolled.
//
// The test plays gasho-hub's part and that of the plugin's hub part, as plugin-hub-views.spec.ts does.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { ClientToHub, HubToClient, PluginInfo, PluginNode2, PluginPart2, PluginSplit, PluginStack, PluginTree2 } from "@gasho/protocol";
import { expect, test } from "./fixtures.ts";
import { plugin } from "./plugin-helpers.ts";
import { CLIENT_SOCKET } from "./screen.ts";

const PLUGIN = "e2e-hub";
const WIDE = { width: 1280, height: 800 };
const NARROW = { width: 390, height: 700 };

/** Makes a tree: `add` gives the index of the node; the last one is the root. */
class Nodes {
  readonly nodes: PluginNode2[] = [];
  add(part: PluginPart2, key?: string): number {
    this.nodes.push({ part, ...(key !== undefined ? { key } : {}) });
    return this.nodes.length - 1;
  }
  text(text: string): number {
    return this.add({ tag: "text", val: { text, style: "normal", tone: "neutral", selectable: false } });
  }
  button(label: string): number {
    return this.add({ tag: "button", val: { label, style: "secondary", press: { tag: "action", val: "do" }, disabled: false, busy: false } });
  }
  column(children: number[], key?: string): number {
    return this.add({ tag: "stack", val: { direction: "column", gap: "small", align: "stretch", spread: false, children } }, key);
  }
  lines(name: string, n: number, key?: string): number {
    return this.column(Array.from({ length: n }, (_, i) => this.text(`${name} ${i + 1}`)), key);
  }
}

function tree(build: (t: Nodes) => void, fill = false): PluginTree2 {
  const t = new Nodes();
  build(t);
  return { nodes: t.nodes, fill };
}

function withHubPart(info: PluginInfo): PluginInfo {
  if (info.id !== PLUGIN) return info;
  return {
    ...info,
    manifest: { ...info.manifest, wasm: { api: "2.2", hub: "hub.wasm", contributes: { page: [{ id: "count", label: "見本", icon: "list" }] } } },
    hub: { state: "running" },
  };
}

interface View {
  /** The plugin's page. */
  place: Locator;
  /** Draws another tree in it. */
  draw(tree: PluginTree2): Promise<void>;
}

/** Opens the plugin's page, drawn from `first`. */
async function open(page: Page, context: BrowserContext, first: PluginTree2): Promise<View> {
  let now = first;
  let redraw = () => {};
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    const tell = (m: HubToClient) => ws.send(JSON.stringify(m));
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; plugins?: PluginInfo[] };
      if (m.type !== "snapshot" && m.type !== "plugins") return ws.send(text);
      ws.send(JSON.stringify({ ...m, ...(m.plugins ? { plugins: m.plugins.map(withHubPart) } : {}) }));
    });
    ws.onMessage((text) => {
      const m = typeof text === "string" ? (JSON.parse(text) as ClientToHub) : undefined;
      if (!m || !m.type.startsWith("plugin.view.")) return server.send(text);
      if (m.type !== "plugin.view.render") return;
      redraw = () => tell({ type: "plugin.view.invalidate", plugin: PLUGIN, instance: m.instance });
      tell({ type: "plugin.view.tree", requestId: m.requestId, revision: 2, tree: now });
    });
  });
  await page.goto(`/#/p/${PLUGIN}/count`);
  const place = page.locator(`[data-gasho-plugin="${PLUGIN}"][data-gasho-view="count"]`);
  await expect(place.locator("[data-gasho-tree]")).toBeVisible();
  return {
    place,
    draw: async (next) => {
      now = next;
      redraw();
    },
  };
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not shown");
  return b;
}

/** Gives the view the height of a place that has one, as a page with `layout: "full"` (4rtofl/Gasho.Web#443). */
const giveHeight = (page: Page) => page.addStyleTag({ content: `[data-gasho-tree] { height: 480px !important; }` });

/** What the functions run in the page use of it. */
interface InPage {
  getComputedStyle(e: unknown): { overflowY: string };
  requestAnimationFrame(f: () => void): void;
}

const scrolls = (l: Locator) =>
  l.evaluate((el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test((globalThis as unknown as InPage).getComputedStyle(el).overflowY));

test.describe("部品の 2 つめの組の配置", () => {
  test.use({ hubOptions: { plugins: [plugin(PLUGIN)] } });

  test("split は広い画面で並び、狭い画面では決めたとおりになる", async ({ page, context }) => {
    const split = (narrow: PluginSplit["narrow"]) =>
      tree((t) => t.add({ tag: "split", val: { main: t.text("主な方"), side: t.text("脇の方"), sideFirst: false, sideWidth: 240, narrow } }));
    await page.setViewportSize(WIDE);
    const view = await open(page, context, split("side-below"));
    const main = view.place.getByText("主な方");
    const side = view.place.getByText("脇の方");
    await expect(view.place.locator('[data-part="split"]')).not.toHaveAttribute("data-narrow");
    expect((await box(side)).y).toBeCloseTo((await box(main)).y, 0);
    expect((await box(side)).x).toBeGreaterThan((await box(main)).x);

    await page.setViewportSize(NARROW);
    await expect(view.place.locator('[data-part="split"]')).toHaveAttribute("data-narrow", "side-below");
    expect((await box(side)).y).toBeGreaterThan((await box(main)).y);
    await view.draw(split("side-above"));
    await expect(view.place.locator('[data-part="split"]')).toHaveAttribute("data-narrow", "side-above");
    expect((await box(side)).y).toBeLessThan((await box(main)).y);
    await view.draw(split("main-only"));
    await expect(side).toHaveCount(0);
    await expect(main).toBeVisible();
    await view.draw(split("side-only"));
    await expect(main).toHaveCount(0);
    await expect(side).toBeVisible();
  });

  test("fill の木では、split の両側が別々にスクロールし、狭い画面では続けて 1 つにスクロールする", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const view = await open(
      page,
      context,
      tree((t) => {
        const main = t.add({ tag: "scroll", val: { followEnd: false, child: t.lines("本文", 60) } }, "main");
        t.add({ tag: "split", val: { main: t.column([main, t.text("欄の所")]), side: t.lines("脇", 60), sideFirst: false, narrow: "side-below" } }, "split");
      }, true),
    );
    await giveHeight(page);
    const split = view.place.locator('[data-part="split"]');
    await expect.poll(async () => (await box(split)).height).toBeLessThanOrEqual(480);
    expect(await scrolls(view.place.locator('[data-part="scroll"]'))).toBe(true);
    expect(await scrolls(split)).toBe(false);
    // What is under the list stays in sight.
    const under = await box(view.place.getByText("欄の所"));
    const place = await box(view.place.locator("[data-gasho-tree]"));
    expect(under.y + under.height).toBeLessThanOrEqual(place.y + place.height + 1);

    await page.setViewportSize(NARROW);
    await expect(split).toHaveAttribute("data-narrow", "side-below");
    expect(await scrolls(split)).toBe(true);
    expect(await scrolls(view.place.locator('[data-part="scroll"]'))).toBe(false);
  });

  test("fill の木の board は残りの高さを取り、列の中でスクロールする", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const view = await open(
      page,
      context,
      tree((t) => {
        const cards = Array.from({ length: 40 }, (_, i) => t.add({ tag: "card", val: { tone: "neutral", selected: false, children: [t.text(`カード ${i + 1}`)] } }, `c${i}`));
        const board = t.add({ tag: "board", val: { onMove: "move", columns: [{ id: "todo", title: "やること", trailing: [], cards }] } }, "board");
        t.column([t.text("上の文"), board]);
      }, true),
    );
    await giveHeight(page);
    const column = view.place.getByRole("region", { name: "やること" });
    await expect.poll(async () => (await box(column)).height).toBeLessThan(480);
    expect((await box(column)).height).toBeGreaterThan(300);
    await expect(column.getByRole("heading", { name: "やること" })).toBeInViewport();
    await view.place.getByText("カード 40", { exact: true }).scrollIntoViewIfNeeded();
    await expect(view.place.getByText("カード 40", { exact: true })).toBeInViewport();
    await expect(column.getByRole("heading", { name: "やること" })).toBeInViewport();
  });

  test("follow-end の scroll は終わりに付いていき、上に戻していれば動かない", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const log = (n: number) => tree((t) => t.add({ tag: "scroll", val: { maxHeight: 200, followEnd: true, child: t.lines("行", n) } }, "log"));
    const view = await open(page, context, log(50));
    const list = view.place.locator('[data-part="scroll"]');
    const fromEnd = () => list.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
    await expect.poll(fromEnd).toBeLessThanOrEqual(1);
    await view.draw(log(80));
    await expect(view.place.getByText("行 80", { exact: true })).toBeInViewport();
    await expect.poll(fromEnd).toBeLessThanOrEqual(1);
    await list.evaluate((el) => el.scrollTo(0, 100));
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(100);
    await view.draw(log(120));
    await expect(view.place.getByText("行 120", { exact: true })).toBeAttached();
    expect(await list.evaluate((el) => Math.round(el.scrollTop))).toBe(100);
  });

  test("一覧から開いて戻ると、ページのスクロールが元の所に戻る", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const list = tree((t) => t.lines("一覧", 120, "list"));
    const view = await open(page, context, list);
    await view.place.getByText("一覧 90", { exact: true }).scrollIntoViewIfNeeded();
    await expect(view.place.getByText("一覧 90", { exact: true })).toBeInViewport();
    // The place tells where it is scrolled with the next frame.
    await page.evaluate(() => {
      const w = globalThis as unknown as InPage;
      return new Promise<void>((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(() => r())));
    });
    await view.draw(tree((t) => t.lines("詳しく", 120, "detail")));
    await expect(view.place.getByText("詳しく 1", { exact: true })).toBeInViewport();
    await view.draw(list);
    await expect(view.place.getByText("一覧 90", { exact: true })).toBeInViewport();
  });

  test("縦の stack の子は stack からはみ出さず、場所になる部品は align が何でも幅いっぱいになる", async ({ page, context }) => {
    const LONG = "とても長い題の行".repeat(20);
    const stack = (align: PluginStack["align"]) => (t: Nodes) => {
      const wide = [
        t.add({ tag: "rows", val: [t.add({ tag: "row", val: { title: LONG, wrap: false, trailing: [], selected: false, children: [], meta: [] } })] }),
        t.add({ tag: "section", val: { title: "節", trailing: [], children: [t.text("短い")] } }),
        t.add({ tag: "split", val: { main: t.text("主"), side: t.text("脇"), sideFirst: false, narrow: "side-below" } }),
        t.add({ tag: "callout", val: { tone: "neutral", title: "知らせ", body: "短い", actions: [], children: [] } }),
        t.add({ tag: "divider" }),
        t.add({ tag: "markdown", val: { text: "短い", images: [], links: [] } }),
      ];
      const own = [t.add({ tag: "badge", val: { label: "印", tone: "neutral" } }), t.button("押す")];
      const inner = t.add({ tag: "stack", val: { direction: "row", gap: "small", align: "center", spread: true, children: [t.text("左"), t.text("右")] } }, "inner");
      t.add({ tag: "stack", val: { direction: "column", gap: "small", align, spread: false, children: [...wide, ...own, inner] } }, "outer");
    };
    await page.setViewportSize(NARROW);
    const view = await open(page, context, tree(stack("start")));
    const outer = view.place.locator('[data-part="stack"]').first();
    for (const align of ["start", "center", "end"] as const) {
      await view.draw(tree(stack(align)));
      await expect(outer).toHaveCSS("align-items", align === "center" ? "center" : `flex-${align}`);
      const whole = await box(outer);
      expect(whole.x + whole.width).toBeLessThanOrEqual(NARROW.width);
      for (const part of ["rows", "section", "split", "callout", "divider", "markdown"]) {
        const b = await box(outer.locator(`> [data-part="${part}"]`));
        expect(b.width, `${part} ${align}`).toBeCloseTo(whole.width, 0);
      }
      for (const part of ["badge", "button"]) expect((await box(outer.locator(`> [data-part="${part}"]`))).width, `${part} ${align}`).toBeLessThan(whole.width / 2);
      const nested = await box(outer.locator('> [data-part="stack"]'));
      if (align === "start") expect(nested.width).toBeCloseTo(whole.width, 0);
      else expect(nested.width).toBeLessThan(whole.width / 2);
    }
  });

  test("選ばれた行と、乗せた行の色は、下のラベルと右のものも含む行の全体に付き、中の行に乗せても外の行には付かない", async ({ page, context, isMobile }) => {
    await page.setViewportSize(WIDE);
    const row = (t: Nodes, title: string, more: { selected?: boolean; inside?: number[]; trailing?: number[] } = {}) =>
      t.add(
        { tag: "row", val: { title, wrap: false, press: { tag: "action", val: "open" }, selected: more.selected ?? false, trailing: more.trailing ?? [], children: more.inside ?? [], meta: [t.add({ tag: "badge", val: { label: `${title}の印`, tone: "neutral" } })] } },
        title,
      );
    const view = await open(
      page,
      context,
      tree((t) => t.add({ tag: "rows", val: [row(t, "選んだ行", { selected: true }), row(t, "ほかの行", { trailing: [t.text("右の字")], inside: [row(t, "中の行")] })] })),
    );
    const at = (title: string) => view.place.locator(`[data-part="row"]:has(> div > [data-overlay]:has-text("${title}"))`);
    const clear = "rgba(0, 0, 0, 0)";
    await expect(at("選んだ行")).not.toHaveCSS("background-color", clear);
    await expect(at("ほかの行")).toHaveCSS("background-color", clear);
    await page.screenshot({ path: test.info().outputPath("selected.png") });
    // Over what is beside and under its title, too, where its press reaches.
    for (const part of ["ほかの行の印", "右の字"]) {
      const b = await box(view.place.getByText(part, { exact: true }));
      const pressed = await view.place.evaluate(
        (el, [x, y]) => (el as unknown as { ownerDocument: { elementFromPoint(x: number, y: number): { closest(selector: string): { textContent: string | null } | null } | null } }).ownerDocument.elementFromPoint(x!, y!)?.closest("[data-overlay]")?.textContent,
        [b.x + b.width / 2, b.y + b.height / 2],
      );
      expect(pressed).toBe("ほかの行");
      // Nothing is pointed at with a finger.
      if (isMobile) continue;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await expect(at("ほかの行")).not.toHaveCSS("background-color", clear);
      await page.mouse.move(0, 0);
      await expect(at("ほかの行")).toHaveCSS("background-color", clear);
    }
    if (isMobile) return;
    await at("中の行").locator("[data-overlay]").hover();
    await expect(at("中の行")).not.toHaveCSS("background-color", clear);
    await expect(at("ほかの行")).toHaveCSS("background-color", clear);
  });

  test("code の色の付いた行は、続いていても 1 行ずつ縦に並び、写すと元の文になる", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const text = "はじめ\n消した\n\n足した\nおわり";
    const view = await open(
      page,
      context,
      tree((t) => t.add({ tag: "code", val: { text, fromEnd: false, tones: [[1, "danger"], [2, "danger"], [3, "success"], [4, "warning"]] } })),
    );
    const pre = view.place.locator('[data-part="code"] pre');
    const lines = pre.locator("[data-tone]");
    await expect(lines).toHaveCount(4);
    const boxes = [];
    for (const l of await lines.all()) boxes.push(await box(l));
    for (const [i, b] of boxes.slice(1).entries()) {
      expect(b.x).toBeCloseTo(boxes[i]!.x, 0);
      expect(b.y).toBeCloseTo(boxes[i]!.y + boxes[i]!.height, 0);
      expect(b.height).toBeCloseTo(boxes[0]!.height, 0);
    }
    expect((await box(pre)).height).toBeLessThan(boxes[0]!.height * 6.5);
    const copied = await pre.evaluate((el) => {
      const w = globalThis as unknown as { getSelection(): { selectAllChildren(e: unknown): void; toString(): string } };
      w.getSelection().selectAllChildren(el);
      return w.getSelection().toString();
    });
    expect(copied.trimEnd()).toBe(text);
  });

  test("節と折りたたみの右のものは、題が自分の幅（256px まで）を取れないときだけ下の行に移る", async ({ page, context }) => {
    const LONG_TITLE = "レビューを頼まれた Pull request と自分の Pull request";
    const titled = (title: string) =>
      tree((t) => {
        const section = t.add({ tag: "section", val: { title, trailing: [t.button("節の長い名前のボタン")], children: [t.text("中身")] } });
        const disclosure = t.add({ tag: "disclosure", val: { summary: title, trailing: [t.button("開閉の長い名前のボタン")], open: false, children: [] } });
        t.column([section, disclosure]);
      });
    const { place, draw } = await open(page, context, titled("題"));
    for (const [size, title, below] of [[NARROW, "チェック：", false], [NARROW, LONG_TITLE, true], [WIDE, LONG_TITLE, false]] as const) {
      await page.setViewportSize(size);
      await draw(titled(title));
      for (const [words, button] of [[place.getByRole("heading", { name: title }), "節の長い名前のボタン"], [place.getByRole("button", { name: title }), "開閉の長い名前のボタン"]] as const) {
        const what = `${button} ${size.width}px ${title}`;
        await expect(words, what).toBeVisible();
        const [w, b, all] = [await box(words), await box(place.getByRole("button", { name: button })), await box(place.locator("[data-gasho-tree]"))];
        if (below) {
          expect(b.y, what).toBeGreaterThanOrEqual(w.y + w.height);
          expect(b.x - w.x, what).toBeLessThan(2);
        } else {
          // Beside the title, which is in one line, at the other side.
          expect(Math.abs(b.y + b.height / 2 - (w.y + w.height / 2)), what).toBeLessThan(6);
          expect(w.height, what).toBeLessThan(30);
          expect(b.x + b.width, what).toBeGreaterThan(all.x + all.width - 60);
        }
      }
    }
  });

  test("table のセルは、文とボタンの中ほどが揃う", async ({ page, context }) => {
    await page.setViewportSize(WIDE);
    const view = await open(
      page,
      context,
      tree((t) => t.add({ tag: "table", val: { columns: [{ label: "名前", numeric: false }, { label: "", numeric: false }], rows: [[t.text("セルの文"), t.button("消す")]] } })),
    );
    const middle = async (l: Locator) => {
      const b = await box(l);
      return b.y + b.height / 2;
    };
    const [text, button] = [view.place.getByText("セルの文"), view.place.getByRole("button", { name: "消す" })];
    expect(Math.abs((await middle(text)) - (await middle(button)))).toBeLessThanOrEqual(2);
  });

  test("form の子が 1 行の欄 1 つだけなら、ボタンが枠の横に枠の高さで並び、狭ければ枠の下に折り返す", async ({ page, context }) => {
    const field = (t: Nodes, name: string, kind: "text" | "search" | "multiline") =>
      t.add({ tag: "field", val: { name, label: `${name}の名前`, value: "", kind, hint: `${name}のヒント`, disabled: false, autofocus: false, keepDraft: false } }, name);
    const form = (kinds: ("text" | "search" | "multiline")[]) =>
      tree((t) => {
        const children = kinds.map((k, i) => field(t, `欄${i + 1}`, k));
        const trailing = [t.button("条件を消す")];
        t.add({ tag: "form", val: { children, submits: [{ label: "探す", action: "find", style: "primary", disabled: false }], trailing, submitOn: "enter", disabled: false, busy: false, reset: false } }, "form");
      });
    await page.setViewportSize(WIDE);
    const view = await open(page, context, form(["search"]));
    const frame = view.place.locator('[data-part="field"] input').first();
    const buttons = [view.place.getByRole("button", { name: "探す" }), view.place.getByRole("button", { name: "条件を消す" })];
    const hint = view.place.getByText("欄1のヒント");
    const [f, name] = [await box(frame), await box(view.place.getByText("欄1の名前"))];
    expect(name.y + name.height).toBeLessThanOrEqual(f.y);
    let x = f.x + f.width;
    for (const button of buttons) {
      const b = await box(button);
      expect(b.x).toBeGreaterThanOrEqual(x);
      expect(b.y).toBeCloseTo(f.y, 0);
      expect(b.height).toBeCloseTo(f.height, 0);
      x = b.x + b.width;
    }
    expect((await box(hint)).y).toBeGreaterThanOrEqual(f.y + f.height);

    // Just enough beside the buttons, then a little less.
    const [first, last] = [await box(buttons[0]!), await box(buttons[1]!)];
    const besides = last.x + last.width - first.x + (first.x - (f.x + f.width));
    const room = (width: number) => page.addStyleTag({ content: `[data-part="form"] { width: ${width}px !important; }` });
    await room(besides + 162);
    await expect.poll(async () => Math.round((await box(frame)).width)).toBe(162);
    expect((await box(buttons[0]!)).y).toBeCloseTo((await box(frame)).y, 0);
    await room(besides + 156);
    await expect.poll(async () => (await box(buttons[0]!)).y).toBeGreaterThan((await box(frame)).y + 20);
    expect((await box(frame)).width).toBeCloseTo(besides + 156, 0);
    expect((await box(hint)).y).toBeGreaterThan((await box(buttons[0]!)).y);

    for (const kinds of [["text", "text"], ["multiline"]] as const) {
      await view.draw(form([...kinds]));
      const under = view.place.getByText(`欄${kinds.length}のヒント`);
      await expect(view.place.locator('[data-part="field"]')).toHaveCount(kinds.length);
      await expect.poll(async () => (await box(buttons[0]!)).y).toBeGreaterThan((await box(under)).y);
    }
  });
});
