// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Pinning a session's tab from its menu (4rtofl/Gasho.Epic#800, a trial feature kept shown, 4rtofl/Gasho.Web#384):
// pinned tabs come first, with their status and agent only and without their "×"; gasho-daemon keeps which are pinned,
// and the order is this browser's.
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { SessionTabs } from "@/components/session-tabs";
import { useNotice } from "@/lib/notice";
import { worktreeKey, worktreesByLastUse } from "@/lib/sessions";
import { operationText } from "@/views/home";
import { connectHub, machine, OLD_BETA_OFF, session } from "./hub";

beforeEach(() => {
  location.hash = "";
});

// Each test has a working server of its own: the order saved in this page view (lib/order) stays between tests.
const mac = (id: string, sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine(id, sessions, { name: "Mac", daemonVersion: "1.90.0", canLaunch: true, canPinSessions: true, ...extra });
const first = session("s1", { name: "最初", cwd: "/repo", startedAt: 1 });
const second = session("s2", { name: "指示", cwd: "/repo", startedAt: 2, pinned: true });
const third = session("s3", { name: "三つめ", cwd: "/repo", startedAt: 3 });

async function tabs(m: MachineInfo, beta?: unknown) {
  const hub = await connectHub({ beta, machines: [m] });
  const view = (m: MachineInfo) => <SessionTabs worktree={worktreesByLastUse([m])[0]!} current="s1" onAction={() => {}} onAskTrust={() => {}} />;
  const { rerender } = render(view(m));
  /** Draws the tabs of `m` again, as when gasho-daemon sends its sessions changed. */
  return Object.assign(hub, { show: (m: MachineInfo) => rerender(view(m)) });
}
/** The tabs' buttons that open a session, by their names, left to right. */
const tabNames = () =>
  within(screen.getByRole("navigation", { name: "この worktree のセッション" }))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
    .filter((n) => ["最初", "指示", "三つめ"].includes(n));

test("a pinned tab comes first, named on hover only, with neither its name nor its ×", async () => {
  await tabs(mac("look", [first, second, third]));
  expect(tabNames()).toEqual(["指示", "最初", "三つめ"]);
  const pinned = screen.getByRole("button", { name: "指示" });
  // Its status and the mark of its agent (Claude Code) only.
  expect(pinned.textContent).toBe("Claude Code");
  expect(pinned.title).toBe("指示");
  expect(screen.queryByRole("button", { name: "指示 を削除" })).toBeNull();
  expect(screen.getByRole("button", { name: "最初 を削除" })).toBeTruthy();
});

test("the menu pins a tab after those pinned and unpins one before the others, as gasho-daemon is asked", async () => {
  const user = userEvent.setup();
  const hub = await tabs(mac("menu", [first, second, third]));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "三つめ" }) });
  await user.click(screen.getByRole("menuitem", { name: "タブを固定" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.pin", machine: "menu", sessionId: "s3", pinned: true });
  expect(JSON.parse(localStorage.getItem(`gasho.sessionTabs:${worktreeKey("menu", "/repo")}`) ?? "[]")).toEqual(["s2", "s3", "s1"]);
  await hub.answer({ ok: true });

  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "指示" }) });
  await user.click(screen.getByRole("menuitem", { name: "固定を解除" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.pin", sessionId: "s2", pinned: false });
  const notice = renderHook(() => useNotice());
  await hub.answer({ ok: false, error: "このセッションは一覧にありません。" });
  await waitFor(() => expect(notice.result.current).toBe("このセッションは一覧にありません。"));
});

test("a tab unpinned goes before the others also in a browser that has not ordered the tabs", async () => {
  const user = userEvent.setup();
  await tabs(mac("unpin", [first, second, third]));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "指示" }) });
  await user.click(screen.getByRole("menuitem", { name: "固定を解除" }));
  expect(JSON.parse(localStorage.getItem(`gasho.sessionTabs:${worktreeKey("unpin", "/repo")}`) ?? "[]")).toEqual(["s2", "s1", "s3"]);
});

