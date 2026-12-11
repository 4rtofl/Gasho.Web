// The images of Claude's Markdown in the conversation (the Beta feature reply-images, 4rtofl/Gasho.Epic#576): pictures
// on the web and on the working server, in a card and out of one; a link to them without the feature, or when they
// cannot be read.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { BetaFeature, TranscriptEntry } from "@gasho/protocol";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type ReplyCards, Transcript } from "@/components/transcript";
import { AI_RESPONSE_CARDS, BETA_FEATURES, REPLY_IMAGES } from "@/lib/beta";
import { localImage } from "@/lib/reply-images";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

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

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#576",
  status: "trial",
  default: false,
  requires: { web: "1.70.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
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
const cardsValue: ReplyCards = { model: "Opus 5.5", speaker: "Claude" };

async function open(features: string[], cards: boolean) {
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  await hub.say({ type: "beta", beta: { channel: "beta", features: features.map(feature), concluded: [] } });
  render(<Transcript state={loaded} onLoadOlder={() => {}} source={source} cards={cards ? cardsValue : undefined} />);
  return hub;
}

test("the screen says it knows reply-images", () => {
  expect(BETA_FEATURES).toContain(REPLY_IMAGES);
});

for (const cards of [false, true]) {
  const where = cards ? "in a card" : "in the conversation";

  test(`${where}, with reply-images, Claude's images show as pictures, and as links when they cannot be read`, async () => {
    const hub = await open(cards ? [REPLY_IMAGES, AI_RESPONSE_CARDS] : [REPLY_IMAGES], cards);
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

    // Not there, or not an image: a link, as without the feature.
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

  test(`${where}, without reply-images, Claude's images are links, and nothing is read`, async () => {
    const hub = await open(cards ? [AI_RESPONSE_CARDS] : [], cards);
    const body = cards ? within(screen.getByRole("article", { name: "AI の返答" })) : screen;
    expect(body.queryAllByRole("img").filter((e) => e.tagName === "IMG" || e.getAttribute("aria-busy"))).toHaveLength(0);
    expect(body.getByText("画像：ウェブ").closest("a")?.getAttribute("href")).toBe("https://example.com/a.png");
    expect(body.getByText("画像：フォルダー")).toBeTruthy();
    expect(hub.sent.some((m) => m.type === "file.get")).toBe(false);
  });
}
