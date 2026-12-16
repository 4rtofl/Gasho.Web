// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the session's screen, the sidebar's headings and tools, and the parts right under the app (the dialogs, the
// palette) draw again when a session changes (4rtofl/Gasho.Web#310, 4rtofl/Gasho.Epic#918): a change of a session of
// another worktree (its tokens) draws none of them, the open session's changes show at once, and a menu, a dialog or the
// palette opened afterwards shows the latest. The parts are counted by their functions (each call is one drawing).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FolderGit2, LoaderCircle, Plus } from "lucide-react";
import type { MachineInfo, PlanLimits, PluginInfo, SessionInfo } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { AccountsButton } from "@/components/accounts";
import { ClonePalette } from "@/components/clone-palette";
import { LaunchMenu } from "@/components/launch-menu";
import { RepoFilter } from "@/components/repo-filter";
import { RepoContextMenu } from "@/components/repo-menu";
import { ReposDialog } from "@/components/repos-dialog";
import { SessionFooter } from "@/components/session-footer";
import { SessionTabs } from "@/components/session-tabs";
import { CommandPalette } from "@/components/ui/command-palette";
import type { SidebarGroup } from "@/components/ui/sidebar";
import { sameForSession } from "@/lib/sessions";
import { groupHeadingKey } from "@/lib/sidebar-rows";
import { PluginHeaderItems, PluginSessionFooter } from "@/plugins/parts";
import { LaunchDialog } from "@/views/launch";
import { connectHub, machine, session, type Hub } from "./hub";

// The module with the parts named counted (vi.mock's factories are run before the rest of the file).
const { spied } = vi.hoisted(() => ({
  spied: <T extends Record<string, unknown>>(actual: T, names: (keyof T)[]): T => ({
    ...actual,
    ...Object.fromEntries(names.map((n) => [n, vi.fn(actual[n] as (...a: unknown[]) => unknown)])),
  }),
}));
vi.mock("@/components/accounts", async (o) => spied(await o<typeof import("@/components/accounts")>(), ["AccountsButton"]));
vi.mock("@/components/clone-palette", async (o) => spied(await o<typeof import("@/components/clone-palette")>(), ["ClonePalette"]));
vi.mock("@/components/launch-menu", async (o) => spied(await o<typeof import("@/components/launch-menu")>(), ["LaunchMenu"]));
vi.mock("@/components/repo-filter", async (o) => spied(await o<typeof import("@/components/repo-filter")>(), ["RepoFilter"]));
vi.mock("@/components/repo-menu", async (o) => spied(await o<typeof import("@/components/repo-menu")>(), ["RepoContextMenu"]));
vi.mock("@/components/repos-dialog", async (o) => spied(await o<typeof import("@/components/repos-dialog")>(), ["ReposDialog"]));
vi.mock("@/components/session-footer", async (o) => spied(await o<typeof import("@/components/session-footer")>(), ["SessionFooter"]));
vi.mock("@/components/session-tabs", async (o) => spied(await o<typeof import("@/components/session-tabs")>(), ["SessionTabs"]));
vi.mock("@/components/ui/command-palette", async (o) => spied(await o<typeof import("@/components/ui/command-palette")>(), ["CommandPalette"]));
vi.mock("@/plugins/parts", async (o) => spied(await o<typeof import("@/plugins/parts")>(), ["PluginHeaderItems", "PluginSessionFooter"]));
vi.mock("@/views/launch", async (o) => spied(await o<typeof import("@/views/launch")>(), ["LaunchDialog"]));

const counted = {
  SessionTabs,
  SessionFooter,
  PluginHeaderItems,
  PluginSessionFooter,
  RepoFilter,
  LaunchMenu,
  RepoContextMenu,
  AccountsButton,
  CommandPalette,
  LaunchDialog,
  ReposDialog,
  ClonePalette,
};
/** How many times each part was drawn since the counts were cleared, those drawn at all. */
const drawnParts = () => Object.fromEntries(Object.entries(counted).flatMap(([name, f]) => (vi.mocked(f).mock.calls.length > 0 ? [[name, vi.mocked(f).mock.calls.length]] : [])));
const clearCounts = () => Object.values(counted).forEach((f) => vi.mocked(f).mockClear());

