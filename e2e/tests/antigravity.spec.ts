// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Antigravity (agy acp, 4rtofl/Gasho.Epic#79), the third agent beside Claude Code and Codex: picked from a "＋"'s menu
// and the launch form, its sessions marked and named as its own, and what to do where it cannot be used. First with a
// fake gasho-daemon that says what it has; then with the Rust gasho-daemon, which runs the fake agy (harness/bin/agy.ts,
// the Agent Client Protocol in the shapes agy 1.5.26 gave): talking, answering its permission and its question,
// stopping it, renaming and removing it. The tests never run a real agy.
import type { Page } from "@playwright/test";
import type { AgentInfo } from "@gasho/protocol";
import { fakeSession, type GashoHub, gashoVersion, runsRust, versionAtLeast } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { launches, LIST_PLUGIN, openHome, playList, started } from "./launch-helpers.ts";
import { replyText } from "./session-helpers.ts";

const agy = (extra: Partial<AgentInfo> = {}): AgentInfo => ({
  status: "available",
  version: "1.5.26",
  canLaunch: true,
  operations: ["effort", "files", "skills"],
  ...extra,
});

/**
 * Skips the test where the Gasho server does not relay Antigravity: one older than 4rtofl/Gasho.Hub#71 leaves it out of
 * what a working server has (its agentsOf). Told by the card of the working server `name` on the 端末 screen, whose
 * line of Antigravity says how it is once it is relayed.
 */
async function needsRelay(page: Page, name: string): Promise<void> {
  await page.goto("/#/devices/updates");
  await expect(machineCard(page, name).getByText(/^gasho-daemon /)).toBeVisible();
  const relayed = await antigravityLine(page, name)
    .first()
    .waitFor({ timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  test.skip(!relayed, "Antigravity を中継する gasho-hub（4rtofl/Gasho.Hub#71 から。GASHO_E2E_HUB_BIN）が要る");
}

/** The card of the working server `name` on the 端末 screen. */
const machineCard = (page: Page, name: string) => page.getByRole("main").getByRole("article", { name, exact: true });
/** The line of Antigravity on the card of the working server `name`: its name, version, and what is wrong with it. */
const antigravityLine = (page: Page, name: string) =>
  machineCard(page, name)
    .getByRole("list", { name: "エージェント" })
    .getByRole("listitem")
    .filter({ hasText: /^Antigravity/ });

/** The first Gasho server that relays Antigravity (4rtofl/Gasho.Hub#101): the screen tells it by this version. */
const ANTIGRAVITY_HUB_VERSION = "1.27.2";

/** The launch form of the home screen, opened once it tells `machines` working servers. */
async function openForm(page: Page, machines?: number) {
  if (machines === undefined) await page.goto("/");
  else await openHome(page, machines);
  await page.getByRole("main").getByRole("button", { name: "新しいセッション", exact: true }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: "新しいセッションを起動する" })).toBeVisible();
  return page.getByRole("main");
}

test.describe("リポジトリのカテゴリーの「＋」", () => {
  test.use({ grouping: null });

  test("＋のメニューで Antigravity を選ぶと、Antigravity のセッションが起動し、印と呼び名が Antigravity になる", async ({ page, hub, isMobile }) => {
    test.skip(isMobile, "右クリックのメニュー");
    const daemon = await hub.fakeDaemon({
      name: "mac",
      capabilities: { agents: { antigravity: agy() } },
      repos: [{ path: "/work/app", worktrees: [{ path: "/work/app", branch: "main" }] }],
    });
    daemon.handle("session.launch", (msg) => started(daemon, msg, {}, { agent: msg.agent, name: "Antigravity の作業" }));
    await needsRelay(page, "mac");
    await openHome(page, 1);
    const plus = page.getByRole("navigation", { name: "メニュー" }).getByRole("button", { name: /^app で新しいセッションを起動/ });
    await expect(plus).toHaveAttribute("title", /：Claude Code（右クリックか長押しで、エージェントを選べます）$/);
    await plus.click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Claude Code", "Antigravity"]);
    await menu.getByRole("menuitem", { name: "Antigravity" }).click();
    await expect(chatBox(page)).toBeVisible();
    expect(launches(daemon).map((m) => m.agent)).toEqual(["antigravity"]);
    // Its mark, named for screen readers, above its conversation.
    await expect(page.getByRole("main").getByRole("img", { name: "Antigravity" }).first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("antigravity-session.png") });
  });
});

