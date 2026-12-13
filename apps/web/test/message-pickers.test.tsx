// The SDK's MessageInput with the buttons of the model and the effort level (`pickers`, plugin API 1.30, the Beta
// feature just-chat-pickers, 4rtofl/Gasho.Epic#649): what they offer for each agent, the effort level on a slider, and
// what the next message switches.
import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentInfo, BetaFeature, MachineInfo, PluginInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { BETA_FEATURES, JUST_CHAT_PICKERS } from "@/lib/beta";
import { PluginPageView } from "@/plugins/parts";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

const info: PluginInfo = {
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.30", web: { js: "web.js" }, permissions: ["session.launch", "session.input"] },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
};

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#649",
  status: "trial",
  default: false,
  requires: { web: "1.80.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
});

const claudeMachine = (sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) =>
  machine("m1", sessions, {
    profiles: ["chat"],
    features: ["model", "effort", "ultracode", "files"],
    models: [
      { id: "default", name: "Sonnet 5.5" },
      { id: "opus", name: "Opus 5.5" },
      { id: "fable", name: "Fable 5.2" },
      { id: "sonnet", name: "Sonnet 5.5" },
      { id: "haiku", name: "Haiku 5.5" },
    ],
    ...extra,
  });

const codex: AgentInfo = {
  status: "available",
  canLaunch: true,
  operations: ["model", "effort"],
  models: [
    { id: "gpt-6", name: "GPT-6", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium" },
    { id: "gpt-6-mini", name: "GPT-6 mini", efforts: ["low", "medium"], defaultEffort: "low" },
  ],
};

// What is picked is kept per session while Gasho is open (lib/drafts): each test has a session of its own.
let chats = 0;
let id = "c0";
beforeEach(() => {
  id = `c${++chats}`;
});
const chatSession = (extra: Partial<SessionInfo> = {}) => session(id, { cwd: `/data/chats/${id}`, profile: "chat", ...extra });
const claudeChat = (extra: Partial<SessionInfo> = {}) => chatSession({ model: "Opus 5.5", effort: "high", ...extra });

async function open(m: MachineInfo, params: Record<string, string>, beta = true) {
  const hub = await connectHub({ machines: [m], plugins: [info] });
  if (beta) await hub.say({ type: "beta", beta: { channel: "beta", features: [feature(JUST_CHAT_PICKERS)], concluded: [] } });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: id, ...params }} />);
  await screen.findByText("チャットに入力");
  return hub;
}

const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}
async function send(user: ReturnType<typeof userEvent.setup>, hub: Awaited<ReturnType<typeof connectHub>>, text: string) {
  write(text);
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text }));
  return hub.commands().at(-1);
}

test("the screen says it knows just-chat-pickers", () => {
  expect(BETA_FEATURES).toContain(JUST_CHAT_PICKERS);
});

