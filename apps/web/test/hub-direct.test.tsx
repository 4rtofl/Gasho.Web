// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The page served by gasho-web, which names in /web/config.json the gasho-hub it reaches directly (lib/hub-url.ts),
// the band said when gasho-hub and the screen do not go together (lib/protocol-range.ts), and a connection that opened
// but over which the first list does not come.
import { act, render, screen } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { App } from "@/App";
import { hubOrigin } from "@/lib/hub-url";
import { getAppState, start } from "@/lib/store";
import { mediaUrl } from "@/lib/sent-files";
import { connectHub, machine, session } from "./hub";

const ME = { id: "browser", kind: "browser", name: "test", createdAt: 0 };

// The first of the file: /web/config.json, once read, is kept as long as the page.
test("a page opened while the network is down reaches the gasho-hub that /web/config.json names once it is back", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await act(() => start());
  expect(getAppState().auth).toBe("unreachable");
  // The next try, as the timer or the network that came back makes it.
  const hub = await connectHub({}, async (input) => {
    const url = String(input);
    if (url === "/web/config.json") return Response.json({ hub: "http://hub.test:7742", version: "0.1.0" });
    // gasho-web has no /api of its own.
    if (url.startsWith("/api/")) return Response.json({ error: "this is gasho-web" }, { status: 404 });
    return Response.json(ME);
  });
  expect(hub.url).toBe("ws://hub.test:7742/ws/client?operations=latest");
  expect(getAppState()).toMatchObject({ auth: "registered", connected: true });
});

test("the page reaches the gasho-hub that /web/config.json names, with its cookie, and compares its protocol", async () => {
  const asked: { url: string; credentials?: RequestCredentials }[] = [];
  let protocol: number | undefined = 1;
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, credentials: init?.credentials });
    if (url === "/web/config.json") return Response.json({ hub: "http://hub.test:7742", version: "0.1.0" });
    if (url.endsWith("/api/health")) return Response.json({ ok: true, version: "1.1.0", ...(protocol === undefined ? {} : { protocol }) });
    return Response.json(ME);
  };
  const hub = await connectHub({}, fetch);
  expect(hub.url).toBe("ws://hub.test:7742/ws/client?operations=latest");
  expect(asked.find((a) => a.url.endsWith("/api/me"))).toEqual({ url: "http://hub.test:7742/api/me", credentials: "include" });
  await vi.waitFor(() => expect(asked.some((a) => a.url === "http://hub.test:7742/api/health" && a.credentials === "include")).toBe(true));
  expect(getAppState().protocolMismatch).toBeUndefined();
  // A working server registers with gasho-hub, not with gasho-web (the 端末 screen's command).
  expect(hubOrigin()).toBe("http://hub.test:7742");
  expect(mediaUrl("m", "s", "/a.png")).toBe("http://hub.test:7742/media/m/s?path=%2Fa.png");

  // gasho-hub was updated to a protocol this screen does not speak: the screen is the one to update.
  protocol = 2;
  hub.drop();
  await hub.reopen();
  await vi.waitFor(() => expect(getAppState().protocolMismatch).toBe("web"));

  // It went back to one that tells no protocol (1.0.2): they go together again.
  protocol = undefined;
  hub.drop();
  await hub.reopen();
  await vi.waitFor(() => expect(getAppState().protocolMismatch).toBeUndefined());
});

/** The page of a session on a connection just opened, over which nothing comes: it says it is loading. */
async function openSilent() {
  location.hash = "#/s/m1/s1";
  render(<App />);
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const hub = await connectHub(null);
  expect(getAppState()).toMatchObject({ connected: true, synced: false });
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  return hub;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test.each([
  { how: "the page is seen again", back: () => document.dispatchEvent(new Event("visibilitychange")) },
  { how: "the network is back", back: () => window.dispatchEvent(new Event("online")) },
])("a connection over which the first list has not come for 10 seconds is made again when $how, and not before", async ({ back }) => {
  const hub = await openSilent();
  await wait(9_900);
  act(() => void back());
  expect(hub.connections()).toBe(1);

  await wait(100);
  act(() => void back());
  expect(hub.connections()).toBe(2);
  // Back again while the new one opens: it is left to open.
  act(() => void back());
  expect(hub.connections()).toBe(2);

  await hub.reopen();
  await hub.say({ type: "snapshot", machines: [machine("m1", [session("s1", { name: "作業" })])], notifications: [], events: [] });
  expect(getAppState().synced).toBe(true);
  expect(screen.getAllByText("作業").length).toBeGreaterThan(0);
  // With its list, it is kept.
  await wait(120_000);
  act(() => void back());
  expect(hub.connections()).toBe(2);
});

test("a connection over which the first list does not come is made again after 60 seconds by itself, also one made after the first", async () => {
  const hub = await openSilent();
  await wait(59_900);
  expect(hub.connections()).toBe(1);
  await wait(100);
  expect(hub.connections()).toBe(2);
  await hub.reopen();
  await wait(59_900);
  expect(hub.connections()).toBe(2);
  await wait(100);
  expect(hub.connections()).toBe(3);
});
