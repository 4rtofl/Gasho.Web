// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The clone dialog (components/clone-palette.tsx).
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CloneableRepo, CommandResult, MachineInfo } from "@gasho/protocol";
import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { ClonePalette } from "@/components/clone-palette";
import { connectHub, type Hub, machine } from "./hub";

let made = 0;
/** The repositories read are kept while the page is open: each test has working servers of its own. */
const server = (name: string, extra: Partial<MachineInfo> = {}) =>
  machine(`${name}-${++made}`, [], { name, daemonVersion: "0.41.0", folders: ["/home/me/repos/app"], repos: [], ...extra });

const repo = (full: string, extra: Partial<CloneableRepo> = {}): CloneableRepo => {
  const [owner = "", name = ""] = full.split("/");
  return { owner, name, ...extra };
};

/** Answers the working server's repo.cloneable. */
function answerList(hub: Hub, m: MachineInfo, result: CommandResult) {
  const asked = hub.sent.findLast((c) => c.type === "repo.cloneable" && "machine" in c && c.machine === m.id);
  if (!asked) throw new Error(`repo.cloneable was not sent to ${m.id}`);
  return hub.answer(result, asked);
}

const box = () => screen.getByRole<HTMLInputElement>("combobox");
/** The row whose text (its path or name, what is said under it and at its right) is `text`, or matches it. */
function option(text: string | RegExp): HTMLElement {
  const found = screen.queryAllByRole("option").filter((o) => (typeof text === "string" ? o.textContent === text : text.test(o.textContent ?? "")));
  if (found.length !== 1) throw new Error(`${found.length} rows are ${String(text)}: ${options().join(" | ")}`);
  return found[0]!;
}
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

function Palette({ onClose = () => {}, onCloned, onStartSession = () => {} }: Partial<Parameters<typeof ClonePalette>[0]>) {
  return <ClonePalette open onClose={onClose} onCloned={onCloned} onStartSession={onStartSession} />;
}

/** Picks a repository and the folder, up to its name. */
async function pickInto(user: ReturnType<typeof userEvent.setup>, repoName: string, folder: string) {
  await user.type(box(), repoName);
  await user.keyboard("{Enter}");
  // The folder's row: its path, then why it is offered.
  await user.click(option(new RegExp(`^${folder.replace(/[/.]/g, "\\$&")}[^/\\w.-]`)));
}

/** Picks a repository, the folder, and clones it under its own name. */
async function cloneInto(user: ReturnType<typeof userEvent.setup>, repoName: string, folder: string) {
  await pickInto(user, repoName, folder);
  await user.keyboard("{Enter}");
}

test("opens with the box alone, reads the repositories of every working server that can clone, and lists each once", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const mac = server("mac");
  const hub = await connectHub({ machines: [linux, mac, server("old", { daemonVersion: "0.9.0" })] });
  render(<Palette />);
  expect(document.activeElement).toBe(box());
  expect(box().placeholder).toBe("clone するリポジトリ（owner/name か URL）");
  expect(hub.commands().map((c) => [c.type, c.machine])).toEqual([
    ["repo.cloneable", linux.id],
    ["repo.cloneable", mac.id],
  ]);
  expect(screen.getByText("読み込んでいます")).toBeTruthy();

  await answerList(hub, linux, { ok: true, cloneable: [repo("me/site", { description: "My site", language: "TypeScript" }), repo("me/notes")] });
  await answerList(hub, mac, { ok: true, cloneable: [repo("Me/Site"), repo("team/api")] });
  expect(options()).toEqual(["me/siteMy siteTypeScript", "me/notes", "team/api"]);

  await user.type(box(), "ＡＰＩ");
  expect(screen.getByText("一致するリポジトリ")).toBeTruthy();
  expect(options()).toEqual(["team/api"]);

  // A URL of a listed repository finds it, in each form a typed one is taken in.
  for (const url of ["git@github.com:me/site.git", "ssh://git@github.com/me/site", "https://github.com/me/site/"]) {
    await user.clear(box());
    await user.type(box(), url);
    expect(options(), url).toEqual(["me/siteMy siteTypeScript"]);
  }
});

