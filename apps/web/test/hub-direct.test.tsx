// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The page served by gasho-web, which names in /web/config.json the gasho-hub it reaches directly (lib/hub-url.ts),
// and the band said when gasho-hub and the screen do not go together (lib/protocol-range.ts).
import { expect, test, vi } from "vitest";
import { hubOrigin } from "@/lib/hub-url";
import { getAppState } from "@/lib/store";
import { mediaUrl } from "@/lib/sent-files";
import { connectHub } from "./hub";

const ME = { id: "browser", kind: "browser", name: "test", createdAt: 0 };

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
