// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Reactions (4rtofl/Gasho.Epic#823, a trial feature kept shown, 4rtofl/Gasho.Web#384): the sidebar's AvatarStack in place of 「自動処理」, the
// Reactions screen with its list and a Reaction's conversation (its heading, switch, ▷, ✎, 🗑, and its runs posted
// among the pages), the records, and the dialog that makes one or changes its name and emoji. As before with an older gasho-daemon.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Automation, AutomationRun, MachineInfo, SessionInfo, TranscriptEntry, TranscriptTurn } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { forgetReads, resetRuns } from "@/lib/reaction-store";
import { foldReactions } from "@/lib/session-list-prefs";
import { connectHub, machine, OLD_BETA_OFF, session, type Hub } from "./hub";

const HOUR = 3600_000;
const now = Date.now();

const reaction = (id: string, extra: Partial<Automation> = {}): Automation => ({
  id,
  name: id,
  trigger: { type: "checks", repo: "4rtofl/Gasho.Web", conclusion: "failure" },
  folder: { type: "path", path: "/w/web" },
  prompt: "/fix-ci",
  enabled: true,
  createdAt: 1,
  activeSince: 1,
  chatSessionId: `chat-${id}`,
  ...extra,
});

const ciFix = reaction("ci-fix", { emoji: "🩹", lastRunAt: now - HOUR });
const morning = reaction("morning", { emoji: "☀️", enabled: false, lastRunAt: now - 5 * HOUR, trigger: { type: "schedule", at: "09:00" } });
const draft: Automation = { id: "nightly", name: "nightly", draft: true, enabled: false, createdAt: 1, activeSince: 1, chatSessionId: "chat-nightly" };

const chat = (id: string, extra: Partial<SessionInfo> = {}) => session(`chat-${id}`, { automationId: id, cwd: "/home/me/.local/share/gasho/automations", ...extra });

const mac = (automations: Automation[], sessions: SessionInfo[] = [], extra: Partial<MachineInfo> = {}): MachineInfo =>
  machine("m1", sessions, { name: "mac", canAutomations: true, canReactions: true, automations, ...extra });

const run = (id: string, at: number, extra: Partial<AutomationRun> = {}): AutomationRun => ({
  id,
  automationId: "ci-fix",
  name: "ci-fix",
  at,
  event: { kind: "checks", at, repo: "4rtofl/Gasho.Web", number: 268, title: "Reactions", url: "https://github.com/4rtofl/Gasho.Web/pull/268", state: "failure" },
  ...extra,
});

const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

const nav = () => screen.getByRole("navigation", { name: "メニュー" });

