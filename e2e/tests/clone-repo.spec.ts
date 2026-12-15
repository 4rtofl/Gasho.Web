// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Cloning a repository from the button beside the menu of the sidebar's list of worktrees, in its palette (a box and
// the list under it, a step at a time: the repository, the folder to put it in, its name; then the clone's stages):
// with this checkout's gasho-daemon and a gh that makes a repository, what the sidebar then lists, which working server
// it lands on, and what is said when it cannot be done. Then, with fake daemons, the wait and a clone that cannot be
// registered.
import fs from "node:fs/promises";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { RegisteredRepo } from "@gasho/protocol";
import { commandResult, type GashoHub } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { deferred, openHome, sidebar } from "./launch-helpers.ts";
import { routeConnection } from "./screen.ts";

const TITLE = "リポジトリを clone";
const LIB: RegisteredRepo = { path: "/work/lib", worktrees: [{ path: "/work/lib", branch: "trunk" }] };
const PLACE = "置くフォルダーを探すか、/ から始まるパスを入れる";
const NAME = "フォルダーの名前";

/** Opens the palette from the sidebar (on a phone, from its drawer). */
async function openClone(page: Page): Promise<Locator> {
  await (await sidebar(page)).getByRole("button", { name: TITLE, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible();
  return dialog;
}

const box = (dialog: Locator) => dialog.getByRole("combobox");
const option = (dialog: Locator, text: string | RegExp) => dialog.getByRole("option").filter({ hasText: text });
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Types the repository in and picks it (the row of what was typed in). */
async function pickRepo(dialog: Locator, repo: string): Promise<void> {
  await box(dialog).fill(repo);
  await box(dialog).press("Enter");
  await expect(box(dialog)).toHaveAttribute("placeholder", PLACE);
}

/** Types an absolute path in, and picks it on the working server `server` (the only one when not given). */
async function pickFolder(dialog: Locator, folder: string, server?: string): Promise<void> {
  await box(dialog).fill(folder);
  const rows = dialog.getByRole("option").filter({ hasText: new RegExp(`^${escape(folder)}${server ? escape(server) : ""}`) });
  await rows.first().click();
  await expect(box(dialog)).toHaveAttribute("placeholder", NAME);
}

/** Puts the repository into the folder (under the name, when given) and starts the clone with Enter. */
async function clone(dialog: Locator, o: { repo: string; folder: string; server?: string; name?: string }): Promise<void> {
  await pickRepo(dialog, o.repo);
  await pickFolder(dialog, o.folder, o.server);
  if (o.name !== undefined) await box(dialog).fill(o.name);
  await box(dialog).press("Enter");
}

/** The stage the clone is at, said in place of the box. */
const status = (dialog: Locator) => dialog.getByRole("status").first();

/** Closes the palette, once the clone has ended, from its row 「閉じる」. */
async function close(dialog: Locator): Promise<void> {
  await option(dialog, /^閉じる$/).click();
  await expect(dialog).toBeHidden();
}

/**
 * A gasho-daemon of this checkout whose gh makes a repository with one commit on main, and writes down what it was
 * asked. `owner/missing` is a repository GitHub does not have.
 */
async function realDaemon(hub: GashoHub, name: string): Promise<{ asked: () => Promise<string> }> {
  const log = path.join(hub.root, `${name}-gh.log`);
  const gh = path.join(hub.root, `${name}-gh`);
  await fs.writeFile(
    gh,
    `#!/bin/sh
[ "$1 $2" = "repo clone" ] || exit 0
echo "$3 $4" >> "${log}"
if [ "$3" = owner/missing ]; then echo "GraphQL: Could not resolve to a Repository with the name 'owner/missing'." >&2; exit 1; fi
git init -q -b main "$4" && git -C "$4" -c user.name=e2e -c user.email=e2e@example.invalid commit -q --allow-empty -m first
`,
    { mode: 0o755 },
  );
  await hub.startDaemon({ name, env: { GASHO_GH_BIN: gh } });
  return { asked: () => fs.readFile(log, "utf8").catch(() => "") };
}

test("clone すると登録され、選んだ working server のリポジトリとしてサイドバーに出る", async ({ page, hub }) => {
  test.slow();
  const first = await realDaemon(hub, "first");
  const second = await realDaemon(hub, "second");
  const parent = path.join(hub.home, "code");
  await fs.mkdir(parent);
  await openHome(page, 2);

  const dialog = await openClone(page);
  await pickRepo(dialog, "https://github.com/owner/tool.git");
  await pickFolder(dialog, parent, "second");
  await expect(box(dialog)).toHaveValue("tool");
  await expect(option(dialog, `${parent}/tool`)).toContainText("owner/tool を second に clone します");
  await box(dialog).press("Enter");

  await expect(status(dialog)).toHaveText("終わりました", { timeout: 30_000 });
  await expect(dialog.getByText(path.join(parent, "tool"), { exact: true })).toBeVisible();
  await close(dialog);
  await expect((await sidebar(page)).getByRole("button", { name: /^main/ })).toBeVisible({ timeout: 30_000 });
  await fs.access(path.join(parent, "tool", ".git"));
  expect(await second.asked()).toBe("https://github.com/owner/tool.git tool\n");
  expect(await first.asked()).toBe("");
});

test("間違ったリポジトリは選べず、無いフォルダー、すでにある名前、GitHub に無いリポジトリでは、理由を出して何も変えない", async ({ page, hub }) => {
  test.slow();
  const daemon = await realDaemon(hub, "only");
  const parent = path.join(hub.home, "code");
  await fs.mkdir(path.join(parent, "taken"), { recursive: true });
  await fs.writeFile(path.join(parent, "taken", "keep.txt"), "keep");
  await openHome(page, 1);
  const dialog = await openClone(page);
  const alert = dialog.getByRole("alert");
  /** Back to the repository, from the clone that failed. */
  const again = async () => {
    await option(dialog, /^リポジトリを選び直す$/).click();
    await expect(box(dialog)).toHaveAttribute("placeholder", "clone するリポジトリ（owner/name か URL）");
  };

  // Not owner/name nor a URL: no row offers to clone it as typed in, and Enter picks nothing.
  await box(dialog).fill("not a repo");
  await expect(option(dialog, "入れたとおりに clone します")).toHaveCount(0);
  await box(dialog).press("Enter");
  await expect(box(dialog)).toHaveAttribute("placeholder", "clone するリポジトリ（owner/name か URL）");
  await box(dialog).fill("owner/tool");
  await expect(option(dialog, "入れたとおりに clone します")).toHaveCount(1);

  await clone(dialog, { repo: "owner/tool", folder: path.join(hub.home, "nowhere") });
  await expect(alert).toContainText("clone できませんでした");
  await expect(alert).toContainText("フォルダーがありません");
  await again();

  await clone(dialog, { repo: "owner/tool", folder: parent, name: "taken" });
  await expect(alert).toContainText("すでにあります");
  await again();

  await clone(dialog, { repo: "owner/missing", folder: parent });
  await expect(alert).toContainText("GitHub にこのリポジトリが見つかりません");

  await expect(dialog).toBeVisible();
  expect(await fs.readdir(parent)).toEqual(["taken"]);
  expect(await fs.readFile(path.join(parent, "taken", "keep.txt"), "utf8")).toBe("keep");
  // Only the repository that passed every check reached gh.
  expect(await daemon.asked()).toBe("owner/missing missing\n");
  await expect((await sidebar(page)).getByRole("button", { name: /^main/ })).toHaveCount(0);
});

test("信頼済みのフォルダーとその親を候補に出し、clone のあいだは閉じられない", async ({ page, hub, isMobile }) => {
  const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/home/me/repos/app"] } });
  const answer = deferred();
  daemon.handle("repo.clone", async (msg) => {
    await answer.promise;
    return commandResult(msg, { ok: true, path: `${msg.parent}/${msg.name ?? "lib"}` });
  });
  daemon.handle("repo.register", (msg) => {
    daemon.setRepos([{ ...LIB, path: msg.path }]);
    return commandResult(msg, { ok: true, path: msg.path });
  });
  await openHome(page, 1);
  const dialog = await openClone(page);
  await pickRepo(dialog, "owner/lib");
  await expect(dialog.getByRole("option")).toHaveText([
    "/home/me/repos信頼しているフォルダーが 1 つあるフォルダー",
    "/home/me/repos/appClaude Code が信頼しているフォルダー",
  ]);
  await option(dialog, /^\/home\/me\/repos信頼している/).click();
  await expect(option(dialog, "/home/me/repos/lib")).toContainText("owner/lib を mac に clone します");
  await box(dialog).press("Enter");

  await expect(status(dialog)).toHaveText("clone しています");
  await expect(dialog).toContainText("大きいリポジトリでは最長 10 分かかります。終わるまで、この画面は閉じられません。");
  // On a phone, Esc would close the drawer behind the dialog too (#183).
  if (!isMobile) await page.keyboard.press("Escape");
  await page.mouse.click(2, 2);
  await expect(dialog).toBeVisible();

  answer.resolve();
  await expect(status(dialog)).toHaveText("終わりました");
  await close(dialog);
  await expect((await sidebar(page)).getByRole("button", { name: /^trunk/ })).toBeVisible();
});

test("clone できて登録できないと、clone 先と理由を出す", async ({ page, hub }) => {
  const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/home/me/repos/app"] } });
  daemon.handle("repo.clone", (msg) => commandResult(msg, { ok: true, path: "/home/me/repos/lib" }));
  daemon.handle("repo.register", (msg) => commandResult(msg, { ok: false, error: "登録先に書き込めません。" }));
  await openHome(page, 1);
  const dialog = await openClone(page);
  await clone(dialog, { repo: "owner/lib", folder: "/home/me/repos" });
  const alert = dialog.getByRole("alert");
  await expect(alert).toContainText("clone できましたが、登録できませんでした");
  await expect(alert).toContainText("/home/me/repos/lib");
  await expect(alert).toContainText("登録先に書き込めません。");
  await close(dialog);
});

test("clone の途中で接続が切れると、結果が分からないことと clone 先を出し、閉じられる", async ({ page, hub }) => {
  const conn = await routeConnection(page);
  const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/home/me/repos/app"] } });
  const answer = deferred();
  daemon.handle("repo.clone", async (msg) => {
    await answer.promise;
    return commandResult(msg, { ok: true, path: "/home/me/repos/lib" });
  });
  await openHome(page, 1);
  const dialog = await openClone(page);
  await clone(dialog, { repo: "owner/lib", folder: "/home/me/repos" });
  await expect(dialog).toContainText("最長 10 分");
  await expect.poll(() => daemon.received.some((m) => m.type === "repo.clone")).toBe(true);

  await conn.drop();
  const alert = dialog.getByRole("alert");
  await expect(alert).toContainText("clone できたか分かりません");
  await expect(alert).toContainText("/home/me/repos/lib");
  await expect(alert).toContainText("「リポジトリを登録・解除…」");

  // The working server finishes after the page has connected again: nothing is registered behind the person's back.
  await expect.poll(() => conn.made).toBeGreaterThan(1);
  answer.resolve();
  await expect(alert).toBeVisible();
  expect(daemon.received.filter((m) => m.type === "repo.register")).toEqual([]);
  await close(dialog);
});

test("選んだ working server がオフラインになると、別の working server に切り替えず、理由を出して clone できない", async ({ page, hub }) => {
  const alpha = await hub.fakeDaemon({ name: "alpha" });
  const zeta = await hub.fakeDaemon({ name: "zeta" });
  await openHome(page, 2);
  const dialog = await openClone(page);
  await pickRepo(dialog, "owner/lib");
  await pickFolder(dialog, "/srv/code", "zeta");

  await zeta.disconnect();
  await expect(dialog.getByRole("alert")).toContainText("zeta では、いま clone できません");
  const target = option(dialog, "/srv/code/lib");
  await expect(target).toContainText("owner/lib を zeta に clone します");
  await expect(target).toHaveAttribute("aria-disabled", "true");
  await box(dialog).press("Enter");
  // Not waiting for it to be enabled, as click() would.
  await target.dispatchEvent("click");
  await expect(box(dialog)).toHaveAttribute("placeholder", NAME);
  expect(alpha.received.filter((m) => m.type === "repo.clone")).toEqual([]);
});

test("clone の途中で working server の接続が切れると、失敗とせず、結果が分からないことと clone 先を出す", async ({ page, hub }) => {
  const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/home/me/repos/app"] } });
  daemon.handle("repo.clone", () => new Promise(() => undefined));
  await openHome(page, 1);
  const dialog = await openClone(page);
  await clone(dialog, { repo: "owner/lib", folder: "/home/me/repos" });
  await expect.poll(() => daemon.received.some((m) => m.type === "repo.clone")).toBe(true);

  await daemon.disconnect();
  const alert = dialog.getByRole("alert");
  await expect(alert).toContainText("clone できたか分かりません");
  await expect(alert).toContainText("/home/me/repos/lib");
  await expect(alert).toContainText("「リポジトリを登録・解除…」");
  await close(dialog);
});

test("フォルダーの候補が変わっても、選んでいる clone 先は変わらない", async ({ page, hub }) => {
  const daemon = await hub.fakeDaemon({ name: "mac", capabilities: { folders: ["/home/me/repos/app", "/home/me/work/site"] } });
  daemon.handle("repo.clone", (msg) => commandResult(msg, { ok: false, error: "e2e: ここで止める" }));
  await openHome(page, 1);
  const dialog = await openClone(page);
  const clones = () => daemon.received.filter((m) => m.type === "repo.clone");
  await pickRepo(dialog, "owner/lib");

  // A folder comes to be offered while one is being looked for.
  daemon.setCapabilities({ folders: ["/home/aaa/work/site", "/home/me/repos/app", "/home/me/work/site"] });
  await expect(option(dialog, /^\/home\/aaa\/work\/siteClaude Code/)).toHaveCount(1);

  // The folder picked is no longer offered.
  await option(dialog, /^\/home\/me\/work\/siteClaude Code/).click();
  daemon.setCapabilities({ folders: ["/home/me/repos/app"] });
  await expect(option(dialog, "/home/me/work/site/lib")).toContainText("owner/lib を mac に clone します");
  await box(dialog).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("e2e: ここで止める");
  expect(clones()).toEqual([expect.objectContaining({ parent: "/home/me/work/site" })]);
});

test("ほかのリポジトリに絞り込んでいても、clone したリポジトリが一覧に出る", async ({ page, hub, isMobile }) => {
  test.skip(isMobile, "絞り込みのメニューを閉じる Esc は、スマホではドロワーも閉じる（#183）");
  const app: RegisteredRepo = { path: "/work/app", worktrees: [{ path: "/work/app", branch: "main" }] };
  const daemon = await hub.fakeDaemon({ name: "mac", repos: [app], capabilities: { folders: ["/work/app"] } });
  daemon.handle("repo.clone", (msg) => commandResult(msg, { ok: true, path: LIB.path }));
  daemon.handle("repo.register", (msg) => {
    daemon.setRepos([app, LIB]);
    return commandResult(msg, { ok: true, path: msg.path });
  });
  await openHome(page, 1);
  const bar = await sidebar(page);
  await bar.getByRole("button", { name: /^絞り込みと分け方/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "app" }).click();
  await page.keyboard.press("Escape");
  await expect(bar.getByText("worktree · app")).toBeVisible();

  const dialog = await openClone(page);
  await clone(dialog, { repo: "owner/lib", folder: "/work" });
  await expect(status(dialog)).toHaveText("終わりました");
  await close(dialog);
  await expect(bar.getByRole("button", { name: /^trunk/ })).toBeVisible();
  await expect(bar.getByRole("button", { name: /^main/ })).toBeVisible();
});
