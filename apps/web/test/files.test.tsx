// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The panels of the files in a session's folder (FolderPanel, FilePanel).
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { FilePanel, FolderPanel } from "@/views/files";
import { connectHub, machine, session } from "./hub";

afterEach(() => {
  vi.useRealTimers();
  location.hash = "";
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

// The answer to a new file or a save may come once the person has opened another page (4rtofl/Gasho.Epic#1529): the page
// shown stays, and what was saved is not kept as still being written.

const editor = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "ファイルの内容" });

/** Gasho's screen at `at` of the session s1 of the working server `id`, which also has a session s2. */
async function openAt(id: string, at: string) {
  const user = userEvent.setup();
  location.hash = `#/s/${id}/s1/${at}`;
  const hub = await connectHub({ machines: [machine(id, [session("s1", { cwd: "/work/app" }), session("s2", { cwd: "/work/lib" })])] });
  render(<App />);
  // The page is drawn once the test DOM has told that the address changed, which it does a little later.
  const go = (to: string) =>
    act(async () => {
      const changed = new Promise((done) => window.addEventListener("hashchange", done, { once: true }));
      location.hash = `#/s/${id}/${to}`;
      await changed;
    });
  /** The working server tells what the file `path` of s1 holds. */
  const read = (path: string, text: string, hash: string) =>
    hub.say({ type: "file", machine: id, sessionId: "s1", path, file: { path, size: text.length, mtime: 1, hash, text, writable: true } });
  const write = () => {
    const sent = hub.commands().findLast((c) => c.type === "file.write");
    if (!sent) throw new Error("no file.write was sent");
    return sent;
  };
  return { user, hub, go, read, write };
}

/** a.ts of s1 on the screen, "b" typed at its end and 保存 pressed: its answer is still to come. */
async function saving(id: string) {
  const opened = await openAt(id, "file/a.ts");
  await opened.read("a.ts", "a", "h1");
  await opened.user.click(screen.getByRole("button", { name: "編集" }));
  await opened.user.type(editor()!, "b");
  await opened.user.click(screen.getByRole("button", { name: "保存" }));
  expect(opened.write()).toMatchObject({ path: "a.ts", content: "ab", baseHash: "h1" });
  return opened;
}

test.each([
  ["another session", "elsewhere", "s2"],
  ["the same folder of another session", "same-folder", "s2/files"],
])("a new file made does not open once %s was opened meanwhile, nor in the editor later", async (_, id, to) => {
  const { user, hub, go, read, write } = await openAt(id, "files");
  await user.click(await screen.findByRole("button", { name: "新しいファイル" }));
  await user.type(screen.getByPlaceholderText("memo.md"), "memo.txt");
  await user.click(screen.getByRole("button", { name: "作る" }));
  await go(to);
  await hub.answer({ ok: true, written: { size: 0, mtime: 1, hash: "h0" } }, write());
  expect(location.hash).toBe(`#/s/${id}/${to}`);

  await go("s1/file/memo.txt");
  await read("memo.txt", "Claude の文", "h1");
  expect(screen.getByText("Claude の文")).toBeTruthy();
  expect(editor()).toBeNull();
});

test("a file left while it was being saved, once saved, shows what it holds now when it is opened again", async () => {
  const { hub, go, read, write } = await saving("save-left");
  await go("s2");
  await hub.answer({ ok: true, written: { size: 2, mtime: 2, hash: "h2" } }, write());
  await go("s1/file/a.ts");
  await read("a.ts", "Claude の文", "h3");
  expect(editor()).toBeNull();
  expect(screen.getByText("Claude の文")).toBeTruthy();
});

test("a file left while it was being saved keeps what was typed when it could not be saved", async () => {
  const { hub, go, write } = await saving("save-failed");
  await go("s2");
  await hub.answer({ ok: false, error: "書き込めませんでした。" }, write());
  await go("s1/file/a.ts");
  expect(editor()?.value).toBe("ab");
  expect(screen.getByText("未保存の変更があります")).toBeTruthy();
});

test("a file left while it was being saved keeps what was typed after 保存 was pressed", async () => {
  const { user, hub, go, write } = await saving("save-typed");
  await user.type(editor()!, "c");
  await go("s2");
  await hub.answer({ ok: true, written: { size: 2, mtime: 2, hash: "h2" } }, write());
  await go("s1/file/a.ts");
  expect(editor()?.value).toBe("abc");
  expect(screen.getByText("未保存の変更があります")).toBeTruthy();
});

test("a file opened again before it was saved stays in the editor, saved", async () => {
  const { hub, go, write } = await saving("save-back");
  await go("s2");
  await go("s1/file/a.ts");
  await hub.answer({ ok: true, written: { size: 2, mtime: 2, hash: "h2" } }, write());
  expect(editor()?.value).toBe("ab");
  expect(screen.queryByText("未保存の変更があります")).toBeNull();
});
