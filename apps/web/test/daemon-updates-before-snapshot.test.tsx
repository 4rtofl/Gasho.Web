// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen opened as the page loads, before the Gasho server's first snapshot.
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { DevicesView } from "@/views/devices";
import { connectHub } from "./hub";

test("opened before the Gasho server's first snapshot, the working servers are to come, not none", async () => {
  // gasho-web's card reads /web/update at once: none here (gasho-hub serves the page).
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  render(<DevicesView />);
  expect(screen.getAllByText("Gasho サーバーにつながると出します。").length).toBeGreaterThan(0);
  expect(screen.queryByText("working server はまだありません")).toBeNull();
  await connectHub({ machines: [] });
  expect(screen.getByText("working server はまだありません")).toBeTruthy();
  expect(screen.queryByText("Gasho サーバーにつながると出します。")).toBeNull();
});
