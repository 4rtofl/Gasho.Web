// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugins screen (views/plugins.tsx): what is installed and what GashoPlugins offers, as a grid of cards.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import type { CatalogPlugin, PluginCatalog, PluginInfo, PluginManifest, PluginPermission } from "@gasho/protocol";
import { DESKTOP } from "@/lib/media";
import { monogram } from "@/lib/plugins-grid";
import { PluginsView } from "@/views/plugins";
import { UNDO_MS } from "@/views/plugins";
import { connectHub, type Hub, machine } from "./hub";
import { hubKit } from "./plugin-kit";

test("the catalog cannot be read again while the page is not connected to the Gasho server, as nothing would ask for it", async () => {
  const hub = await connectHub();
  render(<PluginsView />);
  await hub.say({ type: "plugin.catalog", catalog: { repo: "4rtofl/GashoPlugins", checkedAt: 1, plugins: [] } });
  const reload = screen.getByRole<HTMLButtonElement>("button", { name: "再読み込み" });
  expect(reload.disabled).toBe(false);
  hub.drop();
  expect(reload.disabled).toBe(true);
});

test("before the Gasho server's first snapshot, the screen says it is loading the plugins, as a plugin's part does", async () => {
  render(<PluginsView />);
  await userEvent.setup().click(screen.getByRole("tab", { name: /入れているもの/ }));
  const installed = screen.getByRole("tabpanel");
  expect(installed.textContent).toContain("読み込み中…");
  expect(installed.textContent).not.toContain("まだプラグインは入っていません。");
  await connectHub();
  expect(installed.textContent).toContain("まだプラグインは入っていません。");
});

test("the card of a plugin Gasho took in asks for it to be removed", async () => {
  const plugin = (id: string, name: string): PluginInfo => ({
    id,
    manifest: { id, name, version: "1.0.1", api: "1.8", web: { js: "web.js" } },
    dev: false,
    enabled: true,
    values: {},
    shared: {},
  });
  await connectHub({ plugins: [plugin("better-worktree-list", "Better WorktreeList"), plugin("notes", "メモ"), plugin("pondering", "Pondering")] });
  render(<PluginsView />);
  await userEvent.setup().click(screen.getByRole("tab", { name: /入れているもの/ }));
  const card = (name: string) => screen.getByRole("button", { name: `${name} の詳細を開く` }).closest("li") as HTMLElement;
  const noted = (name: string) => card(name).textContent?.includes("Gasho の本体に取り込みました。外してください。");
  expect(noted("Better WorktreeList")).toBe(true);
  expect(noted("Pondering")).toBe(true);
  expect(noted("メモ")).toBe(false);
});