// Motion reduced: what turns without end, and the test DOM rejects an animation cancelled as the screen goes away.
beforeEach(() => {
  localStorage.clear();
  foldReactions(false);
  forgetReads();
  resetRuns();
  location.hash = "#/";
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Answers the records asked for with `runs`. */
async function answerRuns(hub: Hub, runs: AutomationRun[]) {
  const asked = await vi.waitFor(() => {
    const c = hub.commands().find((x) => x.type === "automation.runs");
    if (!c) throw new Error("the records were not asked for");
    return c;
  });
  await hub.answer({ ok: true, automationRuns: runs }, asked);
}

test("the sidebar has the Reactions' AvatarStack in place of 「自動処理」, in the order they ran, five at most", async () => {
  const user = userEvent.setup();
  render(<App />);
  const list = [
    reaction("a1", { lastRunAt: now - 6 * HOUR }),
    ciFix,
    morning,
    reaction("never"),
    reaction("a2", { lastRunAt: now - 2 * HOUR }),
    reaction("a3", { lastRunAt: now - 3 * HOUR }),
    reaction("a4", { lastRunAt: now - 4 * HOUR }),
  ];
  await connectHub({ machines: [mac(list)] });
  const stack = await within(nav()).findByRole("group", { name: "Reactions" });
  expect(within(nav()).queryByRole("button", { name: "自動処理" })).toBeNull();
  // The latest on the left; the rest in "+N".
  expect(within(stack).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "ci-fix の会話を開く",
    "a2 の会話を開く",
    "a3 の会話を開く",
    "a4 の会話を開く",
    "morning の会話を開く",
    "ほか 2 個の Reaction",
  ]);
  const first = within(stack).getByRole("button", { name: "ci-fix の会話を開く" });
  expect(first.textContent).toBe("🩹");
  expect(first.getAttribute("aria-description")).toMatch(/^ci-fix · \d{1,2}\/\d{2} \d{2}:\d{2}$/);
  // A paused one shows dim; the initials stand for a Reaction without an emoji.
  expect(within(stack).getByRole("button", { name: "morning の会話を開く" }).querySelector(".opacity-45")).toBeTruthy();
  expect(within(stack).getByRole("button", { name: "a2 の会話を開く" }).textContent).toBe("A");

  await user.click(within(stack).getByRole("button", { name: "ほか 2 個の Reaction" }));
  const menu = await screen.findByRole("menu", { name: "動いた順" });
  expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([expect.stringMatching(/^Aa1\d/), "Nneverまだ動いていません"]);
  await user.click(within(menu).getByRole("menuitem", { name: /never/ }));
  expect(location.hash).toBe("#/automations/m1/never");

  // The heading opens the Reactions screen.
  await user.click(within(nav()).getByRole("button", { name: "Reactions" }));
  expect(location.hash).toBe("#/automations");
});

test("the button at the right end of 「Reactions」's row folds the AvatarStack away and back, as this browser keeps it; the heading still opens the screen", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<App />);
  await connectHub({ machines: [mac([ciFix, morning])] });
  await within(nav()).findByRole("group", { name: "Reactions" });
  const fold = within(nav()).getByRole("button", { name: "Reactions を畳む" });
  expect(fold.getAttribute("aria-expanded")).toBe("true");

  await user.click(fold);
  expect(within(nav()).queryByRole("group", { name: "Reactions" })).toBeNull();
  const unfold = within(nav()).getByRole("button", { name: "Reactions を開く" });
  expect(unfold.getAttribute("aria-expanded")).toBe("false");
  expect(localStorage.getItem("gasho.sidebar.reactionsFolded")).toBe("true");
  // Folded, the heading opens the Reactions screen as before.
  await user.click(within(nav()).getByRole("button", { name: "Reactions" }));
  expect(location.hash).toBe("#/automations");
  // The icon-only sidebar shows its smile as before.
  await user.keyboard("{Control>}b{/Control}");
  expect(await within(nav()).findByRole("button", { name: /^Reactions/ })).toBeTruthy();
  expect(within(nav()).queryByRole("button", { name: "Reactions を開く" })).toBeNull();
  await user.keyboard("{Control>}b{/Control}");

  // Drawn again, it stays folded.
  unmount();
  render(<App />);
  await connectHub({ machines: [mac([ciFix, morning])] });
  await user.click(await within(nav()).findByRole("button", { name: "Reactions を開く" }));
  expect(within(nav()).getByRole("group", { name: "Reactions" })).toBeTruthy();
  expect(within(nav()).getByRole("button", { name: "Reactions を畳む" }).getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem("gasho.sidebar.reactionsFolded")).toBeNull();
});

test("a Reaction that runs after its conversation was opened has a blue dot, until it is opened again", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ machines: [mac([ciFix], [chat("ci-fix")])] });
  const stack = await within(nav()).findByRole("group", { name: "Reactions" });
  // Seen for the first time: what it posted before is not new.
  expect(within(stack).queryByRole("img", { name: "新しい投稿" })).toBeNull();
  // Ahead of this browser's clock: opened, it is read all the same.
  await hub.say({ type: "machine", machine: mac([{ ...ciFix, lastRunAt: Date.now() + 60_000 }], [chat("ci-fix")]) });
  expect(within(stack).getByRole("img", { name: "新しい投稿" })).toBeTruthy();

  await user.click(within(stack).getByRole("button", { name: "ci-fix の会話を開く" }));
  expect(location.hash).toBe("#/automations/m1/ci-fix");
  await waitFor(() => expect(within(stack).queryByRole("img", { name: "新しい投稿" })).toBeNull());
});

test("the icon-only sidebar shows one smile for the Reactions, with the blue dot while any has posts not read", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ machines: [mac([ciFix])] });
  await within(nav()).findByRole("group", { name: "Reactions" });
  await user.keyboard("{Control>}b{/Control}");
  await within(nav()).findByRole("button", { name: /^Reactions/ });
  expect(within(nav()).queryByRole("group", { name: "Reactions" })).toBeNull();
  await hub.say({ type: "machine", machine: mac([{ ...ciFix, lastRunAt: Date.now() + 1000 }]) });
  const icon = within(nav()).getByRole("button", { name: /^Reactions/ });
  expect(within(icon).getByRole("img", { name: "新しい投稿" })).toBeTruthy();
});

