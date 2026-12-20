// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The models Claude Code offers each account (modelCatalog, the Beta feature model-catalog, 4rtofl/Gasho.Epic#1159) in
// the session screen's chat box, the SDK's MessageInput and the settings' default model: Mythos 5.2 among the first,
// the others under 「その他のモデル」, the effort levels and fast mode of the model picked; and the five of /model's
// picker while the feature is off or no list came.
import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, InputFeature, MachineInfo, PluginInfo, ServerInfo, SessionInfo } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { BETA_FEATURES } from "@/lib/beta";
import { PluginPageView } from "@/plugins/parts";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";
import { CATALOG } from "./model-catalog-fixture";

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#1159",
  status: "trial",
  default: false,
  requires: { web: "1.0.0" },
  on: true,
  chosen: true,
  enabled: true,
  missing: [],
});
/** The Beta features enabled: model-catalog, and prompt-tools for fast mode. */
const beta = (...ids: string[]) => ({ channel: "beta" as const, features: ids.map(feature), concluded: [] });

const FEATURES: InputFeature[] = ["model", "effort", "ultracode", "fast", "files"];
const MODELS = [
  { id: "default" as const, name: "Opus 5.5" },
  { id: "opus" as const, name: "Opus 5.5" },
  { id: "fable" as const, name: "Fable 5.2" },
  { id: "sonnet" as const, name: "Sonnet 5.5" },
  { id: "haiku" as const, name: "Haiku 5.5" },
];
const WITHOUT_MYTHOS = CATALOG.filter((m) => !m.displayName.startsWith("Mythos"));
const claudeMachine = (s: Partial<SessionInfo> = {}, extra: Partial<MachineInfo> = {}) =>
  machine("m", [session(id, { model: "Opus 5.5", effort: "high", ...s })], {
    features: FEATURES,
    models: MODELS,
    modelsAt: Date.now(),
    modelCatalog: CATALOG,
    ...extra,
  });

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}
// What is picked is kept per session while Gasho is open (lib/drafts): each test has a session of its own.
let sessions = 0;
let id = "s0";
beforeEach(() => {
  id = `s${++sessions}`;
});
const view = () => render(<SessionView machine="m" sessionId={id} onSessionAction={() => {}} onAskTrust={() => {}} />);
const modelButton = () => screen.getByRole("button", { name: /^モデル：/ });
/** The names of the options of the list open now (the first line of each). */
const optionNames = (list: HTMLElement) => within(list).getAllByRole("option").map((o) => o.querySelector("span span span")?.textContent ?? o.textContent);

async function sendText(user: ReturnType<typeof userEvent.setup>, hub: Awaited<ReturnType<typeof connectHub>>, text: string) {
  write(text);
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text }));
  return hub.commands().at(-1);
}

test("the screen tells the Gasho server it knows model-catalog", () => {
  expect(BETA_FEATURES).toContain("model-catalog");
});

test("the chat box lists the models Claude Code does not put among the others, Mythos 5.2 with them, and 「その他のモデル」 last", async () => {
  await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  const list = screen.getByRole("listbox", { name: "モデル" });
  expect(optionNames(list)).toEqual(["既定（Opus 5.5）", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Mythos 5.2", "その他のモデル"]);
  // The session's model is marked.
  expect(within(list).getByRole("option", { name: /^Opus 5\.5/ }).textContent).toContain("いま");
});

test("「その他のモデル」 opens the rest in Claude Code's order, 戻る goes back, and the one picked there is sent as its value", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  const more = screen.getByRole("listbox", { name: "その他のモデル" });
  expect(optionNames(more)).toEqual(["戻る", "Fable 5.1", "Haiku 4.5", "Sonnet 5", "Opus 5", "Fable 5", "Opus 4.8", "Opus 4.7", "Opus 4.6", "Mythos 5.1"]);
  await user.click(within(more).getByRole("option", { name: /^戻る/ }));
  expect(screen.getByRole("listbox", { name: "モデル" })).toBeTruthy();

  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  await user.click(screen.getByRole("option", { name: /^Opus 4\.8/ }));
  expect(modelButton().getAttribute("aria-label")).toMatch(/^モデル：Opus 4\.8/);
  expect(await sendText(user, hub, "前の版で")).toMatchObject({ model: "claude-opus-4-8" });
  await hub.answer({ ok: true });

  // Once the session runs on it, it is the one marked, and 「その他のモデル」 says it is picked in there.
  await hub.say({ type: "machine", machine: claudeMachine({ model: "Opus 4.8" }) });
  expect(await screen.findByRole("button", { name: "モデル：Opus 4.8（選び直す）" })).toBeTruthy();
  await user.click(modelButton());
  expect(screen.getByRole("option", { name: /^その他のモデル/ }).textContent).toContain("Opus 4.8");
});

test("the keyboard opens 「その他のモデル」 and goes back from it", async () => {
  await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  await user.keyboard("{End}{Enter}");
  expect(screen.getByRole("listbox", { name: "その他のモデル" })).toBeTruthy();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("listbox", { name: "モデル" })).toBeTruthy();
  await user.keyboard("{End}{ArrowRight}");
  expect(screen.getByRole("listbox", { name: "その他のモデル" })).toBeTruthy();
});

