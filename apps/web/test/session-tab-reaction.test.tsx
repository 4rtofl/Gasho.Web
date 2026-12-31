// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sessions a Reaction started (SessionInfo.reactionId) among a worktree's tabs (4rtofl/Gasho.Epic#2135): one tab
// 「Reaction」 after "＋" for them all, pinned ones too, however many they are and also once the page connected again;
// none in a worktree without them. The run shown is picked in the row under the tabs, whose menu renames, forks and
// removes it. 「セッションを開く」 of a run's post in the Reactions screen opens it there too.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Automation, AutomationRun, MachineInfo, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { SessionTabs } from "@/components/session-tabs";
import { forgetReads, resetRuns } from "@/lib/reaction-store";
import { foldReactions } from "@/lib/session-list-prefs";
import { worktreeKey, worktreesByLastUse } from "@/lib/sessions";
import { connectHub, machine, session, type Hub } from "./hub";

beforeEach(() => {
  localStorage.clear();
  foldReactions(false);
  forgetReads();
  resetRuns();
  location.hash = "";
  // Motion reduced: what turns without end, and the test DOM rejects an animation cancelled as the screen goes away.
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
  return () => vi.unstubAllGlobals();
});

// Each test has a working server of its own: the order saved in this page view (lib/order), and the run opened last,
// stay between tests.
const mac = (id: string, sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine(id, sessions, { name: "Mac", daemonVersion: "1.90.0", canLaunch: true, canPinSessions: true, ...extra });
const person = session("s1", { name: "人の作業", cwd: "/repo", startedAt: 1 });
const reacted = session("s2", { name: "レビュー #1", cwd: "/repo", startedAt: 2, reactionId: "review" });
const later = session("s3", { name: "あとの作業", cwd: "/repo", startedAt: 3 });
const reactedAgain = session("s4", { name: "レビュー #2", cwd: "/repo", startedAt: 4, reactionId: "review" });
const LAUNCH = "この worktree で新しいセッションを起動";
const NAMES = ["人の作業", "レビュー #1", "あとの作業", "レビュー #2", "Reaction", LAUNCH];

async function tabs(m: MachineInfo, current = "s1") {
  const hub = await connectHub({ machines: [m] });
  const [worktree] = worktreesByLastUse([m]);
  const onAction = vi.fn();
  render(<SessionTabs worktree={worktree!} current={current} onAction={onAction} onAskTrust={() => {}} />);
  return { hub, onAction };
}
const nav = () => screen.getByRole("navigation", { name: "この worktree のセッション" });
const reactionTab = () => within(nav()).queryByRole("button", { name: "Reaction" });
const picker = () => screen.queryByRole("button", { name: /^Reaction の実行を選ぶ/ });
/** The names of the tabs' buttons and "＋", left to right. */
const tabNames = () =>
  within(nav())
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
    .filter((n) => NAMES.includes(n));

// ---- 1. One tab for them all ----

test("the sessions a Reaction started have one tab after ＋, however many; a worktree without them has none", async () => {
  const none = mac("none", [person, later]);
  const one = mac("one", [person, reacted]);
  const many = mac("many", [person, reacted, later, reactedAgain]);
  await connectHub({ machines: [none, one, many] });
  const draw = (m: MachineInfo) => <SessionTabs key={m.id} worktree={worktreesByLastUse([m])[0]!} current="s1" onAction={() => {}} onAskTrust={() => {}} />;
  const { rerender } = render(draw(none));
  expect(tabNames()).toEqual(["人の作業", "あとの作業", LAUNCH]);
  rerender(draw(one));
  expect(tabNames()).toEqual(["人の作業", LAUNCH, "Reaction"]);
  rerender(draw(many));
  expect(tabNames()).toEqual(["人の作業", "あとの作業", LAUNCH, "Reaction"]);
  // A person's session is open: no run to pick, and the tab is not the open one.
  expect(reactionTab()!.getAttribute("aria-current")).toBeNull();
  expect(picker()).toBeNull();
});

test("a session a Reaction started that was pinned is in the Reaction tab, not among the pinned ones", async () => {
  await tabs(mac("pinned", [{ ...person, pinned: true }, { ...reacted, pinned: true }, later]));
  expect(tabNames()).toEqual(["人の作業", "あとの作業", LAUNCH, "Reaction"]);
});

test("an order kept from when each had a tab of its own keeps the person's tabs in their order", async () => {
  localStorage.setItem(`gasho.sessionTabs:${worktreeKey("order", "/repo")}`, JSON.stringify(["s4", "s3", "s2", "s1"]));
  await tabs(mac("order", [person, reacted, later, reactedAgain]));
  expect(tabNames()).toEqual(["あとの作業", "人の作業", LAUNCH, "Reaction"]);
});

test("the Reaction tab shows the most pressing state of its sessions, and a bell while one was not read", async () => {
  const m = mac("dot", [person, { ...reacted, status: "busy" }, reactedAgain]);
  await connectHub({ machines: [m], notifications: [{ id: "n1", machine: "dot", sessionId: "s4", kind: "done", at: 1, title: "レビュー #2", read: false }] });
  render(<SessionTabs worktree={worktreesByLastUse([m])[0]!} current="s1" onAction={() => {}} onAskTrust={() => {}} />);
  expect(within(nav()).getByRole("button", { name: /Reaction$/ }).querySelector('[aria-label="読んでいない通知があります"]')).toBeTruthy();
});

// ---- 2. The run is picked in it ----

test("the Reaction tab opens the run started last, then the one opened last", async () => {
  const user = userEvent.setup();
  const m = mac("open", [person, reacted, later, reactedAgain]);
  const [worktree] = worktreesByLastUse([m]);
  await connectHub({ machines: [m] });
  const draw = (current: string) => <SessionTabs key={current} worktree={worktree!} current={current} onAction={() => {}} onAskTrust={() => {}} />;
  const { rerender } = render(draw("s1"));
  await user.click(reactionTab()!);
  expect(location.hash).toBe("#/s/open/s4");
  // The other one was opened since, then a person's.
  rerender(draw("s2"));
  rerender(draw("s1"));
  await user.click(reactionTab()!);
  expect(location.hash).toBe("#/s/open/s2");
});

test("while a run is open, the Reaction tab is the open one, and the row under the tabs lists the runs, the latest first, and opens the one picked", async () => {
  const user = userEvent.setup();
  await tabs(mac("pick", [person, reacted, later, reactedAgain]), "s2");
  expect(reactionTab()!.getAttribute("aria-current")).toBe("page");
  expect(tabNames()).toEqual(["人の作業", "あとの作業", LAUNCH, "Reaction"]);
  expect(picker()!.textContent).toContain("レビュー #1");
  await user.click(picker()!);
  const items = await screen.findAllByRole("menuitemradio");
  expect(items.map((i) => i.textContent)).toEqual([expect.stringContaining("レビュー #2"), expect.stringContaining("レビュー #1")]);
  expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  await user.click(items[0]!);
  expect(location.hash).toBe("#/s/pick/s4");
});

test("the menu of the run shown renames, forks and removes it, and does not pin it", async () => {
  const user = userEvent.setup();
  const { onAction } = await tabs(mac("menu", [person, reacted, reactedAgain]), "s2");
  await user.pointer({ keys: "[MouseRight]", target: picker()! });
  const menu = await screen.findByRole("menu");
  expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["名前を変更…", "フォーク…", "削除…"]);
  await user.click(within(menu).getByRole("menuitem", { name: "名前を変更…" }));
  await waitFor(() => expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ action: "rename", session: expect.objectContaining({ sessionId: "s2" }) })));
});

