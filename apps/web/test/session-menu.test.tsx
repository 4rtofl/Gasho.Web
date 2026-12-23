// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { SessionActionDialog, SessionContextMenu, type SessionActionRequest } from "@/components/session-menu";
import { removeWorktree } from "@/components/worktree-menu";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const tab = session("s1", { name: "API の修正", startedAt: 1 });
const next = session("s2", { name: "テスト", startedAt: 2 });
const mac = (extra: Partial<MachineInfo> = {}) => machine("mac", [tab, next], { name: "Mac", daemonVersion: "0.21.4", canLaunch: true, canResume: true, ...extra });

function menu(m: MachineInfo) {
  const onPick = vi.fn<(r: SessionActionRequest) => void>();
  render(
    <SessionContextMenu machine={m} session={tab} onPick={onPick}>
      <button type="button">API の修正</button>
    </SessionContextMenu>,
  );
  return onPick;
}

test("the menu of a session's tab opens with a right-click and picks what to do with the session", async () => {
  const user = userEvent.setup();
  const onPick = menu(mac());
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "API の修正" }) });
  await user.click(screen.getByRole("menuitem", { name: "フォーク…" }));
  expect(onPick).toHaveBeenCalledWith({ action: "fork", machine: expect.objectContaining({ id: "mac" }), session: tab });
});

test("a dialog opened from the menu gives the focus back to the tab once it closes", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [mac()] });
  function Tab() {
    const [request, setRequest] = useState<SessionActionRequest | null>(null);
    return (
      <>
        <SessionContextMenu machine={mac()} session={tab} onPick={setRequest}>
          <button type="button">API の修正</button>
        </SessionContextMenu>
        <SessionActionDialog request={request} onClose={() => setRequest(null)} />
      </>
    );
  }
  render(<Tab />);
  const button = screen.getByRole("button", { name: "API の修正" });
  button.focus();
  await user.pointer({ keys: "[MouseRight]", target: button });
  await user.keyboard("{ArrowDown}{Enter}");
  const dialog = await screen.findByRole("dialog", { name: "名前を変更" });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(button));
});

test.each([
  ["an offline working server", { connected: false }, "Mac はオフラインです。"],
  ["a gasho-daemon older than 0.9.0", { daemonVersion: "0.8.3" }, "Mac の gasho-daemon を 0.9.0 以上に更新すると使えます。"],
])("nothing can be done to a session of %s, and the menu says why", async (_, extra, why) => {
  const user = userEvent.setup();
  menu(mac(extra));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "API の修正" }) });
  for (const name of ["名前を変更…", "フォーク…", "削除…"]) expect(screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText(why)).toBeTruthy();
});

test("a session of a working server that cannot start sessions cannot be forked", async () => {
  const user = userEvent.setup();
  menu(mac({ canLaunch: false }));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "API の修正" }) });
  expect(screen.getByRole("menuitem", { name: "フォーク…" }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("menuitem", { name: "名前を変更…" }).getAttribute("aria-disabled")).toBeNull();
});

test("a rename waits for its answer with the dialog open, and shows what Claude Code said about it", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [mac()] });
  const onClose = vi.fn();
  render(<SessionActionDialog request={{ action: "rename", machine: mac(), session: tab }} onClose={onClose} />);

  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "名前" });
  expect(field.value).toBe("API の修正");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "変更する" }).disabled).toBe(true);
  await user.clear(field);
  await user.type(field, "  API の直し  ");
  await user.click(screen.getByRole("button", { name: "変更する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.rename", machine: "mac", sessionId: "s1", name: "API の直し" });

  // Escape does not close it while the answer is still to come.
  await user.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "変更しています…" })).toBeTruthy();

  await hub.answer({ ok: true, warning: "作業が終わってから /rename を送ります。" });
  expect(screen.getByText("名前を変えました。")).toBeTruthy();
  expect(screen.getByText("作業が終わってから /rename を送ります。")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});

