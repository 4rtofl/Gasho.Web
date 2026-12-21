// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The sidebar's アカウント button and the panel it opens: the one list of unified-accounts (its own tests are in
// unified-accounts.test.tsx), and the agents' state of a gasho-daemon that does not keep accounts.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, MachineAccounts, MachineInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AccountsButton, AccountsPanel } from "@/components/accounts";
import { connectHub, machine } from "./hub";

const home: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true };
const work: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "plus", default: true };
const codexWork: AgentAccount = { id: "c1", status: "available", email: "work@example.com", plan: "team", default: false };

const agents = { claude: { status: "available" as const, canLaunch: true }, codex: { status: "available" as const, canLaunch: true } };
const linux = (accounts: MachineAccounts, extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], { name: "Linux", agents, canManageAccounts: true, accounts, ...extra });
const both: MachineAccounts = { claude: { accounts: [work, home] }, codex: { accounts: [codexHome, codexWork] } };

test("a gasho-daemon that does not keep accounts says whether its agents are logged in, and what to run to log in", async () => {
  await connectHub({
    machines: [
      machine("old", [], { name: "Old", claudeSubscriptionType: "max", agents: { claude: { status: "available" }, codex: { status: "loginRequired", canLaunch: true } } }),
    ],
  });
  render(<AccountsPanel />);
  const server = screen.getByRole("region", { name: "Old" });
  expect(server.textContent).toContain("使えます");
  expect(server.textContent).toContain("Max");
  expect(within(server).getByRole("button", { name: /codex login/ })).toBeTruthy();
  expect(within(server).queryByRole("button", { name: /ログイン$/ })).toBeNull();
  expect(within(server).getAllByText(/画面からのログインと切替に対応していません/)).toHaveLength(1);
});

test("the sidebar's アカウント button opens the accounts beside it, with a dot when a login is needed", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux(both)] });
  render(<AccountsButton />);
  await user.click(screen.getByRole("button", { name: "アカウント" }));
  const popover = screen.getByRole("dialog", { name: "アカウント" });
  expect(within(popover).getByRole("region", { name: "Linux" })).toBeTruthy();
  await user.keyboard("{Escape}");

  await hub.say({ type: "machine", machine: linux({ ...both, codex: { accounts: [codexHome, { ...codexWork, status: "loginRequired" }] } }) });
  expect(screen.getByRole("button", { name: "アカウント（ログインが要ります）" })).toBeTruthy();
});