test("a tap lists the runs, and a long press opens the menu of the one shown instead", async () => {
  const user = userEvent.setup();
  await tabs(mac("touch", [person, reacted, reactedAgain]), "s2");
  await user.pointer({ keys: "[TouchA>]", target: picker()! });
  // Held: nothing opens as the finger comes down, then the menu.
  expect(screen.queryByRole("menu")).toBeNull();
  expect(await screen.findByRole("menuitem", { name: "名前を変更…" }, { timeout: 2000 })).toBeTruthy();
  expect(screen.queryByRole("menuitemradio")).toBeNull();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  await user.pointer({ keys: "[/TouchA]", target: document.body });
  await user.pointer({ keys: "[TouchA]", target: picker()! });
  expect(await screen.findAllByRole("menuitemradio")).toHaveLength(2);
});

// ---- On the whole screen ----

const T0 = Date.parse("2026-12-15T05:00:00Z");
const review: Automation = {
  id: "review",
  name: "review",
  trigger: { type: "checks", repo: "4rtofl/Gasho.Web", conclusion: "failure" },
  folder: { type: "path", path: "/repo" },
  prompt: "/review",
  enabled: true,
  createdAt: 1,
  activeSince: 1,
  chatSessionId: "chat-review",
  lastRunAt: T0,
};
const chat = session("chat-review", { automationId: "review", name: "設定の会話", cwd: "/state/reactions/review" });
const full = (id: string, sessions: SessionInfo[]) => mac(id, sessions, { canAutomations: true, canReactions: true, canResume: true, automations: [review] });
const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