test("a fork is named after the session, and opens once it has started", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [mac()] });
  const onClose = vi.fn();
  render(<SessionActionDialog request={{ action: "fork", machine: mac(), session: tab }} onClose={onClose} />);

  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("API の修正 のフォーク");
  await user.click(screen.getByRole("button", { name: "フォークする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.fork", sessionId: "s1", name: "API の修正 のフォーク" });
  await hub.answer({ ok: false, error: "Claude Code を起動できませんでした。" });
  expect(screen.getByText("Claude Code を起動できませんでした。")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "フォークする" }));
  await hub.answer({ ok: true, sessionId: "s9" });
  expect(location.hash).toBe("#/s/mac/s9");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("removing the open session opens the tab next to it, and the dialog tells about work it would stop", async () => {
  const user = userEvent.setup();
  // The session started working after its menu was opened.
  const hub = await connectHub({ machines: [machine("mac", [{ ...tab, status: "busy", pendingInputs: 2 }, next], { name: "Mac", daemonVersion: "0.21.4", canResume: true })] });
  location.hash = "#/s/mac/s1";
  const onClose = vi.fn();
  render(<SessionActionDialog request={{ action: "remove", machine: mac(), session: tab }} onClose={onClose} />);

  expect(screen.getByText(/作業の途中で止まります。送信待ちの 2 件は送りません。/)).toBeTruthy();
  expect(screen.getByText(/過去の会話から開き直せます/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "削除する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.remove", machine: "mac", sessionId: "s1" });
  expect(screen.getByRole("button", { name: "削除しています…" })).toBeTruthy();

  await hub.answer({ ok: true });
  expect(location.hash).toBe("#/s/mac/s2");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("the open session's page goes once gasho-daemon takes it off the list, before the answer comes", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [mac()] });
  location.hash = "#/s/mac/s1";
  const onClose = vi.fn();
  render(<SessionActionDialog request={{ action: "remove", machine: mac(), session: tab }} onClose={onClose} />);
  await user.click(screen.getByRole("button", { name: "削除する" }));
  // It waits for Claude Code to end with the session off the list: its page would say it is not found meanwhile.
  await hub.say({ type: "machine", machine: machine("mac", [next], { name: "Mac", daemonVersion: "0.21.4", canResume: true }) });
  expect(location.hash).toBe("#/s/mac/s2");
  await hub.answer({ ok: true });
  expect(location.hash).toBe("#/s/mac/s2");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("a session that cannot be removed stays, with why", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [mac()] });
  location.hash = "#/s/mac/s1";
  const onClose = vi.fn();
  render(<SessionActionDialog request={{ action: "remove", machine: mac(), session: tab }} onClose={onClose} />);
  await user.click(screen.getByRole("button", { name: "削除する" }));
  await hub.answer({ ok: false, error: "Claude Code が終わりませんでした。" });
  expect(screen.getByText("Claude Code が終わりませんでした。")).toBeTruthy();
  expect(location.hash).toBe("#/s/mac/s1");
  expect(onClose).not.toHaveBeenCalled();
});

// A launch from the "＋" after the tabs goes on while a tab is closed (4rtofl/Gasho.Epic#885): the page shown in place of
// the open session's takes it over. Another tab picked meanwhile is not left for it.
const first = session("s1", { name: "最初", startedAt: 1 });
const second = session("s2", { name: "次", startedAt: 2 });
const started = session("s9", { name: "新しい", startedAt: 3 });
const launcher = (id: string, sessions = [first, second]) => machine(id, sessions, { name: "Mac", daemonVersion: "0.21.4", canLaunch: true, canResume: true });
const plus = () => screen.getByRole<HTMLButtonElement>("button", { name: "この worktree で新しいセッションを起動" });

/** Gasho's screen on the session 最初 of the working server `id`, after "＋" was pressed. */
async function launchFromTabs(id: string) {
  const user = userEvent.setup();
  location.hash = `#/s/${id}/s1`;
  const hub = await connectHub({ machines: [launcher(id)] });
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "この worktree で新しいセッションを起動" }));
  const launch = hub.commands().findLast((c) => c.type === "session.launch");
  if (!launch) throw new Error("「＋」 sent no launch");
  /** Removes the session `removed` with its tab's "×", as gasho-daemon does: off the list first, then the answer. */
  const close = async (removed: SessionInfo) => {
    await user.click(screen.getByRole("button", { name: `${removed.name} を削除` }));
    const remove = hub.commands().findLast((c) => c.type === "session.remove");
    await hub.say({ type: "machine", machine: launcher(id, [first, second].filter((s) => s !== removed)) });
    await hub.answer({ ok: true }, remove);
  };
  return { user, hub, launch, close };
}

test("a session started with 「＋」 opens once it has started, though the open tab was closed meanwhile", async () => {
  const { hub, launch, close } = await launchFromTabs("close-open");
  await close(first);
  expect(location.hash).toBe("#/s/close-open/s2");
  // The tab opened in its place waits for the launch.
  await waitFor(() => expect(plus().disabled).toBe(true));
  await hub.say({ type: "machine", machine: launcher("close-open", [second, started]) });
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/close-open/s9");
});

test("a session started with 「＋」 opens once it has started, though another tab was closed meanwhile", async () => {
  const { hub, launch, close } = await launchFromTabs("close-other");
  await close(second);
  expect(location.hash).toBe("#/s/close-other/s1");
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/close-other/s9");
});

test("a launch that fails after the open tab was closed says why at the top of the screen", async () => {
  const { hub, launch, close } = await launchFromTabs("close-fail");
  await close(first);
  await hub.answer({ ok: false, error: "claude が見つかりません。" }, launch);
  expect(location.hash).toBe("#/s/close-fail/s2");
  expect(screen.getByText(/claude が見つかりません。/)).toBeTruthy();
  expect(plus().disabled).toBe(false);
});

test("a session started with 「＋」 does not open once another tab was picked meanwhile", async () => {
  const { user, hub, launch } = await launchFromTabs("pick-other");
  await user.click(screen.getByRole("button", { name: "次" }));
  expect(location.hash).toBe("#/s/pick-other/s2");
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/pick-other/s2");
  expect(plus().disabled).toBe(false);
});

