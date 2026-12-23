// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The SDK's Terminal and useTerminalEnd (plugin API 1.22), in a plugin's panel, against the stand-in for gasho-hub.
// xterm.js does not draw in the test DOM: terminal-view.ts is replaced by a view that keeps what it was given.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ClientToHub, PluginInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { PluginPanelView } from "@/plugins/parts";
import { inTerminal } from "@/lib/text-input";
import { OLD_DAEMON } from "@/plugins/terminal";
import { connectHub, machine, session, type Hub } from "./hub";

const views = vi.hoisted(() => [] as { written: [string, boolean][]; type: (data: string) => void; disposed: boolean; cursorPrefix: string }[]);

/** Whether terminal-view.ts cannot be loaded, as while the network is down. */
const loads = vi.hoisted(() => ({ fail: false }));

vi.mock("@/plugins/terminal-view", () => (loads.fail ? Promise.reject(new Error("offline")) : {
  createTerminalView: () => {
    let typed: (data: string) => void = () => {};
    const v = { written: [] as [string, boolean][], type: (d: string) => typed(d), disposed: false, cursorPrefix: "\x1b[" };
    views.push(v);
    return {
      cols: 100,
      rows: 30,
      get cursorPrefix() {
        return v.cursorPrefix;
      },
      write: (data: string, reset: boolean) => v.written.push([data, reset]),
      fit: () => undefined,
      focus: () => {},
      onData: (l: (data: string) => void) => {
        typed = l;
      },
      dispose: () => {
        v.disposed = true;
      },
    };
  },
}));

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  views.length = 0;
});

const info = (permissions: PluginInfo["manifest"]["permissions"] = ["terminal"]): PluginInfo => ({
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.22", web: { js: "web.js" }, permissions },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
});
const m1 = machine("m1", [session("s1")], { canTerminal: true });
const panel = <PluginPanelView machine="m1" sessionId="s1" panel={{ kind: "plugin", plugin: "notes", id: "shell", params: {} }} docked onClose={() => {}} />;

const sentOf = <K extends ClientToHub["type"]>(hub: Hub, type: K) => hub.sent.filter((m) => m.type === type) as Extract<ClientToHub, { type: K }>[];

const asked = (hub: Hub) =>
  waitFor(() => {
    const m = sentOf(hub, "terminal.open")[0];
    if (!m) throw new Error("not opened yet");
    return m;
  });

async function opened(hub: Hub) {
  const open = await asked(hub);
  await hub.say({ type: "terminal.opened", requestId: open.requestId, machine: "m1", terminal: "T1" });
  return open;
}

// The first of the file: terminal-view.ts, once loaded, is kept as long as the page.
test("a terminal that could not be loaded says so, and one opened after that is loaded again", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  loads.fail = true;
  render(panel);
  const failed = /^ターミナルを読み込めませんでした：/;
  expect(await screen.findByText(failed)).toBeTruthy();
  expect(sentOf(hub, "terminal.open")).toEqual([]);

  loads.fail = false;
  render(panel);
  await opened(hub);
  expect(sentOf(hub, "terminal.open")).toHaveLength(1);
  // The panel left open since: its terminal opens in place of the error once its working server is back.
  expect(screen.getAllByText(failed)).toHaveLength(1);
  await hub.say({ type: "machine", machine: { ...m1, connected: false } });
  await hub.say({ type: "machine", machine: m1 });
  await waitFor(() => expect(sentOf(hub, "terminal.open")).toHaveLength(3));
  expect(screen.queryByText(failed)).toBeNull();
});

test("the terminal opens the session's at its size, draws what it writes, and sends the keys typed", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(panel);
  const open = await opened(hub);
  expect(open).toEqual({ type: "terminal.open", requestId: open.requestId, plugin: "notes", machine: "m1", sessionId: "s1", cols: 100, rows: 30 });
  await hub.say({ type: "terminal.output", terminal: "T1", data: "\x1b[2J$ ", reset: true });
  expect(views[0]!.written).toEqual([["\x1b[2J$ ", true]]);
  views[0]!.type("ls\r");
  expect(sentOf(hub, "terminal.input")).toEqual([{ type: "terminal.input", terminal: "T1", data: "ls\r" }]);
  // On a computer, no row of keys.
  expect(screen.queryByRole("toolbar", { name: "ターミナルのキー" })).toBeNull();
});