test("a Gasho server that tells reactions Off (an older one, on Stable) does not take the Reactions away; with an older gasho-daemon, the sidebar and the screen are as before", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ beta: OLD_BETA_OFF, machines: [mac([ciFix], [chat("ci-fix")])] });
  expect(await within(nav()).findByRole("group", { name: "Reactions" })).toBeTruthy();
  expect(within(nav()).queryByRole("button", { name: "自動処理" })).toBeNull();
  // Its conversation is in no list.
  expect(within(nav()).queryByRole("button", { name: /chat-ci-fix/ })).toBeNull();

  await hub.say({ type: "machine", machine: machine("m1", [], { name: "mac", canAutomations: true, automations: [ciFix] }) });
  await user.click(await within(nav()).findByRole("button", { name: "自動処理" }));
  expect(screen.getByRole("heading", { name: "自動処理", level: 1 })).toBeTruthy();
});

test("the screen lists the Reactions under 作りかけ, 有効 and 停止中, and says an older gasho-daemon's are not there", async () => {
  location.hash = "#/automations";
  render(<App />);
  await connectHub({
    machines: [mac([ciFix, morning, draft], [chat("ci-fix")]), machine("m2", [], { name: "linux", canAutomations: true, automations: [reaction("old")] })],
  });
  const list = await screen.findByRole("navigation", { name: "Reaction" });
  expect(within(list).getAllByRole("heading").map((h) => h.textContent)).toEqual(["作りかけ", "有効", "停止中"]);
  expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["記録", "Nnightly", "🩹ci-fix", "☀️morning"]);
  expect(screen.getByText(/linux の gasho-daemon は古いので、その自動処理はここに出ません。/)).toBeTruthy();
  // A computer opens the first one at once.
  // The glyph is not read out.
  expect(within(list).getByRole("button", { name: "nightly" }).getAttribute("aria-current")).toBe("page");
});

test("a conversation starts right under its heading, with no band of what was decided; the switch, ▷ and 🗑 send their commands", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations/m1/ci-fix";
  render(<App />);
  const hub = await connectHub({ machines: [mac([ciFix, morning], [chat("ci-fix")])] });
  const heading = await screen.findByRole("heading", { name: /ci-fix/, level: 2 });
  const main = heading.closest("main")!;
  expect(within(main).getByText("mac · Claude")).toBeTruthy();
  expect(within(main).queryByLabelText("決めたこと")).toBeNull();
  expect(within(main).queryByText(/フォルダー：/)).toBeNull();

  await user.click(within(main).getByRole("switch", { name: "ci-fix を有効にする" }));
  expect(hub.commands().findLast((c) => c.type === "automation.set")).toMatchObject({ machine: "m1", id: "ci-fix", enabled: false });
  await hub.answer({ ok: true });

  await user.click(within(main).getByRole("button", { name: "今すぐ動かす" }));
  expect(hub.commands().findLast((c) => c.type === "automation.run")).toMatchObject({ machine: "m1", id: "ci-fix" });
  await hub.answer({ ok: false, error: "1 日に動かせる数を超えています。" });
  expect(within(main).getByText("1 日に動かせる数を超えています。").getAttribute("role")).toBe("alert");

  await user.click(within(main).getByRole("button", { name: "削除" }));
  const ask = within(main).getByRole("group", { name: "Reaction の削除" });
  expect(ask.textContent).toContain("会話も消えます。");
  await user.click(within(ask).getByRole("button", { name: "やめる" }));
  expect(hub.commands().some((c) => c.type === "automation.remove")).toBe(false);
  await user.click(within(main).getByRole("button", { name: "削除" }));
  await user.click(within(main).getByRole("button", { name: "削除する" }));
  expect(hub.commands().findLast((c) => c.type === "automation.remove")).toMatchObject({ machine: "m1", id: "ci-fix" });
  await hub.answer({ ok: true });
  expect(location.hash).toBe("#/automations");
});

test("a draft has no band either, cannot be switched on nor run, and asks for its conversation when it has none", async () => {
  location.hash = "#/automations/m1/nightly";
  render(<App />);
  const hub = await connectHub({ machines: [mac([draft])] });
  const main = (await screen.findByRole("heading", { name: /nightly/, level: 2 })).closest("main")!;
  expect(within(main).queryByLabelText("決めたこと")).toBeNull();
  expect(within(main).queryByText("いつ何をするかは、まだ決まっていません。下の会話で決めます。")).toBeNull();
  expect(within(main).getByRole("switch").hasAttribute("disabled")).toBe(true);
  expect(within(main).queryByRole("button", { name: "今すぐ動かす" })).toBeNull();
  // Its session is not listed (gasho-daemon started again): it is asked for once.
  await waitFor(() => expect(hub.commands().filter((c) => c.type === "automation.chat")).toHaveLength(1));
  expect(hub.commands().find((c) => c.type === "automation.chat")).toMatchObject({ machine: "m1", id: "nightly" });
  expect(within(main).getByRole("status").textContent).toBe("会話を用意しています…");
  await hub.answer({ ok: true, sessionId: "chat-new" }, hub.commands().find((c) => c.type === "automation.chat"));
  await hub.say({ type: "machine", machine: mac([{ ...draft, chatSessionId: "chat-new" }], [session("chat-new", { automationId: "nightly" })]) });
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "chat-new", entries: [], start: 0, total: 0, turns: [] });
  expect(await within(main).findByText(/この会話で、いつ何をするかを決めます。/)).toBeTruthy();
  expect(hub.commands().filter((c) => c.type === "automation.chat")).toHaveLength(1);
});

