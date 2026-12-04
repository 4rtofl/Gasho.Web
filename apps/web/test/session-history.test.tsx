// The past conversations of a worktree, opened again from the button left of its tabs (SessionHistory).
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