test("without the Beta feature, or without pickers, the box has no buttons and sends as it did", async () => {
  const user = userEvent.setup();
  const hub = await open(claudeMachine([claudeChat()]), { pickers: "1", model: "sonnet" }, false);
  expect(screen.queryByRole("button", { name: /^モデル：/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
  // What the plugin gave is sent with every message, as before.
  expect(await send(user, hub, "こんにちは")).toMatchObject({ model: "sonnet" });
});

test("with the Beta feature but without pickers, the box has no buttons", async () => {
  await open(claudeMachine([claudeChat()]), {});
  expect(screen.queryByRole("button", { name: /^モデル：/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
});

test("a Claude Code chat offers the working server's models without the default, and switches to the one picked", async () => {
  const user = userEvent.setup();
  const hub = await open(claudeMachine([claudeChat()]), { pickers: "1" });
  const button = screen.getByRole("button", { name: "モデル：Opus 5.5（選び直す）" });
  await user.click(button);
  const list = screen.getByRole("listbox", { name: "モデル" });
  expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
    expect.stringContaining("Opus 5.5"),
    expect.stringContaining("Fable 5.2"),
    expect.stringContaining("Sonnet 5.5"),
    expect.stringContaining("Haiku 5.5"),
  ]);
  expect(within(list).queryByText(/既定/)).toBeNull();
  await user.click(within(list).getByText("Sonnet 5.5"));
  expect(screen.getByRole("button", { name: "モデル：Sonnet 5.5（送るときに切り替えます）" })).toBeTruthy();
  expect(screen.getByText("送るときに Sonnet 5.5・High に切り替えます")).toBeTruthy();
  expect(screen.getByText('選びました {"model":"sonnet","effort":"high"}')).toBeTruthy();

  const sent = await send(user, hub, "天気は？");
  expect(sent).toMatchObject({ model: "sonnet" });
  expect(sent).not.toHaveProperty("effort");
  await hub.answer({ ok: true });
  // Once the session says it runs on it, nothing is left to switch.
  await hub.say({ type: "machine", machine: claudeMachine([claudeChat({ model: "Sonnet 5.5" })]) });
  expect(await screen.findByRole("button", { name: "モデル：Sonnet 5.5（選び直す）" })).toBeTruthy();
  expect(screen.queryByText(/送るときに/)).toBeNull();
});

test("a session on Claude Code's default shows the model it stands for, and Fable is not offered on Pro", async () => {
  const user = userEvent.setup();
  await open(claudeMachine([claudeChat({ model: "Sonnet 5.5 (default)" })], { claudeSubscriptionType: "pro" }), { pickers: "1" });
  await user.click(screen.getByRole("button", { name: "モデル：Sonnet 5.5（選び直す）" }));
  const options = within(screen.getByRole("listbox", { name: "モデル" })).getAllByRole("option");
  expect(options[0]?.textContent).toContain("いま");
  expect(options.map((o) => o.textContent).join()).not.toContain("Fable");
});

test("the effort level opens on a slider that the keyboard and a tap move", async () => {
  const user = userEvent.setup();
  const hub = await open(claudeMachine([claudeChat()]), { pickers: "1" });
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  const slider = await screen.findByRole("slider");
  expect(slider.getAttribute("aria-valuetext")).toBe("High");
  expect(screen.getByText("じっくり考える")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(slider));
  await user.keyboard("{ArrowRight}");
  expect(slider.getAttribute("aria-valuetext")).toBe("xHigh");
  expect(screen.getByText("さらにじっくり考える")).toBeTruthy();
  await user.keyboard("{Home}");
  expect(slider.getAttribute("aria-valuetext")).toBe("Low");
  await user.click(screen.getByRole("button", { name: "Max" }));
  expect(slider.getAttribute("aria-valuetext")).toBe("Max");
  expect(screen.getByRole("button", { name: "Effort：Max（送るときに切り替えます）" })).toBeTruthy();
  expect(screen.getByText("送るときに Opus 5.5・Max に切り替えます")).toBeTruthy();

  await user.keyboard("{Escape}");
  const sent = await send(user, hub, "考えて");
  expect(sent).toMatchObject({ effort: "max" });
  expect(sent).not.toHaveProperty("model");
});

test("what the session could not switch is dropped from the buttons", async () => {
  const user = userEvent.setup();
  const hub = await open(claudeMachine([claudeChat()]), { pickers: "1" });
  await user.click(screen.getByRole("button", { name: "モデル：Opus 5.5（選び直す）" }));
  await user.click(within(screen.getByRole("listbox", { name: "モデル" })).getByText("Haiku 5.5"));
  await send(user, hub, "急ぎ");
  await hub.answer({ ok: true, unapplied: ["model"], warning: "モデルを切り替えられませんでした。" });
  expect(await screen.findByRole("button", { name: "モデル：Opus 5.5（選び直す）" })).toBeTruthy();
});

test("the plugin's model is what the buttons start with, and is switched to while the session does not use it", async () => {
  const user = userEvent.setup();
  const hub = await open(claudeMachine([claudeChat()]), { pickers: "1", model: "haiku" });
  expect(screen.getByRole("button", { name: "モデル：Haiku 5.5（送るときに切り替えます）" })).toBeTruthy();
  expect(await send(user, hub, "やあ")).toMatchObject({ model: "haiku" });
  // Picking the session's own stops it.
  await user.click(screen.getByRole("button", { name: /^モデル：Haiku 5.5/ }));
  await user.click(within(screen.getByRole("listbox", { name: "モデル" })).getByText("Opus 5.5"));
  expect(screen.getByRole("button", { name: "モデル：Opus 5.5（選び直す）" })).toBeTruthy();
  expect(await send(user, hub, "もう一度")).not.toHaveProperty("model");
});

test("a chat of an API connection (api-accounts) shows its model only, and switches to none of Claude Code's", async () => {
  const user = userEvent.setup();
  const m = claudeMachine([claudeChat({ model: "qwen3-coder", account: "p1" })], {
    canPickAccount: true,
    accounts: {
      claude: {
        accounts: [
          { id: "home", status: "available", default: true },
          { id: "p1", status: "available", default: false, api: { name: "手元の Qwen", model: "qwen3-coder" } },
        ],
      },
    },
  });
  const hub = await open(m, { pickers: "1", model: "haiku" }, false);
  await hub.say({
    type: "beta",
    beta: { channel: "beta", features: [JUST_CHAT_PICKERS, "session-accounts", "api-accounts"].map(feature), concluded: [] },
  });
  await user.click(screen.getByRole("button", { name: "モデル：qwen3-coder（選び直す）" }));
  expect(within(screen.getByRole("listbox", { name: "モデル" })).getAllByRole("option")).toHaveLength(1);
  expect(await send(user, hub, "やあ")).not.toHaveProperty("model");
});

test("a Codex chat offers its agent's models and their effort levels, and switches with agentModel and agentEffort", async () => {
  const user = userEvent.setup();
  const s = chatSession({ agent: "codex", model: "gpt-6", agentEffort: "high" });
  const hub = await open(machine("m1", [s], { profiles: ["chat"], features: ["model", "effort", "files"], agents: { codex } }), { pickers: "1" });
  await user.click(screen.getByRole("button", { name: "モデル：GPT-6（選び直す）" }));
  await user.click(within(screen.getByRole("listbox", { name: "モデル" })).getByText("GPT-6 mini"));
  // GPT-6 mini has no High: its default.
  expect(screen.getByText("送るときに GPT-6 mini・Low に切り替えます")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Effort：Low（送るときに切り替えます）" }));
  const slider = await screen.findByRole("slider");
  expect(slider.getAttribute("aria-valuemax")).toBe("1");
  await user.keyboard("{ArrowRight}");
  expect(slider.getAttribute("aria-valuetext")).toBe("Medium");
  await user.keyboard("{Escape}");
  const sent = await send(user, hub, "こんにちは");
  expect(sent).toMatchObject({ agentModel: "gpt-6-mini", agentEffort: "medium" });
  expect(sent).not.toHaveProperty("model");
  expect(sent).not.toHaveProperty("effort");
});

test("an Antigravity model without effort levels shows no effort button", async () => {
  const agy: AgentInfo = {
    status: "available",
    canLaunch: true,
    operations: ["model", "effort", "chat"],
    models: [{ id: "orchestrator", name: "Orchestrator", efforts: [] }],
  };
  const s = chatSession({ agent: "antigravity", model: "orchestrator" });
  await open(machine("m1", [s], { features: ["model", "effort"], agents: { antigravity: agy } }), { pickers: "1" });
  expect(screen.getByRole("button", { name: "モデル：Orchestrator（選び直す）" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
});
