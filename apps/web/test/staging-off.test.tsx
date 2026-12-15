// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Not on a staging (gasho-web without GASHO_STAGING): nothing of it shows, and a dropped connection is made again as
// before. (hub-url reads /web/config.json once per page: a file of its own.)
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { StagingLayer } from "@/components/staging";
import { getAppState } from "@/lib/store";
import { connectHub } from "./hub";

test("not on a staging, nothing of it shows and a dropped connection is made again", async () => {
  const fetch = async (input: RequestInfo | URL) =>
    String(input) === "/web/config.json"
      ? Response.json({ hub: "http://hub.test:7742", version: "0.1.0" })
      : Response.json({ id: "browser", kind: "browser", name: "test", createdAt: 0 });
  const hub = await connectHub({}, fetch);
  const { container } = render(<StagingLayer />);
  expect(container.innerHTML).toBe("");
  hub.drop();
  expect(getAppState()).toMatchObject({ connected: false, paused: false });
  await hub.reopen();
  expect(getAppState().connected).toBe(true);
  expect(container.innerHTML).toBe("");
});
