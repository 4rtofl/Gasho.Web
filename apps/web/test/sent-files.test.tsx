// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SentFiles as Sent } from "@gasho/protocol";
import { expect, test } from "vitest";
import { type MediaSource, SentFiles, SentFilesSource } from "@/components/sent-files";
import { connectHub } from "./hub";

const online: MediaSource = { machine: "m 1", sessionId: "s1", online: true };

function show(sent: Sent, source: MediaSource | undefined = online, error?: string) {
  render(
    <SentFilesSource.Provider value={source}>
      <SentFiles sent={sent} error={error} />
    </SentFilesSource.Provider>,
  );
}

const shot = { path: "/repo/shot.png", kind: "image" } as const;
const movie = { path: "/repo/demo.mp4", kind: "video" } as const;
const plan = { path: "/repo/plan.png", kind: "image" } as const;
const notes = { path: "/repo/notes.md", kind: "file" } as const;

test("images are read from the session's working server, and open in a viewer that goes through the images and videos", async () => {
  const user = userEvent.setup();
  show({ files: [shot, notes, movie, plan], caption: "画面です" });

  const picture = screen.getByRole<HTMLImageElement>("img", { name: "shot.png" });
  expect(picture.getAttribute("src")).toBe("/media/m%201/s1?path=%2Frepo%2Fshot.png");
  expect(screen.getByLabelText("demo.mp4").getAttribute("src")).toBe("/media/m%201/s1?path=%2Frepo%2Fdemo.mp4#t=0.001");
  // A file that is not an image or a video is listed by its name, to download, not opened.
  expect(screen.getByText("notes.md").closest("button")).toBeNull();
  expect(screen.getByRole("link", { name: "notes.md" }).getAttribute("href")).toBe("/media/m%201/s1?path=%2Frepo%2Fnotes.md&download=1");
  expect(screen.getByText("画面です")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "shot.png" }));
  const viewer = screen.getByRole("dialog", { name: "shot.png" });
  expect(within(viewer).getByText("1 / 3")).toBeTruthy();
  // Saved, it comes as an attachment: the screen is on another origin than the Gasho server, where `download` is not followed.
  const save = within(viewer).getByRole("link", { name: "保存" });
  expect(save.getAttribute("download")).toBe("shot.png");
  expect(save.getAttribute("href")).toBe("/media/m%201/s1?path=%2Frepo%2Fshot.png&download=1");

  // ← and → go round the images and videos in the order Claude sent them.
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("dialog", { name: "plan.png" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "次へ" }));
  await user.click(screen.getByRole("button", { name: "次へ" }));
  expect(screen.getByRole("dialog", { name: "demo.mp4" })).toBeTruthy();
  expect(screen.getByText("2 / 3")).toBeTruthy();

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the viewer opened with the keyboard gives the focus back to the image once it closes", async () => {
  const user = userEvent.setup();
  show({ files: [shot, plan] });
  const button = screen.getByRole("button", { name: "shot.png" });
  button.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("dialog", { name: "shot.png" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(button));
});

test("an image that cannot be read says so in its place", () => {
  show({ files: [shot] });
  fireEvent.error(screen.getByRole("img", { name: "shot.png" }));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText(/表示できません/).closest("[title]")?.getAttribute("title")).toBe("/repo/shot.png");
});

test("while the working server is offline, nothing is read and the files are listed by their names", () => {
  show({ files: [shot, notes] }, { ...online, online: false });
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText("working server がオフラインのため、画像と動画の表示とファイルの保存ができません。")).toBeTruthy();
  expect(screen.getByText("shot.png")).toBeTruthy();
  expect(screen.getByText("notes.md")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

test("files that are neither images nor videos are downloaded by their names", () => {
  const zip = { path: "/repo/out/build.zip", kind: "file" } as const;
  const csv = { path: "/repo/表.csv", kind: "file" } as const;
  show({ files: [zip, csv] });
  const link = screen.getByRole("link", { name: "build.zip" });
  expect(link.getAttribute("href")).toBe("/media/m%201/s1?path=%2Frepo%2Fout%2Fbuild.zip&download=1");
  expect(link.getAttribute("download")).toBe("build.zip");
  expect(link.getAttribute("title")).toBe("/repo/out/build.zip（押すと保存）");
  expect(screen.getByRole("link", { name: "表.csv" }).getAttribute("download")).toBe("表.csv");
  expect(screen.queryByText(/オフライン/)).toBeNull();
});

test("while the working server is offline, files that are neither images nor videos are not links, and say why", () => {
  show({ files: [notes] }, { ...online, online: false });
  expect(screen.getByText("working server がオフラインのため、ファイルを保存できません。")).toBeTruthy();
  expect(screen.getByText("notes.md")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

test("where no session's files are read (a sample), nothing is a link, and the screen says where they are shown", () => {
  render(<SentFiles sent={{ files: [shot] }} />);
  expect(screen.getByText("画像と動画は、セッションの画面で表示します。")).toBeTruthy();
  cleanup();
  render(<SentFiles sent={{ files: [notes] }} />);
  expect(screen.getByText("ファイルは、セッションの画面で保存します。")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

test("images Claude offered as files are listed by name and still open in the viewer, and a failed call says why", async () => {
  const user = userEvent.setup();
  show({ files: [shot, notes], attach: true }, online, "ファイルがありません");
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText("送れませんでした：ファイルがありません")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "shot.png" }));
  expect(screen.getByRole("dialog", { name: "shot.png" })).toBeTruthy();
});

test("an image that could not be read while the Gasho server was away is read again once it is connected again", async () => {
  const hub = await connectHub({});
  show({ files: [shot] });
  hub.drop();
  // Read meanwhile (it came into view): the Gasho server does not answer.
  fireEvent.error(screen.getByRole("img", { name: "shot.png" }));
  expect(screen.getByText(/表示できません/)).toBeTruthy();
  await hub.reopen();
  await waitFor(() => expect(screen.getByRole("img", { name: "shot.png" })).toBeTruthy());
  expect(screen.queryByText(/表示できません/)).toBeNull();
});

test("an image open in the viewer that could not be read while the Gasho server was away is read again once it is connected again, at the size it was shown", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({});
  show({ files: [shot] });
  await user.click(screen.getByRole("button", { name: "shot.png" }));
  const viewer = screen.getByRole("dialog", { name: "shot.png" });
  // Pressed, it is at its own size.
  await user.click(within(viewer).getByRole("img", { name: "shot.png" }));
  expect(within(viewer).getByRole("img", { name: "shot.png" }).className).toContain("cursor-zoom-out");
  hub.drop();
  fireEvent.error(within(viewer).getByRole("img", { name: "shot.png" }));
  expect(within(viewer).getByText(/表示できません/)).toBeTruthy();
  await hub.reopen();
  expect(within(viewer).getByRole("img", { name: "shot.png" }).className).toContain("cursor-zoom-out");
  expect(within(viewer).queryByText(/表示できません/)).toBeNull();
});