test("a repository typed in that is not listed can be cloned, also while the list is read and when it could not be", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  await user.type(box(), "https://github.com/cli/cli.git");
  expect(option(/^cli\/cli入れたとおりに clone します/)).toBeTruthy();

  await answerList(hub, linux, { ok: false, error: "gh が GitHub にログインしていません。" });
  const alert = screen.getByRole("alert").textContent;
  expect(alert).toContain("候補を取れませんでした");
  expect(alert).toContain("gh が GitHub にログインしていません。");
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "リポジトリを選び直す" })).toBeTruthy();
  expect(box().placeholder).toBe("置くフォルダーを探すか、/ から始まるパスを入れる");
});

test("a bare name narrows the list and says how to clone what is not in it", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  await answerList(hub, linux, { ok: true, cloneable: [repo("me/site")] });
  await user.type(box(), "nothing");
  expect(options()).toEqual([]);
  expect(screen.getByText("一致するリポジトリがありません。owner/name か URL を入れると、そのまま clone できます。")).toBeTruthy();
  await user.keyboard("{Enter}");
  expect(box().value).toBe("nothing");
});

/** The row picked. */
const picked = () => screen.getByRole("option", { selected: true }).textContent;

test("the repository picked with the keys stays picked when another working server's come in above it", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const mac = server("mac");
  const hub = await connectHub({ machines: [linux, mac] });
  render(<Palette />);
  await answerList(hub, mac, { ok: true, cloneable: [repo("team/api"), repo("team/web"), repo("team/docs")] });
  await user.keyboard("{ArrowDown}");
  expect(picked()).toBe("team/web");

  await answerList(hub, linux, { ok: true, cloneable: [repo("me/site"), repo("me/notes")] });
  expect(options()).toEqual(["me/site", "me/notes", "team/api", "team/web", "team/docs"]);
  expect(picked()).toBe("team/web");
  await user.keyboard("{ArrowDown}");
  expect(picked()).toBe("team/docs");
  await user.keyboard("{ArrowUp}{Enter}");
  expect(screen.getByTitle("team/web")).toBeTruthy();
});

test("the repository picked is scrolled into view when others come in above it", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const mac = server("mac");
  const hub = await connectHub({ machines: [linux, mac] });
  // happy-dom lays nothing out: rows of 48px, two of which fit.
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return 48 * screen.queryAllByRole("option").indexOf(this);
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(48);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(96);
  onTestFinished(() => void vi.restoreAllMocks());
  render(<Palette />);
  await answerList(hub, mac, { ok: true, cloneable: [repo("team/api"), repo("team/web")] });
  await user.keyboard("{ArrowDown}");
  const scroller = screen.getByRole("listbox").parentElement!;
  expect(scroller.scrollTop).toBe(0);

  await answerList(hub, linux, { ok: true, cloneable: [repo("me/a"), repo("me/b"), repo("me/c"), repo("me/d")] });
  const row = option("team/web");
  expect(row.offsetTop).toBe(240);
  expect(scroller.scrollTop).toBeLessThanOrEqual(240);
  expect(scroller.scrollTop + 96).toBeGreaterThanOrEqual(240 + 48);
});

test("the mouse picks the row it moves to, not one that comes under it while it rests", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  await answerList(hub, linux, { ok: true, cloneable: [repo("me/a"), repo("me/b"), repo("me/c")] });
  fireEvent.mouseMove(screen.getByRole("listbox"), { screenX: 10, screenY: 90 });
  await user.keyboard("{ArrowDown}");
  // As Safari says it once the rows were scrolled: where the mouse was already.
  fireEvent.mouseMove(option("me/c"), { screenX: 10, screenY: 90 });
  expect(picked()).toBe("me/b");
  fireEvent.mouseMove(option("me/c"), { screenX: 10, screenY: 91 });
  expect(picked()).toBe("me/c");
});

test("the first repository is picked until one is chosen, also as more come in above it, and again once the box is typed in", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const mac = server("mac");
  const hub = await connectHub({ machines: [linux, mac] });
  render(<Palette />);
  await answerList(hub, mac, { ok: true, cloneable: [repo("team/api"), repo("team/web")] });
  expect(picked()).toBe("team/api");
  await answerList(hub, linux, { ok: true, cloneable: [repo("me/site"), repo("me/web")] });
  expect(picked()).toBe("me/site");

  await user.keyboard("{ArrowUp}");
  expect(picked()).toBe("team/web");
  // It is still listed, below the first.
  await user.type(box(), "web");
  expect(options()).toEqual(["me/web", "team/web"]);
  expect(picked()).toBe("me/web");
});

