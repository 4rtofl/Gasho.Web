// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Which agent a new session starts with, the menu of a "＋", and what a session of each agent offers.
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentInfo, MachineInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { LaunchMenu } from "@/components/launch-menu";
import { useWorktreeLaunch } from "@/components/session-tabs";
import { showNotice, useNotice } from "@/lib/notice";
import { canDo, codexOffered, codexProblem, launchAgentFor, launchTitle, nextModel, ownModelSwitch, showsAgents } from "@/lib/agents";
import type { WorktreeSessions } from "@/lib/sessions";
import type { LaunchInitial } from "@/views/launch";
import { LaunchDialog } from "@/views/launch";
import { connectHub, machine, session } from "./hub";
import { renderCategory } from "./settings-category";

const codex = (extra: Partial<AgentInfo> = {}): AgentInfo => ({ status: "available", version: "0.170.0", canLaunch: true, operations: [], ...extra });
const withCodex = (info: AgentInfo = codex()): MachineInfo => machine("m", [], { name: "Linux", canLaunch: true, agents: { codex: info } });
const claudeOnly = machine("m", [], { name: "Linux", canLaunch: true });
const worktree = (m: MachineInfo) => ({ machine: m, path: "/repo", sessions: [] }) as unknown as WorktreeSessions;
const server = (defaultAgent: "claude" | "codex") => ({ version: "0.15.0", update: { canUpdate: false }, defaultAgent });

test("a new session starts with the default agent, and with Claude Code where Codex cannot be used", () => {
  expect(launchAgentFor(withCodex(), "codex")).toBe("codex");
  expect(launchAgentFor(withCodex(), "claude")).toBe("claude");
  expect(launchAgentFor(withCodex(), undefined)).toBe("claude");
  expect(launchAgentFor(withCodex(codex({ status: "loginRequired" })), "codex")).toBe("claude");
  expect(launchAgentFor(claudeOnly, "codex")).toBe("claude");
});

test("gasho-daemon 0.30.0 reports Codex but cannot start it: it is not offered", () => {
  const reports = withCodex({ status: "available", version: "0.170.0" });
  expect(codexOffered(reports)).toBe(false);
  expect(launchAgentFor(reports, "codex")).toBe("claude");
  expect(showsAgents([reports])).toBe(false);
});

test("the marks show once Codex can be used somewhere", () => {
  expect(showsAgents([claudeOnly])).toBe(false);
  expect(showsAgents([withCodex(codex({ status: "loginRequired" }))])).toBe(false);
  expect(showsAgents([claudeOnly, withCodex()])).toBe(true);
});

test("what a session can do follows its agent; a gasho-daemon that does not tell runs Claude Code", () => {
  const m = machine("m", [], { agents: { claude: { status: "available", operations: ["model", "fork"] }, codex: codex() } });
  expect(canDo(m, session("c"), "fork")).toBe(true);
  expect(canDo(m, session("c"), "files")).toBe(false);
  expect(canDo(m, session("x", { agent: "codex" }), "fork")).toBe(false);
  expect(canDo(machine("old"), session("c"), "fork")).toBe(true);
  expect(canDo(machine("old"), session("x", { agent: "codex" }), "fork")).toBe(false);
});

test("a session of Codex keeps its effort level while its model stays, and a model switched to without it takes its default", () => {
  const models = [
    { id: "a", name: "A", efforts: ["low"], defaultEffort: "low" },
    { id: "b", name: "B", efforts: ["medium"], defaultEffort: "medium" },
  ];
  const s = { model: "a", agentEffort: "xhigh" };
  expect(nextModel(models, s, {})).toEqual({ model: "a", effort: "xhigh", efforts: ["low"] });
  expect(ownModelSwitch(nextModel(models, s, {}), s)).toEqual({});
  expect(ownModelSwitch(nextModel(models, s, { agentModel: "b" }), s)).toEqual({ agentModel: "b", agentEffort: "medium" });
  // An effort level picked for another model is not sent with this one.
  expect(ownModelSwitch(nextModel(models, s, { agentEffort: "medium" }), s)).toEqual({});
});

test("the tooltip of a \"＋\" names the agent only where there is a choice", () => {
  expect(launchTitle(claudeOnly, "codex", "起動")).toBe("起動");
  expect(launchTitle(withCodex(), "codex", "起動")).toBe("起動：Codex（右クリックか長押しで、エージェントを選べます）");
  expect(launchTitle(withCodex(), "claude", "起動")).toContain("Claude Code");
});

