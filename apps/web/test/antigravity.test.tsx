// Antigravity (agy acp, 4rtofl/Gasho.Epic#79): a third agent beside Claude Code and Codex. Where it is offered, how it
// is picked, what its sessions show, and what to do when it cannot be used.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { AgentDefault, AgentInfo, MachineInfo, ServerInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { AgentMark } from "@/components/agent-mark";
import { DaemonUpdates } from "@/components/daemon-updates";
import { LaunchMenu } from "@/components/launch-menu";
import { PermissionRequests } from "@/components/permission-card";
import {
  adjustsEffort,
  agentProblem,
  antigravityAbsence,
  canDo,
  launchAgentField,
  launchAgentFor,
  launchTitle,
  nextModel,
  ownModelSwitch,
  showsAgents,
} from "@/lib/agents";
import { setSettingsSectionOpen } from "@/lib/settings-sections";
import { LaunchDialog } from "@/views/launch";
import { SessionView } from "@/views/session";
import { AgentDefaultsSection, DefaultAgentSection } from "@/views/settings";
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
/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}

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

/** Antigravity's models as gasho-daemon lists them once it learned them (4rtofl/Gasho.Daemon#147), as agy 1.5.26 has them. */
const AGY_MODELS = [
  { id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", efforts: ["low", "medium", "high"] },
  { id: "gemini-pro-orchestrator", name: "Gemini Pro Orchestrator", efforts: [] },
];
const LEARNED = ["model", "effort", "files", "skills"] as AgentInfo["operations"];
/** A working server with a session of Antigravity on `model` at `effort`, whose gasho-daemon lists `models`. */
const agySession = (model: string, effort: string | undefined, info: Partial<AgentInfo> = { operations: LEARNED, models: AGY_MODELS }, id = "a") =>
  withAgy(agy(info), {
    features: ["model", "effort", "ultracode", "files"],
    sessions: [session(id, { agent: "antigravity", model, ...(effort ? { agentEffort: effort } : {}) })],
  });

test("switching Antigravity's model keeps an effort level the model has, and leaves one it has not to gasho-daemon, which moves it", () => {
  const s = { model: "gemini-4-neon", agentEffort: "xhigh" };
  // Claude Sonnet has no xhigh: nothing is sent for it, and gasho-daemon moves it to the nearest lower (high).
  expect(nextModel(AGY_MODELS, s, { agentModel: "claude-sonnet-5-5" }, true)).toEqual({ model: "claude-sonnet-5-5", effort: "xhigh", efforts: ["low", "medium", "high"] });
  expect(ownModelSwitch(nextModel(AGY_MODELS, s, { agentModel: "claude-sonnet-5-5" }, true), s)).toEqual({ agentModel: "claude-sonnet-5-5" });
  // One picked with it is sent.
  expect(ownModelSwitch(nextModel(AGY_MODELS, s, { agentModel: "claude-sonnet-5-5", agentEffort: "low" }, true), s)).toEqual({ agentModel: "claude-sonnet-5-5", agentEffort: "low" });
  // An Orchestrator model has none: none is sent, and none picked with it either.
  expect(ownModelSwitch(nextModel(AGY_MODELS, s, { agentModel: "gemini-pro-orchestrator", agentEffort: "low" }, true), s)).toEqual({ agentModel: "gemini-pro-orchestrator" });
  // From an Orchestrator model, gasho-daemon takes the new model's default.
  const o = { model: "gemini-pro-orchestrator" };
  expect(ownModelSwitch(nextModel(AGY_MODELS, o, { agentModel: "gemini-4-neon" }, true), o)).toEqual({ agentModel: "gemini-4-neon" });
  expect(adjustsEffort("antigravity")).toBe(true);
  expect(adjustsEffort("codex")).toBe(false);
});

test("a session of Antigravity picks among Antigravity's models, and the effort levels of the model its next reply runs on", async () => {
  const hub = await connectHub({ machines: [agySession("gemini-4-neon", "xhigh")] });
  render(<SessionView machine="m" sessionId="a" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /^モデル：Gemini 4 Neon/ }));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    expect.stringMatching(/^Gemini 4 Neon.*いま/),
    expect.stringMatching(/^Claude Sonnet 5.5/),
    expect.stringMatching(/^Gemini Pro Orchestrator/),
  ]);
  // Not Claude Code's.
  expect(screen.queryByRole("option", { name: /^Opus/ })).toBeNull();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: /^Effort：/ }));
  expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
    expect.stringMatching(/^Low/),
    expect.stringMatching(/^Medium/),
    expect.stringMatching(/^High/),
    expect.stringMatching(/いま/),
  ]);
  await user.keyboard("{Escape}");
  // Ultracode is Claude Code's.
  expect(screen.queryByText(/Ultracode/)).toBeNull();

  // Claude Sonnet has no xhigh: its levels are offered, the session's own first, and it is not switched by the screen.
  await user.click(screen.getByRole("button", { name: /^モデル：Gemini 4 Neon/ }));
  await user.click(screen.getByRole("option", { name: /^Claude Sonnet 5.5/ }));
  await user.click(screen.getByRole("button", { name: /^Effort：/ }));
  const levels = screen.getAllByRole("menuitemradio").map((o) => o.textContent);
  expect(levels).toHaveLength(4);
  expect(levels.slice(1)).toEqual([expect.stringMatching(/^Low/), expect.stringMatching(/^Medium/), expect.stringMatching(/^High/)]);
  await user.keyboard("{Escape}");
  write("続けて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "続けて", agentModel: "claude-sonnet-5-5" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("agentEffort");
  expect(hub.commands().at(-1)).not.toHaveProperty("model");
  expect(hub.commands().at(-1)).not.toHaveProperty("effort");
  await hub.answer({ ok: true });
  // The session then says where gasho-daemon moved it.
  await hub.say({ type: "machine", machine: agySession("claude-sonnet-5-5", "high") });
  expect(await screen.findByRole("button", { name: "Effort：High" })).toBeTruthy();

  // A level picked is sent with the model.
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  await user.click(screen.getByRole("menuitemradio", { name: /^Low/ }));
  write("軽く");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "軽く", agentEffort: "low" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("agentModel");
  await hub.answer({ ok: true });
});