// The grid of cards (4rtofl/Gasho.Epic#331, views/plugins.tsx).
describe("the grid of cards", () => {
  const installed = (id: string, name: string, manifest: Partial<PluginManifest> = {}, info: Partial<PluginInfo> = {}): PluginInfo => ({
    id,
    manifest: { id, name, version: "1.0.0", api: "1.8", ...manifest },
    dev: false,
    enabled: true,
    values: {},
    shared: {},
    ...info,
  });
  const listed = (id: string, name: string, extra: Partial<CatalogPlugin> = {}): CatalogPlugin => ({
    id,
    name,
    version: "1.0.0",
    api: "1.8",
    daemon: false,
    release: `${id}-v1.0.0`,
    file: `${id}-1.0.0.tgz`,
    sha256: "",
    size: 1,
    ...extra,
  });
  const plugins = [
    installed("git", "Git", { genre: "integration" }),
    installed("kanban", "カンバン", { genre: "workflow", permissions: ["session.input", "session.launch"], daemon: { js: "daemon.js" } }, { daemon: { m1: { state: "running" } } }),
    installed("ok", "OK"),
  ];
  const catalog: PluginCatalog = {
    repo: "4rtofl/GashoPlugins",
    checkedAt: 1,
    genres: [
      { id: "integration", name: "連携" },
      { id: "workflow", name: "作業の管理" },
    ],
    plugins: [
      listed("git", "Git", { genre: "integration" }),
      listed("kanban", "カンバン", { genre: "workflow", permissions: ["session.input", "session.launch"], daemon: true }),
      listed("ok", "OK", { version: "1.1.0" }),
      listed("github", "GitHub", { genre: "integration" }),
      listed("review", "GitHub Review", { genre: "workflow", permissions: ["session.input"] }),
    ],
  };
  const open = async () => {
    const hub = await connectHub({ plugins, machines: [machine("m1", [], { name: "mac" })] });
    render(<PluginsView />);
    await hub.say({ type: "plugin.catalog", catalog });
    return hub;
  };
  const cards = () =>
    within(screen.getByRole("tabpanel"))
      .queryAllByRole("button", { name: /の詳細を開く$/ })
      .map((b) => b.getAttribute("aria-label")?.replace(/ の詳細を開く$/, ""))
      .sort();
  /** What a plugin may do, said before it is added: in the same words as Gasho.GPUI's. */
  const MAY = "入れると、すぐに有効になります。コマンド・リポジトリのファイル・GitHub・セッションについて、できるのは上に挙げたことだけです。セッションと worktree の一覧は、どのプラグインも読めます。";
  const card = (name: string) => screen.getByRole("button", { name: `${name} の詳細を開く` }).closest("li") as HTMLElement;
  const sent = (hub: Hub, type: string) => hub.sent.filter((m) => m.type === type);

  test("the tabs, a genre and the search box leave only the cards of the plugins they match", async () => {
    const user = userEvent.setup();
    await open();
    expect(cards()).toEqual(["Git", "GitHub", "GitHub Review", "OK", "カンバン"].sort());
    await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
    expect(cards()).toEqual(["Git", "OK", "カンバン"].sort());
    await user.click(screen.getByRole("tab", { name: /更新/ }));
    expect(cards()).toEqual(["OK"]);

    await user.click(screen.getByRole("tab", { name: /探す/ }));
    await user.click(screen.getByRole("radio", { name: "連携" }));
    expect(cards()).toEqual(["Git", "GitHub"]);
    await user.type(screen.getByRole("searchbox", { name: "名前・できることで探す" }), "review");
    expect(cards()).toEqual([]);
    expect(screen.getByRole("tabpanel").textContent).toContain("当てはまるプラグインはありません。");
    await user.click(screen.getByRole("radio", { name: "すべて" }));
    expect(cards()).toEqual(["GitHub Review"]);
  });

  test("a plugin written for the API of components (2.2) can be added and updated; one for a later API says what it needs", async () => {
    const hub = await connectHub({ plugins, machines: [machine("m1", [], { name: "mac" })] });
    render(<PluginsView />);
    const at = (api: string) => ({ api, wasm: { api } });
    await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [listed("ok", "OK", { version: "2.0.0", ...at("2.2") }), listed("github", "GitHub", at("2.2")), listed("review", "GitHub Review", at("2.3"))] } });
    expect(within(card("OK")).getByRole("button", { name: "更新" })).toHaveProperty("disabled", false);
    expect(within(card("GitHub")).getByRole("button", { name: "入れる" })).toHaveProperty("disabled", false);
    expect(within(card("GitHub Review")).getByRole("button", { name: "入れる" })).toHaveProperty("disabled", true);
    expect(card("GitHub").textContent).not.toContain("この Gasho では使えません");
    expect(card("GitHub Review").textContent).toContain("この Gasho では使えません（プラグインの API 2.3 が要ります）。");
  });

  test("a card's 「入れる」 adds the plugin where it is and then says so; one that asks Gasho to do something lists that first", async () => {
    const user = userEvent.setup();
    const hub = await open();
    // The button shows only its icon: its name is in the tooltip.
    const add = within(card("GitHub")).getByRole("button", { name: "入れる" });
    expect([add.textContent, add.title]).toEqual(["", "入れる"]);
    await user.click(add);
    expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "github" }]);
    expect(within(card("GitHub")).getByRole("button", { name: "入れています" }).textContent).toBe("");
    await hub.say({ type: "plugins", plugins: [...plugins, installed("github", "GitHub", { genre: "integration" })] });
    await hub.answer({ ok: true });
    expect(within(card("GitHub")).getByRole("button", { name: "入れました" }).textContent).toBe("");

    await user.click(within(card("GitHub Review")).getByRole("button", { name: "入れる" }));
    const asked = screen.getByRole("dialog", { name: "GitHub Review を入れますか？" });
    expect(within(asked).getByRole("list", { name: "Gasho に頼む操作" }).textContent).toBe("セッションに発言を送る");
    expect(within(asked).getByText(MAY).textContent).toBe(MAY);
    expect(sent(hub, "plugin.install")).toHaveLength(1);
    await user.click(within(asked).getByRole("button", { name: "入れる" }));
    expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "github" }, { plugin: "review" }]);
  });

  test("adding a plugin of API 2.x asks first, with its permission process and the commands it may run", async () => {
    const user = userEvent.setup();
    const wasm = { api: "2.0", permissions: ["process" as const], commands: ["claude", "git"] };
    const hub = await connectHub({ plugins, machines: [machine("m1", [], { name: "mac" })] });
    render(<PluginsView />);
    await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [...catalog.plugins, listed("words", "語の意味", { daemon: true, wasm })] } });
    // Its 1.x parts ask for nothing: what its 2.x parts ask is enough to be asked first.
    await user.click(within(card("語の意味")).getByRole("button", { name: "入れる" }));
    const asked = screen.getByRole("dialog", { name: "語の意味 を入れますか？" });
    expect(within(asked).getByRole("list", { name: "Gasho に頼む操作" }).textContent).toBe("コマンドを動かす");
    expect(within(asked).getByRole("list", { name: "動かすコマンド" }).textContent).toBe("claudegit");
    expect(within(asked).getByText(new RegExp(`^${MAY}`)).textContent).toBe(`${MAY}コマンドは、working server を動かしている人の権限で動きます。`);
    expect(sent(hub, "plugin.install")).toHaveLength(0);
    await user.click(within(asked).getByRole("button", { name: "入れる" }));
    expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "words" }]);
  });

  // 4rtofl/Gasho.Web#440, in the same words as Gasho.GPUI's.
  test("the permissions of plugin API 2.1 are said in words before the plugin is added and on its card, and one the screen does not know as it is", async () => {
    const user = userEvent.setup();
    const wasm = {
      api: "2.1",
      permissions: ["github.read", "github.write", "files.read", "session.read", "session.ask", "future.permission"] as PluginPermission[],
    };
    const said = ["GitHub を読む", "GitHub に書き込む", "リポジトリのファイルを読む", "セッションの会話を読む", "セッションの写しに質問する", "future.permission"];
    const items = (within_: HTMLElement) =>
      within(within(within_).getByRole("list", { name: "Gasho に頼む操作" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    const hub = await open();
    await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [...catalog.plugins, listed("reader", "読む人", { daemon: true, wasm })] } });

    await user.click(within(card("読む人")).getByRole("button", { name: "入れる" }));
    const asked = screen.getByRole("dialog", { name: "読む人 を入れますか？" });
    expect(items(asked)).toEqual(said);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await hub.say({ type: "plugins", plugins: [...plugins, installed("reader", "読む人", { wasm: { ...wasm, daemon: "daemon.wasm" } })] });
    await user.hover(within(card("読む人")).getByText(/^操作/));
    expect(await screen.findByText("GitHub に書き込む")).toBeTruthy();
    for (const name of said) expect(screen.getByText(name)).toBeTruthy();
    await user.click(within(card("読む人")).getByRole("button", { name: "入れている" }));
    expect(items(screen.getByRole("dialog", { name: "読む人" }))).toEqual(said);
  });

  test("a card's 「更新」 updates the plugin where it is", async () => {
    const user = userEvent.setup();
    const hub = await open();
    await user.click(within(card("OK")).getByRole("button", { name: "更新" }));
    expect(sent(hub, "plugin.update")).toMatchObject([{ plugin: "ok" }]);
    expect(within(card("OK")).getByRole("button", { name: "更新しています" })).toBeTruthy();
    await hub.say({ type: "plugins", plugins: [plugins[0]!, plugins[1]!, installed("ok", "OK", { version: "1.1.0" })] });
    await hub.answer({ ok: true });
    expect(within(card("OK")).getByRole("button", { name: "更新しました" })).toBeTruthy();
  });

  test("a card's 「入れている」 opens the detail: what the plugin asks Gasho to do, where it runs, how it stands on each working server; its button disables it", async () => {
    const user = userEvent.setup();
    const hub = await open();
    await user.click(within(card("カンバン")).getByRole("button", { name: "入れている" }));
    const detail = screen.getByRole("dialog", { name: "カンバン" });
    expect(within(detail).getByRole("list", { name: "Gasho に頼む操作" }).textContent).toBe("セッションに発言を送るセッションを起動する");
    expect(detail.textContent).toContain("動く場所すべての working server");
    expect(within(detail).getByRole("list", { name: "working server ごとの状態" }).textContent).toBe("mac動いている");
    await user.click(within(detail).getByRole("button", { name: "無効にする" }));
    expect(sent(hub, "plugin.enable")).toMatchObject([{ plugin: "kanban", enabled: false }]);
  });

  // Where a plugin runs, its hub part included (4rtofl/Gasho.Epic#1546): the detail's 「動く場所」.
  describe("where a plugin runs", () => {
    const hubPart = { api: "2.0", hub: "hub.wasm" };
    const place = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
      await user.click(screen.getByRole("button", { name: `${name} の詳細を開く` }));
      const detail = screen.getByRole("dialog", { name });
      const text = within(detail).getByText("動く場所").nextElementSibling?.textContent;
      await user.click(within(detail).getByRole("button", { name: "閉じる" }));
      return text;
    };

    test("a plugin with a hub part, once added from the catalog, says it runs on the Gasho server", async () => {
      const user = userEvent.setup();
      const hub = await connectHub({ plugins: [], machines: [machine("m1")] });
      render(<PluginsView />);
      await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [listed("session-list-rewind", "Session List Rewind", { wasm: { api: "2.0" } })] } });
      await user.click(within(card("Session List Rewind")).getByRole("button", { name: "入れる" }));
      expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "session-list-rewind" }]);
      await hub.say({ type: "plugins", plugins: [installed("session-list-rewind", "Session List Rewind", { wasm: hubPart }, { hub: { state: "running" } })] });
      await hub.answer({ ok: true });
      expect(await place(user, "Session List Rewind")).toBe("Gasho サーバー");
    });

    test("an installed plugin's place is that of the parts its manifest has, whatever the catalog tells", async () => {
      const user = userEvent.setup();
      const daemon = { js: "daemon.js" };
      const hub = await connectHub({
        plugins: [
          installed("none", "None"),
          installed("daemon", "Daemon", { daemon }),
          installed("component", "Component", { wasm: { api: "2.0", daemon: "daemon.wasm" } }),
          installed("hub", "Hub", { wasm: hubPart }),
          installed("both", "Both", { daemon, wasm: hubPart }),
          installed("components", "Components", { wasm: { ...hubPart, daemon: "daemon.wasm" } }),
          installed("app", "App", { wasm: { api: "2.0", app: "app.wasm" } }),
        ],
        machines: [machine("m1")],
      });
      render(<PluginsView />);
      await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [listed("app", "App", { wasm: { api: "2.0" } })] } });
      await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
      expect(await place(user, "None")).toBe("画面の中だけ");
      expect(await place(user, "Daemon")).toBe("すべての working server");
      expect(await place(user, "Component")).toBe("すべての working server");
      expect(await place(user, "Hub")).toBe("Gasho サーバー");
      expect(await place(user, "Both")).toBe("Gasho サーバーと、すべての working server");
      expect(await place(user, "Components")).toBe("Gasho サーバーと、すべての working server");
      expect(await place(user, "App")).toBe("画面の中だけ");
    });

    test("a plugin whose only part on the working servers is daemon.wasm shows how it stands on each, as one with daemon.js does", async () => {
      const user = userEvent.setup();
      await connectHub({
        plugins: [installed("component", "Component", { wasm: { api: "2.0", daemon: "daemon.wasm" } }, { daemon: { m1: { state: "running", wasm: true } } })],
        machines: [machine("m1", [], { name: "mac" })],
      });
      render(<PluginsView />);
      await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
      await user.click(screen.getByRole("button", { name: "Component の詳細を開く" }));
      expect(within(screen.getByRole("dialog", { name: "Component" })).getByRole("list", { name: "working server ごとの状態" }).textContent).toBe("mac動いている");
    });

    test("a plugin only in the catalog, which does not tell which components it has, runs on the Gasho server when it has some and none is told of the working servers", async () => {
      const user = userEvent.setup();
      const hub = await connectHub({ plugins: [], machines: [machine("m1")] });
      render(<PluginsView />);
      const wasm = { api: "2.0" };
      await hub.say({
        type: "plugin.catalog",
        catalog: { ...catalog, plugins: [listed("none", "None"), listed("daemon", "Daemon", { daemon: true, wasm }), listed("unknown", "Unknown", { wasm })] },
      });
      expect(await place(user, "None")).toBe("画面の中だけ");
      expect(await place(user, "Daemon")).toBe("すべての working server");
      expect(await place(user, "Unknown")).toBe("Gasho サーバー");
    });
  });

  // The link goes to the plugin's section of the settings screen (4rtofl/Gasho.Epic#1194 B10): it shows where that
  // screen has one, as usePluginsWithSettings decides, not only where its manifest has settings.
  test("the detail links to the plugin's settings where the settings screen has its section: settings in its manifest, or a view of its own for them as Just Chat's", async () => {
    const user = userEvent.setup();
    const shown = { shown: { label: "表示する", scope: "server" as const, type: "boolean" as const, default: false } };
    await connectHub({
      plugins: [
        installed("notes", "メモ", { settings: shown }),
        hubKit({ settings: [{ id: "defaults" }] }, { id: "just-chat" }, { name: "Just Chat" }),
        installed("git", "Git", { settings: {} }),
        installed("off", "Off", { settings: shown }, { enabled: false }),
      ],
    });
    render(<PluginsView />);
    await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
    const link = { name: "このプラグインの設定を開く" };
    const detail = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `${name} の詳細を開く` }));
      return screen.getByRole("dialog", { name });
    };
    const close = (d: HTMLElement) => user.click(within(d).getByRole("button", { name: "閉じる" }));

    let d = await detail("Just Chat");
    expect(await within(d).findByRole("button", link)).toBeTruthy();
    await close(d);
    d = await detail("メモ");
    expect(within(d).queryByRole("button", link)).not.toBeNull();
    await close(d);
    for (const name of ["Git", "Off"]) {
      d = await detail(name);
      expect(within(d).queryByRole("button", link)).toBeNull();
      await close(d);
    }

    d = await detail("Just Chat");
    await user.click(within(d).getByRole("button", link));
    expect(location.hash).toBe("#/settings/p/just-chat");
  });

  test("「外す」 waits while 「元に戻す」 is offered: pressed, the plugin is never removed; not pressed, it is removed once the time is up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const hub = await open();
      const removeGit = async () => {
        await user.click(screen.getByRole("button", { name: "Git の詳細を開く" }));
        await user.click(screen.getByRole("button", { name: "Git のほかの操作" }));
        await user.click(await screen.findByRole("menuitem", { name: "外す" }));
      };
      await user.click(screen.getByRole("tab", { name: /入れているもの/ }));
      await removeGit();
      expect(screen.getByRole("status").textContent).toContain("Git を外しました");
      expect(cards()).toEqual(["OK", "カンバン"].sort());
      await user.click(screen.getByRole("button", { name: "元に戻す" }));
      await act(() => vi.advanceTimersByTimeAsync(UNDO_MS * 2));
      expect(sent(hub, "plugin.remove")).toEqual([]);
      expect(cards()).toEqual(["Git", "OK", "カンバン"].sort());

      await removeGit();
      await act(() => vi.advanceTimersByTimeAsync(UNDO_MS - 100));
      expect(sent(hub, "plugin.remove")).toEqual([]);
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(sent(hub, "plugin.remove")).toMatchObject([{ plugin: "git" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a plugin that cannot be loaded, is no longer in the catalog, or whose gasho-daemon is old says so on its card", async () => {
    const hub = await connectHub({
      plugins: [
        installed("broken", "Broken", {}, { error: "hub.wasm を読めませんでした。" }),
        installed("gone", "Gone"),
        installed("agent", "Agent", { daemon: { js: "daemon.js" } }, { daemon: { m1: { state: "old" } } }),
      ],
      machines: [machine("m1")],
    });
    render(<PluginsView />);
    await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: [listed("broken", "Broken"), listed("agent", "Agent", { daemon: true })] } });
    await userEvent.setup().click(screen.getByRole("tab", { name: /入れているもの/ }));
    expect(card("Broken").textContent).toContain("hub.wasm を読めませんでした。");
    expect(card("Gone").textContent).toContain("GashoPlugins の一覧にありません。");
    expect(card("Agent").textContent).toContain("gasho-daemon が古い working server があります。");
  });

  // 29. (4rtofl/Gasho.Web#443) A new version whose component an old gasho-daemon does not run.
  describe("29. a version that the gasho-daemon of a working server is too old for", () => {
    const v2 = (id: string, name: string, extra: Partial<CatalogPlugin> = {}) => listed(id, name, { version: "2.0.0", api: "2.2", daemon: true, wasm: { api: "2.2" }, ...extra });
    const servers = [
      machine("m1", [], { name: "mac", wasmApi: "2.0" }),
      machine("m2", [], { name: "linux" }),
      machine("m3", [], { name: "新しい", wasmApi: "2.10" }),
      machine("m4", [], { name: "いない", connected: false }),
    ];
    const ONE = "mac・linux の gasho-daemon は古いので、このバージョンは、そこでは動きません。先に gasho-daemon を更新してください。";
    const show = async (infos: PluginInfo[], offered: CatalogPlugin[], machines = servers) => {
      const hub = await connectHub({ plugins: infos, machines });
      render(<PluginsView />);
      await hub.say({ type: "plugin.catalog", catalog: { ...catalog, plugins: offered } });
      return hub;
    };

    test("is told of in what is asked before one that asks Gasho to do something is added, which can be added", async () => {
      const user = userEvent.setup();
      const hub = await show([], [v2("chat", "会話", { wasm: { api: "2.2", permissions: ["session.input"] } })]);
      await user.click(within(card("会話")).getByRole("button", { name: "入れる" }));
      const asked = screen.getByRole("dialog", { name: "会話 を入れますか？" });
      expect(within(asked).getByText(ONE).className).toContain("text-amber-400");
      await user.click(within(asked).getByRole("button", { name: "入れる" }));
      expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "chat" }]);
    });

    test("has a card's 「入れる」 open the detail of one that asks Gasho for nothing, which tells of it and adds it", async () => {
      const user = userEvent.setup();
      const hub = await show([], [v2("timer", "タイマー")]);
      await user.click(within(card("タイマー")).getByRole("button", { name: "入れる" }));
      expect(sent(hub, "plugin.install")).toEqual([]);
      const detail = screen.getByRole("dialog", { name: "タイマー" });
      expect(within(detail).getByText(ONE).className).toContain("text-amber-400");
      await user.click(within(detail).getByRole("button", { name: "入れる" }));
      expect(sent(hub, "plugin.install")).toMatchObject([{ plugin: "timer" }]);
    });

    test("has a card's 「更新」 open the detail, which tells of it and updates to it", async () => {
      const user = userEvent.setup();
      const hub = await show([installed("timer", "タイマー")], [v2("timer", "タイマー")]);
      await user.click(within(card("タイマー")).getByRole("button", { name: "更新" }));
      expect(sent(hub, "plugin.update")).toEqual([]);
      const detail = screen.getByRole("dialog", { name: "タイマー" });
      expect(within(detail).getByText(ONE).className).toContain("text-amber-400");
      await user.click(within(detail).getByRole("button", { name: "v2.0.0 に更新" }));
      expect(sent(hub, "plugin.update")).toMatchObject([{ plugin: "timer" }]);
    });

    test("is named by 「すべて更新」, with the others of the same working servers, and none of a disabled plugin", async () => {
      const user = userEvent.setup();
      const hub = await show(
        [installed("a", "A"), installed("b", "B"), installed("off", "Off", {}, { enabled: false }), installed("later", "Later"), installed("plain", "Plain")],
        [v2("a", "A"), v2("b", "B"), v2("off", "Off"), v2("later", "Later", { wasm: { api: "2.1" } }), listed("plain", "Plain", { version: "1.1.0" })],
      );
      await user.click(screen.getByRole("button", { name: "すべて更新（5）" }));
      const asked = screen.getByRole("alertdialog", { name: "5 個のプラグインを更新しますか？" });
      const warned = within(asked).getByText(/の gasho-daemon は古いので/);
      expect(warned.textContent).toBe("mac・linux の gasho-daemon は古いので、次のプラグインの新しいバージョンは、そこでは動きません：A、B。先に gasho-daemon を更新してください。");
      expect(warned.className).toContain("text-amber-400");
      await user.click(within(asked).getByRole("button", { name: "更新する" }));
      expect(sent(hub, "plugin.update")).toHaveLength(1);
    });

    test.each<[string, Partial<CatalogPlugin>, Partial<PluginInfo>, typeof servers]>([
      ["every gasho-daemon connected runs it", {}, {}, servers.slice(2)],
      ["it has no part on the working servers", { daemon: false }, {}, servers],
      ["its components are of an API before 2.2", { wasm: { api: "2.1" } }, {}, servers],
      ["it has no components", { wasm: undefined }, {}, servers],
      ["the plugin is disabled", {}, { enabled: false }, servers],
    ])("is updated to at once, with nothing said, when %s", async (_, extra, info, machines) => {
      const user = userEvent.setup();
      const hub = await show([installed("timer", "タイマー", {}, info)], [v2("timer", "タイマー", extra)], machines);
      await user.click(screen.getByRole("button", { name: "タイマー の詳細を開く" }));
      expect(screen.getByRole("dialog", { name: "タイマー" }).textContent).not.toContain("gasho-daemon は古い");
      await user.keyboard("{Escape}");
      await user.click(within(card("タイマー")).getByRole("button", { name: "更新" }));
      expect(sent(hub, "plugin.update")).toMatchObject([{ plugin: "timer" }]);
    });
  });

  // 30. (4rtofl/Gasho.Web#443)
  test("30. 「すべて更新」 says all that each new version asks Gasho to do, its components' too, with the commands they may run", async () => {
    const user = userEvent.setup();
    const hub = await connectHub({ plugins: [installed("implement", "Implement"), installed("plain", "Plain"), installed("parts", "Parts")], machines: [] });
    render(<PluginsView />);
    const wasm = { api: "2.1", permissions: ["worktree.remove", "github.write", "process"] as PluginPermission[], commands: ["git", "gasho-daemon"] };
    await hub.say({
      type: "plugin.catalog",
      catalog: {
        ...catalog,
        plugins: [
          listed("implement", "Implement", { version: "2.0.0", permissions: ["worktree.remove"], wasm }),
          listed("plain", "Plain", { version: "2.0.0", permissions: [], wasm: { api: "2.1" } }),
          listed("parts", "Parts", { version: "2.0.0", wasm: { api: "2.1", permissions: ["process"] } }),
        ],
      },
    });
    await user.click(screen.getByRole("button", { name: "すべて更新（3）" }));
    const items = within(screen.getByRole("list", { name: "更新するもの" })).getAllByRole("listitem");
    // By name.
    expect(items.map((li) => li.textContent)).toEqual([
      "Implement1.0.0 → 2.0.0権限：worktree を削除する、GitHub に書き込む、コマンドを動かす（git・gasho-daemon）",
      "Parts1.0.0 → 2.0.0権限：コマンドを動かす",
      "Plain1.0.0 → 2.0.0",
    ]);
  });

  test("on a phone, the detail opens as a sheet from the bottom", async () => {
    const media = window.matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (query: string) =>
      query === DESKTOP ? { matches: false, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} } : media(query),
    );
    try {
      await open();
      await userEvent.setup().click(screen.getByRole("button", { name: "Git の詳細を開く" }));
      expect(screen.getByRole("dialog", { name: "Git" }).className).toContain("bottom-0");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("the letters on a card's tile stand in for an icon", () => {
    expect(["GitHub Review", "GitHub", "Git", "OK", "Pondering", "カンバン"].map(monogram)).toEqual(["GR", "GH", "Git", "OK", "P", "カ"]);
  });
});
