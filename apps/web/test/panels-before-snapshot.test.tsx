// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The panels beside a session (the branch graph, a folder, a file), opened by their URL as the page loads.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { GraphPanel } from "@/views/graph";
import { FilePanel, FolderPanel } from "@/views/files";
import { connectHub } from "./hub";

const MISSING = /このセッションは見つかりません。/;

test("a panel opened by its URL before the Gasho server's first snapshot is loading, not missing", async () => {
  render(
    <>
      <GraphPanel machine="mac" sessionId="s1" docked onClose={() => {}} />
      <FolderPanel machine="mac" sessionId="s1" path="" docked onClose={() => {}} />
      <FilePanel machine="mac" sessionId="s1" path="a.ts" docked onClose={() => {}} />
    </>,
  );
  expect(screen.getAllByText("読み込み中…")).toHaveLength(3);
  expect(screen.queryAllByText(MISSING)).toHaveLength(0);
  await connectHub({ machines: [] });
  expect(screen.getAllByText(MISSING)).toHaveLength(3);
});
