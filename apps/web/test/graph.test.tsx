// The branch graph of the repository a session works in (GraphPanel).
import { render, screen } from "@testing-library/react";
import type { GitGraph } from "@gasho/protocol";
import { expect, test } from "vitest";
import { GraphPanel } from "@/views/graph";
import { connectHub, machine, session } from "./hub";

const graph = (extra: Partial<GitGraph> = {}): GitGraph => ({
  root: "/work/app",
  head: "main",
  branches: [{ name: "main", remote: false, hash: "a1", upstream: "origin/main" }],
  commits: [],
  truncated: false,
  github: { owner: "o", name: "r", url: "https://github.com/o/r" },
  ...extra,
});

test("a branch whose upstream was deleted has no link to its page on GitHub, which is gone", async () => {
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  render(<GraphPanel machine="mac" sessionId="s1" docked onClose={() => {}} />);
  await hub.say({
    type: "git.graph",
    machine: "mac",
    sessionId: "s1",
    graph: graph({
      branches: [
        { name: "main", remote: false, hash: "a1", upstream: "origin/main" },
        { name: "feat/old", remote: false, hash: "b2", upstream: "origin/feat/old", upstreamGone: true },
      ],
    }),
  });
  expect(screen.getByText("上流は削除済み")).toBeTruthy();
  expect(screen.getByRole("link", { name: "main を GitHub で開く" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "feat/old を GitHub で開く" })).toBeNull();
});

test("opened while the page connects again to the Gasho server, the graph is read once it has", async () => {
  const hub = await connectHub({ machines: [machine("mac", [session("s1", { cwd: "/work/app" })])] });
  hub.drop();
  render(<GraphPanel machine="mac" sessionId="s1" docked onClose={() => {}} />);
  await hub.reopen();
  expect(screen.queryByText("Gasho サーバーにつながっていません。")).toBeNull();
  expect(screen.getByRole("button", { name: "再読み込み" })).toHaveProperty("disabled", true);
});
