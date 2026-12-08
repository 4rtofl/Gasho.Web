// Antigravity (agy acp, 4rtofl/Gasho.Epic#79): a third agent beside Claude Code and Codex. Where it is offered, how it
// is picked, what its sessions show, and what to do when it cannot be used.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentInfo, MachineInfo, ServerInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AgentMark } from "@/components/agent-mark";
import { DaemonUpdates } from "@/components/daemon-updates";
import { LaunchMenu } from "@/components/launch-menu";
import { PermissionRequests } from "@/components/permission-card";
import { agentProblem, antigravityAbsence, canDo, launchAgentField, launchAgentFor, launchTitle, showsAgents } from "@/lib/agents";
import { LaunchDialog } from "@/views/launch";
import { SessionView } from "@/views/session";
import { DefaultAgentSection } from "@/views/settings";
import { connectHub, machine, session } from "./hub";

const agy = (extra: Partial<AgentInfo> = {}): AgentInfo => ({
  status: "available",
  version: "1.5.26",
  canLaunch: true,
  operations: ["effort", "files", "skills"],
  ...extra,
});
const codex: AgentInfo = { status: "available", version: "0.170.0", canLaunch: true, operations: [] };
const withAgy = (info: AgentInfo = agy(), extra: Partial<MachineInfo> = {}): MachineInfo =>
  machine("m", [], { name: "Linux", canLaunch: true, daemonVersion: "1.24.1", agents: { antigravity: info }, ...extra });
/** A Gasho server that relays Antigravity (1.27.2, 4rtofl/Gasho.Hub#101), unless it says an older version. */
const server = (defaultAgent: "claude" | "codex" | "antigravity", version = "1.27.2"): ServerInfo => ({ version, update: { canUpdate: false }, defaultAgent });

test("Antigravity is started where it is logged in, and Claude Code where it cannot be used", () => {
  expect(launchAgentFor(withAgy(), "antigravity")).toBe("antigravity");
  expect(launchAgentFor(withAgy(agy({ status: "loginRequired" })), "antigravity")).toBe("claude");
  expect(launchAgentFor(withAgy(agy({ canLaunch: undefined })), "antigravity")).toBe("claude");
  expect(launchAgentFor(machine("m", [], { canLaunch: true }), "antigravity")).toBe("claude");
  expect(launchTitle(withAgy(), "antigravity", "起動")).toBe("起動：Antigravity（右クリックか長押しで、エージェントを選べます）");
  expect(showsAgents([withAgy()])).toBe(true);
  expect(showsAgents([withAgy(agy({ status: "loginRequired" }))])).toBe(false);
});

test("before logging in, the way to log in to Antigravity is agy acp --login", () => {
  expect(agentProblem(withAgy(agy({ status: "loginRequired" })), "antigravity")).toBe("Linux で agy acp --login を実行すると使えます。");
  expect(agentProblem(withAgy(agy({ status: "unknown" })), "antigravity")).toBe("Linux の Antigravity の状態を確かめられません。");
  expect(agentProblem(withAgy(), "antigravity")).toBeUndefined();
});

test("a session of Antigravity can do what its operations say, and none of Claude Code's own", () => {
  const m = withAgy();
  const s = session("a", { agent: "antigravity" });
  expect(canDo(m, s, "files")).toBe(true);
  expect(canDo(m, s, "skills")).toBe(true);
  for (const op of ["fork", "shell", "background", "ultracode"] as const) expect(canDo(m, s, op)).toBe(false);
});

