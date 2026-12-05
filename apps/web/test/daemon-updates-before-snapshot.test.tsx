// The updates of the Gasho server and the working servers (DaemonUpdates), on the 端末 screen opened as the page loads.
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { DaemonUpdates } from "@/components/daemon-updates";
import { connectHub } from "./hub";

test("opened before the Gasho server's first snapshot, the working servers are loading, not none", async () => {
  // gasho-web's row reads /web/update at once: none here (gasho-hub serves the page).
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  render(<DaemonUpdates />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByText("登録された working server はありません。")).toBeNull();
  await connectHub({ machines: [] });
  expect(screen.getByText("登録された working server はありません。")).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();
});
