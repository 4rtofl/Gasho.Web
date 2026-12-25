// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The form that starts a session (views/launch.tsx).
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { showNotice } from "@/lib/notice";
import { LaunchDialog, LaunchPanel } from "@/views/launch";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "#/";
  showNotice(undefined);
});

const a = machine("a", [], { name: "A", canLaunch: true, daemonVersion: "0.21.4", folders: ["/a/one"] });
const b = machine("b", [], { name: "B", canLaunch: true, daemonVersion: "0.21.4", folders: ["/b/one"] });

test("when the working server picked goes offline, the form starts the session in a folder of the one it shows instead", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [a, b] });
  render(<LaunchPanel onClose={() => {}} />);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "フォルダー" }).value).toBe("/a/one");
  await hub.say({ type: "machine", machine: { ...a, connected: false } });
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "working server" }).value).toBe("b");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "フォルダー" }).value).toBe("/b/one");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", machine: "b", cwd: "/b/one" });
});

test("「やめる」on the question whether to trust the folder gives the focus to 「起動する」, which comes back in its place", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [a] });
  render(<LaunchPanel onClose={() => {}} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  await hub.answer({ ok: false, needsTrust: true, trustWarnings: [] });
  const cancel = screen.getByRole("button", { name: "やめる" });
  expect(document.activeElement).toBe(cancel);
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("button", { name: "やめる" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "起動する" }));
});

test("the home screen's form cannot be closed while its launch waits for the answer, as the dialog's cannot", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const hub = await connectHub({ machines: [a] });
  render(<LaunchPanel onClose={onClose} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  const close = screen.getByRole<HTMLButtonElement>("button", { name: "閉じる" });
  expect(close.disabled).toBe(true);
  await user.click(close);
  expect(onClose).not.toHaveBeenCalled();
  await hub.answer({ ok: false, error: "起動できませんでした。" });
  expect(close.disabled).toBe(false);
});

function OpensLaunch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        新しいセッション
      </button>
      <LaunchDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

test("the dialog closed without starting a session gives the focus back to what opened it", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [a] });
  render(<OpensLaunch />);
  const button = screen.getByRole("button", { name: "新しいセッション" });
  button.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("dialog", { name: "新しいセッションを起動する" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(button);
});

// The answer to a launch may come once the person has opened another page (4rtofl/Gasho.Epic#1633): the page shown stays,
// and the top of the screen says what the form, gone with its page, cannot.

const inApp = (id: string, name: string) => session(id, { name, cwd: "/w/app", worktree: { path: "/w/app", repo: "/w/app", branch: "main" }, lastActivityAt: 1, startedAt: 1 });
const launcher = (id: string, sessions: SessionInfo[] = [inApp("s1", "最初"), inApp("s2", "次")]): MachineInfo =>
  machine(id, sessions, { name: "Mac", canLaunch: true, daemonVersion: "0.21.4", folders: ["/w/app"], repos: [{ path: "/w/app", worktrees: [{ path: "/w/app", branch: "main" }] }] });

/** Opens another page. It is drawn once the test DOM has told that the address changed, which it does a little later. */
const openPage = (to: string) =>
  act(async () => {
    const changed = new Promise((done) => window.addEventListener("hashchange", done, { once: true }));
    location.hash = to;
    await changed;
  });

/** Gasho's screen at `at`, with the form open in `form`: the home's, or the dialog, which the command palette opens over any page. */
async function openForm(form: "home" | "dialog", m: MachineInfo, at = "#/") {
  const user = userEvent.setup();
  location.hash = at;
  const hub = await connectHub({ machines: [m] });
  render(<App />);
  await screen.findByRole("navigation", { name: "メニュー" });
  if (form === "home") {
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "新しいセッション" }));
  } else {
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: /^新しいセッション…/ }));
    await screen.findByRole("dialog", { name: "新しいセッションを起動する" });
  }
  /** Presses 「起動する」: the command it sends. */
  const launch = async () => {
    await user.click(screen.getByRole("button", { name: "起動する" }));
    const sent = hub.commands().findLast((c) => c.type === "session.launch");
    if (!sent) throw new Error("the form sent no launch");
    return sent;
  };
  return { user, hub, launch };
}

