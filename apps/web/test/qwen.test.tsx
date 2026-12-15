// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Qwen Code (qwen --acp, 4rtofl/Gasho.Epic#793): a fourth agent, which gasho-daemon tells only while the Beta feature
// qwen-code is on. Where it is offered, how it is picked, and its effort levels with thinking off ("none").
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { AgentInfo, AgentModel, MachineInfo, ServerInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AgentMark } from "@/components/agent-mark";
import { BETA_FEATURES } from "@/lib/beta";
import { adjustsEffort, agentProblem, launchAgentField, launchAgentFor } from "@/lib/agents";
import { agentLines } from "@/lib/devices-cards";
import { LaunchDialog } from "@/views/launch";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

const MODELS: AgentModel[] = [{ id: "qwen4", name: "Qwen4", efforts: ["none", "low", "high", "xhigh"], defaultEffort: "high" }];
const qwen = (extra: Partial<AgentInfo> = {}): AgentInfo => ({
  status: "available",
  version: "0.30.0",
  canLaunch: true,
  operations: ["model", "effort", "files", "skills"],
  models: MODELS,
  ...extra,
});
const withQwen = (info: AgentInfo = qwen(), extra: Partial<MachineInfo> = {}): MachineInfo =>
  machine("m", [], { name: "Linux", canLaunch: true, daemonVersion: "1.90.0", agents: { qwen: info }, ...extra });
const server = (defaultAgent: "claude" | "qwen"): ServerInfo => ({ version: "1.90.0", update: { canUpdate: false }, defaultAgent });
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}

test("Qwen Code is started where its gasho-daemon tells it, and its missing model is said, not a login", () => {
  expect(launchAgentFor(withQwen(), "qwen")).toBe("qwen");
  expect(launchAgentFor(machine("m", [], { canLaunch: true }), "qwen")).toBe("claude");
  expect(launchAgentField("qwen")).toEqual({ agent: "qwen" });
  expect(agentProblem(withQwen(qwen({ status: "loginRequired" })), "qwen")).toBe("Linux の ~/.qwen/settings.json に、使うモデルを書くと使えます。");
  // gasho-daemon moves a Claude Code effort level to the nearest the model has, as Antigravity's does.
  expect(adjustsEffort("qwen")).toBe(true);
  expect(agentLines(withQwen(), undefined).map((l) => [l.name, l.version, l.state])).toEqual([["Qwen Code", "0.30.0", "ok"]]);
});

test("the mark of Qwen Code is a stand-in, named for screen readers", () => {
  render(<AgentMark agent="qwen" />);
  expect(screen.getByRole("img", { name: "Qwen Code" })).toBeTruthy();
});

test("the form offers Qwen Code and starts it", async () => {
  const hub = await connectHub({ machines: [{ ...withQwen(), folders: ["/repo"] }], server: server("claude") });
  render(<LaunchDialog open onClose={() => undefined} />);
  const user = userEvent.setup();
  const agent = screen.getByRole("combobox", { name: "エージェント" });
  expect(within(agent).getAllByRole("option").map((o) => o.textContent)).toEqual(["Claude Code", "Qwen Code"]);
  await user.selectOptions(agent, "qwen");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", agent: "qwen" }));
});

test("a session of Qwen Code offers thinking off among its effort levels, and sends it", async () => {
  const m = withQwen(qwen(), { features: ["model", "effort", "ultracode", "files"], sessions: [session("a", { agent: "qwen", model: "qwen4", agentEffort: "high" })] });
  const hub = await connectHub({ machines: [m] });
  render(<SessionView machine="m" sessionId="a" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
    expect.stringMatching(/^思考なし/),
    expect.stringMatching(/^Low/),
    expect.stringMatching(/^High.*いま/),
    expect.stringMatching(/^xHigh/),
  ]);
  await user.click(screen.getByRole("menuitemradio", { name: /^思考なし/ }));
  write("すぐ答えて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "すぐ答えて", agentEffort: "none" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("effort");
});

// Without it in the list, the Gasho server takes gasho-web for one that does not know the feature (4rtofl/Gasho.Epic#826).
test("the page says it knows the Beta feature qwen-code", () => {
  expect(BETA_FEATURES).toContain("qwen-code");
});
