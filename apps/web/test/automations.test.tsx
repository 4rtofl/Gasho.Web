// The 「自動処理」 screen (4rtofl/Gasho.Epic#251): the sidebar's item while the Beta feature is enabled, the list of each
// working server's automations, pausing one, and the runs with the sessions they started.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Automation, AutomationRun, BetaFeature, BetaInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { App } from "@/App";
import { AutomationsView } from "@/views/automations";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean, id = "github-automations"): BetaFeature => ({
  id,
  name: "GitHub の出来事で起動する自動処理",
  description: "",
  epic: "4rtofl/Gasho.Epic#251",
  status: "trial",
  default: true,
  requires: { web: "1.51.0", daemon: "1.51.0" },
  on: true,
  chosen: false,
  enabled,
  missing: [],
});
const beta = (enabled = true, requests = true): BetaInfo => ({ channel: "beta", features: [feature(enabled), feature(requests, "review-request-automations")], concluded: [] });

const triage: Automation = {
  id: "a1",
  name: "triage",
  trigger: { type: "review", repo: "4rtofl/Gasho.Epic", author: "approver", body: "判定: ❌ Reject" },
  folder: { type: "worktree" },
  prompt: "/auto-review-triage {number}",
  enabled: true,
  createdAt: 1,
  activeSince: 1,
};
const morning: Automation = {
  id: "a2",
  name: "morning",
  trigger: { type: "schedule", at: "09:00", days: ["mon", "fri"] },
  folder: { type: "path", path: "/w/gasho" },
  prompt: "/status-brief",
  enabled: false,
  createdAt: 1,
  activeSince: 1,
};

const epicReview: Automation = {
  id: "a3",
  name: "epic-review",
  trigger: { type: "reviewRequest", repo: "4rtofl/Gasho.Epic", reviewer: "@me", author: "gasho-bot" },
  folder: { type: "path", path: "/w/epic" },
  prompt: "/epic-review {number}",
  enabled: true,
  createdAt: 1,
  activeSince: 1,
  chrome: true,
};

const run = (extra: Partial<AutomationRun>): AutomationRun => ({
  id: "r1",
  automationId: "a1",
  name: "triage",
  at: Date.now() - 60_000,
  event: { kind: "review", at: 1, repo: "4rtofl/Gasho.Epic", number: 12, title: "直す", url: "https://github.com/4rtofl/Gasho.Epic/pull/12#r", author: "approver", state: "commented" },
  ...extra,
});

test("the sidebar shows 「自動処理」 while the Beta feature is enabled", async () => {
  location.hash = "#/";
  render(<App />);
  const hub = await connectHub({ beta: beta(false) });
  expect(screen.queryByRole("button", { name: "自動処理" })).toBeNull();
  await hub.say({ type: "beta", beta: beta() });
  await userEvent.setup().click(screen.getByRole("button", { name: "自動処理" }));
  expect(location.hash).toBe("#/automations");
  expect(screen.getByRole("heading", { name: "自動処理", level: 1 })).toBeTruthy();
});

test("each automation shows its event, conditions, folder, prompt and working server, and its switch pauses it", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({
    beta: beta(),
    machines: [machine("m1", [], { name: "mac", canAutomations: true, automations: [triage] }), machine("m2", [], { name: "linux", canAutomations: true, automations: [morning] })],
  });
  render(<AutomationsView />);
  const card = screen.getByRole("listitem", { name: "triage" });
  expect(card.textContent).toContain("4rtofl/Gasho.Epic の PR にレビューが付いたとき");
  expect(card.textContent).toContain("条件：approver のレビュー、本文に「判定: ❌ Reject」がある");
  expect(card.textContent).toContain("PR のブランチの worktree");
  expect(card.textContent).toContain("/auto-review-triage {number}");
  expect(card.textContent).toContain("mac");
  expect(card.textContent).toContain("有効");
  const other = screen.getByRole("listitem", { name: "morning" });
  expect(other.textContent).toContain("月・金曜の09:00");
  expect(other.textContent).toContain("/w/gasho");
  expect(other.textContent).toContain("停止中");

  await user.click(within(card).getByRole("switch", { name: "triage を有効にする" }));
  const set = hub.commands().find((c) => c.type === "automation.set");
  expect(set).toMatchObject({ machine: "m1", id: "a1", enabled: false });
  await hub.answer({ ok: false, error: "自動処理は、Beta 機能「GitHub の出来事で起動する自動処理」が有効なときだけ使えます。" }, set);
  expect(card.textContent).toContain("有効なときだけ使えます");
  // The working server tells the list again once it is paused.
  await hub.say({ type: "machine", machine: machine("m1", [], { name: "mac", canAutomations: true, automations: [{ ...triage, enabled: false }] }) });
  expect(within(card).getByRole("switch").getAttribute("aria-checked")).toBe("false");
});