test("the runs are posts among the conversation's pages, blue among the ticks, and one at work shows its session's work", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations/m1/ci-fix";
  render(<App />);
  const t0 = Date.parse("2026-12-15T05:00:00Z");
  const hub = await connectHub({ machines: [mac([ciFix], [chat("ci-fix"), session("run-1"), session("run-2", { status: "busy" })])] });
  const turns: TranscriptTurn[] = [
    { index: 0, uuid: "p1", prompt: "CI が落ちたら直して", ts: new Date(t0).toISOString(), endTs: new Date(t0 + 60_000).toISOString(), title: { text: "CI を直す Reaction を決めた", state: "done", by: "haiku" } },
  ];
  await hub.say({
    type: "transcript.page",
    machine: "m1",
    sessionId: "chat-ci-fix",
    entries: [said("p1", "user", "CI が落ちたら直して"), said("a1", "assistant", "決めました。")],
    start: 0,
    total: 2,
    turns,
  });
  await answerRuns(hub, [run("r1", t0 + HOUR, { sessionId: "run-1", summary: "## 直しました\nテストを直しました。", finishedAt: t0 + HOUR + 4 * 60_000 })]);
  await screen.findByText("2 / 2");
  const post = screen.getByText(/^2 件目 · ci-fix が動いた · /);
  expect(post).toBeTruthy();
  expect(screen.getByText("テストを直しました。")).toBeTruthy();
  expect(screen.getByRole("link", { name: /CI の終了 #268 Reactions/ }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Web/pull/268");
  // Its tick is blue, and its preview says no 「あなた」.
  const tick = screen.getByRole("button", { name: "2 件目: ci-fix が動いた" });
  expect(tick.innerHTML).toContain("#79c0ff");

  // A new run, at work: posted as it is told.
  await act(async () => {
    await hub.say({ type: "automationRun", machine: "m1", run: run("r2", t0 + 2 * HOUR, { sessionId: "run-2" }) });
  });
  await screen.findByText("3 / 3");
  expect(screen.getByText(/^3 件目 · ci-fix が動いた · /)).toBeTruthy();
  expect(hub.sent.some((m) => m.type === "transcript.get" && "sessionId" in m && m.sessionId === "run-2")).toBe(true);
  // Its reply done.
  await hub.say({ type: "automationRun", machine: "m1", run: run("r2", t0 + 2 * HOUR, { sessionId: "run-2", summary: "2 回目も直しました。", finishedAt: t0 + 2 * HOUR + 60_000 }) });
  expect(await screen.findByText("2 回目も直しました。")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /セッションを開く/ }));
  expect(location.hash).toBe("#/s/m1/run-2");
});

test("a run let pass shows why, and the records open its post in the conversation", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations/runs";
  render(<App />);
  const t0 = Date.parse("2026-12-15T05:00:00Z");
  const hub = await connectHub({ machines: [mac([ciFix], [chat("ci-fix")])] });
  await answerRuns(hub, [run("r1", t0, { skipped: "dailyLimit" }), run("r0", t0 - HOUR, { automationId: "gone", name: "gone" })]);
  const table = await screen.findByRole("region", { name: "Reaction の記録" }).catch(() => screen.getByRole("table"));
  expect(table.textContent).toContain("1 日に起動できる数を超えたので見送りました");
  expect(table.textContent).toContain("gone（削除済み）");
  await user.click(within(table).getByRole("button", { name: /CI の終了 #268 Reactions/ }));
  expect(location.hash).toBe("#/automations/m1/ci-fix?run=r1");
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "chat-ci-fix", entries: [], start: 0, total: 0, turns: [] });
  expect(await screen.findByText(/^1 件目 · ci-fix が動いた · /)).toBeTruthy();
  expect(screen.getAllByText("見送り").length).toBeGreaterThan(0);
});

