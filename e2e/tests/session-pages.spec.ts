// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The session screen's pages (4rtofl/Gasho.Epic#312), of Claude Code, Codex and Antigravity alike, with a fake
// gasho-daemon that lists the turns as gasho-daemon does (for Codex and Antigravity, since 4rtofl/Gasho.Daemon#264):
// an instruction sent is the newest page, the agent's activity shows while it works, its answer in a card once it is
// done, what it asks in a card in place of the chat box, and the pages flip back. The rest of the session-*.spec.ts
// files run with a fake gasho-daemon of before, which lists no turns (the conversation as a whole).
import type { Page } from "@playwright/test";
import type { AgentKind, SessionInfo, TranscriptEntry } from "@gasho/protocol";
import { commandResult, type FakeDaemon, type GashoHub, runsGo } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { entry, openSession, replyText, SESSION_ID, toolCall } from "./session-helpers.ts";

const AGENTS: { agent: AgentKind; name: string; model: string; afterWork: boolean }[] = [
  { agent: "claude", name: "Claude Code", model: "Opus 5.5", afterWork: false },
  // Codex keeps what is sent while it works until the work is done (SessionInfo.queuedInputs, next).
  { agent: "codex", name: "Codex", model: "gpt-5.5", afterWork: true },
  { agent: "antigravity", name: "Antigravity", model: "Gemini 4 Neon", afterWork: false },
];

const said = (role: TranscriptEntry["role"], text: string) => entry(role, [{ type: "text", text }]);
const sendButton = (page: Page) => page.getByRole("button", { name: "送信", exact: true });
const cards = (page: Page) => page.getByRole("main").getByRole("article", { name: "AI の返答" });

/** The session screen on a session of `agent`, its conversation with turns listed. */
async function open(page: Page, hub: GashoHub, agent: AgentKind, model: string, transcript: TranscriptEntry[], session: Partial<SessionInfo> = {}): Promise<FakeDaemon> {
  return openSession(page, hub, { session: { agent, model, ...session }, transcript, daemon: { turns: true } });
}

for (const { agent, name, model, afterWork } of AGENTS) {
  test.describe(`${name} のめくる画面`, () => {
    // The TypeScript Gasho server (gasho-hub 0.x) does not relay the turns: the screen would show the conversation as
    // a whole.
    test.skip(!runsGo("hub"), "やりとりの一覧を中継する Go の gasho-hub（GASHO_E2E_HUB_BIN）が要る");

    test("指示を送ると新しいやりとりになり、作業中は Activity、終わると返答のカードが出て、前のやりとりへめくれる", async ({ page, hub }) => {
      const first = [said("user", "README を読んで"), said("assistant", "✅ README を読んだ\n\n読みました。")];
      const daemon = await open(page, hub, agent, model, first);
      const main = page.getByRole("main");
      await expect(main.getByText("1 / 1")).toBeVisible();
      await expect(cards(page)).toHaveCount(1);
      await expect(replyText(page, "読みました。")).toBeVisible();
      await expect(cards(page).getByRole("heading", { name: /README を読んだ/ })).toBeVisible();
      await expect(page.locator('[aria-placeholder="続けて指示する"]')).toBeVisible();

      // Sent while it is stopped: the newest page at once, then the agent works on it.
      daemon.handle("session.input", (msg) => {
        daemon.updateSession(SESSION_ID, { status: "busy" });
        daemon.append(SESSION_ID, [said("user", msg.text), said("assistant", "足します。"), entry("assistant", [{ type: "tool_use", id: `run-${agent}`, name: "Bash", input: JSON.stringify({ command: "npm test" }) }])]);
        return commandResult(msg);
      });
      await chatBox(page).fill("テストを足して");
      await sendButton(page).click();
      expect(await daemon.waitFor("session.input")).toMatchObject({ sessionId: SESSION_ID, text: "テストを足して" });
      await expect(main.getByText("2 / 2")).toBeVisible();
      const activity = main.getByRole("region", { name: "Activity" });
      await expect(activity).toBeVisible();
      await expect(activity.getByText("npm test")).toBeVisible();
      await expect(cards(page)).toHaveCount(0);
      // While it works, what is sent goes into its work, or for Codex after it.
      await expect(page.locator(`[aria-placeholder="${afterWork ? "作業のあとに送る指示" : "割り込んで指示する"}"]`)).toBeVisible();

      // Done: its answer in a card, with the title made of its mark.
      daemon.append(SESSION_ID, [entry("user", [{ type: "tool_result", toolUseId: `run-${agent}`, content: "ok", isError: false }]), said("assistant", "✅ テストを足した\n\n3 件足しました。")]);
      daemon.updateSession(SESSION_ID, { status: "idle" });
      daemon.endTurn(SESSION_ID);
      await expect(replyText(page, "3 件足しました。")).toBeVisible();
      await expect(cards(page).getByRole("heading", { name: /テストを足した/ })).toBeVisible();
      await expect(activity).toHaveCount(0);
      // What it did on the way is not on the page: the card holds the answer.
      await expect(main.getByText("足します。")).toHaveCount(0);

      // The page before.
      await page.getByRole("button", { name: "前のやりとり" }).click();
      await expect(main.getByText("1 / 2")).toBeVisible();
      await expect(replyText(page, "読みました。")).toBeVisible();
      await page.getByRole("button", { name: "次のやりとり" }).click();
      await expect(main.getByText("2 / 2")).toBeVisible();
      await expect(replyText(page, "3 件足しました。")).toBeVisible();
    });

    test("確認はチャット欄の代わりにカードで出て、許可を送ると作業に戻る", async ({ page, hub }) => {
      const transcript = [said("user", "PR を作って"), ...toolCall("Bash", { command: "git push" }, "ok"), said("assistant", "PR を作ります。")];
      const daemon = await open(page, hub, agent, model, transcript, {
        status: "waiting",
        permissionRequests: [{ id: `perm-${agent}`, toolName: "Bash", input: JSON.stringify({ command: "gh pr create" }), summary: "gh pr create", at: Date.now() }],
      });
      const main = page.getByRole("main");
      await expect(main.getByText("1 / 1")).toBeVisible();
      await expect(page.getByText("権限の確認")).toBeVisible();
      await expect(page.getByText("gh pr create").first()).toBeVisible();
      await expect(chatBox(page)).toHaveCount(0);

      await page.getByRole("button", { name: "許可", exact: true }).click();
      expect(await daemon.waitFor("permission.answer")).toMatchObject({ sessionId: SESSION_ID, permissionId: `perm-${agent}`, decision: "allow" });
      daemon.updateSession(SESSION_ID, { status: "busy", permissionRequests: undefined });
      await expect(page.getByText("権限の確認")).toHaveCount(0);
      await expect(main.getByRole("region", { name: "Activity" })).toBeVisible();
    });
  });
}
