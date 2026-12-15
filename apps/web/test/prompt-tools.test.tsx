// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The button of tools beside the effort level in a session's chat box (the Beta feature prompt-tools,
// 4rtofl/Gasho.Epic#780): ultracode and fast mode as switches in its menu, switched when the next message is sent; fast
// mode only where the working server switches it and not on Sonnet or Haiku; Off, the chat box as it was.
import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, InputFeature, MachineInfo, SessionInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { ToolsPicker } from "@/components/session-controls";
import { BETA_FEATURES } from "@/lib/beta";
import { HomeView, operationText } from "@/views/home";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "prompt-tools",
  name: "入力欄のツールのボタン（Ultracode と Fast）",
  description: "",
  epic: "4rtofl/Gasho.Epic#780",
  status: "trial",
  default: false,
  requires: { web: "1.0.0" },
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (enabled = true) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });

const FEATURES: InputFeature[] = ["model", "effort", "ultracode", "fast", "files"];
const MODELS = [
  { id: "default" as const, name: "Opus 5.5" },
  { id: "opus" as const, name: "Opus 5.5" },
  { id: "fable" as const, name: "Fable 5.2" },
  { id: "sonnet" as const, name: "Sonnet 5.5" },
  { id: "haiku" as const, name: "Haiku 5.5" },
];
const claudeMachine = (s: Partial<SessionInfo> = {}, extra: Partial<MachineInfo> = {}) =>
  machine("m", [session("s", { model: "Opus 5.5", effort: "high", ...s })], { features: FEATURES, models: MODELS, ...extra });

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}
const view = () => render(<SessionView machine="m" sessionId="s" onSessionAction={() => {}} onAskTrust={() => {}} />);
const tools = () => screen.getByRole("button", { name: /^ツール/ });
const item = (name: "Ultracode" | "Fast") => screen.getByRole("menuitemcheckbox", { name: new RegExp(name) });
const checked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";

test("the screen tells the Gasho server it knows prompt-tools", () => {
  expect(BETA_FEATURES).toContain("prompt-tools");
});

test("the tools menu turns ultracode and fast mode over, stays open, and the button says which are on and that they are switched when sending", async () => {
  const user = userEvent.setup();
  const onUltra = vi.fn();
  const onFast = vi.fn();
  const { rerender } = render(
    <ToolsPicker ultracode={{ value: false, current: false, onChange: onUltra }} fast={{ value: false, current: false, onChange: onFast }} />,
  );
  await user.click(screen.getByRole("button", { name: "ツール" }));
  expect(screen.getByRole("menu", { name: "ツール" })).toBeTruthy();
  expect(screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent)).toEqual([
    expect.stringMatching(/^Ultracode.*このセッションだけ/),
    expect.stringMatching(/^Fast.*このセッションだけ.*使用量のクレジット/),
  ]);
  await user.click(item("Fast"));
  expect(onFast).toHaveBeenCalledWith(true);
  await user.click(item("Ultracode"));
  expect(onUltra).toHaveBeenCalledWith(true);
  // Still open, to turn the other over.
  expect(screen.getByRole("menu", { name: "ツール" })).toBeTruthy();

  rerender(<ToolsPicker ultracode={{ value: true, current: false, onChange: onUltra }} fast={{ value: true, current: false, onChange: onFast }} />);
  expect(screen.getByRole("button", { name: "ツール：Ultracode・Fast オン（送るときに切り替えます）" })).toBeTruthy();
  expect(checked(item("Fast"))).toBe(true);
  expect(item("Fast").textContent).toContain("送るときに切り替えます");
  expect(document.querySelector("button .bg-amber-400")).toBeTruthy();

  // Once the session uses them: marked as on now, and the dot goes.
  rerender(<ToolsPicker ultracode={{ value: false, current: false, onChange: onUltra }} fast={{ value: true, current: true, onChange: onFast }} />);
  expect(screen.getByRole("button", { name: "ツール：Fast オン" })).toBeTruthy();
  expect(item("Fast").textContent).toContain("いまオン");
  expect(item("Ultracode").textContent).not.toContain("いまオン");
  expect(document.querySelector("button .bg-amber-400")).toBeNull();
});

test("a touch opens the tools menu on the tap, and without ultracode or fast mode there is no button", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<ToolsPicker ultracode={{ value: false, current: false, onChange: () => {} }} />);
  await user.pointer({ keys: "[TouchA>]", target: tools() });
  expect(screen.queryByRole("menu")).toBeNull();
  await user.pointer({ keys: "[/TouchA]", target: tools() });
  expect(screen.getByRole("menu", { name: "ツール" })).toBeTruthy();
  expect(screen.queryByRole("menuitemcheckbox", { name: /Fast/ })).toBeNull();

  rerender(<ToolsPicker />);
  expect(screen.queryByRole("button", { name: /^ツール/ })).toBeNull();
});

test("with prompt-tools, the button is right of the effort level, the effort menu has no ultracode, and fast mode is sent and shown once on", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta() });
  view();
  const user = userEvent.setup();
  const effort = screen.getByRole("button", { name: /^Effort：/ });
  expect(effort.nextElementSibling).toBe(tools());
  await user.click(effort);
  expect(screen.queryByRole("menuitemcheckbox")).toBeNull();
  await user.keyboard("{Escape}");

  await user.click(tools());
  await user.click(item("Fast"));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: "ツール：Fast オン（送るときに切り替えます）" })).toBeTruthy();
  write("速く続けて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "速く続けて", fast: true }));
  expect(hub.commands().at(-1)).not.toHaveProperty("ultracode");
  await hub.answer({ ok: true });

  await hub.say({ type: "machine", machine: claudeMachine({ fast: true }) });
  expect(screen.getByRole("button", { name: "ツール：Fast オン" })).toBeTruthy();
  await user.click(tools());
  expect(item("Fast").textContent).toContain("いまオン");
  expect(checked(item("Fast"))).toBe(true);
});

