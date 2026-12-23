// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The images of the agent's Markdown in the conversation (4rtofl/Gasho.Epic#576): pictures on the web and on the
// working server, in a card of the pages and out of one (a plugin's conversation); a link to them when they cannot be read.
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ClientToHub, TranscriptEntry } from "@gasho/protocol";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Transcript } from "@/components/transcript";
import { localImage } from "@/lib/reply-images";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";
import { appendEntries, openPages, pagesSession } from "./pages";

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

// The branches of components/reply-image (4rtofl/Gasho.Epic#579): an SVG in the session's folder, which file.get gives
// as text, shown from a data URL of it; and the session's working server offline, where the pictures read from it go
// back to their links.
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#38f"/><text y="15">a&b #1</text></svg>';
const BRANCHES = ["図: ![構成図](docs/arch.svg)", "文字: ![文字の画像](notes.png)", "外: ![送った](/tmp/c.png)", "Web: ![ウェブ](https://example.com/a.png)"].join("\n");
const branchEntries: TranscriptEntry[] = [
  { uuid: "u1", role: "user", blocks: [{ type: "text", text: "図を貼って" }] },
  { uuid: "a1", role: "assistant", blocks: [{ type: "text", text: BRANCHES }] },
];

/** As open, on branchEntries; `offline` takes the session's working server away, as the screen it is in learns it. */
async function openBranches(cards: boolean) {
  if (cards) {
    const hub = await openPages(branchEntries, { session: { cwd: "/repo" } });
    const offline = () => hub.say({ type: "machine", machine: machine("m1", [pagesSession({ session: { cwd: "/repo" } })], { connected: false, lastSeen: 1 }) });
    return { hub, offline };
  }
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  const state: TranscriptState = { entries: branchEntries, start: 0, total: branchEntries.length, loading: false };
  const { rerender } = render(<Transcript state={state} onLoadOlder={() => {}} source={source} />);
  const offline = async () => rerender(<Transcript state={state} onLoadOlder={() => {}} source={{ ...source, online: false }} />);
  return { hub, offline };
}

for (const cards of [false, true]) {
  const where = cards ? "in a card" : "in a plugin's conversation";

  test(`${where}, an SVG in the session's folder, which file.get gives as text, shows from a data URL of its text; another image given as text is a link`, async () => {
    const { hub } = await openBranches(cards);
    expect(hub.sent.filter((m) => m.type === "file.get").map((m) => m.type === "file.get" && m.path)).toEqual(expect.arrayContaining(["docs/arch.svg", "notes.png"]));
    await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "docs/arch.svg", file: { path: "docs/arch.svg", size: SVG.length, mtime: 0, text: SVG, writable: true } });
    const svg = screen.getByRole("img", { name: "構成図" });
    expect(svg.getAttribute("src")).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG)}`);
    expect(svg.getAttribute("aria-busy")).toBeNull();
    // Only an SVG is drawn from its text: a .png that came as text is not an image.
    await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "notes.png", file: { path: "notes.png", size: 4, mtime: 0, text: "text", writable: true } });
    expect(screen.queryByRole("img", { name: "文字の画像" })).toBeNull();
    expect(screen.getByText("画像：文字の画像")).toBeTruthy();
  });

  test(`${where}, while the session's working server is offline, the pictures read from it are links again; one on the web stays`, async () => {
    const { hub, offline } = await openBranches(cards);
    await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "docs/arch.svg", file: { path: "docs/arch.svg", size: SVG.length, mtime: 0, text: SVG, writable: true } });
    expect(screen.getByRole("img", { name: "構成図" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "送った" })).toBeTruthy();

    await offline();
    for (const alt of ["構成図", "文字の画像", "送った"]) {
      expect(screen.queryByRole("img", { name: alt })).toBeNull();
      expect(screen.getByText(`画像：${alt}`)).toBeTruthy();
    }
    expect(screen.getByText("画像：構成図").closest("a")).toBeTruthy();
    expect(screen.getByRole("img", { name: "ウェブ" }).getAttribute("src")).toBe("https://example.com/a.png");
  });
}

test("opened while the session's working server is offline, nothing is read from it: its pictures are links", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  render(<Transcript state={{ entries: branchEntries, start: 0, total: branchEntries.length, loading: false }} onLoadOlder={() => {}} source={{ ...source, online: false }} />);
  expect(hub.sent.filter((m) => m.type === "file.get")).toEqual([]);
  for (const alt of ["構成図", "文字の画像", "送った"]) expect(screen.getByText(`画像：${alt}`)).toBeTruthy();
  expect(screen.queryAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual(["ウェブ"]);
});

// A picture is read each time it comes on the page, and once the page is connected again (4rtofl/Gasho.Epic#1530): the
// agent makes a file of the same name again.
const said = (uuid: string, text: string): TranscriptEntry => ({ uuid, role: "assistant", blocks: [{ type: "text", text }] });
const asks = (uuid: string): TranscriptEntry => ({ uuid, role: "user", blocks: [{ type: "text", text: "グラフを描いて" }] });
const CHART = "![グラフ](chart.png)";
/** What file.get answers for chart.png: the picture `data`, or why it could not be read. */
const chart = (data: string) =>
  ({ type: "file", machine: "m1", sessionId: "s1", path: "chart.png", file: { path: "chart.png", size: 3, mtime: 0, image: { mime: "image/png", data }, writable: true } }) as const;