test("「終了」 ends the shell; its exit shows, with 「開き直す」, and the panel closing detaches", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  const { unmount } = render(panel);
  await opened(hub);
  await userEvent.click(await screen.findByRole("button", { name: "終了" }));
  expect(sentOf(hub, "terminal.end")).toEqual([{ type: "terminal.end", terminal: "T1" }]);
  await screen.findByText("終了しました");
  await hub.say({ type: "terminal.exit", terminal: "T1", code: 0 });
  expect(screen.getByText("シェルが終了しました（終了コード 0）。")).toBeTruthy();
  expect(screen.getByText("終わった 0")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "開き直す" }));
  expect(sentOf(hub, "terminal.open").length).toBe(2);
  await hub.say({ type: "terminal.opened", requestId: sentOf(hub, "terminal.open")[1]!.requestId, machine: "m1", terminal: "T2" });
  unmount();
  expect(sentOf(hub, "terminal.close")).toEqual([{ type: "terminal.close", terminal: "T2" }]);
  expect(views.every((v) => v.disposed)).toBe(true);
});

test("「終了」 without an open terminal says so", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(panel);
  await waitFor(() => expect(sentOf(hub, "terminal.open").length).toBe(1));
  await userEvent.click(await screen.findByRole("button", { name: "終了" }));
  expect(await screen.findByText("このセッションのターミナルは開いていません。")).toBeTruthy();
  expect(sentOf(hub, "terminal.end")).toEqual([]);
});

test("why the Gasho server did not open it shows", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(panel);
  const open = await asked(hub);
  await hub.say({ type: "terminal.opened", requestId: open.requestId, machine: "m1", error: "開けるターミナルは 8 つまでです。" });
  expect(screen.getByText("開けるターミナルは 8 つまでです。")).toBeTruthy();
  expect(screen.getByRole("button", { name: "開き直す" })).toBeTruthy();
});

test("without the permission \"terminal\", or with a gasho-daemon too old, it says so and opens nothing", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [info([])] });
  const { unmount } = render(panel);
  expect(await screen.findByText("メモ には、ターミナルを開く権限がありません（gasho-plugin.json の permissions）。")).toBeTruthy();
  unmount();
  await hub.say({ type: "plugins", plugins: [info()] });
  await hub.say({ type: "machine", machine: { ...m1, canTerminal: undefined } });
  render(panel);
  expect(await screen.findByText(OLD_DAEMON)).toBeTruthy();
  await hub.say({ type: "machine", machine: { ...m1, connected: false } });
  expect(screen.getByText("working server がオフラインです。")).toBeTruthy();
  expect(sentOf(hub, "terminal.open")).toEqual([]);
  // Once the working server can, it opens.
  await hub.say({ type: "machine", machine: m1 });
  await waitFor(() => expect(sentOf(hub, "terminal.open").length).toBe(1));
});

test("on a phone, the row of keys sends Esc, Tab, the arrows (in the cursor mode of the terminal) and Ctrl with the next key", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(panel);
  await opened(hub);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Esc" }));
  await user.click(screen.getByRole("button", { name: "Tab" }));
  await user.click(screen.getByRole("button", { name: "上" }));
  views[0]!.cursorPrefix = "\x1bO";
  await user.click(screen.getByRole("button", { name: "左" }));
  await user.click(screen.getByRole("button", { name: "|" }));
  const ctrl = screen.getByRole("button", { name: "Ctrl" });
  await user.click(ctrl);
  expect(ctrl.getAttribute("aria-pressed")).toBe("true");
  act(() => views[0]!.type("c"));
  expect(ctrl.getAttribute("aria-pressed")).toBe("false");
  act(() => views[0]!.type("c"));
  expect(sentOf(hub, "terminal.input").map((m) => m.data)).toEqual(["\x1b", "\t", "\x1b[A", "\x1bOD", "|", "\x03", "c"]);
});

test("keys pressed in the terminal stay its own: the panel does not close on its Esc", async () => {
  const onClose = vi.fn();
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  const { container } = render(
    <PluginPanelView machine="m1" sessionId="s1" panel={{ kind: "plugin", plugin: "notes", id: "shell", params: {} }} docked onClose={onClose} />,
  );
  await opened(hub);
  const host = container.querySelector("[data-gasho-terminal]")!;
  host.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(onClose).not.toHaveBeenCalled();
});

test("in the terminal, the screen's shortcuts with Ctrl are left to the shell; those with ⌘ are not", () => {
  const host = document.createElement("div");
  host.setAttribute("data-gasho-terminal", "");
  const textarea = host.appendChild(document.createElement("textarea"));
  document.body.append(host);
  expect(inTerminal(textarea, { metaKey: false })).toBe(true);
  expect(inTerminal(textarea, { metaKey: true })).toBe(false);
  expect(inTerminal(document.body, { metaKey: false })).toBe(false);
  host.remove();
});