test("the records on their way when the connection dropped are read again once it is back, and the error goes", async () => {
  location.hash = "#/automations/runs";
  render(<App />);
  const hub = await connectHub({ machines: [mac([ciFix])] });
  await vi.waitFor(() => expect(hub.commands().filter((c) => c.type === "automation.runs")).toHaveLength(1));
  hub.drop();
  const lost = "mac：Gasho サーバーとの接続が切れたので、結果が分かりません。";
  expect(await screen.findByText(lost)).toBeTruthy();
  const asked = (await hub.reopen()).filter((m) => m.type === "automation.runs");
  expect(asked).toHaveLength(1);
  await hub.answer({ ok: true, automationRuns: [run("r1", now)] }, asked[0]);
  expect(screen.queryByText(lost)).toBeNull();
  expect(screen.getByRole("button", { name: /CI の終了 #268 Reactions/ })).toBeTruthy();
});

test("the dialog makes a Reaction with an emoji, or the name's initials, and refuses a name taken", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations";
  render(<App />);
  const hub = await connectHub({ machines: [mac([ciFix], [chat("ci-fix")])] });
  await user.click(await screen.findByRole("button", { name: "新しい Reaction" }));
  const dialog = await screen.findByRole("dialog", { name: "新しい Reaction" });
  const cells = within(dialog).getAllByRole("radio");
  expect(cells).toHaveLength(24);
  // 「絵文字なし」 is chosen at first.
  expect(cells[0]!.getAttribute("aria-label")).toBe("絵文字なし（名前の頭文字）");
  expect(cells[0]!.getAttribute("aria-checked")).toBe("true");
  // One working server: none to choose.
  expect(within(dialog).queryByRole("combobox")).toBeNull();

  const name = within(dialog).getByRole("textbox", { name: "名前" });
  await user.type(name, "ci-fix");
  expect(within(dialog).getByText("この working server に、同じ名前の Reaction があります。")).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "作成する" }).hasAttribute("disabled")).toBe(true);
  await user.clear(name);
  await user.type(name, "epic review");
  expect(cells[0]!.textContent).toBe("ER");
  await user.click(within(dialog).getByRole("radio", { name: "👀" }));
  await user.keyboard("{ArrowRight}");
  expect(within(dialog).getByRole("radio", { name: "🩹" }).getAttribute("aria-checked")).toBe("true");
  await user.click(within(dialog).getByRole("button", { name: "作成する" }));
  expect(hub.commands().findLast((c) => c.type === "automation.create")).toMatchObject({ machine: "m1", name: "epic review", emoji: "🩹" });
  await hub.answer({ ok: true, automationId: "new1", sessionId: "chat-new1" });
  expect(location.hash).toBe("#/automations/m1/new1");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("✎ changes the name and takes the emoji away with null; with two working servers a new one asks where", async () => {
  const user = userEvent.setup();
  location.hash = "#/automations/m1/ci-fix";
  render(<App />);
  const hub = await connectHub({
    machines: [mac([ciFix], [chat("ci-fix")]), machine("m2", [], { name: "linux", canAutomations: true, canReactions: true, automations: [] })],
  });
  await user.click(await screen.findByRole("button", { name: "名前と絵文字を変える" }));
  const dialog = await screen.findByRole("dialog", { name: "名前と絵文字を変える" });
  expect(within(dialog).getByRole("radio", { name: "🩹" }).getAttribute("aria-checked")).toBe("true");
  expect(within(dialog).getByRole("button", { name: "変更する" }).hasAttribute("disabled")).toBe(true);
  await user.click(within(dialog).getByRole("radio", { name: "絵文字なし（名前の頭文字）" }));
  await user.click(within(dialog).getByRole("button", { name: "変更する" }));
  const edit = hub.commands().findLast((c) => c.type === "automation.edit");
  expect(edit).toMatchObject({ machine: "m1", id: "ci-fix", emoji: null });
  expect(edit && "name" in edit).toBe(false);
  await hub.answer({ ok: true });
  expect(screen.queryByRole("dialog")).toBeNull();

  await user.click(screen.getByRole("button", { name: "新しい Reaction" }));
  const fresh = await screen.findByRole("dialog", { name: "新しい Reaction" });
  await user.selectOptions(within(fresh).getByRole("combobox", { name: "working server" }), "m2");
  // The name is one of a kind on the working server chosen.
  await user.type(within(fresh).getByRole("textbox", { name: "名前" }), "ci-fix");
  await user.click(within(fresh).getByRole("button", { name: "作成する" }));
  expect(hub.commands().findLast((c) => c.type === "automation.create")).toMatchObject({ machine: "m2", name: "ci-fix" });
});
