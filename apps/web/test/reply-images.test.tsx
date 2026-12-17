// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The images of the agent's Markdown in the conversation (4rtofl/Gasho.Epic#576): pictures on the web and on the
// working server, in a card of the pages and out of one (a plugin's conversation); a link to them when they cannot be read.
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { TranscriptEntry } from "@gasho/protocol";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Transcript } from "@/components/transcript";
import { localImage } from "@/lib/reply-images";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";
import { openPages } from "./pages";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("localImage", () => {
  test("a path in the session's folder is read from it; another by its absolute path", () => {
    expect(localImage("shots/a.png", "/repo")).toEqual({ abs: "/repo/shots/a.png", rel: "shots/a.png" });
    expect(localImage("./shots/../b.PNG", "/repo/")).toEqual({ abs: "/repo/b.PNG", rel: "b.PNG" });
    expect(localImage("/repo/docs/c.jpg", "/repo")).toEqual({ abs: "/repo/docs/c.jpg", rel: "docs/c.jpg" });
    expect(localImage("file:///repo/d.webp", "/repo")).toEqual({ abs: "/repo/d.webp", rel: "d.webp" });
    expect(localImage("/repo%20x/my%20shot.png", "/repo x")).toEqual({ abs: "/repo x/my shot.png", rel: "my shot.png" });
    expect(localImage("/tmp/shot.png", "/repo")).toEqual({ abs: "/tmp/shot.png" });
    expect(localImage("../other/e.gif", "/repo")).toEqual({ abs: "/other/e.gif" });
    // Not another folder whose name begins as the session's.
    expect(localImage("/repo2/f.png", "/repo")).toEqual({ abs: "/repo2/f.png" });
    expect(localImage("/tmp/shot.png", undefined)).toEqual({ abs: "/tmp/shot.png" });
  });

  test("an address, a file that is not an image, or a relative path with no folder is none", () => {
    for (const src of ["https://example.com/a.png", "data:image/png;base64,AAAA", "javascript:alert(1)//.png", "//host/a.png", "notes.txt", "/repo/a", ""]) {
      expect(localImage(src, "/repo")).toBeUndefined();
    }
    expect(localImage("a.png", undefined)).toBeUndefined();
    expect(localImage("../../../../a.png", "/repo")).toBeUndefined();
  });
});

const TEXT = [
  "Web: ![ウェブ](https://example.com/a.png)",
  "中: ![フォルダー](shots/b.png)",
  "外: ![送った](/tmp/c.png)",
  "ない: ![消えた](gone.png)",
  "違う: ![文書](notes.txt)",
].join("\n");

const entries: TranscriptEntry[] = [
  { uuid: "u1", role: "user", blocks: [{ type: "text", text: "画像を貼って" }] },
  { uuid: "a1", role: "assistant", blocks: [{ type: "text", text: TEXT }] },
];
const loaded: TranscriptState = { entries, start: 0, total: entries.length, loading: false };
const source = { machine: "m1", sessionId: "s1", online: true };

/** The session screen's page (with the card), or a plugin's conversation (Transcript, with none). */
async function open(cards: boolean) {
  if (cards) return openPages(entries, { session: { cwd: "/repo" } });
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  render(<Transcript state={loaded} onLoadOlder={() => {}} source={source} />);
  return hub;
}

for (const cards of [false, true]) {
  const where = cards ? "in a card" : "in a plugin's conversation";

  test(`${where}, Claude's images show as pictures, and as links when they cannot be read`, async () => {
    const hub = await open(cards);
    if (cards) expect(screen.getByRole("article", { name: "AI の返答" })).toBeTruthy();

    // On the web: loaded with no referrer.
    const web = screen.getByRole("img", { name: "ウェブ" });
    expect(web.getAttribute("src")).toBe("https://example.com/a.png");
    expect(web.getAttribute("referrerpolicy")).toBe("no-referrer");

    // In the session's folder: read as the files panel reads it.
    const asked = hub.sent.filter((m) => m.type === "file.get");
    expect(asked).toEqual(
      expect.arrayContaining([
        { type: "file.get", machine: "m1", sessionId: "s1", path: "shots/b.png" },
        { type: "file.get", machine: "m1", sessionId: "s1", path: "gone.png" },
      ]),
    );
    expect(screen.getByRole("img", { name: "フォルダー" }).getAttribute("aria-busy")).toBe("true");
    await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "shots/b.png", file: { path: "shots/b.png", size: 3, mtime: 0, image: { mime: "image/png", data: "AAAA" }, writable: true } });
    expect(screen.getByRole("img", { name: "フォルダー" }).getAttribute("src")).toBe("data:image/png;base64,AAAA");

    // Outside it: as the files Claude sent are read.
    expect(screen.getByRole("img", { name: "送った" }).getAttribute("src")).toContain(`/media/m1/s1?path=${encodeURIComponent("/tmp/c.png")}`);

    // Not there, or not an image: a link.
    await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "gone.png", error: "ファイルがありません。" });
    expect(screen.getByText("画像：消えた")).toBeTruthy();
    expect(screen.getByText("画像：文書")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "消えた" })).toBeNull();

    // One that fails to load becomes the link too.
    act(() => {
      fireEvent.error(screen.getByRole("img", { name: "送った" }));
    });
    expect(screen.getByText("画像：送った")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "送った" })).toBeNull();
    act(() => {
      fireEvent.error(screen.getByRole("img", { name: "ウェブ" }));
    });
    expect(screen.getByText("画像：ウェブ").closest("a")?.getAttribute("href")).toBe("https://example.com/a.png");
  });
}
