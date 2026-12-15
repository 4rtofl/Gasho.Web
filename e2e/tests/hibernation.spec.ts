// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the chat box says above it about a session that could not come back from hibernation (HibernationNotice).
import { fakeSession } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";

const WORKTREE = { path: "/work/gasho", repo: "/work/gasho", branch: "main" };
const ID = "7a1b2c3d-0000-4000-8000-000000000001";

test("再開できなかった理由に空白の無い長いパスがあっても、枠の端で折り返し、はみ出さない", async ({ page, hub }) => {
  const path = "/Users/me/.local/share/gasho/worktrees/gasho/feature_with_a_very_long_name_that_has_no_spaces_or_hyphens_in_it_at_all/session.jsonl";
  const daemon = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: ID, cwd: WORKTREE.path, name: "一つ目", worktree: WORKTREE, hibernation: "hibernated", resumeError: `ENOENT: no such file or directory, open '${path}'` })],
  });
  await page.goto(`/#/s/${daemon.machineId}/${ID}`);
  const reason = page.getByRole("alert").getByText(path, { exact: false });
  await expect(reason).toBeVisible();
  const { scroll, client } = await reason.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
});
