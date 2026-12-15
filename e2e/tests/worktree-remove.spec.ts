// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Removing a worktree from its row's menu in the background (the Beta feature worktree-remove-background,
// 4rtofl/Gasho.Epic#804): the dialog closes once pressed, the row says 「削除中」 while the other worktrees can be
// opened, and the row goes once gasho-daemon has removed it. A failure is told at the top of the screen and gives the
// row back; changes that would be lost open the dialog again at 「変更を捨てて削除」.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { BetaFeature, CommandResult } from "@gasho/protocol";
import { commandResult, type FakeDaemon } from "../harness/index.ts";
import { worktreeSession } from "./home-sidebar.ts";
import { expect, test } from "./fixtures.ts";
import { deferred, openHome, sidebar } from "./launch-helpers.ts";
import { CLIENT_SOCKET } from "./screen.ts";

/** Tells every page of the context, in place of what gasho-hub tells of the Beta features, that the feature is enabled. */
async function removeInBackground(context: BrowserContext): Promise<void> {
  const feature: BetaFeature = {
    id: "worktree-remove-background",
    name: "worktree の削除を裏で進める",
    description: "",
    epic: "4rtofl/Gasho.Epic#804",
    status: "trial",
    default: true,
    requires: {},
    on: true,
    chosen: false,
    enabled: true,
    missing: [],
  };
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string };
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: { channel: "beta", features: [feature], concluded: [] } }));
    });
  });
}

/** A worktree's row in the sidebar, by its branch. */
const row = (nav: Locator, branch: string) => nav.getByRole("button", { name: new RegExp(`^${branch}`) });

/** Opens the dialog of the row's 「削除…」. */
async function askToRemove(page: Page, branch: string): Promise<Locator> {
  await row(await sidebar(page), branch).click({ button: "right" });
  await page.getByRole("menu").getByRole("menuitem", { name: "削除…" }).click();
  const dialog = page.getByRole("alertdialog", { name: "worktree を削除しますか？" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Answers worktree.remove once the test says, as gasho-daemon does after the sessions in it ended. */
function holdRemovals(daemon: FakeDaemon): { answer: (result: CommandResult) => void } {
  let pending = deferred<CommandResult>();
  daemon.handle("worktree.remove", async (msg) => {
    const result = await pending.promise;
    pending = deferred<CommandResult>();
    return commandResult(msg, result);
  });
  return { answer: (result) => pending.resolve(result) };
}

test("Beta 機能 worktree-remove-background が On なら、「削除する」で確認の画面が閉じ、削除中も別の worktree を開け、終わると行が消える", async ({ page, hub, context, isMobile }) => {
  test.skip(isMobile, "右クリックのメニュー");
  await removeInBackground(context);
  const a = worktreeSession("消す方", { branch: "feat/a" });
  const b = worktreeSession("開く方", { branch: "feat/b" });
  const daemon = await hub.fakeDaemon({ name: "mac", sessions: [a, b] });
  const removals = holdRemovals(daemon);
  await openHome(page, 1);
  const nav = await sidebar(page);

  const dialog = await askToRemove(page, "feat/a");
  await dialog.getByRole("button", { name: "削除する" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await daemon.waitFor("worktree.remove")).toMatchObject({ path: a.cwd, branch: "feat/a" });
  await expect(row(nav, "feat/a")).toContainText("削除中");

  // While it is being removed, another worktree's session opens and is worked in.
  await row(nav, "feat/b").click();
  await expect(page).toHaveURL(new RegExp(`#/s/${daemon.machineId}/${b.sessionId}$`));

  daemon.setSessions([b]);
  removals.answer({ ok: true, ended: [a.sessionId] });
  await expect(row(nav, "feat/a")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/s/${daemon.machineId}/${b.sessionId}$`));
});

test("裏の削除で消せなかったら、画面の上に理由が出て行が戻り、変更が残っていたら「変更を捨てて削除」の形で開き直す", async ({ page, hub, context, isMobile }) => {
  test.skip(isMobile, "右クリックのメニュー");
  await removeInBackground(context);
  const a = worktreeSession("消す方", { branch: "feat/a" });
  const daemon = await hub.fakeDaemon({ name: "mac", sessions: [a] });
  const removals = holdRemovals(daemon);
  await openHome(page, 1);
  const nav = await sidebar(page);

  await (await askToRemove(page, "feat/a")).getByRole("button", { name: "削除する" }).click();
  await expect(row(nav, "feat/a")).toContainText("削除中");
  removals.answer({ ok: false, error: "git worktree remove が失敗しました：使用中です" });
  await expect(page.getByRole("status").filter({ hasText: "「feat/a」：git worktree remove が失敗しました：使用中です" })).toBeVisible();
  await expect(row(nav, "feat/a")).not.toContainText("削除中");

  await (await askToRemove(page, "feat/a")).getByRole("button", { name: "削除する" }).click();
  removals.answer({ ok: false, error: "未コミットの変更が 2 件あります。", changes: { uncommitted: 2, unpushed: 0 } });
  const again = page.getByRole("alertdialog", { name: "worktree を削除しますか？" });
  await expect(again.getByRole("alert")).toContainText("未コミットの変更 2 件があるため、削除していません。");
  await again.getByRole("button", { name: "変更を捨てて削除" }).click();
  await expect(again).toHaveCount(0);
  expect(await daemon.waitFor("worktree.remove", (m) => m.force === true)).toMatchObject({ path: a.cwd });
  daemon.setSessions([]);
  removals.answer({ ok: true, ended: [a.sessionId] });
  await expect(row(nav, "feat/a")).toHaveCount(0);
});
