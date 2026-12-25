// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen opened as the page loads, before the Gasho server's first snapshot.
import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { HUB_INSTALL_COMMAND } from "@/lib/server-update";
import { DevicesView } from "@/views/devices";
import { connectHub } from "./hub";

test("opened before the Gasho server's first snapshot, what it tells is to come: no working server is not said, nor that it cannot be updated from Gasho", async () => {
  // gasho-web's card reads /web/update at once: none here (gasho-hub serves the page).
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  render(<DevicesView />);
  expect(screen.getAllByText("Gasho サーバーにつながると出します。").length).toBeGreaterThan(0);
  expect(screen.queryByText("working server はまだありません")).toBeNull();

  // Connected, the snapshot still to come: nothing is said of what is not known yet (4rtofl/Gasho.Epic#1633).
  const hub = await connectHub(null);
  const notUpdatable = "このバージョンは Gasho から更新できません。一度このコマンドを実行すると、次から Gasho で更新できます。";
  const notChecking = "この Gasho サーバーは、最新のバージョンを調べていません";
  const top = within(screen.getByRole("region", { name: "全体の状態" }));
  expect(screen.queryByText("Gasho サーバーにつながると出します。")).toBeNull();
  expect(screen.queryByText("working server はまだありません")).toBeNull();
  expect(screen.queryByText(notUpdatable)).toBeNull();
  expect(screen.queryByText(HUB_INSTALL_COMMAND)).toBeNull();
  expect(screen.queryByText("Senju はまだありません")).toBeNull();
  expect(top.queryByText(notChecking)).toBeNull();
  expect(top.getByText("読み込み中…")).toBeTruthy();

  // An older Gasho server, which tells neither its version nor the latest ones: now it is known.
  await hub.say({ type: "snapshot", machines: [], notifications: [], events: [] });
  expect(screen.getByText("working server はまだありません")).toBeTruthy();
  expect(screen.getByText(notUpdatable)).toBeTruthy();
  expect(screen.getByText(HUB_INSTALL_COMMAND)).toBeTruthy();
  expect(screen.getByText("Senju はまだありません")).toBeTruthy();
  expect(top.getByText(notChecking)).toBeTruthy();
});