test("the menu of a \"＋\" picks an agent for this session", async () => {
  const onPick = vi.fn();
  render(
    <LaunchMenu machine={withCodex()} onPick={onPick}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  await userEvent.setup().click(await screen.findByRole("menuitem", { name: "Codex" }));
  expect(onPick).toHaveBeenCalledWith("codex");
});

test("before logging in, Codex shows in the menu but cannot be picked, and says why", async () => {
  const m = withCodex(codex({ status: "loginRequired" }));
  render(
    <LaunchMenu machine={m} onPick={() => undefined}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  expect((await screen.findByRole("menuitem", { name: "Codex" })).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText(codexProblem(m)!)).toBeTruthy();
});

test("without Codex, a \"＋\" has no menu", () => {
  render(
    <LaunchMenu machine={claudeOnly} onPick={() => undefined}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  expect(screen.queryByRole("menuitem")).toBeNull();
});

test("a \"＋\" sends the default agent, and the one picked from its menu instead", async () => {
  const m = withCodex();
  const hub = await connectHub({ machines: [m], server: server("codex") });
  const { result } = renderHook(() => useWorktreeLaunch(worktree(m), () => undefined));
  act(() => void result.current.launch());
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", agent: "codex" }));
  await act(() => hub.answer({ ok: false, error: "x" }));
  await waitFor(() => expect(result.current.launching).toBe(false));
  const before = hub.commands().length;
  act(() => void result.current.launch("claude"));
  await waitFor(() => expect(hub.commands().length).toBe(before + 1));
  expect(hub.commands().at(-1)).not.toHaveProperty("agent");
});

test("a session a \"＋\" starts without a default its agent does not offer says why at the top of the screen", async () => {
  const m = withCodex();
  const hub = await connectHub({ machines: [m], server: server("codex") });
  const { result } = renderHook(() => ({ launcher: useWorktreeLaunch(worktree(m), () => undefined), notice: useNotice() }));
  act(() => void result.current.launcher.launch());
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", agent: "codex" }));
  const why = "既定のモデル「gpt-gone」は、この working server の Codex にないため、使わずに起動しました。";
  await act(() => hub.answer({ ok: true, sessionId: "s1", warning: why }));
  await waitFor(() => expect(result.current.notice).toBe(why));
  act(() => showNotice(undefined));
});

test("with Codex as the default, Claude Code picked from the menu goes on as Claude Code after the question about trust", async () => {
  const m = { ...withCodex(), folders: ["/repo"] };
  const hub = await connectHub({ machines: [m], server: server("codex") });
  const onAskTrust = vi.fn();
  const { result } = renderHook(() => useWorktreeLaunch(worktree(m), onAskTrust));
  act(() => void result.current.launch("claude"));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo" }));
  await act(() => hub.answer({ ok: false, needsTrust: true, trustWarnings: [] }));
  await waitFor(() => expect(onAskTrust).toHaveBeenCalledTimes(1));
  const initial = onAskTrust.mock.calls[0]![0] as LaunchInitial;
  expect(initial.agent).toBe("claude");

  render(<LaunchDialog open onClose={() => undefined} initial={initial} />);
  await userEvent.setup().click(await screen.findByRole("button", { name: "信頼して起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", trust: true }));
  expect(hub.commands().at(-1)).not.toHaveProperty("agent");
});

test("the question about trust is Claude Code's: a form opened for it without an agent does not start the default one", async () => {
  const m = { ...withCodex(), folders: ["/repo"] };
  const hub = await connectHub({ machines: [m], server: server("codex") });
  render(<LaunchDialog open onClose={() => undefined} initial={{ machine: "m", folder: "/repo", trust: [] }} />);
  await userEvent.setup().click(await screen.findByRole("button", { name: "信頼して起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", trust: true }));
  expect(hub.commands().at(-1)).not.toHaveProperty("agent");
});

test("the form starts the agent it shows", async () => {
  const m = { ...withCodex(), folders: ["/repo"] };
  const hub = await connectHub({ machines: [m], server: server("codex") });
  render(<LaunchDialog open onClose={() => undefined} />);
  await userEvent.setup().click(await screen.findByRole("button", { name: "起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", agent: "codex" }));
});

test("the default agent is set for every browser, and the choice shows only where Codex is installed", async () => {
  const hub = await connectHub({ machines: [withCodex()], server: { ...server("claude"), agentDefaults: {} } });
  const { unmount } = renderCategory("codex");
  const user = userEvent.setup();
  const on = () => screen.getByRole("switch", { name: "既定のエージェントにする" });
  expect(on().getAttribute("aria-checked")).toBe("false");
  await user.click(on());
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultAgent.set", agent: "codex" });
  unmount();

  await connectHub({ machines: [claudeOnly], server: server("claude") });
  renderCategory("claude");
  expect(screen.getByRole("radiogroup", { name: "Claude Code の既定のモデル" })).toBeTruthy();
  expect(screen.queryByRole("switch", { name: "既定のエージェントにする" })).toBeNull();
});