// A launch from the "＋" of a heading of the sidebar (4rtofl/Gasho.Epic#1529), in the repository's own worktree: another
// session picked meanwhile is not left for it either.
const inWorktree = (id: string, name: string, path: string, branch: string) =>
  session(id, { name, cwd: path, worktree: { path, repo: "/w/app", branch }, lastActivityAt: 1, startedAt: 1 });
const headingPlus = () => within(screen.getByRole("navigation", { name: "メニュー" })).getByRole<HTMLButtonElement>("button", { name: /で新しいセッションを起動/ });

const inRepo = [inWorktree("s1", "最初", "/w/app", "main"), inWorktree("s2", "次", "/w/app-b", "feat/b")];

/** Gasho's screen on `at` (the session 最初) of the working server `m`, after the "＋" of its repository's heading was pressed. */
async function launchFromHeading(id: string, at = `#/s/${id}/s1`, m = launcher(id, inRepo)) {
  const user = userEvent.setup();
  location.hash = at;
  const hub = await connectHub({ machines: [m] });
  render(<App />);
  await screen.findByRole("navigation", { name: "メニュー" });
  await user.click(headingPlus());
  const launch = hub.commands().findLast((c) => c.type === "session.launch");
  if (!launch) throw new Error("the heading's 「＋」 sent no launch");
  /** Opens the session 次 from the sidebar. */
  const pickOther = async () => {
    await user.click(within(screen.getByRole("navigation", { name: "メニュー" })).getByRole("button", { name: /feat\/b/ }));
    expect(location.hash).toBe(`#/s/${id}/s2`);
  };
  return { hub, launch, pickOther };
}

test("a session started with a heading's 「＋」 does not open once another session was picked meanwhile", async () => {
  const { hub, launch, pickOther } = await launchFromHeading("heading-pick");
  await pickOther();
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/heading-pick/s2");
  // Another one can be started.
  await waitFor(() => expect(headingPlus().querySelector(".animate-spin")).toBeNull());
});

test("a launch from a heading's 「＋」 that fails once another session was picked says why at the top of the screen, with no dialog", async () => {
  const { hub, launch, pickOther } = await launchFromHeading("heading-fail");
  await pickOther();
  await hub.answer({ ok: false, error: "claude が見つかりません。" }, launch);
  expect(location.hash).toBe("#/s/heading-fail/s2");
  expect(screen.getByText("「main」の新しいセッション：claude が見つかりません。")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a session started with a heading's 「＋」 opens while the page it was started from is shown", async () => {
  const { hub, launch } = await launchFromHeading("heading-stay");
  // Only the "＋" pressed tells that it is under way, not the one after the tabs of the same worktree.
  expect(headingPlus().querySelector(".animate-spin")).toBeTruthy();
  expect(plus().disabled).toBe(false);
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/heading-stay/s9");
});

test("a launch from a heading's 「＋」 that fails while its page is shown opens the dialog, which says why", async () => {
  const { hub, launch } = await launchFromHeading("heading-stay-fail");
  await hub.answer({ ok: false, error: "claude が見つかりません。" }, launch);
  expect(location.hash).toBe("#/s/heading-stay-fail/s1");
  expect(await within(await screen.findByRole("dialog")).findByText("claude が見つかりません。")).toBeTruthy();
});

// The page may also change with nobody opening another one: the launch goes on.
test("a session started with a heading's 「＋」 on the page of its worktree, which goes to it by itself first, tells its warning", async () => {
  const registered = (sessions: SessionInfo[]) => ({ ...launcher("heading-empty", sessions), repos: [{ path: "/w/app", worktrees: [{ path: "/w/app", branch: "main" }] }] });
  const { hub, launch } = await launchFromHeading("heading-empty", "#/w/heading-empty/%2Fw%2Fapp", registered([]));
  await hub.say({ type: "machine", machine: registered([inWorktree("s9", "新しい", "/w/app", "main")]) });
  await waitFor(() => expect(location.hash).toBe("#/s/heading-empty/s9"));
  await hub.answer({ ok: true, sessionId: "s9", warning: "MCP サーバーを使わない設定にしました。" }, launch);
  expect(screen.getByText("MCP サーバーを使わない設定にしました。")).toBeTruthy();
});

test("a session started with a heading's 「＋」 opens once it has started, though the worktree shown was removed meanwhile", async () => {
  const { hub, launch } = await launchFromHeading("heading-removed", "#/s/heading-removed/s2");
  const removed = removeWorktree({ machine: "heading-removed", path: "/w/app-b" });
  await hub.answer({ ok: true, ended: ["s2"] }, hub.commands().findLast((c) => c.type === "worktree.remove"));
  await act(async () => void (await removed));
  expect(location.hash).toBe("#/");
  await hub.answer({ ok: true, sessionId: "s9" }, launch);
  expect(location.hash).toBe("#/s/heading-removed/s9");
});