test("the runs say the sessions started, opening those still there, and why an event was let pass", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({
    beta: beta(),
    machines: [machine("m1", [session("s1")], { canAutomations: true, automations: [{ ...triage, lastRunAt: 5 }] })],
  });
  render(<AutomationsView />);
  const asked = hub.commands().find((c) => c.type === "automation.runs");
  expect(asked).toMatchObject({ machine: "m1", limit: 100 });
  await hub.answer(
    {
      ok: true,
      automationRuns: [
        run({ id: "r3", sessionId: "s1" }),
        run({ id: "r2", sessionId: "gone" }),
        run({ id: "r1", skipped: "noWorktree", error: "ブランチ feat/1 の worktree がありません。" }),
        run({ id: "r0", name: "morning", event: { kind: "schedule", at: new Date(2026, 11, 10, 9, 5).getTime() }, skipped: "dailyLimit" }),
      ],
    },
    asked,
  );
  const table = screen.getByRole("region", { name: "記録" });
  expect(within(table).getAllByRole("link", { name: "レビュー #12 直す（approver・コメント）" })[0]?.getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/pull/12#r");
  expect(table.textContent).toContain("終了したセッション");
  expect(table.textContent).toContain("worktree が無いので見送りました");
  expect(table.textContent).toContain("ブランチ feat/1 の worktree がありません。");
  expect(table.textContent).toContain("時刻 09:05");
  expect(table.textContent).toContain("1 日に起動できる数を超えたので見送りました");
  await user.click(within(table).getByRole("button", { name: "セッションを開く" }));
  expect(location.hash).toBe("#/s/m1/s1");

  // A new run: read again.
  await hub.say({ type: "machine", machine: machine("m1", [session("s1")], { canAutomations: true, automations: [{ ...triage, lastRunAt: 6 }] }) });
  await vi.waitFor(() => expect(hub.commands().filter((c) => c.type === "automation.runs")).toHaveLength(2));
});

test("without the Beta feature the screen says so, and with no automations how to make one", async () => {
  const hub = await connectHub({ beta: beta(false), machines: [machine("m1", [], { canAutomations: true })] });
  render(<AutomationsView />);
  expect(screen.getByText("Beta 機能「GitHub の出来事で起動する自動処理」が有効なときに使えます。")).toBeTruthy();
  await hub.say({ type: "beta", beta: beta() });
  await hub.say({ type: "machine", machine: machine("m1", [], { canAutomations: true, automations: [] }) });
  expect(screen.getByText(/自動処理はありません。/)).toBeTruthy();
});

test("an automation of a review requested shows its event and conditions, and one with Chrome its mark", async () => {
  const hub = await connectHub({
    beta: beta(),
    machines: [
      machine("m1", [], {
        canAutomations: true,
        automations: [epicReview, { ...epicReview, id: "a4", name: "alice", trigger: { type: "reviewRequest", repo: "4rtofl/Gasho.Web", reviewer: "alice" }, chrome: undefined }, triage],
      }),
    ],
  });
  render(<AutomationsView />);
  const card = screen.getByRole("listitem", { name: "epic-review" });
  expect(card.textContent).toContain("4rtofl/Gasho.Epic の PR にレビューの依頼が来たとき");
  expect(card.textContent).toContain("条件：自分への依頼、gasho-bot の PR");
  expect(card.textContent).toContain("Chrome つき");
  expect(card.textContent).not.toContain("有効でないので");
  const other = screen.getByRole("listitem", { name: "alice" });
  expect(other.textContent).toContain("4rtofl/Gasho.Web の PR にレビューの依頼が来たとき");
  expect(other.textContent).toContain("条件：alice への依頼");
  expect(other.textContent).not.toContain("Chrome つき");
  expect(screen.getByRole("listitem", { name: "triage" }).textContent).not.toContain("Chrome つき");

  // Listed either way; without the Beta feature it says it starts nothing.
  await hub.say({ type: "beta", beta: beta(true, false) });
  expect(card.textContent).toContain("Beta 機能「レビューの依頼で起動する自動処理」が有効でないので、起動しません。");
  expect(screen.getByRole("listitem", { name: "triage" }).textContent).not.toContain("有効でないので");
});

test("a run of a review requested says of whom it was requested, on whose pull request", async () => {
  const hub = await connectHub({ beta: beta(), machines: [machine("m1", [], { canAutomations: true, automations: [epicReview] })] });
  render(<AutomationsView />);
  const asked = hub.commands().find((c) => c.type === "automation.runs");
  await hub.answer(
    {
      ok: true,
      automationRuns: [
        run({
          automationId: "a3",
          name: "epic-review",
          event: { kind: "reviewRequest", at: 1, repo: "4rtofl/Gasho.Epic", number: 731, title: "Epic", url: "https://github.com/4rtofl/Gasho.Epic/pull/731", author: "gasho-bot", reviewer: "alice" },
        }),
      ],
    },
    asked,
  );
  const table = screen.getByRole("region", { name: "記録" });
  expect(within(table).getAllByRole("link", { name: "レビューの依頼 #731 Epic（alice への依頼・gasho-bot の PR）" })[0]?.getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/pull/731");
});