test("an Orchestrator model of Antigravity has no effort level to pick", async () => {
  const hub = await connectHub({ machines: [agySession("gemini-pro-orchestrator", undefined, undefined, "o")] });
  render(<SessionView machine="m" sessionId="o" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const user = userEvent.setup();
  expect(screen.getByRole("button", { name: /^モデル：Gemini Pro Orchestrator/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
  // Switching to a model with levels offers them; the one gasho-daemon takes (its default) is not known yet.
  await user.click(screen.getByRole("button", { name: /^モデル：Gemini Pro Orchestrator/ }));
  await user.click(screen.getByRole("option", { name: /^Gemini 4 Neon/ }));
  await user.click(screen.getByRole("button", { name: /^Effort：/ }));
  expect(screen.getAllByRole("menuitemradio")).toHaveLength(4);
  await user.keyboard("{Escape}");
  write("切り替えて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", agentModel: "gemini-4-neon" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("agentEffort");
  await hub.answer({ ok: true });
});

test.each([
  // A gasho-daemon that has not learned Antigravity's models yet (no session opened on this working server).
  ["gasho-daemon has not learned Antigravity's models", { operations: ["effort", "files", "skills"] }],
  // One older than 4rtofl/Gasho.Daemon#147, or a Gasho server that leaves the list out.
  ["the list of Antigravity's models does not come through", { operations: LEARNED }],
] as [string, Partial<AgentInfo>][])("a session of Antigravity shows no model or effort level to pick where %s, and still sends", async (_, info) => {
  const hub = await connectHub({ machines: [agySession("gemini-4-neon", "high", info, `none-${info.models ? "" : String(info.operations?.length)}`)] });
  render(<SessionView machine="m" sessionId={`none-${info.models ? "" : String(info.operations?.length)}`} onSessionAction={() => {}} onAskTrust={() => {}} />);
  expect(screen.queryByRole("button", { name: /^モデル：/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
  expect(screen.getByRole("button", { name: /添付/ })).toBeTruthy();
  write("こんにちは");
  await userEvent.setup().click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "こんにちは" }));
  for (const k of ["agentModel", "agentEffort", "model", "effort"]) expect(hub.commands().at(-1)).not.toHaveProperty(k);
  await hub.answer({ ok: true });
});

const agyServer = (antigravity?: AgentDefault): ServerInfo => ({ ...server("claude"), agentDefaults: antigravity ? { antigravity } : {} });

test("Antigravity's default model and effort level are picked from its lists and saved; a model switched to keeps the effort level", async () => {
  const hub = await connectHub({ machines: [agySession("gemini-4-neon", "high")], server: agyServer() });
  setSettingsSectionOpen("antigravity-defaults", true);
  render(<AgentDefaultsSection agent="antigravity" />);
  const user = userEvent.setup();
  expect(screen.getByRole("button", { name: /Antigravity の既定のモデルと Effort/ })).toBeTruthy();
  const box = screen.getByRole<HTMLSelectElement>("combobox", { name: "Antigravity の既定のモデル" });
  expect([...box.options].map((o) => o.textContent)).toEqual([
    "Antigravity の既定（working server の Antigravity の設定のまま）",
    "Gemini 4 Neon",
    "Claude Sonnet 5.5",
    "Gemini Pro Orchestrator",
  ]);
  // Antigravity's own model may be any: the levels of every model listed.
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([...["Low", "Medium", "High", "xHigh"].map((n) => expect.stringContaining(n)), "Antigravity の既定"]);

  await user.selectOptions(box, "gemini-4-neon");
  expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", agent: "antigravity", field: "model", value: "gemini-4-neon" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: agyServer({ model: "gemini-4-neon" }) });
  await user.click(screen.getByRole("radio", { name: /xHigh/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", agent: "antigravity", field: "effort", value: "xhigh" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: agyServer({ model: "gemini-4-neon", effort: "xhigh" }) });

  // Claude Sonnet has no xhigh: the saved level stays, as gasho-daemon moves it to a near one at each launch.
  const before = hub.sent.length;
  await user.selectOptions(box, "claude-sonnet-5-5");
  expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", agent: "antigravity", field: "model", value: "claude-sonnet-5-5" });
  await hub.answer({ ok: true });
  expect(hub.sent.slice(before).filter((c) => (c as { field?: string }).field === "effort")).toEqual([]);
  await hub.say({ type: "server", server: agyServer({ model: "claude-sonnet-5-5", effort: "xhigh" }) });
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([...["Low", "Medium", "High", "xHigh"].map((n) => expect.stringContaining(n)), "Antigravity の既定"]);
  expect(screen.getByText("既定の Effort「xhigh」は、Claude Sonnet 5.5 にはありません。起動では、Claude Sonnet 5.5 の近い Effort に寄せます。")).toBeTruthy();

  // An Orchestrator model has no effort level.
  await hub.say({ type: "server", server: agyServer({ model: "gemini-pro-orchestrator", effort: "xhigh" }) });
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByText("Gemini Pro Orchestrator には Effort がありません。既定の Effort「xhigh」は使わずに起動します。")).toBeTruthy();
  await hub.say({ type: "server", server: agyServer({ model: "gemini-pro-orchestrator" }) });
  expect(screen.getByText("Gemini Pro Orchestrator には Effort がありません。")).toBeTruthy();

  // A model no list has, and a level no model has.
  await hub.say({ type: "server", server: agyServer({ model: "gemini-gone", effort: "max" }) });
  expect(screen.getByText("既定のモデル「gemini-gone」は、どの working server の Antigravity の一覧にもありません。起動では使わず、Antigravity の既定のモデルで始めます。")).toBeTruthy();
  expect(screen.getByText("既定の Effort「max」は、Antigravity のどのモデルでも選べません。起動では使わず、Antigravity の既定の Effort で始めます。")).toBeTruthy();
});

test("Antigravity's defaults wait for its list of models, and are not offered where Antigravity is not", async () => {
  const hub = await connectHub({ machines: [agySession("gemini-4-neon", "high", { operations: ["effort", "files", "skills"] })], server: agyServer() });
  setSettingsSectionOpen("antigravity-defaults", true);
  let view = render(<AgentDefaultsSection agent="antigravity" />);
  expect(screen.getByText("Antigravity のセッションを開くと、Antigravity のモデルの一覧から選べます。")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  // Codex's are not shown for it.
  view.unmount();
  view = render(<AgentDefaultsSection agent="codex" />);
  expect(screen.queryByRole("combobox", { name: "Codex の既定のモデル" })).toBeNull();
  // Once Antigravity is not offered, nor are its defaults.
  await hub.say({ type: "machine", machine: machine("m", []) });
  view.rerender(<AgentDefaultsSection agent="antigravity" />);
  expect(screen.queryByRole("combobox", { name: "Antigravity の既定のモデル" })).toBeNull();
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
