// The panels of the files in a session's folder (FolderPanel, FilePanel).
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { FilePanel, FolderPanel } from "@/views/files";
import { connectHub, machine, session } from "./hub";

afterEach(() => {
  vi.useRealTimers();
});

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

test("a file read again less than a minute after the panel was drawn was changed just now, not in a minute", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const t0 = Date.UTC(2026, 11, 4, 3, 0, 0);
  vi.setSystemTime(t0);
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  render(<FilePanel machine="mac" sessionId="s1" path="a.ts" docked onClose={() => {}} />);
  // Saved (or changed by Claude and read again) 50 seconds on, before the panel's clock has moved.
  vi.setSystemTime(t0 + 50_000);
  await hub.say({ type: "file", machine: "mac", sessionId: "s1", path: "a.ts", file: { path: "a.ts", size: 2, mtime: t0 + 50_000, text: "a\n", writable: true } });
  expect(screen.getByText(/^更新 /).textContent).toBe("更新 たった今");
});
