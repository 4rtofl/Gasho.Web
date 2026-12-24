// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's rows are drawn again only when what they show changes (4rtofl/Gasho.Web#303, 4rtofl/Gasho.Epic#918):
// a change of one session draws its row alone, or none when nothing it shows changed (its tokens), and a row not drawn
// again still does what the latest says, its menu included. The rows are counted by their menus (each row's `wrap`
// draws its menu each time the row is drawn), and by the rows that can be dragged (a motion.div of framer-motion,
// whose layoutDependency is read too).
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { forwardRef, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { SessionContextMenu } from "@/components/session-menu";
import { WorktreeContextMenu } from "@/components/worktree-menu";
import { layoutOf } from "@/components/ui/sidebar";
import { elementKey, sidebarRowKey } from "@/lib/sidebar-rows";
import { worktreeKey } from "@/lib/sessions";
import { removeInTurn } from "@/lib/worktree-remove";
import { connectHub, machine, session, type Hub } from "./hub";
import { give, hubKit, nth, readsOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

const drawn = vi.hoisted(() => ({ rows: [] as { text: string; dependency: unknown }[] }));

vi.mock("@/components/session-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/session-menu")>();
  return { ...actual, SessionContextMenu: vi.fn(actual.SessionContextMenu) };
});
vi.mock("@/components/worktree-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/worktree-menu")>();
  return { ...actual, WorktreeContextMenu: vi.fn(actual.WorktreeContextMenu) };
});
// Each time a row that can be dragged is drawn: what it shows, and its layoutDependency.
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  const Div = actual.motion.div;
  const Counted = forwardRef<HTMLDivElement, ComponentProps<typeof Div>>(function Counted(props, ref) {
    const own = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
      if ((props as Record<string, unknown>)["data-sort-row"] !== undefined) drawn.rows.push({ text: own.current?.textContent ?? "", dependency: props.layoutDependency });
    });
    return (
      <Div
        {...props}
        ref={(el: HTMLDivElement | null) => {
          own.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
      />
    );
  });
  return { ...actual, motion: new Proxy(actual.motion, { get: (target, key) => (key === "div" ? Counted : Reflect.get(target, key)) }) };
});

const lists = hubKit({ sessionCategories: [{ id: "all" }] }, { id: "lists" }, { name: "Lists" });
/** The plugin's answer, the `n`th: one category 「すべて」 of the sessions `ids`, in their order. */
const listed = async (hub: Hub, ids = ["s1", "s2", "s3"], n = 1) =>
  give(
    hub,
    await nth(() => readsOf(hub, "session-categories"), n),
    tree2((t) => t.column([t.add("group", { id: "all", title: "すべて", children: ids.map((sessionId) => t.add("session-item", { machine: "m1", sessionId }, sessionId)) }, "all")])),
  );

const tokens = (output: number) => ({ input: 10, output, cacheWrite: 0, cacheRead: 0 });
/** Sessions in worktrees of their own (/w/<id>, of the repository /w/repo), the first used last. */
const inWorktree = (id: string, at: number, extra: Partial<SessionInfo> = {}) =>
  session(id, { name: `作業 ${id}`, cwd: `/w/${id}`, worktree: { path: `/w/${id}`, repo: "/w/repo", branch: `feat/${id}` }, lastActivityAt: at, startedAt: at, tokens: tokens(1), ...extra });