test.describe("サイドバーのセッションの一覧", () => {
  test.use({ hubOptions: { plugins: [LIST_PLUGIN] } });

  test("Antigravity のセッションの行に、Antigravity の印が付く", async ({ page, hub, context, isMobile }) => {
    test.skip(isMobile, "一覧はドロワーの中");
    await hub.fakeDaemon({ name: "mac", capabilities: { agents: { antigravity: agy() } }, sessions: [fakeSession({ sessionId: "0b6f3a52-9a51-4c7e-8d2b-6c1f0e4a7a01", cwd: "/work/app", name: "Antigravity の作業", agent: "antigravity" })] });
    await needsRelay(page, "mac");
    await playList(context);
    await openHome(page, 1);
    await expect(page.getByRole("navigation", { name: "メニュー" }).getByRole("img", { name: "Antigravity" })).toBeVisible();
  });
});

test.describe("偽の gasho-daemon", () => {

  test("起動フォームで Antigravity を選んで起動する。ログインしていない working server では選べず、ログインのコマンドを出す", async ({ page, hub }) => {
    const ok = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/work/a"], agents: { antigravity: agy() } } });
    await hub.fakeDaemon({ name: "linux", capabilities: { folders: ["/work/b"], agents: { antigravity: agy({ status: "loginRequired" }) } } });
    ok.handle("session.launch", (msg) => started(ok, msg, {}, { agent: msg.agent }));
    await needsRelay(page, "linux");
    const dialog = await openForm(page, 2);
    await dialog.getByRole("combobox", { name: "working server" }).selectOption({ label: "linux" });
    const agent = dialog.getByRole("combobox", { name: /^エージェント/ });
    await expect(agent.getByRole("option", { name: "Antigravity" })).toHaveJSProperty("disabled", true);
    await expect(dialog.getByText("linux で agy acp --login を実行すると使えます。")).toBeVisible();

    await dialog.getByRole("combobox", { name: "working server" }).selectOption({ label: "mac" });
    await agent.selectOption("antigravity");
    await expect(dialog.getByPlaceholder("空なら、最初のメッセージから付けます")).toBeVisible();
    await dialog.getByRole("button", { name: "起動する", exact: true }).click();
    await expect(chatBox(page)).toBeVisible();
    expect(launches(ok).map((m) => m.agent)).toEqual(["antigravity"]);
  });

  test("端末の画面に、Antigravity の状態と、ログインのコマンドが出る", async ({ page, hub }) => {
    await hub.fakeDaemon({ name: "login", version: "1.24.1", capabilities: { agents: { antigravity: agy({ status: "loginRequired" }) } } });
    await needsRelay(page, "login");
    const line = antigravityLine(page, "login");
    await expect(line).toContainText(/^Antigravity\s*1\.5\.26\s*ログインしていません/);
    await expect(line).toContainText("agy acp --login");
  });

  test("agy が無い working server では、Antigravity を中継する Gasho サーバー（1.27.2 から）なら agy の入れ方を、古い Gasho サーバーなら更新を出す", async ({ page, hub }) => {
    // A gasho-daemon that knows Antigravity and did not find agy lists none; an older Gasho server leaves it out anyway.
    await hub.fakeDaemon({ name: "none", version: "1.24.1", capabilities: { agents: {} } });
    await page.goto("/#/devices/updates");
    const version = (await page.getByText(/^gasho-hub \d/).textContent())!.replace("gasho-hub ", "");
    const relays = versionAtLeast(version, ANTIGRAVITY_HUB_VERSION);
    const card = machineCard(page, "none");
    await expect(card.getByText(/^gasho-daemon /)).toBeVisible();
    const line = antigravityLine(page, "none");
    if (relays) {
      await expect(line).toHaveText(/^Antigravity\s*agy が見つかりません（PATH に置くか、GASHO_AGY_BIN で指します）$/);
      await expect(card).not.toContainText("Gasho サーバーを");
    } else {
      await expect(line).toHaveText(new RegExp(`^Antigravity\\s*Gasho サーバーを ${ANTIGRAVITY_HUB_VERSION.replaceAll(".", "\\.")} 以降に更新すると使えます$`));
      await expect(card).not.toContainText("agy が見つかりません");
    }
    await page.screenshot({ path: test.info().outputPath(`antigravity-devices-${relays ? "relays" : "old-hub"}.png`) });
  });
});

