// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A session's screen opened by its URL as the page loads (the app opened again), before the Gasho server's first snapshot.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SessionView } from "@/views/session";
import { connectHub } from "./hub";

const MISSING = /このセッションは見つかりません。/;

test("a session opened by its URL before the Gasho server's first snapshot is loading, not missing", async () => {
  render(<SessionView machine="m1" sessionId="s1" />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByText(MISSING)).toBeNull();
  await connectHub({ machines: [] });
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();
});