const noChart = { type: "file", machine: "m1", sessionId: "s1", path: "chart.png", error: "ファイルがありません。" } as const;
/** How many times chart.png was asked for among the messages `sent`. */
const askedForChart = (sent: readonly ClientToHub[]) => sent.filter((m) => m.type === "file.get" && m.path === "chart.png").length;
/** What the pictures of chart.png on the page show: null for one still being read for the first time. */
const charts = () => screen.queryAllByRole("img", { name: "グラフ" }).map((img) => img.getAttribute("src"));
const OLD = "data:image/png;base64,OLD";
const NEW = "data:image/png;base64,NEW";

/** As open, on `first`; `add` brings more of the conversation. */
async function openChart(cards: boolean, first: TranscriptEntry[]) {
  if (cards) {
    const hub = await openPages(first, { session: { cwd: "/repo" } });
    return { hub, add: (more: TranscriptEntry[]) => appendEntries(hub, first, more) };
  }
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  const view = (shown: TranscriptEntry[]) => <Transcript state={{ entries: shown, start: 0, total: shown.length, loading: false }} onLoadOlder={() => {}} source={source} />;
  const { rerender } = render(view(first));
  return { hub, add: async (more: TranscriptEntry[]) => rerender(view([...first, ...more])) };
}

for (const cards of [false, true]) {
  const where = cards ? "in a card" : "in a plugin's conversation";
  // The pages show the latest reply's; a plugin's conversation, both replies'.
  const pictures = cards ? 1 : 2;

  test(`${where}, a picture made again under the same name is read again for the next reply; until it has come, the one before shows`, async () => {
    const { hub, add } = await openChart(cards, [asks("u1"), said("a1", CHART)]);
    await hub.say(chart("OLD"));
    expect(charts()).toEqual([OLD]);

    await add([asks("u2"), said("a2", CHART)]);
    expect(askedForChart(hub.sent)).toBe(2);
    expect(charts()).toEqual(Array(pictures).fill(OLD));
    await hub.say(chart("NEW"));
    expect(charts()).toEqual(Array(pictures).fill(NEW));
  });

  test(`${where}, a picture that was not there for a reply shows in the next one, made meanwhile`, async () => {
    const { hub, add } = await openChart(cards, [asks("u1"), said("a1", CHART)]);
    await hub.say(noChart);
    expect(screen.getByText("画像：グラフ")).toBeTruthy();

    await add([asks("u2"), said("a2", CHART)]);
    expect(askedForChart(hub.sent)).toBe(2);
    await hub.say(chart("NEW"));
    expect(charts()).toEqual(Array(pictures).fill(NEW));
    expect(screen.queryByText("画像：グラフ")).toBeNull();
  });
}

test("in a card, a picture is read again when another answer of the same turn takes the place of the one before", async () => {
  const { hub, add } = await openChart(true, [asks("u1"), said("a1", CHART)]);
  await hub.say(chart("OLD"));
  await add([said("a2", CHART)]);
  expect(askedForChart(hub.sent)).toBe(2);
  await hub.say(chart("NEW"));
  expect(charts()).toEqual([NEW]);
});

test("a picture that cannot be read again stays as it was read before", async () => {
  const { hub, add } = await openChart(false, [asks("u1"), said("a1", CHART)]);
  await hub.say(chart("OLD"));
  await add([asks("u2"), said("a2", CHART)]);
  expect(askedForChart(hub.sent)).toBe(2);
  await hub.say(noChart);
  expect(charts()).toEqual([OLD, OLD]);
});

test("a picture twice in a reply is read once, and not again as text is added to the reply", async () => {
  const twice = `${CHART}\n\n${CHART}`;
  const { hub, add } = await openChart(false, [asks("u1"), said("a1", twice)]);
  expect(askedForChart(hub.sent)).toBe(1);
  await hub.say(chart("OLD"));
  expect(charts()).toEqual([OLD, OLD]);

  await add([said("a2", "続きの文")]);
  expect(screen.getByText("続きの文")).toBeTruthy();
  expect(askedForChart(hub.sent)).toBe(1);
  hub.drop();
  expect(askedForChart(await hub.reopen())).toBe(1);
  expect(charts()).toEqual([OLD, OLD]);
});

test("the text of a reply growing under a picture does not read it again", async () => {
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  const view = (text: string) => <Transcript state={{ entries: [asks("u1"), said("a1", text)], start: 0, total: 2, loading: false }} onLoadOlder={() => {}} source={source} />;
  const { rerender } = render(view(CHART));
  await hub.say(chart("OLD"));
  rerender(view(`${CHART}\n\n続きの文`));
  expect(screen.getByText("続きの文")).toBeTruthy();
  expect(askedForChart(hub.sent)).toBe(1);
});

test("a picture that was not there stays a link while it is read again once connected, and shows when it has come", async () => {
  const { hub } = await openChart(false, [asks("u1"), said("a1", CHART)]);
  await hub.say(noChart);
  hub.drop();
  expect(askedForChart(await hub.reopen())).toBe(1);
  expect(screen.getByText("画像：グラフ")).toBeTruthy();
  expect(charts()).toEqual([]);
  await hub.say(chart("NEW"));
  expect(charts()).toEqual([NEW]);
});

test("a picture outside the session's folder, or on the web, that failed to load while the page was away is loaded again once connected", async () => {
  const { hub } = await openChart(false, [asks("u1"), said("a1", "![送った](/tmp/c.png)\n\n![ウェブ](https://example.com/a.png)")]);
  hub.drop();
  for (const alt of ["送った", "ウェブ"]) {
    fireEvent.error(screen.getByRole("img", { name: alt }));
    expect(screen.getByText(`画像：${alt}`)).toBeTruthy();
  }
  await hub.reopen();
  for (const alt of ["送った", "ウェブ"]) {
    expect(screen.getByRole("img", { name: alt })).toBeTruthy();
    expect(screen.queryByText(`画像：${alt}`)).toBeNull();
  }
});
