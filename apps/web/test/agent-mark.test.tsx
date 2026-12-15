// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The agent's icon beside a session's name.
import { render, screen } from "@testing-library/react";
import type { AgentKind } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AgentMark } from "@/components/agent-mark";

test("a session of an agent this page does not know (a newer gasho-daemon's) shows no icon instead of breaking the page", () => {
  render(
    <p>
      <AgentMark agent={"gemini" as AgentKind} />
      作業
    </p>,
  );
  expect(screen.getByText("作業")).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
});