test("the menu of a \"＋\" offers Claude Code, Codex and Antigravity, and says why one cannot be picked", async () => {
  const picked: string[] = [];
  const m = withAgy(agy({ status: "loginRequired" }), { agents: { codex, antigravity: agy({ status: "loginRequired" }) } });
  render(
    <LaunchMenu machine={m} onPick={(a) => picked.push(a)}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  expect((await screen.findByRole("menuitem", { name: "Antigravity" })).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText("Linux で agy acp --login を実行すると使えます。")).toBeTruthy();
  await userEvent.setup().click(screen.getByRole("menuitem", { name: "Codex" }));
  expect(picked).toEqual(["codex"]);
});

test("the menu of a \"＋\" starts Antigravity where only it is offered besides Claude Code", async () => {
  const picked: string[] = [];
  render(
    <LaunchMenu machine={withAgy()} onPick={(a) => picked.push(a)}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  expect(screen.queryByRole("menuitem", { name: "Codex" })).toBeNull();
  await userEvent.setup().click(await screen.findByRole("menuitem", { name: "Antigravity" }));
  expect(picked).toEqual(["antigravity"]);
});

test("the form starts Antigravity when it is picked, and names it after the first message", async () => {
  const m = { ...withAgy(agy(), { agents: { codex, antigravity: agy() } }), folders: ["/repo"] };
  const hub = await connectHub({ machines: [m], server: server("claude") });
  render(<LaunchDialog open onClose={() => undefined} />);
  const user = userEvent.setup();
  const agent = screen.getByRole("combobox", { name: "エージェント" });
  expect(within(agent).getAllByRole("option").map((o) => o.textContent)).toEqual(["Claude Code", "Codex", "Antigravity"]);
  await user.selectOptions(agent, "antigravity");
  expect(screen.getByPlaceholderText("空なら、最初のメッセージから付けます")).toBeTruthy();
  expect(screen.queryByText(/Claude Code が信頼しているフォルダー/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", agent: "antigravity" }));
});

test("the form starts Antigravity when it is the default", async () => {
  const hub = await connectHub({ machines: [{ ...withAgy(), folders: ["/repo"] }], server: server("antigravity") });
  render(<LaunchDialog open onClose={() => undefined} />);
  expect((screen.getByRole("combobox", { name: "エージェント" }) as HTMLSelectElement).value).toBe("antigravity");
  await userEvent.setup().click(screen.getByRole("button", { name: "起動する" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", agent: "antigravity" }));
});

test("before logging in, the form cannot pick Antigravity, and says how to log in", async () => {
  await connectHub({ machines: [{ ...withAgy(agy({ status: "loginRequired" })), folders: ["/repo"] }], server: server("antigravity") });
  render(<LaunchDialog open onClose={() => undefined} />);
  const agent = screen.getByRole("combobox", { name: /^エージェント/ }) as HTMLSelectElement;
  expect(agent.value).toBe("claude");
  expect((within(agent).getByRole("option", { name: "Antigravity" }) as HTMLOptionElement).disabled).toBe(true);
  expect(screen.getByText("Linux で agy acp --login を実行すると使えます。")).toBeTruthy();
});

test("Antigravity can be the default agent, beside Claude Code and Codex", async () => {
  const hub = await connectHub({ machines: [withAgy(agy(), { agents: { codex, antigravity: agy() } })], server: server("claude") });
  const user = userEvent.setup();
  const { unmount } = render(<DefaultAgentSection />);
  await user.click(screen.getByRole("button", { name: "既定のエージェント" }));
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Claude Code", "Codex", "Antigravity"]);
  expect(screen.getByText(/選んだエージェントを使えない working server では、Claude Code を起動します。/)).toBeTruthy();
  await user.click(screen.getByRole("radio", { name: "Antigravity" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultAgent.set", agent: "antigravity" });
  unmount();

  // Where only Antigravity is offered besides Claude Code, Codex is not.
  await connectHub({ machines: [withAgy()], server: server("claude") });
  render(<DefaultAgentSection />);
  // The section stays open, as it was left.
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Claude Code", "Antigravity"]);
  expect(screen.getByText(/Antigravity を使えない working server では、Claude Code を起動します。/)).toBeTruthy();
});

test("the mark of Antigravity is a stand-in of its initial, named for screen readers", () => {
  render(<AgentMark agent="antigravity" />);
  const mark = screen.getByRole("img", { name: "Antigravity" });
  expect(mark.getAttribute("class")).toContain("text-[#9B7BF7]");
  expect(mark.querySelectorAll("path")).toHaveLength(2);
});

test("a session of Antigravity offers neither Claude Code's models nor its own (that is for a later change), but takes files", async () => {
  // Even with the models and thinking levels its gasho-daemon lists, as it does Codex's.
  const models = [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "high"], defaultEffort: "high" }];
  const m = withAgy(agy({ operations: ["model", "effort", "files", "skills"], models } as Partial<AgentInfo>), {
    features: ["model", "effort", "ultracode", "files"],
    sessions: [session("a", { agent: "antigravity", model: "gemini-4-neon", agentEffort: "high" })],
  });
  await connectHub({ machines: [m] });
  render(<SessionView machine={m.id} sessionId="a" onSessionAction={() => {}} onAskTrust={() => {}} />);
  expect(screen.getByRole("textbox", { name: "メッセージ" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^モデル：/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Effort/ })).toBeNull();
  expect(screen.queryByText("Gemini 4 Neon")).toBeNull();
  expect(screen.getByRole("button", { name: /添付/ })).toBeTruthy();
});

test("Antigravity's question is said to be Antigravity's, and its permission asks only allow or deny", async () => {
  const m = withAgy(agy(), {
    sessions: [
      session("a", {
        agent: "antigravity",
        status: "waiting",
        permissionRequests: [
          { id: "p1", toolName: "Bash", input: JSON.stringify({ command: "rm a.txt" }), at: 0 },
          {
            id: "q1",
            toolName: "AskUserQuestion",
            input: JSON.stringify({ questions: [{ question: "A と B のどちらで進めますか？", header: "進め方", options: [{ label: "A" }, { label: "B" }], multiSelect: false }] }),
            at: 0,
          },
        ],
      }),
    ],
  });
  await connectHub({ machines: [m] });
  render(<PermissionRequests machine={m} session={m.sessions[0]!} />);
  expect(screen.getByText("Antigravity からの質問")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /今後も許可/ })).toBeNull();
  expect(screen.getByRole("button", { name: "許可" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "拒否" }).getAttribute("title")).toBe("Antigravity に拒否を伝えます。Antigravity は、拒否されたことを受けて応答します");
});

test("the row of a working server says whether Antigravity can be used, and how to log in", async () => {
  await connectHub({
    machines: [
      machine("ok", [], { name: "Ok", daemonVersion: "1.24.1", agents: { antigravity: agy() } }),
      machine("login", [], { name: "Login", daemonVersion: "1.24.1", agents: { antigravity: agy({ status: "loginRequired" }) } }),
    ],
    server: server("claude"),
  });
  render(<DaemonUpdates />);
  const row = (name: string) => screen.getByText(name, { selector: "span" }).closest("li")!;
  expect(within(row("Ok")).getByText("Antigravity 1.5.26").parentElement?.textContent).toBe("Antigravity 1.5.26：使えます");
  expect(within(row("Login")).getByText("Antigravity 1.5.26").parentElement?.textContent).toBe("Antigravity 1.5.26：ログインしていません");
  expect(within(row("Login")).getByText("agy acp --login")).toBeTruthy();
});

test("a gasho-daemon that knows Antigravity has none because agy is not found, or because the Gasho server is older than 1.27.2", () => {
  const none = machine("none", [], { daemonVersion: "1.23.2", agents: {} });
  expect(antigravityAbsence(none, { version: "1.27.2" })).toBe("agy");
  expect(antigravityAbsence(none, { version: "1.30.0" })).toBe("agy");
  // 1.27.1, and the TypeScript Gasho server (0.x): they leave Antigravity out of what they relay.
  expect(antigravityAbsence(none, { version: "1.27.1" })).toBe("hub");
  expect(antigravityAbsence(none, { version: "0.28.1" })).toBe("hub");
  // Nothing while the Gasho server is not known, where Antigravity is there, and for a gasho-daemon that does not know it.
  expect(antigravityAbsence(none, undefined)).toBeUndefined();
  expect(antigravityAbsence(withAgy(), { version: "1.27.1" })).toBeUndefined();
  expect(antigravityAbsence(machine("old", [], { daemonVersion: "1.23.1", agents: {} }), { version: "1.27.2" })).toBeUndefined();
  expect(antigravityAbsence(machine("ts", [], { daemonVersion: "0.41.0" }), { version: "1.27.2" })).toBeUndefined();
});

const absent = [
  machine("none", [], { name: "None", daemonVersion: "1.23.2", agents: {} }),
  machine("old", [], { name: "Old", daemonVersion: "1.23.1", agents: {} }),
  machine("ts", [], { name: "Ts", daemonVersion: "0.41.0" }),
];
const row = (name: string) => screen.getByText(name, { selector: "span" }).closest("li")!;

test("with a Gasho server that relays Antigravity, a gasho-daemon that found no agy says how to set it up; an older one says nothing of it", async () => {
  await connectHub({ machines: absent, server: server("claude") });
  render(<DaemonUpdates />);
  expect(within(row("None")).getByText(/agy が見つかりません/).textContent).toBe("Antigravity：agy が見つかりません");
  expect(within(row("None")).getByText(/Antigravity CLI（agy）を入れ/)).toBeTruthy();
  expect(within(row("None")).queryByText(/Gasho サーバー/)).toBeNull();
  expect(within(row("Old")).queryByText(/Antigravity/)).toBeNull();
  expect(within(row("Ts")).queryByText(/Antigravity/)).toBeNull();
});

test("with a Gasho server older than 1.27.2, it does not say agy is not found, but to update the Gasho server", async () => {
  await connectHub({ machines: absent, server: server("claude", "1.27.1") });
  render(<DaemonUpdates />);
  expect(within(row("None")).queryByText(/agy が見つかりません/)).toBeNull();
  expect(within(row("None")).getByText(/Gasho サーバーが古い/).textContent).toBe("Antigravity：Gasho サーバーが古いため、使えません");
  expect(within(row("None")).getByText(/1\.27\.2 以降に更新してください/)).toBeTruthy();
  expect(within(row("Old")).queryByText(/Antigravity/)).toBeNull();
  expect(within(row("Ts")).queryByText(/Antigravity/)).toBeNull();
});

test("session.launch names Antigravity, as it does Codex (from the screen and from a plugin's useLaunchSession alike)", () => {
  expect(launchAgentField("antigravity")).toEqual({ agent: "antigravity" });
  expect(launchAgentField("codex")).toEqual({ agent: "codex" });
  expect(launchAgentField("claude")).toEqual({});
});
