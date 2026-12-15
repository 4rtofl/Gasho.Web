// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { MachineInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { RepoFilter } from "@/components/repo-filter";
import { ReposDialog } from "@/components/repos-dialog";
import { connectHub, machine } from "./hub";

const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], {
    name: "Linux",
    repos: [{ path: "/src/gasho", worktrees: [{ path: "/src/gasho", branch: "main" }, { path: "/src/issue-1", branch: "feat/1" }] }],
    folderRepos: [
      { path: "/src/gasho", worktreeCount: 2 },
      { path: "/src/zeta", worktreeCount: 1 },
      { path: "/src/alpha", worktreeCount: 3 },
    ],
    ...extra,
  });

const draw = () => render(<ReposDialog open onClose={() => {}} />);

test("opened from the sidebar's menu, the dialog gives the focus back to the menu's button once it closes", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [linux()] });
  function Sidebar() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <RepoFilter choices={[]} picked={[]} onPick={() => {}} onRegister={() => setOpen(true)} machineNames={false} nested onNest={() => {}} />
        <ReposDialog open={open} onClose={() => setOpen(false)} />
      </>
    );
  }
  render(<Sidebar />);
  const button = screen.getByRole("button", { name: "リポジトリで絞り込む" });
  await user.click(button);
  await user.click(await screen.findByRole("menuitem", { name: "リポジトリを登録・解除…" }));
  await screen.findByRole("dialog", { name: "リポジトリの登録" });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(button));
});

test("the repositories offered are those of the trusted folders but the registered ones, and picking one registers it", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  draw();
  const section = screen.getByRole("region", { name: "Linux" });
  expect(within(section).getByText(/worktree 2/)).toBeTruthy();

  const options = within(section).getAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining("alpha"), expect.stringContaining("zeta")]);
  await user.click(options[0]!);
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.register", machine: "linux", path: "/src/alpha" });

  await hub.answer({ ok: true });
  expect(screen.getByText("登録しました：/src/alpha")).toBeTruthy();
  // The working server tells its repositories again: the new one is registered, and no longer offered.
  const registered = { path: "/src/alpha", worktrees: [{ path: "/src/alpha", branch: "main" }] };
  await hub.say({ type: "machine", machine: linux({ repos: [...linux().repos!, registered] }) });
  expect(within(section).getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("zeta")]);
  expect(within(section).getAllByRole("button", { name: "解除" })).toHaveLength(2);
});

test("the Esc that cancels a conversion in the filter leaves the dialog open, and Esc closes it", async () => {
  await connectHub({ machines: [linux()] });
  let closed = 0;
  render(<ReposDialog open onClose={() => closed++} />);
  const filter = screen.getByRole("combobox", { name: "Linux に登録するリポジトリ" });
  // Chromium sends the Esc while the conversion is on; Safari sends an input method's keys with keyCode 229.
  fireEvent.keyDown(filter, { key: "Escape", isComposing: true });
  fireEvent.keyDown(filter, { key: "Escape", keyCode: 229 });
  expect(closed).toBe(0);
  fireEvent.keyDown(filter, { key: "Escape", keyCode: 27 });
  expect(closed).toBe(1);
});

test("a folder typed in is registered only as an absolute path, and the field empties once it is", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  draw();
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: /一覧に無いフォルダーを登録する/ });

  await user.type(field, "src/other{Enter}");
  expect(screen.getByRole("alert").textContent).toBe("フォルダーを絶対パスで入れてください。");
  expect(hub.commands()).toHaveLength(0);

  await user.clear(field);
  await user.type(field, "/src/issue-1");
  await user.click(screen.getByRole("button", { name: "登録する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.register", path: "/src/issue-1" });
  // A worktree's folder registers its repository: the answer names it.
  await hub.answer({ ok: true, path: "/src/gasho" });
  expect(screen.getByText("登録しました：/src/gasho")).toBeTruthy();
  expect(field.value).toBe("");
});

test("a registered repository is taken off, and what went wrong is said", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  draw();
  await user.click(screen.getByRole("button", { name: "解除" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.unregister", path: "/src/gasho" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "解除しています…" }).disabled).toBe(true);
  await hub.answer({ ok: false });
  expect(screen.getByRole("alert").textContent).toBe("解除できませんでした。");
});

test("a gasho-daemon that cannot register repositories, or one offline, says so instead", async () => {
  await connectHub({ machines: [machine("old", [], { name: "Old" }), linux({ connected: false })] });
  draw();
  expect(within(screen.getByRole("region", { name: "Old" })).getByText(/古いため、リポジトリを登録できません/)).toBeTruthy();
  const offline = screen.getByRole("region", { name: "Linux" });
  expect(within(offline).getByText("オフライン")).toBeTruthy();
  expect(within(offline).queryByRole("option")).toBeNull();
  expect(within(offline).getByRole<HTMLButtonElement>("button", { name: "解除" }).disabled).toBe(true);
});