test("Mythos 5.2 picked from the first models is sent as its value, and a session on it is shown on it", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  await user.click(screen.getByRole("option", { name: /^Mythos 5\.2/ }));
  expect(await sendText(user, hub, "Mythos で")).toMatchObject({ model: "claude-mythos-5-2" });
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: claudeMachine({ model: "Mythos 5.2" }) });
  expect(await screen.findByRole("button", { name: "モデル：Mythos 5.2（選び直す）" })).toBeTruthy();
});

test("the effort menu has the levels of the model picked, and none for a model that takes none", async () => {
  await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /^Effort：/ }));
  expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual([
    expect.stringContaining("Low"),
    expect.stringContaining("Medium"),
    expect.stringContaining("High"),
    expect.stringContaining("xHigh"),
    expect.stringContaining("Max"),
  ]);
  await user.keyboard("{Escape}");

  await user.click(modelButton());
  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  await user.click(screen.getByRole("option", { name: /^Opus 4\.6/ }));
  await user.click(screen.getByRole("button", { name: /^Effort：/ }));
  expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent?.match(/^\w+/)?.[0])).toEqual(["Low", "Medium", "High", "Max"]);
  await user.keyboard("{Escape}");

  await user.click(modelButton());
  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  await user.click(screen.getByRole("option", { name: /^Haiku 4\.5/ }));
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
});

test("fast mode is offered on the models that have it, by the list and not by their names", async () => {
  await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog", "prompt-tools") });
  view();
  const user = userEvent.setup();
  const tools = () => screen.getByRole("button", { name: /^ツール/ });
  const fastItem = () => screen.queryByRole("menuitemcheckbox", { name: /Fast/ });
  const pickModel = async (name: RegExp, more = false) => {
    await user.click(modelButton());
    if (more) await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
    await user.click(screen.getByRole("option", { name }));
  };
  await user.click(tools());
  expect(fastItem()).toBeTruthy();
  await user.keyboard("{Escape}");

  // Opus 4.7 has no fast mode; Mythos 5.2 and Opus 4.8 have.
  await pickModel(/^Opus 4\.7/, true);
  await user.click(tools());
  expect(fastItem()).toBeNull();
  await user.keyboard("{Escape}");
  await pickModel(/^Mythos 5\.2/);
  await user.click(tools());
  expect(fastItem()).toBeTruthy();
  await user.keyboard("{Escape}");
  await pickModel(/^Sonnet 5\.5/);
  await user.click(tools());
  expect(fastItem()).toBeNull();
});

