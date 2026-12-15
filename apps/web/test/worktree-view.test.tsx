// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The screen of a worktree (WorktreeView), opened from the sidebar or by its URL.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { WorktreeView } from "@/views/worktree";
import { connectHub } from "./hub";

test("a worktree opened by its URL before the Gasho server's first snapshot is loading, not missing", async () => {
  render(<WorktreeView worktree={undefined} onSessionAction={() => {}} onAskTrust={() => {}} />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByText("この worktree はサイドバーにありません。")).toBeNull();
  await connectHub({ machines: [] });
  expect(screen.getByText("この worktree はサイドバーにありません。")).toBeTruthy();
});
