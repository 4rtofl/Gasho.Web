// The panels of the files in a session's folder (FolderPanel, FilePanel).
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { FilePanel, FolderPanel } from "@/views/files";
import { connectHub, machine, session } from "./hub";

test("a folder or a file opened while the page connects again to the Gasho server is read once it has", async () => {
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  hub.drop();
  render(
    <>
      <FolderPanel machine="mac" sessionId="s1" path="src" docked onClose={() => {}} />
      <FilePanel machine="mac" sessionId="s1" path="src/a.ts" docked onClose={() => {}} />
    </>,
  );
  await hub.reopen();
  expect(screen.queryAllByText("Gasho サーバーにつながっていません。")).toHaveLength(0);
});
