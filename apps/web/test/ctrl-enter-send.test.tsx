// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「Ctrl+Enter で送信する」 of the settings' 「一般」 (the Beta feature ctrl-enter-send, 4rtofl/Gasho.Epic#1035): on, Enter
// adds a line in the chat box and Ctrl+Enter (⌘+Enter) sends; off, and while the feature is not enabled, the box is as
// it was. Kept in this browser's localStorage. The tests run in this order: the setting is kept between them.
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { BETA_FEATURES } from "@/lib/beta";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "ctrl-enter-send",
  name: "Ctrl+Enter で送信する設定",
  description: "",
  epic: "4rtofl/Gasho.Epic#1035",
  status: "trial",
  default: false,
  requires: { web: "1.0.0" },
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (enabled: boolean) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });
const managed = () => machine("m", [session("s")]);

const sidebar = () => screen.getByRole("navigation", { name: "メニュー" });
const rows = () =>
  within(sidebar())
    .getAllByRole("button")
    .map((b) => b.textContent ?? "");
const toggle = () => screen.getByRole("switch", { name: "Ctrl+Enter で送信する" });

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
const text = () => editor().state.doc.toString();
function write(value: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: value }, selection: { anchor: value.length } }));
}
const press = (init: KeyboardEventInit & { keyCode?: number }) => act(() => void fireEvent.keyDown(editor().contentDOM, { key: "Enter", ...init }));

beforeEach(() => {
  // A computer: Enter sends while the setting is off.
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => (query === "(pointer: fine)" ? { ...media(query), matches: true, media: query } : media(query)));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("the screen tells the Gasho server it knows ctrl-enter-send", () => {
  expect(BETA_FEATURES).toContain("ctrl-enter-send");
});

test("with the feature, 「一般」 comes first, says the setting is off, and its switch turns it on in this browser", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  await connectHub({ machines: [managed()], beta: beta(true) });

  expect(screen.getByRole("heading", { level: 1, name: "一般" }).parentElement?.textContent).toContain("このブラウザだけ");
  expect(rows().findIndex((r) => r.startsWith("一般"))).toBeLessThan(rows().findIndex((r) => r.startsWith("表示")));
  expect(within(sidebar()).getByRole("button", { name: /^一般/ }).textContent).toContain("Ctrl+Enter で送信 オフ");
  expect(screen.getByText(/オンのときは、入力欄で Enter は改行になり、Ctrl\+Enter（macOS は ⌘\+Enter）で送信します。/)).toBeTruthy();
  expect(toggle().getAttribute("aria-checked")).toBe("false");

  await user.click(toggle());
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(localStorage.getItem("gasho.ctrlEnterSend")).toBe("1");
  expect(within(sidebar()).getByRole("button", { name: /^一般/ }).textContent).toContain("Ctrl+Enter で送信 オン");
});

test("on, Enter adds a line, Ctrl+Enter and ⌘+Enter send, and an Enter that ends a conversion sends nothing", async () => {
  const hub = await connectHub({ machines: [managed()], beta: beta(true) });
  render(<SessionView machine="m" sessionId="s" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const sent = () => hub.commands().filter((c) => c.type === "session.input");
  // The hint under the box says so.
  expect(screen.getByText("Ctrl（⌘）＋Enter で送信、Enter で改行。Esc で返答を止めます。")).toBeTruthy();
  expect(screen.getByText(/で改行/, { selector: "p:not(.sr-only)" }).textContent).toMatch(/Ctrl\s*↵\s*で送信\s*↵\s*で改行/);

  write("1 行目");
  press({});
  expect(text()).toBe("1 行目\n");
  press({ ctrlKey: true, isComposing: true });
  press({ ctrlKey: true, keyCode: 229 });
  expect(sent()).toHaveLength(0);

  press({ ctrlKey: true });
  await waitFor(() => expect(sent().at(-1)).toMatchObject({ text: "1 行目" }));
  await hub.answer({ ok: true });
  await waitFor(() => expect(text()).toBe(""));

  write("2 行目");
  press({ metaKey: true });
  await waitFor(() => expect(sent().at(-1)).toMatchObject({ text: "2 行目" }));
  expect(sent()).toHaveLength(2);
});

test("without the feature, there is no 「一般」, and Enter sends even with the setting left on", async () => {
  expect(localStorage.getItem("gasho.ctrlEnterSend")).toBe("1");
  location.hash = "#/settings";
  render(<App />);
  const hub = await connectHub({ machines: [managed()], beta: beta(false) });
  expect(rows().some((r) => r.startsWith("一般"))).toBe(false);
  expect(screen.getByRole("heading", { level: 1, name: "表示" })).toBeTruthy();

  act(() => {
    location.hash = "#/s/m/s";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await screen.findByRole("textbox", { name: "メッセージ" });
  write("送る");
  press({});
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "送る" }));
});

test("turned off, Enter sends and Shift+Enter adds a line, as before", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings/general";
  render(<App />);
  const hub = await connectHub({ machines: [managed()], beta: beta(true) });
  await user.click(toggle());
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(localStorage.getItem("gasho.ctrlEnterSend")).toBe("0");

  act(() => {
    location.hash = "#/s/m/s";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await screen.findByRole("textbox", { name: "メッセージ" });
  expect(screen.getByText("Enter で送信、Shift＋Enter で改行。Esc で返答を止めます。")).toBeTruthy();
  write("1 行目");
  press({ shiftKey: true });
  expect(text()).toBe("1 行目\n");
  press({});
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "1 行目" }));
});