const busyCount: PluginInfo = {
  id: "busy",
  manifest: { id: "busy", name: "Busy", version: "1.0.0", api: "1.23", web: { js: "web.js" }, permissions: [] },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/busy-count-plugin.ts" },
  values: {},
  shared: {},
};

const tokens = (output: number) => ({ input: 10, output, cacheWrite: 0, cacheRead: 0 });
/** A session in the worktree /w/<worktree> (of the repository /w/repo), by default its own. */
const inWorktree = (id: string, extra: Partial<SessionInfo> = {}, worktree = id) =>
  session(id, { name: `作業 ${id}`, cwd: `/w/${worktree}`, worktree: { path: `/w/${worktree}`, repo: "/w/repo", branch: `feat/${worktree}` }, lastActivityAt: 100, startedAt: 100, tokens: tokens(1), ...extra });
const working = (sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine("m1", sessions, { name: "Mac", daemonVersion: "0.40.0", canLaunch: true, canRemoveWorktree: true, sessionsSeq: 0, ...extra });
const RESETS = Date.now() + 3600_000;
const limits = (percent: number, at: number): PlanLimits => ({ fiveHour: { percent, resetsAt: RESETS }, at });

let seq = 0;
/** What machine.sessions says changed: `sessions` (of m1, whose list is `ids`). */
const changed = (hub: Hub, sessions: SessionInfo[], ids: string[]) => hub.say({ type: "machine.sessions", machine: "m1", seq: ++seq, ids, sessions });

const footer = () => screen.getByTestId("session-footer");

beforeEach(() => {
  localStorage.clear();
  location.hash = "#/s/m1/s1";
  seq = 0;
  clearCounts();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the tokens of a session of another worktree draw none of the session's screen, the sidebar's headings and tools, the accounts button, the dialogs and the palette", async () => {
  const sessions = [inWorktree("s1"), inWorktree("s2"), inWorktree("s3")];
  const hub = await connectHub({ machines: [working(sessions)] });
  render(<App />);
  await screen.findByTestId("session-footer");
  // All of them were drawn once, the headings' menus too: they are there to be counted.
  await waitFor(() => expect(Object.keys(drawnParts())).toEqual(expect.arrayContaining(["SessionTabs", "SessionFooter", "RepoFilter", "LaunchMenu", "RepoContextMenu", "AccountsButton", "CommandPalette"])));
  clearCounts();

  for (let i = 2; i < 7; i++) await changed(hub, [inWorktree("s2", { tokens: tokens(i) })], ["s1", "s2", "s3"]);
  expect(drawnParts()).toEqual({});
});

test("the open session's tokens, context and state, and the sessions of its worktree, show at once", async () => {
  const ids = ["s1", "s2", "s4"];
  const hub = await connectHub({ machines: [working([inWorktree("s1"), inWorktree("s2"), inWorktree("s4", {}, "s1")])] });
  render(<App />);
  await screen.findByTestId("session-footer");
  const tabs = () => screen.getByRole("navigation", { name: "この worktree のセッション" });
  expect(within(tabs()).getByText("作業 s4")).toBeTruthy();

  // Its context window: the footer shows it.
  await changed(hub, [inWorktree("s1", { tokens: tokens(5), context: { used: 50_000, size: 200_000, percent: 25, at: 1 } })], ids);
  expect(within(footer()).getByRole("button", { name: /コンテキスト 25% 使用/ })).toBeTruthy();
  await changed(hub, [inWorktree("s1", { tokens: tokens(9), context: { used: 120_000, size: 200_000, percent: 60, at: 1 } })], ids);
  expect(within(footer()).getByRole("button", { name: /コンテキスト 60% 使用/ })).toBeTruthy();

  // Its state: waiting for an answer, as its header says.
  await changed(hub, [inWorktree("s1", { tokens: tokens(9), context: { used: 120_000, size: 200_000, percent: 60, at: 1 }, status: "waiting" })], ids);
  expect(screen.getAllByText("確認待ち").length).toBeGreaterThan(0);

  // Another session of its worktree: its tab shows its new name at once.
  clearCounts();
  await changed(hub, [inWorktree("s4", { name: "名前を変えた" }, "s1")], ids);
  expect(within(tabs()).getByText("名前を変えた")).toBeTruthy();
  expect(vi.mocked(SessionTabs)).toHaveBeenCalled();
});

test("the footer's limits, reported by another session, show at once, and the tokens of that session do not draw the footer", async () => {
  const ids = ["s1", "s2"];
  const hub = await connectHub({ machines: [working([inWorktree("s1"), inWorktree("s2", { limits: limits(20, 1) })])] });
  render(<App />);
  await waitFor(() => expect(footer().textContent).toContain("20%"));

  clearCounts();
  await changed(hub, [inWorktree("s2", { limits: limits(20, 1), tokens: tokens(3) })], ids);
  expect(vi.mocked(SessionFooter)).not.toHaveBeenCalled();

  // Newer limits, from the other session alone: the footer shows them.
  await changed(hub, [inWorktree("s2", { limits: limits(45, 2), tokens: tokens(3) })], ids);
  expect(footer().textContent).toContain("45%");
  expect(footer().textContent).not.toContain("20%");
});

test("a plugin's part gets the latest working server on every change of a session, and the places without parts are not drawn again", async () => {
  const ids = ["s1", "s2", "s3"];
  const hub = await connectHub({ plugins: [busyCount], machines: [working([inWorktree("s1"), inWorktree("s2"), inWorktree("s3")])] });
  render(<App />);
  expect(await within(await screen.findByTestId("session-footer")).findByText("作業中 0")).toBeTruthy();
  clearCounts();

  // Another worktree's session starts working: the plugin's part, which reads it, shows it.
  await changed(hub, [inWorktree("s2", { status: "busy" })], ids);
  expect(within(footer()).getByText("作業中 1")).toBeTruthy();
  await changed(hub, [inWorktree("s3", { status: "busy" })], ids);
  expect(within(footer()).getByText("作業中 2")).toBeTruthy();
  // Its place was drawn for it; the footer, its other side and the header's places, without parts, were not.
  const sides = vi.mocked(PluginSessionFooter).mock.calls.map(([p]) => p.side);
  expect(sides.length).toBeGreaterThan(0);
  expect(new Set(sides)).toEqual(new Set(["left"]));
  expect(vi.mocked(SessionFooter)).not.toHaveBeenCalled();
  expect(vi.mocked(PluginHeaderItems)).not.toHaveBeenCalled();
});

test("the palette, the accounts' popover and the heading's menu, opened after changes they were not drawn for, show the latest", async () => {
  const user = userEvent.setup();
  const ids = ["s1", "s2"];
  const hub = await connectHub({ machines: [working([inWorktree("s1"), inWorktree("s2")])] });
  render(<App />);
  await screen.findByTestId("session-footer");

  // Renamed while the palette is closed: it lists the new name once it opens.
  await changed(hub, [inWorktree("s2", { name: "名前を変えた" })], ids);
  await user.keyboard("{Control>}k{/Control}");
  const palette = await screen.findByRole("dialog");
  expect(within(palette).getByText("名前を変えた")).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  // The working server renamed: the accounts' popover shows it under the new name.
  await hub.say({ type: "machine", machine: working([inWorktree("s1"), inWorktree("s2", { name: "名前を変えた" })], { name: "Mac Studio" }) });
  await user.click(screen.getByRole("button", { name: "アカウント" }));
  expect(await screen.findByRole("region", { name: "Mac Studio" })).toBeTruthy();
  await user.keyboard("{Escape}");

  // Codex can be started now: the menu of the "＋" of the repository's heading offers it.
  await hub.say({
    type: "machine",
    machine: working([inWorktree("s1"), inWorktree("s2", { name: "名前を変えた" })], { name: "Mac Studio", agents: { claude: { status: "available" }, codex: { status: "available", canLaunch: true } } }),
  });
  const plus = within(screen.getByRole("navigation", { name: "メニュー" })).getAllByRole("button", { name: /で新しいセッションを起動/ })[0]!;
  await user.pointer({ keys: "[MouseRight]", target: plus });
  expect(await screen.findByRole("menuitem", { name: "Codex" })).toBeTruthy();
});

test("a working server is the same for a session's screen while only the sessions of other worktrees change", () => {
  const s1 = inWorktree("s1");
  const s4 = inWorktree("s4", {}, "s1");
  const a = working([s1, inWorktree("s2"), s4]);
  // Another worktree's session, and the list's seq.
  expect(sameForSession(a, { ...a, sessionsSeq: 1, sessions: [s1, inWorktree("s2", { tokens: tokens(9) }), s4] }, "s1")).toBe(true);
  // The session itself, another of its worktree, one more in it, or the order of its worktree's.
  expect(sameForSession(a, { ...a, sessions: [inWorktree("s1", { status: "busy" }), a.sessions[1]!, s4] }, "s1")).toBe(false);
  expect(sameForSession(a, { ...a, sessions: [s1, a.sessions[1]!, inWorktree("s4", { name: "x" }, "s1")] }, "s1")).toBe(false);
  expect(sameForSession(a, { ...a, sessions: [...a.sessions, inWorktree("s5", {}, "s1")] }, "s1")).toBe(false);
  expect(sameForSession(a, { ...a, sessions: [s4, a.sessions[1]!, s1] }, "s1")).toBe(false);
  // Any other field of the working server.
  expect(sameForSession(a, { ...a, connected: false }, "s1")).toBe(false);
  expect(sameForSession(a, { ...a, models: [] }, "s1")).toBe(false);
  // Not listed: only the same list is the same.
  expect(sameForSession(a, { ...a, sessions: [...a.sessions] }, "gone")).toBe(false);
  expect(sameForSession(a, a, "gone")).toBe(true);
});

test("the dialog that registers the repositories, open, shows a working server that comes meanwhile", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [working([inWorktree("s1")])] });
  render(<App />);
  await screen.findByTestId("session-footer");
  await user.keyboard("{Control>}k{/Control}");
  await user.click(await screen.findByRole("option", { name: /リポジトリを登録・解除/ }));
  const dialog = await screen.findByRole("dialog", { name: "リポジトリの登録" });
  expect(within(dialog).queryByText(/Linux/)).toBeNull();
  await hub.say({ type: "machine", machine: machine("m2", [], { name: "Linux", daemonVersion: "0.40.0" }) });
  expect(await within(dialog).findAllByText(/Linux/)).not.toHaveLength(0);
});