const started = () => [inWorktree("s1", 300), inWorktree("s2", 200), inWorktree("s3", 100)];
const working = (sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine("m1", sessions, { name: "Mac", daemonVersion: "0.40.0", canLaunch: true, canRemoveWorktree: true, sessionsSeq: 0, ...extra });

/** The ids of the sessions or worktrees whose rows were drawn since the counts were cleared, by their menus. */
const sessionRowsDrawn = () => vi.mocked(SessionContextMenu).mock.calls.map(([p]) => p.session.sessionId);
const worktreeRowsDrawn = () => vi.mocked(WorktreeContextMenu).mock.calls.map(([p]) => p.worktree.path);
const clearCounts = () => {
  vi.mocked(SessionContextMenu).mockClear();
  vi.mocked(WorktreeContextMenu).mockClear();
  drawn.rows = [];
};

const nav = () => screen.getByRole("navigation", { name: "メニュー" });
const row = (name: string | RegExp) => within(nav()).getByRole("button", { name });
/** The names of the rows of the list, in their order. */
const rowNames = (names: string[]) =>
  within(nav())
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .flatMap((t) => names.filter((n) => t.startsWith(n)));

let seq = 0;
/** What machine.sessions says changed: `sessions` (of m1, whose list is `ids`). */
const changed = (hub: Hub, sessions: SessionInfo[], ids = ["s1", "s2", "s3"]) =>
  hub.say({ type: "machine.sessions", machine: "m1", seq: ++seq, ids, sessions });

beforeEach(() => {
  localStorage.clear();
  location.hash = "#/";
  seq = 0;
  clearCounts();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a plugin's session rows: the tokens of one draw no row again, and its state, name, notification and background work draw its row alone", async () => {
  const hub = await connectHub({ plugins: [lists], machines: [working(started())] });
  render(<App />);
  await listed(hub);
  await screen.findByText("すべて");
  await waitFor(() => expect(rowNames(["作業 s1", "作業 s2", "作業 s3"])).toEqual(["作業 s1", "作業 s2", "作業 s3"]));
  clearCounts();

  // The tokens of s2, again and again: no row is drawn, nor its menu.
  for (let i = 2; i < 7; i++) await changed(hub, [inWorktree("s2", 200, { tokens: tokens(i) })]);
  expect(sessionRowsDrawn()).toEqual([]);
  expect(drawn.rows).toEqual([]);

  // Its state: its row alone shows it.
  await changed(hub, [inWorktree("s2", 200, { status: "busy" })]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(row(/作業 s2/).querySelector(".animate-ping")).toBeTruthy();
  expect(row(/作業 s1/).querySelector(".animate-ping")).toBeNull();

  // Waiting for an answer: its badge.
  clearCounts();
  await changed(hub, [inWorktree("s2", 200, { status: "waiting" })]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(row(/作業 s2/).textContent).toContain("確認");

  // Its name.
  clearCounts();
  await changed(hub, [inWorktree("s2", 200, { status: "waiting", name: "名前を変えた" })]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(row(/名前を変えた/)).toBeTruthy();

  // A notification not read: the bell in place of its dot.
  clearCounts();
  await hub.say({ type: "notification", notification: { id: "n1", machine: "m1", sessionId: "s2", at: 1, kind: "done", title: "終わりました", read: false } });
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(within(row(/名前を変えた/)).getByRole("img", { name: "読んでいない通知があります" })).toBeTruthy();
  expect(within(row(/作業 s1/)).queryByRole("img", { name: "読んでいない通知があります" })).toBeNull();

  // Work in the background, and more of it.
  clearCounts();
  const task = (id: string) => ({ id, kind: "shell" as const, title: `npm test ${id}` });
  await changed(hub, [inWorktree("s2", 200, { status: "waiting", name: "名前を変えた", background: [task("b1")] })]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(within(row(/名前を変えた/)).getByRole("img", { name: "バックグラウンドで 1 件実行中" })).toBeTruthy();
  clearCounts();
  await changed(hub, [inWorktree("s2", 200, { status: "waiting", name: "名前を変えた", background: [task("b1"), task("b2")] })]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s2"]));
  expect(within(row(/名前を変えた/)).getByRole("img", { name: "バックグラウンドで 2 件実行中" })).toBeTruthy();
});

test("rows put in a new order by their last use are all drawn again, in it, and the rows that moved get another layoutDependency", async () => {
  const hub = await connectHub({ plugins: [lists], machines: [working(started())] });
  render(<App />);
  await listed(hub);
  await waitFor(() => expect(rowNames(["作業 s1", "作業 s2", "作業 s3"])).toEqual(["作業 s1", "作業 s2", "作業 s3"]));
  const before = (name: string) => drawn.rows.findLast((r) => r.text.startsWith(name))?.dependency;
  const s3Before = before("作業 s3");
  const s1Before = before("作業 s1");
  expect(s3Before).toBeDefined();
  clearCounts();

  // s3 used now: the plugin puts it first.
  await changed(hub, [inWorktree("s3", 400)]);
  await hub.say({ type: "plugin.view.refresh", plugin: "lists" });
  await listed(hub, ["s3", "s1", "s2"], 2);
  expect(rowNames(["作業 s1", "作業 s2", "作業 s3"])).toEqual(["作業 s3", "作業 s1", "作業 s2"]);
  expect(new Set(sessionRowsDrawn())).toEqual(new Set(["s1", "s2", "s3"]));
  const after = (name: string) => drawn.rows.findLast((r) => r.text.startsWith(name))?.dependency;
  expect(after("作業 s3")).not.toEqual(s3Before);
  expect(after("作業 s1")).not.toEqual(s1Before);

  // Then the tokens again: in the new order, nothing is drawn.
  clearCounts();
  await changed(hub, [inWorktree("s1", 300, { tokens: tokens(9) })]);
  expect(sessionRowsDrawn()).toEqual([]);
  expect(drawn.rows).toEqual([]);
});

test("a session's menu opened from a row not drawn again shows the session and its working server as they are now", async () => {
  const user = userEvent.setup();
  // Its working server cannot start sessions: no fork.
  const hub = await connectHub({ plugins: [lists], machines: [working(started(), { canLaunch: false })] });
  render(<App />);
  await listed(hub);
  await within(nav()).findByText("作業 s1");
  await user.pointer({ keys: "[MouseRight]", target: row(/作業 s1/) });
  expect(screen.getByRole("menuitem", { name: "フォーク…" }).getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  // It can now, which the rows do not show: they are not drawn again, and the menu reads it when it opens.
  clearCounts();
  await hub.say({ type: "machine", machine: working(started(), { sessionsSeq: 0 }) });
  expect(sessionRowsDrawn()).toEqual([]);

  await user.pointer({ keys: "[MouseRight]", target: row(/作業 s1/) });
  const fork = screen.getByRole("menuitem", { name: "フォーク…" });
  expect(fork.getAttribute("aria-disabled")).toBeNull();
  await user.click(screen.getByRole("menuitem", { name: "名前を変更…" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole<HTMLInputElement>("textbox").value).toBe("作業 s1");
});

test("worktree rows: a session's tokens draw none again, and its state, the removal and the selection draw only the rows they change", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [working(started())] });
  render(<App />);
  await waitFor(() => expect(rowNames(["feat/s1", "feat/s2", "feat/s3"])).toEqual(["feat/s1", "feat/s2", "feat/s3"]));
  clearCounts();

  for (let i = 2; i < 7; i++) await changed(hub, [inWorktree("s2", 200, { tokens: tokens(i) })]);
  expect(worktreeRowsDrawn()).toEqual([]);
  expect(drawn.rows).toEqual([]);

  await changed(hub, [inWorktree("s2", 200, { status: "waiting" })]);
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s2"]));
  expect(row(/feat\/s2/).textContent).toContain("確認");

  // Being removed in the background.
  clearCounts();
  let removed!: () => void;
  let removal!: Promise<void>;
  act(() => {
    removal = removeInTurn("m1", worktreeKey("m1", "/w/s3"), () => new Promise<void>((r) => (removed = r)));
  });
  await waitFor(() => expect(row(/feat\/s3/).textContent).toContain("削除中"));
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s3"]));
  clearCounts();
  await act(async () => {
    removed();
    await removal;
  });
  await waitFor(() => expect(row(/feat\/s3/).textContent).not.toContain("削除中"));
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s3"]));

  // Selected with Shift: the rows selected, and those whose menu becomes the selection's.
  clearCounts();
  await user.keyboard("{Shift>}");
  await user.click(row(/feat\/s1/));
  await user.keyboard("{/Shift}");
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s1"]));
  expect(row(/feat\/s1/).textContent).toContain("（選択中）");
  clearCounts();
  await user.keyboard("{Shift>}");
  await user.click(row(/feat\/s2/));
  await user.keyboard("{/Shift}");
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s1", "/w/s2"]));
  clearCounts();
  await user.keyboard("{Shift>}");
  await user.click(row(/feat\/s3/));
  await user.keyboard("{/Shift}");
  // s1 was selected already, and its menu is now that of the three.
  expect(new Set(worktreeRowsDrawn())).toEqual(new Set(["/w/s1", "/w/s2", "/w/s3"]));
  await user.pointer({ keys: "[MouseRight]", target: row(/feat\/s1/) });
  expect(screen.getByText("選んだ 3 件の worktree")).toBeTruthy();
});

test("a worktree's menu opened from a row not drawn again shows the worktree, its sessions and its working server as they are now", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [working(started(), { canRemoveWorktree: false })] });
  render(<App />);
  await within(nav()).findByText("feat/s1");
  await user.pointer({ keys: "[MouseRight]", target: row(/feat\/s1/) });
  expect(screen.getByRole("menuitem", { name: "削除…" }).getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  // The working server can remove worktrees now, and a second session started in s1's: the row shows the same.
  clearCounts();
  const second = session("s4", { name: "二つ目", cwd: "/w/s1", worktree: { path: "/w/s1", repo: "/w/repo", branch: "feat/s1" }, lastActivityAt: 50, startedAt: 50 });
  await hub.say({ type: "machine", machine: working([...started(), second], { sessionsSeq: 0 }) });
  expect(worktreeRowsDrawn()).toEqual([]);

  await user.pointer({ keys: "[MouseRight]", target: row(/feat\/s1/) });
  const remove = screen.getByRole("menuitem", { name: "削除…" });
  expect(remove.getAttribute("aria-disabled")).toBeNull();
  await user.click(remove);
  // The dialog tells of both its sessions.
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/二つ目/)).toBeTruthy();
  expect(within(dialog).getByText(/作業 s1/)).toBeTruthy();
});

test("a row's key changes with each thing the row shows, and the layout's with each thing that moves the rows", () => {
  const item = { id: "w", label: "feat/w" };
  const dot = { status: "idle" as const, unread: false };
  const key = sidebarRowKey(item, { dot });
  const others = [
    sidebarRowKey({ ...item, label: "名前" }, { dot }),
    sidebarRowKey({ ...item, tip: "ブランチ feat/w" }, { dot }),
    sidebarRowKey({ ...item, description: "repo" }, { dot }),
    sidebarRowKey({ ...item, badge: "削除中" }, { dot }),
    sidebarRowKey({ ...item, badge: "確認" }, { dot }),
    sidebarRowKey({ ...item, selected: true }, { dot }),
    sidebarRowKey({ ...item, opensMenu: true }, { dot }),
    sidebarRowKey(item, { dot: { ...dot, status: "busy" } }),
    sidebarRowKey(item, { dot: { ...dot, status: "unknown" } }),
    sidebarRowKey(item, { dot: { ...dot, unread: true } }),
    sidebarRowKey(item, { dot, mark: { agent: "codex", background: 0 } }),
    sidebarRowKey(item, { dot, mark: { background: 1 } }),
    sidebarRowKey(item, { dot, mark: { account: { id: "a2", name: "仕事" } as never, background: 0 } }),
    sidebarRowKey(item, { dot, selection: ["w", "x"] }),
    sidebarRowKey({ ...item, nest: { items: [{ id: "c", label: "c", rowKey: "k1" }], folded: false, onFoldedChange: () => {} } }, { dot }),
  ];
  expect(new Set([key, ...others]).size).toBe(others.length + 1);
  const nested = (folded: boolean, rowKey = "k1") => sidebarRowKey({ ...item, nest: { items: [{ id: "c", label: "c", rowKey }], folded, onFoldedChange: () => {} } }, { dot });
  expect(nested(true)).not.toBe(nested(false));
  expect(nested(false, "k2")).not.toBe(nested(false));
  // What it does is not on screen: its functions and the elements made from what the key holds.
  expect(sidebarRowKey({ ...item, onShiftClick: () => {}, wrap: (b) => b, icon: <span /> }, { dot })).toBe(key);

  // An icon: its component and its props.
  const House = (_: { title?: ReactNode; "aria-label"?: string }) => null;
  const Bot = () => null;
  expect(elementKey(<House />)).toBe(elementKey(<House />));
  expect(elementKey(<House />)).not.toBe(elementKey(<Bot />));
  expect(elementKey(<House />)).not.toBe(elementKey(<House aria-label="家" />));
  expect(sidebarRowKey(item, { icon: elementKey(<House />) })).not.toBe(sidebarRowKey(item, { icon: elementKey(<Bot />) }));
  // Holding an element, it is never the same.
  expect(elementKey(<House title={<b />} />)).not.toBe(elementKey(<House title={<b />} />));

  const open = new Set<string>();
  const sections = (items: { id: string; label: string; description?: string }[]) => [{ title: "worktree", items }];
  const layout = layoutOf(sections([{ id: "a", label: "a" }, { id: "b", label: "b" }]), open, false);
  expect(layoutOf(sections([{ id: "a", label: "名前" }, { id: "b", label: "b" }]), open, false)).toBe(layout);
  for (const other of [
    layoutOf(sections([{ id: "b", label: "b" }, { id: "a", label: "a" }]), open, false),
    layoutOf(sections([{ id: "a", label: "a", description: "repo" }, { id: "b", label: "b" }]), open, false),
    layoutOf(sections([{ id: "a", label: "a" }]), open, false),
    layoutOf(sections([{ id: "a", label: "a" }, { id: "b", label: "b" }]), open, true),
    layoutOf(sections([{ id: "a", label: "a" }, { id: "b", label: "b" }]), new Set(["a"]), false),
    layoutOf([{ title: "worktree", notice: "移せませんでした", items: [{ id: "a", label: "a" }, { id: "b", label: "b" }] }], open, false),
  ])
    expect(other).not.toBe(layout);
});