test("the repositories that could not be read, the connection lost on the way, are read once connected again", async () => {
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  hub.drop();
  expect((await screen.findByRole("alert")).textContent).toContain("候補を取れませんでした");

  const asked = (await hub.reopen()).filter((m) => m.type === "repo.cloneable");
  expect(asked).toMatchObject([{ machine: linux.id }]);
  await hub.answer({ ok: true, cloneable: [repo("me/site")] }, asked[0]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(options()).toEqual(["me/site"]);
});

test("offers the folders holding registered repositories first, on each working server, and says why one cannot clone", async () => {
  const user = userEvent.setup();
  const linux = server("linux", { repos: [{ path: "/home/me/work/a", worktrees: [] }, { path: "/home/me/work/b", worktrees: [] }] });
  const mac = server("mac", { folders: ["/Users/me/code/site"] });
  const away = server("away", { connected: false });
  const hub = await connectHub({ machines: [linux, mac, away] });
  render(<Palette />);
  await answerList(hub, linux, { ok: true, cloneable: [repo("cli/cli")] });
  await user.type(box(), "cli/cli");
  await user.keyboard("{Enter}");
  expect(options()).toEqual([
    "/home/me/work登録したリポジトリが 2 つあるフォルダー",
    "/home/me/repos信頼しているフォルダーが 1 つあるフォルダー",
    "/home/me/repos/appClaude Code が信頼しているフォルダー",
    "/Users/me/code信頼しているフォルダーが 1 つあるフォルダー",
    "/Users/me/code/siteClaude Code が信頼しているフォルダー",
  ]);
  expect(screen.getByText("オフラインのため、いまは clone できません")).toBeTruthy();

  await user.type(box(), "/srv/code/");
  expect(options().slice(0, 2)).toEqual(["/srv/codelinux", "/srv/codemac"]);
  await user.click(option("/srv/codemac"));
  expect(box().value).toBe("cli");
  expect(option(/cli\/cli を mac に clone します/)).toBeTruthy();
  await user.keyboard("{Enter}");
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.clone", machine: mac.id, parent: "/srv/code", repo: "cli/cli", name: "cli" });
});

test("a folder Gasho knows, or a name that cannot be a folder, is not cloned into", async () => {
  const user = userEvent.setup();
  const linux = server("linux", { repos: [{ path: "/home/me/repos/site", worktrees: [{ path: "/home/me/repos/site-ws" }] }] });
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  await pickInto(user, "me/site", "/home/me/repos");
  expect(screen.getByRole("alert").textContent).toBe("このフォルダーはもうあります。別の名前にしてください。");
  for (const name of ["site-ws", "app"]) {
    await user.clear(box());
    await user.type(box(), name);
    expect(screen.getByRole("alert").textContent).toBe("このフォルダーはもうあります。別の名前にしてください。");
  }
  await user.clear(box());
  await user.type(box(), "a/b{Enter}");
  expect(screen.getByRole("alert").textContent).toBe("フォルダーの名前に / は使えません。");
  expect(hub.commands().filter((c) => c.type === "repo.clone")).toHaveLength(0);

  await user.clear(box());
  await user.type(box(), "site2{Enter}");
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.clone", parent: "/home/me/repos", repo: "me/site", name: "site2" });
});

test("Backspace in the empty box goes back a step, to what was picked", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  await connectHub({ machines: [linux] });
  render(<Palette />);
  await pickInto(user, "cli/cli", "/home/me/repos");
  await user.clear(box());
  await user.keyboard("{Backspace}");
  expect(box().placeholder).toBe("置くフォルダーを探すか、/ から始まるパスを入れる");
  await user.keyboard("{Backspace}");
  expect(box().placeholder).toBe("clone するリポジトリ（owner/name か URL）");
  expect(box().value).toBe("cli/cli");
});