// 4rtofl/Gasho.Epic#1528
test("a tab pinned leaves the others in the order another tab of this browser dragged them into, also when it is refused", async () => {
  const user = userEvent.setup();
  const key = `gasho.sessionTabs:${worktreeKey("other-tab", "/repo")}`;
  const saved = () => JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
  const hub = await tabs(mac("other-tab", [first, second, third, session("s4", { name: "四つめ", cwd: "/repo", startedAt: 4 })]));
  // Saved there; this tab is not told of it yet.
  localStorage.setItem(key, JSON.stringify(["s2", "s4", "s1", "s3"]));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "三つめ" }) });
  await user.click(screen.getByRole("menuitem", { name: "タブを固定" }));
  expect(saved()).toEqual(["s2", "s3", "s4", "s1"]);
  // Dragged there again while gasho-daemon has not answered: only the tab refused goes back.
  localStorage.setItem(key, JSON.stringify(["s2", "s3", "s1", "s4"]));
  await hub.answer({ ok: false });
  await waitFor(() => expect(saved()).toEqual(["s2", "s1", "s4", "s3"]));
});

// 4rtofl/Gasho.Web#370
test("a tab gasho-daemon refuses to pin goes back where it was", async () => {
  const user = userEvent.setup();
  const hub = await tabs(mac("refused", [first, second, third]));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "三つめ" }) });
  await user.click(screen.getByRole("menuitem", { name: "タブを固定" }));
  expect(tabNames()).toEqual(["指示", "三つめ", "最初"]);
  await hub.answer({ ok: false, error: "タブの固定は Beta 機能です。Beta 機能の画面で On にしてください。" });
  await waitFor(() => expect(tabNames()).toEqual(["指示", "最初", "三つめ"]));
  expect(localStorage.getItem(`gasho.sessionTabs:${worktreeKey("refused", "/repo")}`)).toBeNull();
});

// 4rtofl/Gasho.Epic#801
test("a tab gasho-daemon refuses to pin goes back alone: a tab unpinned while it waited stays before the others", async () => {
  const user = userEvent.setup();
  const hub = await tabs(mac("both", [first, second, third]));
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "最初" }) });
  await user.click(screen.getByRole("menuitem", { name: "タブを固定" }));
  const refused = hub.commands().at(-1);
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "指示" }) });
  await user.click(screen.getByRole("menuitem", { name: "固定を解除" }));
  hub.show(mac("both", [first, { ...second, pinned: false }, third]));
  await hub.answer({ ok: true });
  expect(tabNames()).toEqual(["指示", "最初", "三つめ"]);
  const notice = renderHook(() => useNotice());
  await hub.answer({ ok: false }, refused);
  await waitFor(() => expect(notice.result.current).toBe("タブを固定できませんでした。"));
  expect(JSON.parse(localStorage.getItem(`gasho.sessionTabs:${worktreeKey("both", "/repo")}`) ?? "[]")).toEqual(["s2", "s1", "s3"]);
  await waitFor(() => expect(tabNames()).toEqual(["指示", "最初", "三つめ"]));
});

test("a Gasho server that tells session-tab-pin Off (an older one, on Stable) does not turn it off: the tab is pinned, and its menu unpins it", async () => {
  const user = userEvent.setup();
  await tabs(mac("off", [first, second, third]), OLD_BETA_OFF);
  expect(tabNames()).toEqual(["指示", "最初", "三つめ"]);
  expect(screen.queryByRole("button", { name: "指示 を削除" })).toBeNull();
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "指示" }) });
  expect(screen.getByRole("menuitem", { name: "固定を解除" })).toBeTruthy();
});

test("the operations log says a tab was pinned and unpinned", () => {
  const event = (summary: string) => ({ event: "Gasho:session.pin", summary, at: 0, machine: "mac", sessionId: "s2" });
  expect(operationText(event("指示 [pin]") as never)).toBe("タブを固定：指示");
  expect(operationText(event("指示 [unpin]") as never)).toBe("タブの固定を解除：指示");
});