/** The conversation of `sessionId`: one instruction and its reply. */
function tellConversation(hub: Hub, m: string, sessionId: string, prompt: string, reply: string): Promise<void> {
  const turns: TranscriptTurn[] = [{ index: 0, uuid: "p1", prompt, ts: new Date(T0).toISOString(), endTs: new Date(T0 + 60_000).toISOString() }];
  return hub.say({ type: "transcript.page", machine: m, sessionId, entries: [said("p1", "user", prompt), said("a1", "assistant", reply)], start: 0, total: 2, turns });
}

test("a run picked in the Reaction tab shows its conversation, still in one tab after the page connected again", async () => {
  const user = userEvent.setup();
  location.hash = "#/s/again/s2";
  render(<App />);
  const m = full("again", [person, { ...reacted, pinned: true }, reactedAgain, chat]);
  const hub = await connectHub({ machines: [m] });
  await screen.findByRole("navigation", { name: "この worktree のセッション" });
  await tellConversation(hub, "again", "s2", "/review 1", "一つ目を見ました。");
  expect((await screen.findAllByText("一つ目を見ました。")).length).toBeGreaterThan(0);

  await user.click(picker()!);
  await user.click(await screen.findByRole("menuitemradio", { name: /レビュー #2/ }));
  await waitFor(() => expect(location.hash).toBe("#/s/again/s4"));
  await tellConversation(hub, "again", "s4", "/review 2", "二つ目を見ました。");
  expect((await screen.findAllByText("二つ目を見ました。")).length).toBeGreaterThan(0);
  expect(screen.queryByText("一つ目を見ました。")).toBeNull();
  expect(tabNames()).toEqual(["人の作業", LAUNCH, "Reaction"]);

  hub.drop();
  await hub.reopen();
  await hub.say({ type: "snapshot", machines: [m], notifications: [], events: [] });
  await waitFor(() => expect(tabNames()).toEqual(["人の作業", LAUNCH, "Reaction"]));
  expect(reactionTab()!.getAttribute("aria-current")).toBe("page");
  expect(picker()!.textContent).toContain("レビュー #2");
});

test("「セッションを開く」 of a run's post in the Reactions screen opens that run in the Reaction tab", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations/post/review";
  render(<App />);
  const hub = await connectHub({ machines: [full("post", [person, reacted, reactedAgain, chat])] });
  await hub.say({ type: "transcript.page", machine: "post", sessionId: "chat-review", entries: [], start: 0, total: 0, turns: [] });
  const asked = await vi.waitFor(() => {
    const c = hub.commands().find((x) => x.type === "automation.runs");
    if (!c) throw new Error("the records were not asked for");
    return c;
  });
  const done: AutomationRun = { id: "r1", automationId: "review", name: "review", at: T0, event: { kind: "checks", at: T0, state: "failure" }, sessionId: "s2", summary: "指摘はありません。", finishedAt: T0 + 60_000 };
  await hub.answer({ ok: true, automationRuns: [done] }, asked);
  // The Reactions screen keeps the run's result.
  expect(await screen.findByText("指摘はありません。")).toBeTruthy();
  await user.click(await screen.findByRole("button", { name: /セッションを開く/ }));
  expect(location.hash).toBe("#/s/post/s2");
  await waitFor(() => expect(reactionTab()!.getAttribute("aria-current")).toBe("page"));
  expect(picker()!.textContent).toContain("レビュー #1");
  expect(tabNames()).toEqual(["人の作業", LAUNCH, "Reaction"]);
});

// ---- 3. The others stay ----

test("a person's tab keeps its name, its × and its menu; a fork of a run, without the mark, is one of them", async () => {
  const user = userEvent.setup();
  const fork = session("s5", { name: "レビュー #1 のフォーク", cwd: "/repo", startedAt: 5, launchedBy: { sessionId: "s2", cwd: "/repo" } });
  await tabs(mac("others", [person, reacted, fork]));
  expect(within(nav()).getByRole("button", { name: "人の作業 を削除" })).toBeTruthy();
  expect(within(nav()).getByRole("button", { name: "レビュー #1 のフォーク を削除" })).toBeTruthy();
  await user.pointer({ keys: "[MouseRight]", target: within(nav()).getByRole("button", { name: "人の作業" }) });
  expect(await screen.findByRole("menuitem", { name: "タブを固定" })).toBeTruthy();
});