test("fast mode the working server could not switch is dropped, and ultracode picked with it stays", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta() });
  view();
  const user = userEvent.setup();
  await user.click(tools());
  await user.click(item("Ultracode"));
  await user.click(item("Fast"));
  await user.keyboard("{Escape}");
  write("両方で");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", ultracode: true, fast: true }));
  await hub.answer({ ok: true, unapplied: ["fast"], warning: "Fast を切り替えられませんでした" });

  expect(await screen.findByText("Fast を切り替えられませんでした")).toBeTruthy();
  expect(screen.getByRole("button", { name: "ツール：Ultracode オン（送るときに切り替えます）" })).toBeTruthy();
  await user.click(tools());
  expect(checked(item("Fast"))).toBe(false);
  expect(checked(item("Ultracode"))).toBe(true);
});

test.each([
  ["the session runs on Sonnet", { model: "Sonnet 5.5" }],
  ["the session runs on Haiku", { model: "Haiku 5.5" }],
  ["the default stands for Sonnet", { model: "Sonnet 5.5 (default)" }],
])("fast mode is not offered where %s", async (_, s) => {
  await connectHub({ machines: [claudeMachine(s)], beta: beta() });
  view();
  await userEvent.setup().click(tools());
  expect(item("Ultracode")).toBeTruthy();
  expect(screen.queryByRole("menuitemcheckbox", { name: /Fast/ })).toBeNull();
});

test("picking Sonnet or Haiku takes fast mode away, and fast mode picked before is not sent", async () => {
  const hub = await connectHub({ machines: [claudeMachine()], beta: beta() });
  view();
  const user = userEvent.setup();
  await user.click(tools());
  await user.click(item("Fast"));
  await user.keyboard("{Escape}");

  for (const model of ["Haiku", "Sonnet"]) {
    await user.click(screen.getByRole("button", { name: /^モデル：/ }));
    await user.click(screen.getByRole("option", { name: new RegExp(`^${model}`) }));
    await user.click(tools());
    expect(screen.queryByRole("menuitemcheckbox", { name: /Fast/ })).toBeNull();
    await user.keyboard("{Escape}");
  }
  write("Sonnet で");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", model: "sonnet" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("fast");
  await hub.answer({ ok: true });

  // Back on Opus, the switch is there again.
  await user.click(screen.getByRole("button", { name: /^モデル：/ }));
  await user.click(screen.getByRole("option", { name: /^Opus/ }));
  await user.click(tools());
  expect(item("Fast")).toBeTruthy();
});

test.each([
  ["the working server does not switch it (an older gasho-daemon)", ["model", "effort", "ultracode", "files"] as InputFeature[], undefined],
  ["Claude Code's operations do not list it", FEATURES, ["model", "effort", "ultracode", "files"] as const],
])("fast mode is neither offered nor sent where %s", async (_, features, operations) => {
  const m = claudeMachine(
    {},
    { features, ...(operations ? { agents: { claude: { status: "available", canLaunch: true, operations: [...operations] } } } : {}) },
  );
  const hub = await connectHub({ machines: [m], beta: beta() });
  view();
  const user = userEvent.setup();
  await user.click(tools());
  expect(item("Ultracode")).toBeTruthy();
  expect(screen.queryByRole("menuitemcheckbox", { name: /Fast/ })).toBeNull();
  await user.keyboard("{Escape}");
  write("続けて");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "続けて" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("fast");
  await hub.answer({ ok: true });
});

test("without prompt-tools, the chat box is as it was: ultracode in the effort menu, no button of tools, no fast mode", async () => {
  // Off, and a Gasho server that does not tell of it.
  for (const b of [beta(false), undefined]) {
    const hub = await connectHub({ machines: [claudeMachine({ fast: true })], ...(b ? { beta: b } : {}) });
    const { unmount } = view();
    const user = userEvent.setup();
    expect(screen.queryByRole("button", { name: /^ツール/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Effort：/ }));
    expect(screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent)).toEqual([expect.stringMatching(/^Ultracode/)]);
    // Turned on, or back off on the second round (what is picked is kept while Gasho is open).
    await user.click(item("Ultracode"));
    const on = checked(item("Ultracode"));
    await user.keyboard("{Escape}");
    write("いつもどおり");
    await user.click(screen.getByRole("button", { name: "送信" }));
    await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "いつもどおり" }));
    if (on) expect(hub.commands().at(-1)).toMatchObject({ ultracode: true });
    expect(hub.commands().at(-1)).not.toHaveProperty("fast");
    await hub.answer({ ok: true });
    unmount();
  }
});

test("the home screen's card says Fast while it is on, with prompt-tools", async () => {
  const m = machine("m", [session("s", { name: "速いセッション", ultracode: true, fast: true, lastActivityAt: Date.now() })]);
  for (const [b, shown] of [[beta(), true], [beta(false), false]] as const) {
    await connectHub({ machines: [m], beta: b });
    const { unmount } = render(<HomeView />);
    const card = await screen.findByRole("button", { name: /速いセッション/ });
    expect(within(card).getByText("Ultracode")).toBeTruthy();
    expect(within(card).queryByText("Fast") !== null).toBe(shown);
    unmount();
  }
});

test("a record of an input says its text without what was switched with it, fast mode as the rest", () => {
  const text = operationText({ machine: "m", sessionId: "s", event: "Gasho:session.input", at: 0, summary: "続けて [effort: high] [ultracode: on] [fast: on]" });
  expect(text).toBe("続けて");
});