test("a session started from the home opens, and what keeps one from starting shows in the form, while the home is shown", async () => {
  const { hub, launch } = await openForm("home", launcher("home-stay"));
  await hub.answer({ ok: false, error: "claude が見つかりません。" }, await launch());
  expect(within(screen.getByRole("main")).getByText("claude が見つかりません。")).toBeTruthy();
  expect(screen.queryByText("「/w/app」の新しいセッション：claude が見つかりません。")).toBeNull();
  await hub.answer({ ok: true, sessionId: "s9" }, await launch());
  expect(location.hash).toBe("#/s/home-stay/s9");
});

test("a session started from the home does not open once another page was opened meanwhile", async () => {
  const { hub, launch } = await openForm("home", launcher("home-left"));
  const sent = await launch();
  await openPage("#/s/home-left/s2");
  await hub.answer({ ok: true, sessionId: "s9" }, sent);
  expect(location.hash).toBe("#/s/home-left/s2");
});

test.each([
  ["why it did not start", { ok: false, error: "claude が見つかりません。" }, "claude が見つかりません。"],
  ["that its folder is not trusted", { ok: false, error: "このフォルダーは、まだ Claude Code に信頼されていません。", needsTrust: true, trustWarnings: [] }, "このフォルダーは、まだ Claude Code に信頼されていません。"],
  ["its warning", { ok: true, sessionId: "s9", warning: "MCP サーバーを使わない設定にしました。" }, "MCP サーバーを使わない設定にしました。"],
])("a launch from the home answered once another page was opened tells %s at the top of the screen", async (_, result, told) => {
  const { hub, launch } = await openForm("home", launcher("home-told"));
  const sent = await launch();
  await openPage("#/s/home-told/s2");
  await hub.answer(result, sent);
  expect(location.hash).toBe("#/s/home-told/s2");
  expect(screen.getByText(`「/w/app」の新しいセッション：${told}`)).toBeTruthy();
});

test("the dialog closes and the page shown stays when the session has started once another page was opened under it", async () => {
  const { hub, launch } = await openForm("dialog", launcher("dialog-left"), "#/s/dialog-left/s1");
  const sent = await launch();
  await openPage("#/s/dialog-left/s2");
  await hub.answer({ ok: true, sessionId: "s9" }, sent);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(location.hash).toBe("#/s/dialog-left/s2");
});

test("the dialog, still shown over another page opened under it, says itself why the session did not start, and keeps what was typed", async () => {
  const { user, hub, launch } = await openForm("dialog", launcher("dialog-fail"), "#/s/dialog-fail/s1");
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByRole("textbox", { name: /^名前/ }), "調査");
  const sent = await launch();
  await openPage("#/s/dialog-fail/s2");
  await hub.answer({ ok: false, error: "claude が見つかりません。" }, sent);
  expect(location.hash).toBe("#/s/dialog-fail/s2");
  expect(dialog.getByText("claude が見つかりません。")).toBeTruthy();
  expect(dialog.getByRole<HTMLInputElement>("textbox", { name: /^名前/ }).value).toBe("調査");
  expect(screen.queryByText("「/w/app」の新しいセッション：claude が見つかりません。")).toBeNull();
  // Started again from there, it opens.
  await hub.answer({ ok: true, sessionId: "s9" }, await launch());
  expect(location.hash).toBe("#/s/dialog-fail/s9");
});

test("a session started from the dialog on the page of its worktree, which goes to it by itself first, tells its warning in the dialog", async () => {
  const { user, hub, launch } = await openForm("dialog", launcher("dialog-empty", []), "#/w/dialog-empty/%2Fw%2Fapp");
  const sent = await launch();
  await hub.say({ type: "machine", machine: launcher("dialog-empty", [inApp("s9", "新しい")]) });
  await waitFor(() => expect(location.hash).toBe("#/s/dialog-empty/s9"));
  await hub.answer({ ok: true, sessionId: "s9", warning: "MCP サーバーを使わない設定にしました。" }, sent);
  expect(within(screen.getByRole("dialog")).getByText("MCP サーバーを使わない設定にしました。")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "セッションを開く" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(location.hash).toBe("#/s/dialog-empty/s9");
});