test("a session of another account offers that account's models: no Mythos where it cannot be used", async () => {
  const accounts = {
    claude: {
      accounts: [
        { id: "home", status: "available" as const, default: true, modelCatalog: CATALOG },
        { id: "work", status: "available" as const, default: false, modelCatalog: WITHOUT_MYTHOS },
      ],
    },
  };
  await connectHub({ machines: [claudeMachine({ account: "work" }, { accounts })], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  expect(optionNames(screen.getByRole("listbox", { name: "モデル" }))).toEqual([
    "既定（Opus 5.5）",
    "Opus 5.5",
    "Fable 5.2",
    "Sonnet 5.5",
    "Haiku 5.5",
    "その他のモデル",
  ]);
  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  expect(screen.queryByRole("option", { name: /^Mythos/ })).toBeNull();
});

test("on Pro, the list says whether Fable can be picked", async () => {
  const pro = CATALOG.filter((m) => m.value !== "fable");
  await connectHub({ machines: [claudeMachine({}, { claudeSubscriptionType: "pro", modelCatalog: CATALOG })], beta: beta("model-catalog") });
  const { unmount } = view();
  const user = userEvent.setup();
  await user.click(modelButton());
  expect(screen.getByRole("option", { name: /^Fable 5\.2/ })).toBeTruthy();
  await user.keyboard("{Escape}");
  unmount();

  await connectHub({ machines: [claudeMachine({}, { claudeSubscriptionType: "pro", modelCatalog: pro })], beta: beta("model-catalog") });
  view();
  await user.click(modelButton());
  expect(screen.queryByRole("option", { name: /^Fable 5\.2/ })).toBeNull();
});

test.each([
  ["the Beta feature is off", { modelCatalog: CATALOG }, beta()],
  ["no list came (an older gasho-daemon)", { modelCatalog: undefined }, beta("model-catalog")],
])("the chat box offers the five of /model's picker where %s, and sends none other", async (_, extra, b) => {
  const hub = await connectHub({ machines: [claudeMachine({}, extra)], beta: b });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  const list = screen.getByRole("listbox", { name: "モデル" });
  expect(optionNames(list)).toEqual(["既定（Opus 5.5）", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
  expect(within(list).queryByRole("option", { name: /^その他のモデル/ })).toBeNull();
  await user.click(within(list).getByRole("option", { name: /^Sonnet/ }));
  expect(await sendText(user, hub, "いつもの形で")).toMatchObject({ model: "sonnet" });
});

test("a model picked from the list while the feature was on is not sent once it is off", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta("model-catalog") });
  view();
  const user = userEvent.setup();
  await user.click(modelButton());
  await user.click(screen.getByRole("option", { name: /^Mythos 5\.2/ }));
  await hub.say({ type: "beta", beta: beta() });
  const sent = await sendText(user, hub, "Beta をやめた");
  expect(sent).not.toHaveProperty("model");
});

// The SDK's MessageInput (plugins/message-pickers.tsx).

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

test("a plugin's chat box offers the list without the default, with 「その他のモデル」, and sends the value picked", async () => {
  const chat = session(id, { cwd: `/data/chats/${id}`, profile: "chat", model: "Opus 5.5", effort: "high" });
  const hub = await connectHub({
    machines: [machine("m1", [chat], { profiles: ["chat"], features: FEATURES, models: MODELS, modelCatalog: CATALOG })],
    plugins: [info],
    beta: beta("model-catalog"),
  });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: id, pickers: "1" }} />);
  await screen.findByText("チャットに入力");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "モデル：Opus 5.5（選び直す）" }));
  expect(optionNames(screen.getByRole("listbox", { name: "モデル" }))).toEqual(["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Mythos 5.2", "その他のモデル"]);
  await user.click(screen.getByRole("option", { name: /^その他のモデル/ }));
  await user.click(screen.getByRole("option", { name: /^Fable 5\.1/ }));
  expect(screen.getByText("送るときに Fable 5.1・High に切り替えます")).toBeTruthy();
  write("前の Fable で");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", model: "claude-fable-5-1" }));
});

// The settings' default model.

const server = (extra: Partial<ServerInfo> = {}): ServerInfo => ({
  version: "1.51.0",
  update: { canUpdate: true },
  defaultAgent: "claude",
  defaultModel: "opus",
  defaultEffort: "high",
  agentDefaults: {},
  ...extra,
});

test("the default model is picked from the list's cards, the others behind 「その他のモデル」", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/claude";
  render(<App />);
  const hub = await connectHub({ server: server(), machines: [machine("m1", [], { modelCatalog: CATALOG })], beta: beta("model-catalog") });
  const cards = screen.getByRole("radiogroup", { name: "Claude Code の既定のモデル" });
  expect(within(cards).getAllByRole("radio").map((r) => r.querySelector("span span")?.textContent)).toEqual([
    "既定",
    "Opus 5.5",
    "Fable 5.2",
    "Sonnet 5.5",
    "Haiku 5.5",
    "Mythos 5.2",
  ]);
  expect(screen.queryByRole("radiogroup", { name: "その他のモデル" })).toBeNull();
  await user.click(screen.getByRole("button", { name: /^その他のモデル/ }));
  const more = screen.getByRole("radiogroup", { name: "その他のモデル" });
  expect(within(more).getAllByRole("radio")).toHaveLength(9);
  await user.click(within(more).getByRole("radio", { name: /^Opus 4\.8/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultModel.set", model: "claude-opus-4-8" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: server({ defaultModel: "claude-opus-4-8" }) });
  expect(within(screen.getByRole("radiogroup", { name: "その他のモデル" })).getByRole("radio", { name: /^Opus 4\.8/ }).getAttribute("aria-checked")).toBe("true");
});

test("without the feature, the default model's cards are the five", async () => {
  location.hash = "#/settings/claude";
  render(<App />);
  await connectHub({ server: server(), machines: [machine("m1", [], { modelCatalog: CATALOG })], beta: beta() });
  const cards = screen.getByRole("radiogroup", { name: "Claude Code の既定のモデル" });
  expect(within(cards).getAllByRole("radio")).toHaveLength(5);
  expect(screen.queryByRole("button", { name: /^その他のモデル/ })).toBeNull();
});
