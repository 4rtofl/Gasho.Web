// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The staging of a pull request (gasho-web started with GASHO_STAGING=1, 4rtofl/Gasho.Epic#614): the page does not
// connect again by itself once the connection drops, says it pauses, and loads itself again to resume; it shows the mark
// of the staging and the number of its pull request. (hub-url reads /web/config.json once per page: a file of its own.)
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { StagingLayer } from "@/components/staging";
import { getAppState } from "@/lib/store";
import { connectHub } from "./hub";

const ME = { id: "browser", kind: "browser", name: "test", createdAt: 0 };

test("on a staging, a dropped connection pauses instead of connecting again, and 再開する reloads the page", async () => {
  const fetch = async (input: RequestInfo | URL) =>
    String(input) === "/web/config.json" ? Response.json({ hub: "http://hub.test:7742", version: "0.1.0", staging: { pr: "204" } }) : Response.json(ME);
  const hub = await connectHub({}, fetch);
  render(<StagingLayer />);
  expect(screen.getByLabelText("検証ステージ（PR #204）").textContent).toBe("検証ステージ · PR #204");
  expect(screen.queryByRole("alertdialog")).toBeNull();

  vi.useFakeTimers();
  try {
    hub.drop();
    expect(getAppState()).toMatchObject({ connected: false, paused: true });
    // Well past the back-off: it does not try again, nor when it comes back on screen.
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(hub.reopen()).rejects.toThrow();
  } finally {
    vi.useRealTimers();
  }
  screen.getByRole("alertdialog", { name: "休止中" });

  const reload = vi.fn();
  vi.stubGlobal("location", { ...location, reload });
  await userEvent.click(screen.getByRole("button", { name: "再開する" }));
  expect(reload).toHaveBeenCalledOnce();
});