test("clones, registers and offers to start a session in the folder, which opens once the dialog has closed", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  const onCloned = vi.fn();
  const onStartSession = vi.fn();
  function Opened() {
    const [open, setOpen] = useState(true);
    return <ClonePalette open={open} onClose={() => setOpen(false)} onCloned={onCloned} onStartSession={onStartSession} />;
  }
  render(<Opened />);
  await cloneInto(user, "cli/cli", "/home/me/repos");
  expect(screen.getByRole("status").textContent).toBe("clone しています");
  expect(screen.getByText("gh repo clone cli/cli")).toBeTruthy();
  expect(screen.getByText("0:00")).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", keyCode: 27 });
  expect(screen.getByRole("dialog")).toBeTruthy();

  await hub.answer({ ok: true, path: "/home/me/repos/cli" });
  expect(screen.getByRole("status").textContent).toBe("登録しています");
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.register", machine: linux.id, path: "/home/me/repos/cli" });
  await hub.answer({ ok: true, path: "/home/me/repos/cli" });
  expect(screen.getByRole("status").textContent).toBe("終わりました");
  expect(onCloned).toHaveBeenCalledWith(linux.id, "/home/me/repos/cli");
  expect(onStartSession).not.toHaveBeenCalled();

  await user.keyboard("{Enter}");
  await vi.waitFor(() => expect(onStartSession).toHaveBeenCalledWith(linux.id, "/home/me/repos/cli"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a clone that failed says gh's words and goes back to the repository", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  render(<Palette />);
  await cloneInto(user, "cli/nope", "/home/me/repos");
  await hub.answer({ ok: false, error: "clone できませんでした：repository not found" });
  expect(screen.getByRole("alert").textContent).toContain("repository not found");
  expect(hub.commands().filter((c) => c.type === "repo.register")).toHaveLength(0);
  await user.click(option("リポジトリを選び直す"));
  expect(box().value).toBe("cli/nope");
});

test("cloned but not registered: says why, and registers again when asked", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  const onCloned = vi.fn();
  render(<Palette onCloned={onCloned} />);
  await cloneInto(user, "cli/cli", "/home/me/repos");
  await hub.answer({ ok: true, path: "/home/me/repos/cli" });
  await hub.answer({ ok: false, error: "登録先に書き込めません。" });
  const alert = screen.getByRole("alert").textContent;
  expect(alert).toContain("clone できましたが、登録できませんでした");
  expect(alert).toContain("登録先に書き込めません。");

  await user.click(option("もう一度登録する"));
  expect(hub.commands().at(-1)).toMatchObject({ type: "repo.register", machine: linux.id, path: "/home/me/repos/cli" });
  await hub.answer({ ok: true, path: "/home/me/repos/cli" });
  expect(onCloned).toHaveBeenCalledWith(linux.id, "/home/me/repos/cli");
});

test("the connection lost during the clone: says the result is unknown and where, and registers nothing", async () => {
  const user = userEvent.setup();
  const linux = server("linux");
  const hub = await connectHub({ machines: [linux] });
  const onClose = vi.fn();
  render(<Palette onClose={onClose} />);
  await cloneInto(user, "cli/cli", "/home/me/repos");
  const asked = hub.commands().length;
  hub.drop();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("clone できたか分かりません");
  expect(alert.textContent).toContain("/home/me/repos/cli");
  expect(alert.textContent).toContain("「リポジトリを登録・解除…」");
  expect(hub.commands()).toHaveLength(asked);
  await user.click(option("閉じる"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("without a working server that can clone, says so and why for each", async () => {
  await connectHub({ machines: [server("old", { daemonVersion: "0.9.0" }), server("away", { connected: false })] });
  render(<Palette />);
  expect(screen.getByRole("alert").textContent).toContain("clone できる working server がありません");
  expect(options()).toEqual(["oldgasho-daemon が 0.10.0 より古い", "awayオフライン"]);
  expect(box().disabled).toBe(true);
});

test("the Enter that confirms a conversion does not pick", async () => {
  const linux = server("linux");
  await connectHub({ machines: [linux] });
  render(<Palette />);
  fireEvent.change(box(), { target: { value: "cli/cli" } });
  act(() => {
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
  });
  expect(box().placeholder).toBe("clone するリポジトリ（owner/name か URL）");
});