test("a heading's key changes with each thing it shows, and with nothing else", () => {
  const base: SidebarGroup = {
    id: "g",
    title: "repo",
    description: "Mac",
    hint: "ヒント",
    badge: undefined,
    icon: <FolderGit2 />,
    action: { label: "repo で新しいセッションを起動", icon: <Plus />, onClick: () => {} },
    folded: false,
    onFoldedChange: () => {},
    wrap: (b) => b,
    items: [],
  };
  const shows = { actionMenu: "a", menu: "m" };
  const key = groupHeadingKey(base, shows);
  // The same, made anew (its functions and elements too), and its items: the same key.
  expect(groupHeadingKey({ ...base, icon: <FolderGit2 />, action: { ...base.action!, icon: <Plus />, onClick: () => {} }, onFoldedChange: () => {}, items: [] }, { ...shows })).toBe(key);
  const changes: [SidebarGroup, typeof shows][] = [
    [{ ...base, title: "other" }, shows],
    [{ ...base, description: "Linux" }, shows],
    [{ ...base, hint: undefined }, shows],
    [{ ...base, badge: "確認 1" }, shows],
    [{ ...base, folded: true }, shows],
    [{ ...base, icon: <Plus /> }, shows],
    [{ ...base, action: undefined }, shows],
    [{ ...base, action: { ...base.action!, label: "別の名前" } }, shows],
    [{ ...base, action: { ...base.action!, icon: <LoaderCircle className="animate-spin" /> } }, shows],
    [base, { ...shows, actionMenu: "b" }],
    [base, { ...shows, menu: "n" }],
    [{ ...base, wrap: undefined }, shows],
  ];
  const keys = changes.map(([g, s]) => groupHeadingKey(g, s));
  for (const k of keys) expect(k).not.toBe(key);
  expect(new Set(keys).size).toBe(keys.length);
});
