// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentDefault, EffortLevel } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { BackgroundToggle, EffortPicker } from "@/components/session-controls";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";
import { renderCategory } from "./settings-category";

/** The choices of a radio group of the settings, by its name. */
const group = (name: string) => within(screen.getByRole("radiogroup", { name }));
const checked = (radio: HTMLElement) => radio.getAttribute("aria-checked") === "true";

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}

test("the effort picked is told, and the button says it is switched when sending until the session uses it", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const { rerender } = render(<EffortPicker value="medium" current="medium" onChange={onChange} />);
  expect(screen.getByRole("button", { name: "Effort：Medium" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Effort：Medium" }));
  expect(screen.getByRole("menu", { name: "Effort" })).toBeTruthy();
  // The level the session uses now is marked in the menu.
  expect(screen.getByRole("menuitemradio", { name: /Medium.*いま/ })).toBeTruthy();
  await user.click(screen.getByRole("menuitemradio", { name: /^High/ }));
  expect(onChange).toHaveBeenCalledWith("high");

  rerender(<EffortPicker value="high" current="medium" onChange={onChange} />);
  expect(screen.getByRole("button", { name: "Effort：High（送るときに切り替えます）" })).toBeTruthy();
});

test("a touch opens the effort menu on the tap, not when the finger lands (a swipe of the toolbar only scrolls it)", async () => {
  const user = userEvent.setup();
  render(<EffortPicker value="low" current="low" onChange={() => {}} />);
  const button = screen.getByRole("button", { name: "Effort：Low" });

  await user.pointer({ keys: "[TouchA>]", target: button });
  expect(screen.queryByRole("menu")).toBeNull();
  await user.pointer({ keys: "[/TouchA]", target: button });
  expect(screen.getByRole("menu", { name: "Effort" })).toBeTruthy();
});

test("ultracode is turned over in the effort menu, which stays open, and the button says it is on and switched when sending", async () => {
  const user = userEvent.setup();
  const onUltra = vi.fn();
  const { rerender } = render(
    <EffortPicker value="high" current="high" onChange={() => {}} ultracode={{ value: false, current: false, onChange: onUltra }} />,
  );
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  const item = screen.getByRole("menuitemcheckbox", { name: /Ultracode/ });
  expect(item.getAttribute("aria-checked")).toBe("false");
  await user.click(item);
  expect(onUltra).toHaveBeenCalledWith(true);
  // Still open, to pick the effort level after it.
  expect(screen.getByRole("menu", { name: "Effort" })).toBeTruthy();

  rerender(<EffortPicker value="high" current="high" onChange={() => {}} ultracode={{ value: true, current: false, onChange: onUltra }} />);
  expect(screen.getByRole("menuitemcheckbox", { name: /Ultracode.*送るときに切り替えます/ }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("button", { name: "Effort：High・Ultracode オン（送るときに切り替えます）" })).toBeTruthy();
});

test("without ultracode, the effort menu has no ultracode item", async () => {
  const user = userEvent.setup();
  render(<EffortPicker value="low" current="low" onChange={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Effort：Low" }));
  expect(screen.queryByRole("menuitemcheckbox")).toBeNull();
});

test("the background button is there only while something runs, says how many, and shows or hides the list", async () => {
  const user = userEvent.setup();
  const onToggle = vi.fn();
  const { rerender } = render(<BackgroundToggle count={0} open onToggle={onToggle} />);
  expect(screen.queryByRole("button")).toBeNull();

  rerender(<BackgroundToggle count={3} open onToggle={onToggle} />);
  const button = screen.getByRole("button", { name: "バックグラウンドで実行中（3 件）" });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  await user.click(button);
  expect(onToggle).toHaveBeenCalledOnce();
  rerender(<BackgroundToggle count={3} open={false} onToggle={onToggle} />);
  expect(button.getAttribute("aria-pressed")).toBe("false");
});

test("the default effort level is set for every browser from its tabs, by their keys, and back to Claude Code's own", async () => {
  const server = (defaultEffort?: EffortLevel) => ({ version: "0.15.0", update: { canUpdate: false }, ...(defaultEffort ? { defaultEffort } : {}) });
  const hub = await connectHub({ server: server() });
  renderCategory("claude");
  const user = userEvent.setup();
  const efforts = () => group("Claude Code の既定の Effort");
  expect(checked(efforts().getByRole("radio", { name: "既定" }))).toBe(true);
  expect(screen.getByText("working server の Claude Code の設定（effortLevel）のまま起動します。")).toBeTruthy();

  await user.click(efforts().getByRole("radio", { name: "High" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultEffort.set", effort: "high" });
  await hub.say({ type: "server", server: server("high") });
  expect(checked(efforts().getByRole("radio", { name: "High" }))).toBe(true);
  expect(screen.getByText("じっくり考える")).toBeTruthy();

  await user.keyboard("{ArrowRight}");
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultEffort.set", effort: "xhigh" });

  await user.click(efforts().getByRole("radio", { name: "既定" }));
  const back = hub.sent.at(-1);
  expect(back?.type === "defaultEffort.set" && !("effort" in back)).toBe(true);
});

test("the default model is set for every browser from its cards, and back to Claude Code's own", async () => {
  const server = (defaultModel?: "opus") => ({ version: "0.15.0", update: { canUpdate: false }, ...(defaultModel ? { defaultModel } : {}) });
  const hub = await connectHub({ server: server() });
  renderCategory("claude");
  const user = userEvent.setup();
  const models = () => group("Claude Code の既定のモデル");
  expect(models().getAllByRole("radio").map((r) => r.textContent)).toEqual([
    "既定working server の Claude Code の設定のまま",
    expect.stringMatching(/^Opus/),
    expect.stringMatching(/^Fable/),
    expect.stringMatching(/^Sonnet/),
    expect.stringMatching(/^Haiku/),
  ]);
  expect(checked(models().getByRole("radio", { name: /^既定/ }))).toBe(true);

  await user.click(models().getByRole("radio", { name: /^Opus/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultModel.set", model: "opus" });
  await hub.say({ type: "server", server: server("opus") });
  expect(checked(models().getByRole("radio", { name: /^Opus/ }))).toBe(true);

  await user.click(models().getByRole("radio", { name: /^既定/ }));
  const back = hub.sent.at(-1);
  expect(back?.type === "defaultModel.set" && !("model" in back)).toBe(true);
});

test("the shared default explains Fable's fallback when any working server is on Pro", async () => {
  const pro = machine("pro", [], { claudeSubscriptionType: "pro" });
  const hub = await connectHub({
    machines: [pro],
    server: { version: "0.15.0", update: { canUpdate: false }, defaultModel: "fable" },
  });
  renderCategory("claude");
  const user = userEvent.setup();
  const note = "Pro プランの working server では Fable を使えません。既定のモデルが Fable でも、Claude Code の既定のモデルで起動します。";
  const models = () => group("Claude Code の既定のモデル");
  expect(screen.getByText(note)).toBeTruthy();
  // The saved Fable, which cannot be picked again, and none of the models offered.
  const fable = models().getByRole<HTMLButtonElement>("radio", { name: /^Fable/ });
  expect(fable.textContent).toBe("FablePro プランでは使えません");
  expect(fable.disabled).toBe(true);
  expect(checked(fable)).toBe(true);
  expect(models().getAllByRole("radio").filter(checked)).toHaveLength(1);
  await user.click(models().getByRole("radio", { name: /^既定/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "defaultModel.set" });

  await hub.say({ type: "machine", machine: machine("unknown") });
  expect(screen.getByText(note)).toBeTruthy();
  const offered = models().getByRole<HTMLButtonElement>("radio", { name: /^Fable/ });
  expect(offered.disabled).toBe(false);
  expect(checked(offered)).toBe(true);

  await hub.say({ type: "machine", machine: { ...pro, claudeSubscriptionType: "max" } });
  expect(screen.queryByText(note)).toBeNull();
});

test("the session picker hides Fable on Pro with or without a catalog and ignores a pending Fable pick", async () => {
  const m = machine("picker", [session("s", { model: "Sonnet 5.5" })], { features: ["model"] });
  const hub = await connectHub({ machines: [m] });
  render(<SessionView machine={m.id} sessionId="s" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /^モデル：Sonnet/ }));
  await user.click(screen.getByRole("option", { name: /^Fable/ }));
  expect(screen.getByRole("button", { name: /^モデル：Fable/ })).toBeTruthy();

  const pro = { ...m, claudeSubscriptionType: "pro" };
  await hub.say({ type: "machine", machine: pro });
  await user.click(screen.getByRole("button", { name: /^モデル：Sonnet/ }));
  expect(screen.getByRole("listbox", { name: "モデル" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: /^Fable/ })).toBeNull();

  await hub.say({ type: "machine", machine: { ...pro, models: [{ id: "sonnet", name: "Sonnet 5.5" }, { id: "fable", name: "Fable 5.2" }] } });
  expect(screen.queryByRole("option", { name: /^Fable/ })).toBeNull();
  write("続けて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "続けて" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("model");
  await hub.answer({ ok: true });
});

test("a session already using Fable on Pro still shows its current model", async () => {
  const m = machine("current", [session("s", { model: "Fable 5.2" })], { features: ["model"], claudeSubscriptionType: "pro" });
  await connectHub({ machines: [m] });
  render(<SessionView machine={m.id} sessionId="s" onSessionAction={() => {}} onAskTrust={() => {}} />);
  await userEvent.setup().click(screen.getByRole("button", { name: /^モデル：Fable 5.2/ }));
  expect(screen.getByRole("option", { name: /^Fable 5.2.*いま/ })).toBeTruthy();
});

const CODEX_MODELS = [
  { id: "gpt-a", name: "GPT-A", efforts: ["low", "high"], defaultEffort: "low" },
  { id: "gpt-b", name: "GPT-B", efforts: ["medium", "ultra"], defaultEffort: "medium" },
];
const codexMachine = (operations: ("model" | "effort")[], models?: typeof CODEX_MODELS) =>
  machine("codex", [session("c", { agent: "codex", model: "gpt-a", agentEffort: "high" })], {
    features: ["model", "effort", "ultracode", "files"],
    agents: { codex: { status: "available", canLaunch: true, operations, ...(models ? { models } : {}) } },
  });

test("a session of Codex picks among Codex's models, and only the effort levels of the model its next reply runs on", async () => {
  const hub = await connectHub({ machines: [codexMachine(["model", "effort"], CODEX_MODELS)] });
  render(<SessionView machine="codex" sessionId="c" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /^モデル：GPT-A/ }));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringMatching(/^GPT-A.*いま/), expect.stringMatching(/^GPT-B/)]);
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([expect.stringMatching(/^Low/), expect.stringMatching(/^High.*いま/)]);
  await user.keyboard("{Escape}");

  // A model without the session's effort level: its default is switched to with it.
  await user.click(screen.getByRole("button", { name: /^モデル：GPT-A/ }));
  await user.click(screen.getByRole("option", { name: /^GPT-B/ }));
  expect(screen.getByRole("button", { name: "Effort：Medium（送るときに切り替えます）" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /^Effort：Medium/ }));
  expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([expect.stringMatching(/^Medium/), expect.stringMatching(/^Ultra/)]);
  await user.click(screen.getByRole("menuitemradio", { name: /^Ultra/ }));
  write("続けて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", agentModel: "gpt-b", agentEffort: "ultra" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("model");
  expect(hub.commands().at(-1)).not.toHaveProperty("effort");
  await hub.answer({ ok: true });
});

test.each([
  ["gasho-daemon does not list Codex's models", []],
  // A Gasho server older than gasho-daemon leaves the list out: Claude Code's are not shown in its place.
  ["the list of Codex's models does not come through", ["model", "effort"]],
] as const)("a session of Codex shows no model or effort level to pick where %s", async (_, operations) => {
  await connectHub({ machines: [codexMachine([...operations])] });
  render(<SessionView machine="codex" sessionId="c" onSessionAction={() => {}} onAskTrust={() => {}} />);
  expect(screen.getByRole("textbox", { name: "メッセージ" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^モデル：/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Effort：/ })).toBeNull();
});

const codexServer = (codex?: AgentDefault) => ({ version: "0.15.0", update: { canUpdate: false }, agentDefaults: codex ? { codex } : {} });

test("Codex's default model and effort level are picked from Codex's lists, and saved ones no list has say why they go unused", async () => {
  const hub = await connectHub({ machines: [codexMachine(["model", "effort"], CODEX_MODELS)], server: codexServer() });
  renderCategory("codex");
  const user = userEvent.setup();
  const models = () => group("Codex の既定のモデル");
  const efforts = () => group("Codex の既定の Effort");
  expect(models().getAllByRole("radio").map((r) => r.textContent)).toEqual(["既定working server の Codex の設定のまま", "GPT-A", "GPT-B"]);
  // Codex's own model may be any: the levels of every model listed.
  expect(efforts().getAllByRole("radio").map((r) => r.textContent)).toEqual(["既定", ...["Low", "High", "Medium", "Ultra"].map((n) => expect.stringContaining(n))]);

  await user.click(models().getByRole("radio", { name: "GPT-B" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", agent: "codex", field: "model", value: "gpt-b" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: codexServer({ model: "gpt-b" }) });
  expect(efforts().queryByRole("radio", { name: "High" })).toBeNull();
  await user.click(efforts().getByRole("radio", { name: "Ultra" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", agent: "codex", field: "effort", value: "ultra" });
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: codexServer({ model: "gpt-b", effort: "ultra" }) });

  // A model without the saved level: the level goes back to Codex's own, rather than being left out at each launch.
  await user.click(models().getByRole("radio", { name: "GPT-A" }));
  await hub.answer({ ok: true });
  await waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "agentDefault.set", field: "effort" }));
  expect(hub.sent.at(-1)).not.toHaveProperty("value");

  await hub.say({ type: "server", server: codexServer({ model: "gpt-gone", effort: "max" }) });
  expect(checked(models().getByRole("radio", { name: /^gpt-gone/ }))).toBe(true);
  expect(checked(efforts().getByRole("radio", { name: "Max" }))).toBe(true);
  expect(screen.getByText("既定のモデル「gpt-gone」は、どの working server の Codex の一覧にもありません。起動では使わず、Codex の既定のモデルで始めます。")).toBeTruthy();
  expect(screen.getByText("既定の Effort「max」は、Codex のどのモデルでも選べません。起動では使わず、Codex の既定の Effort で始めます。")).toBeTruthy();
});

test("Codex's defaults wait for a list of Codex's models, and are not offered by a Gasho server that does not keep them", async () => {
  const hub = await connectHub({ machines: [codexMachine([])], server: codexServer({ model: "gpt-a" }) });
  renderCategory("codex");
  expect(screen.getByText("Codex のセッションを開くと、Codex のモデルの一覧から選べます。")).toBeTruthy();
  const models = () => group("Codex の既定のモデル");
  expect(models().getAllByRole("radio").map((r) => r.textContent)).toEqual(["既定working server の Codex の設定のまま", "gpt-a一覧にありません"]);
  expect(checked(models().getByRole("radio", { name: /^gpt-a/ }))).toBe(true);
  // Nothing to say until a list tells.
  expect(screen.queryByText(/一覧にもありません/)).toBeNull();

  await hub.say({ type: "server", server: { version: "0.15.0", update: { canUpdate: false } } });
  expect(screen.queryByRole("radiogroup", { name: "Codex の既定のモデル" })).toBeNull();
});