test.describe("本物の gasho-daemon と偽の agy", () => {
  test.skip(!runsRust("daemon"), "Antigravity を動かす Rust 版の gasho-daemon（1.23.2 から。GASHO_E2E_DAEMON_BIN）が要る");

  /**
   * The first gasho-daemon that puts its hook in ~/.gemini/config/hooks.json the first time it starts Antigravity, and
   * tells so in the answer to the launch (4rtofl/Gasho.Daemon#153).
   */
  const HOOK_DAEMON_VERSION = "1.27.2";
  const putsHook = (): boolean => versionAtLeast(gashoVersion("daemon"), HOOK_DAEMON_VERSION);

  /**
   * Starts a session of Antigravity from the launch form, named `name`, and waits until its chat box shows. Where
   * gasho-daemon told something with the launch, the form says 起動しました。 and it, and stays until セッションを開く is
   * pressed (launch.tsx, by design): pressed here. Gives what was told, or undefined where the session opened at once.
   */
  async function launchAntigravity(page: Page, name: string): Promise<string | undefined> {
    const dialog = await openForm(page);
    await dialog.getByRole("combobox", { name: /^エージェント/ }).selectOption("antigravity");
    await dialog.getByLabel(/^名前/).fill(name);
    await dialog.getByRole("button", { name: "起動する", exact: true }).click();
    const open = dialog.getByRole("button", { name: "セッションを開く" });
    await expect(chatBox(page).or(open)).toBeVisible({ timeout: 30_000 });
    let warning: string | undefined;
    if (await open.isVisible()) {
      await expect(dialog.getByText("起動しました。")).toBeVisible();
      await expect(page).not.toHaveURL(/#\/s\//);
      warning = (await dialog.getByText("起動しました。").locator("xpath=following-sibling::p[1]").textContent()) ?? "";
      await open.click();
    }
    await expect(page).toHaveURL(/#\/s\/[^/]+\/[^/]+/);
    await expect(chatBox(page)).toBeVisible({ timeout: 30_000 });
    return warning;
  }

  async function say(page: Page, text: string): Promise<void> {
    await chatBox(page).fill(text);
    await page.getByRole("button", { name: "送信" }).click();
  }

  /** The methods of the Agent Client Protocol gasho-daemon sent the fake agy, oldest first. */
  async function sent(hub: GashoHub): Promise<string[]> {
    const fs = await import("node:fs/promises");
    const text = await fs.readFile(`${hub.home}/.gasho-e2e/agy.acp.jsonl`, "utf8").catch(() => "");
    return text
      .split("\n")
      .filter(Boolean)
      .map((l) => (JSON.parse(l) as { m: { method?: string } }).m.method ?? "")
      .filter(Boolean);
  }

  test("画面から起動し、発言と応答、権限の許可と拒否、質問への回答、割り込み、名前の変更、削除ができる", async ({ page, hub, isMobile }) => {
    test.skip(isMobile, "タブの右クリックのメニュー");
    test.slow();
    await hub.startDaemon({ name: "real", folders: ["work/gasho"], antigravity: true });
    await needsRelay(page, "real");
    // It can be used: its version only.
    await expect(antigravityLine(page, "real")).toHaveText(/^Antigravity\s*1\.5\.26$/);
    // HOME is new for each test, so this is the first launch: gasho-daemon puts its hook in and tells so.
    const warning = await launchAntigravity(page, "ACP の試験");
    if (putsHook()) {
      expect(warning).toContain("~/.gemini/config/hooks.json");
      const fs = await import("node:fs/promises");
      await expect(fs.access(`${hub.home}/.gemini/config/hooks.json`)).resolves.toBeUndefined();
    }
    await expect(page.getByRole("main").getByRole("img", { name: "Antigravity" }).first()).toBeVisible();
    // Antigravity's own model, not Claude Code's.
    await expect(page.getByRole("button", { name: /^モデル：Gemini 4 Neon/ })).toBeVisible({ timeout: 15_000 });

    await say(page, "はじめの発言");
    await expect(replyText(page, "応答：はじめの発言")).toBeVisible();

    // Only allow and deny: agy offers no "always".
    await say(page, "権限を許可して");
    await expect(page.getByRole("button", { name: "許可", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /今後も許可/ })).toHaveCount(0);
    await page.getByRole("button", { name: "許可", exact: true }).click();
    await expect(replyText(page, "許可を受けました")).toBeVisible();
    await say(page, "権限を拒否して");
    await page.getByRole("button", { name: "拒否", exact: true }).click();
    await expect(replyText(page, "拒否を受けました")).toBeVisible();

    await say(page, "質問して");
    await expect(page.getByText("Antigravity からの質問")).toBeVisible();
    await page.getByRole("radio", { name: /^B/ }).check();
    await page.getByRole("button", { name: "回答する" }).click();
    await expect(replyText(page, "答え：B")).toBeVisible();

    // Stopped while it writes: the button that sends turns into 停止 once the chat box is empty.
    await say(page, "長く書いて");
    await page.getByRole("button", { name: "停止" }).click();
    await expect.poll(() => sent(hub)).toContain("session/cancel");
    await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);

    // Renamed in Gasho only: agy is told nothing.
    // From the menu of the session's tab, which names its agent before its name.
    const nav = page.getByRole("navigation", { name: "この worktree のセッション" });
    await nav.getByRole("button", { name: "Antigravity ACP の試験" }).click({ button: "right" });
    await page.getByRole("menu").getByRole("menuitem", { name: "名前を変更…" }).click();
    const rename = page.getByRole("dialog", { name: /名前/ });
    await expect(rename).toContainText("Gasho での名前を変えます。Antigravity の会話の題名は、そのまま残ります。");
    await rename.getByRole("textbox", { name: "名前" }).fill("新しい名前");
    await rename.getByRole("button", { name: "変更する" }).click();
    await expect(nav.getByRole("button", { name: "Antigravity 新しい名前" })).toBeVisible();

    // Removed from Gasho: agy closes the conversation, and keeps it.
    await nav.getByRole("button", { name: "Antigravity 新しい名前" }).click({ button: "right" });
    await page.getByRole("menu").getByRole("menuitem", { name: "削除…" }).click();
    const remove = page.getByRole("alertdialog", { name: "セッションを削除しますか？" });
    await expect(remove).toContainText("「新しい名前」を Gasho の一覧から外します。");
    await expect(remove).toContainText("会話は real の Antigravity に残ります。");
    await remove.getByRole("button", { name: "削除する" }).click();
    await expect(nav.getByRole("button", { name: "Antigravity 新しい名前" })).toHaveCount(0);
    await expect.poll(() => sent(hub)).toContain("session/close");
  });

  /** What gasho-daemon set with session/set_config_option, oldest first: [configId, value]. */
  async function configured(hub: GashoHub): Promise<[string, string][]> {
    const fs = await import("node:fs/promises");
    const text = await fs.readFile(`${hub.home}/.gasho-e2e/agy.acp.jsonl`, "utf8").catch(() => "");
    return text
      .split("\n")
      .filter(Boolean)
      .map((l) => (JSON.parse(l) as { m: { method?: string; params?: { configId?: string; value?: string } } }).m)
      .filter((m) => m.method === "session/set_config_option")
      .map((m) => [m.params?.configId ?? "", String(m.params?.value ?? "")]);
  }

  test("入力欄で Antigravity のモデルと、そのモデルの Effort を選んで送る。Effort の無いモデルでは出さず、設定の既定で起動する（4rtofl/Gasho.Web#62）", async ({ page, hub }) => {
    test.slow();
    await hub.startDaemon({ name: "real", folders: ["work/gasho"], antigravity: true });
    await needsRelay(page, "real");

    // Before a session of Antigravity was opened on the working server, gasho-daemon has not learned its models.
    await page.goto("/#/settings/antigravity");
    await expect(page.getByText("Antigravity のセッションを開くと、Antigravity のモデルの一覧から選べます。")).toBeVisible();

    expect(await launchAntigravity(page, "モデルの試験")).toEqual(putsHook() ? expect.stringContaining("~/.gemini/config/hooks.json") : undefined);
    // Learned from the session: Gemini 4 Neon at its default, High.
    await expect(page.getByRole("button", { name: /^モデル：Gemini 4 Neon/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Effort：High" })).toBeVisible();
    await page.getByRole("button", { name: /^モデル：Gemini 4 Neon/ }).click();
    const models = page.getByRole("listbox", { name: "モデル" });
    await expect(models.getByRole("option")).toHaveText([/Gemini 4 Neon.*いま/, /Gemini 4 Carbon/, /Gemini Pro Orchestrator/, /Claude Sonnet 5.5/]);
    await page.keyboard.press("Escape");

    // xHigh, which Neon has.
    await page.getByRole("button", { name: "Effort：High" }).click();
    await expect(page.getByRole("menuitemradio")).toHaveText([/Low/, /Medium/, /High.*いま/, /xHigh/]);
    await page.getByRole("menuitemradio", { name: /xHigh/ }).click();
    await say(page, "上げて");
    await expect(replyText(page, "応答：上げて")).toBeVisible();
    await expect(page.getByRole("button", { name: "Effort：xHigh" })).toBeVisible();
    expect(await configured(hub)).toContainEqual(["thought_level", "xhigh"]);

    // Claude Sonnet 5.5, not used yet: gasho-daemon offers four levels for it until it learns its own. It has no xHigh:
    // the screen sends the model only, agy moves the level to High, and its levels are learned.
    await page.getByRole("button", { name: /^モデル：Gemini 4 Neon/ }).click();
    await models.getByRole("option", { name: /Claude Sonnet 5.5/ }).click();
    const before = (await configured(hub)).length;
    await say(page, "モデルを変えて");
    await expect(replyText(page, "応答：モデルを変えて")).toBeVisible();
    await expect(page.getByRole("button", { name: /^モデル：Claude Sonnet 5.5/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Effort：High" })).toBeVisible();
    expect((await configured(hub)).slice(before)).toEqual([["model", "claude-sonnet-5-5"]]);
    await page.getByRole("button", { name: "Effort：High" }).click();
    await expect(page.getByRole("menuitemradio")).toHaveText([/Low/, /Medium/, /High.*いま/]);
    await page.keyboard.press("Escape");

    // An Orchestrator model has no Effort.
    await page.getByRole("button", { name: /^モデル：Claude Sonnet 5.5/ }).click();
    await models.getByRole("option", { name: /Gemini Pro Orchestrator/ }).click();
    await say(page, "まとめて");
    await expect(replyText(page, "応答：まとめて")).toBeVisible();
    await expect(page.getByRole("button", { name: /^モデル：Gemini Pro Orchestrator/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Effort：/ })).toHaveCount(0);

    // The defaults, from the models learned: a new session starts with them.
    await page.goto("/#/settings/antigravity");
    const sonnet = page.getByRole("radiogroup", { name: "Antigravity の既定のモデル" }).getByRole("radio", { name: "Claude Sonnet 5.5" });
    await sonnet.click();
    await expect(sonnet).toHaveAttribute("aria-checked", "true");
    // Only Claude Sonnet 5.5's levels.
    const gauge = page.getByRole("radiogroup", { name: "Antigravity の既定の Effort" });
    await expect(gauge.getByRole("radio", { name: /xHigh/ })).toHaveCount(0);
    await gauge.getByRole("radio", { name: /^Low/ }).click();
    await expect(gauge.getByRole("radio", { name: /^Low/ })).toHaveAttribute("aria-checked", "true");
    await page.screenshot({ path: test.info().outputPath("antigravity-defaults.png") });
    const launched = (await configured(hub)).length;
    // The hook is in already: the second launch opens the session at once.
    expect(await launchAntigravity(page, "既定の試験")).toBeUndefined();
    await expect(page.getByRole("button", { name: /^モデル：Claude Sonnet 5.5/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Effort：Low" })).toBeVisible();
    expect((await configured(hub)).slice(launched)).toEqual([
      ["model", "claude-sonnet-5-5"],
      ["thought_level", "low"],
    ]);
    await page.screenshot({ path: test.info().outputPath("antigravity-models.png") });
  });

  test("ログインしていない agy では、Antigravity を選べず、working server で実行するコマンドを出す", async ({ page, hub }) => {
    await hub.agy.set({ loggedIn: false });
    await hub.startDaemon({ name: "real", folders: ["work/gasho"], antigravity: true });
    await needsRelay(page, "real");
    await expect(antigravityLine(page, "real")).toContainText(/^Antigravity\s*1\.5\.26\s*ログインしていません/);
    await expect(page.getByText("agy acp --login", { exact: true })).toBeVisible();
    const dialog = await openForm(page);
    await expect(dialog.getByRole("combobox", { name: /^エージェント/ }).getByRole("option", { name: "Antigravity" })).toHaveJSProperty("disabled", true);
    await expect(dialog.getByText("real で agy acp --login を実行すると使えます。")).toBeVisible();
    // gasho-daemon asked agy whether it is logged in, and started no conversation.
    expect((await hub.agy.calls()).map((c) => c.args[0])).not.toContain("acp");
  });
});
