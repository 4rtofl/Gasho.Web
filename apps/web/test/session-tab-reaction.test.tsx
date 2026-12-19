// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tabs of the sessions a Reaction started (SessionInfo.reactionId, 4rtofl/Gasho.Epic#955): after "＋", apart behind
// a line, with their status and agent only and without their "×". Their menu does not pin them (4rtofl/Gasho.Web#328);
// one pinned before goes among the pinned tabs, and its menu unpins it. A worktree without them shows no line after "＋".
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, MachineInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { SessionTabs } from "@/components/session-tabs";
import { worktreeKey, worktreesByLastUse } from "@/lib/sessions";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const pinFeature: BetaFeature = {
  id: "session-tab-pin",
  name: "セッションのタブの固定",
  description: "",
  epic: "4rtofl/Gasho.Epic#800",
  status: "trial",
  default: true,
  requires: { web: "1.0.0", daemon: "1.0.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
};

// Each test has a working server of its own: the order saved in this page view (lib/order) stays between tests.
const mac = (id: string, sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine(id, sessions, { name: "Mac", daemonVersion: "1.90.0", canLaunch: true, canPinSessions: true, ...extra });
const person = session("s1", { name: "人の作業", cwd: "/repo", startedAt: 1 });
const reacted = session("s2", { name: "レビュー #1", cwd: "/repo", startedAt: 2, reactionId: "r1" });
const later = session("s3", { name: "あとの作業", cwd: "/repo", startedAt: 3 });
const reactedAgain = session("s4", { name: "レビュー #2", cwd: "/repo", startedAt: 4, reactionId: "r1" });
const NAMES = ["人の作業", "レビュー #1", "あとの作業", "レビュー #2"];

async function tabs(m: MachineInfo, pin = false) {
  const hub = await connectHub({ beta: { channel: "beta", features: pin ? [pinFeature] : [], concluded: [] }, machines: [m] });
  const [worktree] = worktreesByLastUse([m]);
  render(<SessionTabs worktree={worktree!} current="s1" onAction={() => {}} onAskTrust={() => {}} />);
  return hub;
}
const nav = () => screen.getByRole("navigation", { name: "この worktree のセッション" });
const reactions = () => within(nav()).queryByRole("group", { name: "Reaction が起動したセッション" });
/** The names of the tabs' buttons and "＋" inside `inside`, left to right. */
const tabNames = (inside: HTMLElement = nav()) =>
  within(inside)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
    .filter((n) => NAMES.includes(n) || n === "この worktree で新しいセッションを起動");

test("the sessions a Reaction started come after ＋, apart, named on hover only, with neither their name nor their ×", async () => {
  await tabs(mac("look", [person, reacted, later, reactedAgain]));
  expect(tabNames()).toEqual(["人の作業", "あとの作業", "この worktree で新しいセッションを起動", "レビュー #1", "レビュー #2"]);
  expect(tabNames(reactions()!)).toEqual(["レビュー #1", "レビュー #2"]);
  const tab = screen.getByRole("button", { name: "レビュー #1" });
  // Its status and the mark of its agent (Claude Code) only.
  expect(tab.textContent).toBe("Claude Code");
  expect(tab.title).toBe("レビュー #1");
  expect(screen.queryByRole("button", { name: "レビュー #1 を削除" })).toBeNull();
  // The sessions a person started keep their names and their ×.
  expect(screen.getByRole("button", { name: "人の作業" }).textContent).toContain("人の作業");
  expect(screen.getByRole("button", { name: "人の作業 を削除" })).toBeTruthy();
});

test("a worktree without sessions a Reaction started shows no line after ＋", async () => {
  await tabs(mac("none", [person, later]));
  expect(reactions()).toBeNull();
  expect(tabNames()).toEqual(["人の作業", "あとの作業", "この worktree で新しいセッションを起動"]);
});

test("the menu of a session a Reaction started does not pin it, while that of a session a person started does", async () => {
  const user = userEvent.setup();
  await tabs(mac("menu", [person, reacted, later]), true);
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "レビュー #1" }) });
  // The menu is open, with its other items.
  expect(await screen.findByRole("menuitem", { name: "名前を変更…" })).toBeTruthy();
  expect(screen.queryByRole("menuitem", { name: "タブを固定" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "固定を解除" })).toBeNull();
  await user.keyboard("{Escape}");

  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "人の作業" }) });
  expect(await screen.findByRole("menuitem", { name: "タブを固定" })).toBeTruthy();
});

test("a session a Reaction started that was pinned before goes among the pinned tabs, and unpinned back after ＋", async () => {
  const user = userEvent.setup();
  const hub = await tabs(mac("pin", [person, { ...reacted, pinned: true }, later, reactedAgain]), true);
  expect(tabNames()).toEqual(["レビュー #1", "人の作業", "あとの作業", "この worktree で新しいセッションを起動", "レビュー #2"]);

  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "レビュー #1" }) });
  await user.click(screen.getByRole("menuitem", { name: "固定を解除" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.pin", sessionId: "s2", pinned: false });
  await hub.answer({ ok: true });
  // Before the other sessions a Reaction started.
  expect(JSON.parse(localStorage.getItem(`gasho.sessionTabs:${worktreeKey("pin", "/repo")}`) ?? "[]")).toEqual(["s1", "s3", "s2", "s4"]);

  // The other, not pinned, is not pinned from its menu.
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "レビュー #2" }) });
  expect(await screen.findByRole("menuitem", { name: "名前を変更…" })).toBeTruthy();
  expect(screen.queryByRole("menuitem", { name: "タブを固定" })).toBeNull();
});

test("while the Beta feature session-tab-pin is off, a session a Reaction started that was pinned stays after ＋", async () => {
  await tabs(mac("off", [person, { ...reacted, pinned: true }, later]));
  expect(tabNames()).toEqual(["人の作業", "あとの作業", "この worktree で新しいセッションを起動", "レビュー #1"]);
});
