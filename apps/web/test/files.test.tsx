// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The panels of the files in a session's folder (FolderPanel, FilePanel).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FilePanel, FolderPanel } from "@/views/files";
import { connectHub, machine, session } from "./hub";

afterEach(() => {
  vi.useRealTimers();
});

test("a folder or a file opened while the page connects again to the Gasho server is read once it has", async () => {
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  hub.drop();
  render(
    <>
      <FolderPanel machine="mac" sessionId="s1" path="src" docked onClose={() => {}} />
      <FilePanel machine="mac" sessionId="s1" path="src/a.ts" docked onClose={() => {}} />
    </>,
  );
  await hub.reopen();
  expect(screen.queryAllByText("Gasho サーバーにつながっていません。")).toHaveLength(0);
});

test("a file read again less than a minute after the panel was drawn was changed just now, not in a minute", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const t0 = Date.UTC(2026, 11, 4, 3, 0, 0);
  vi.setSystemTime(t0);
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  render(<FilePanel machine="mac" sessionId="s1" path="a.ts" docked onClose={() => {}} />);
  // Saved (or changed by Claude and read again) 50 seconds on, before the panel's clock has moved.
  vi.setSystemTime(t0 + 50_000);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "a.ts", file: { path: "a.ts", size: 2, mtime: t0 + 50_000, text: "a\n", writable: true } });
  expect(screen.getByText(/^更新 /).textContent).toBe("更新 たった今");
});

test("the form of a new file, closed with Esc or キャンセル, gives the focus back to the button that opened it", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  render(<FolderPanel machine="mac" sessionId="s1" path="" docked onClose={() => {}} />);
  const open = screen.getByRole("button", { name: "新しいファイル" });
  await user.click(open);
  expect(document.activeElement).toBe(screen.getByPlaceholderText("memo.md"));
  await user.keyboard("{Escape}");
  expect(screen.queryByPlaceholderText("memo.md")).toBeNull();
  expect(document.activeElement).toBe(open);

  await user.click(open);
  await user.click(screen.getByRole("button", { name: "キャンセル" }));
  expect(document.activeElement).toBe(open);
});

test("Ctrl+S saves only what 保存 would: nothing while nothing has changed, or while the working server is offline", async () => {
  const user = userEvent.setup();
  const s1 = session("s1", { cwd: "/work/app" });
  const hub = await connectHub({ machines: [machine("mac", [s1])] });
  render(<FilePanel machine="mac" sessionId="s1" path="a.ts" docked onClose={() => {}} />);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "a.ts", file: { path: "a.ts", size: 2, mtime: 1, hash: "h1", text: "a\n", writable: true } });
  await user.click(screen.getByRole("button", { name: "編集" }));
  const field = screen.getByRole("textbox");
  await user.click(field);
  await user.keyboard("{Control>}s{/Control}");
  expect(hub.commands().filter((c) => c.type === "file.write")).toHaveLength(0);

  await user.type(field, "b");
  await hub.say({ type: "machine", machine: machine("mac", [s1], { connected: false }) });
  expect(screen.getByRole("button", { name: "保存" })).toHaveProperty("disabled", true);
  await user.keyboard("{Control>}s{/Control}");
  expect(hub.commands().filter((c) => c.type === "file.write")).toHaveLength(0);
});

test("without a plugin, an image opens zoomed with the arrows to the other images of its folder, and an SVG as before", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  const png = (path: string) => ({ path, size: 250_000, mtime: 1, image: { mime: "image/png", data: "iVBORw0KGgo=" }, writable: true });
  const { unmount } = render(<FilePanel machine="mac" sessionId="s1" path="shots/b.png" docked onClose={() => {}} />);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "shots/b.png", file: png("shots/b.png") });
  expect(screen.getByRole("group", { name: "b.png のプレビュー" })).toBeTruthy();
  // Its folder is read for the arrows.
  expect(hub.sent).toContainEqual({ type: "dir.get", machine: "mac", sessionId: "s1", path: "shots" });
  const entries = ["a.png", "b.png", "notes.md", "c.ico"].map((name) => ({ name, kind: "file" as const, size: 1 }));
  await hub.say({ type: "dir", machine: "mac", sessionId: "s1", path: "shots", dir: { path: "shots", entries, truncated: false } });
  expect(screen.getByText("2 / 3")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "次の画像" }));
  expect(location.hash).toBe("#/s/mac/s1/file/shots/c.ico");
  unmount();

  render(<FilePanel machine="mac" sessionId="s1" path="huge.png" docked onClose={() => {}} />);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "huge.png", file: { path: "huge.png", size: 6 * 1024 * 1024, mtime: 1, tooLarge: true, writable: true } });
  expect(screen.getByText("大きすぎるので表示しません（6.0 MB）。表示できる画像は 5MB までです。")).toBeTruthy();

  render(<FilePanel machine="mac" sessionId="s1" path="logo.svg" docked onClose={() => {}} />);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "logo.svg", file: { path: "logo.svg", size: 20, mtime: 1, text: "<svg></svg>", writable: true } });
  expect(screen.getByRole("img", { name: "logo.svg" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "logo.svg のプレビュー" })).toBeNull();
});
