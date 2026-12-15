// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The past conversations of a worktree, opened again from the button left of its tabs (SessionHistory).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { SessionHistory } from "@/components/session-history";
import { worktreesByLastUse } from "@/lib/sessions";
import { connectHub, machine, session } from "./hub";

test("opened while the Gasho server cannot be reached, the past conversations are read once the page connects to it again", async () => {
  const user = userEvent.setup();
  const mac = machine("mac", [session("s1", { cwd: "/repo" })], { canResume: true, canLaunch: true });
  const hub = await connectHub({ machines: [mac] });
  const [worktree] = worktreesByLastUse([mac]);
  render(<SessionHistory worktree={worktree!} />);
  hub.drop();
  await user.click(screen.getByRole("button", { name: "過去の会話" }));
  expect(await screen.findByText("Gasho サーバーにつながっていません。")).toBeTruthy();
  await hub.reopen();
  await waitFor(() => expect(screen.queryByText("Gasho サーバーにつながっていません。")).toBeNull());
  expect(screen.getByText("読み込んでいます…")).toBeTruthy();
});

test("where Codex can be used, each past conversation has its agent's mark: one that names none is Claude Code's", async () => {
  const user = userEvent.setup();
  const codex: AgentInfo = { status: "available", canLaunch: true, operations: ["fork"] };
  const mac = machine("mac", [session("s1", { cwd: "/repo" })], { canResume: true, canLaunch: true, agents: { codex } });
  const hub = await connectHub({ machines: [mac] });
  const [worktree] = worktreesByLastUse([mac]);
  render(<SessionHistory worktree={worktree!} />);
  await user.click(screen.getByRole("button", { name: "過去の会話" }));
  await waitFor(() => expect(hub.commands().map((c) => c.type)).toContain("session.history"));
  await hub.answer({
    ok: true,
    history: [
      { sessionId: "thread-1", agent: "codex", title: "Codex の会話", cwd: "/repo", lastActivityAt: Date.now() },
      { sessionId: "s0", title: "Claude Code の会話", cwd: "/repo", lastActivityAt: Date.now() - 60_000 },
    ],
  });
  const rows = await within(screen.getByRole("dialog")).findAllByRole("button", { name: /の会話/ });
  expect(rows.map((r) => within(r).getByRole("img").getAttribute("aria-label"))).toEqual(["Codex", "Claude Code"]);
});
