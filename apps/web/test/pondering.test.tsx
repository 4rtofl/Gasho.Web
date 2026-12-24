// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The line at the end of a session's conversation while it works (components/pondering.tsx), drawn from what the Gasho
// server tells the page: the same values on a reloaded page and in another browser, as nothing is kept in the browser.
import { render, screen } from "@testing-library/react";
import type { MachineHookEvent, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { Pondering } from "@/components/pondering";
import { pickPhrase } from "@/lib/pondering/phrases";
import { PluginConversationEnd } from "@/plugins/parts";
import { connectHub, machine, session } from "./hub";
import { daemonKit, hubKit, open, rendersOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

const NOW = 1_731_580_000_000;
const START = NOW - 192_000;
const tokens = (output: number) => ({ input: 0, output, cacheWrite: 0, cacheRead: 0 });
const working = (extra: Partial<SessionInfo> = {}) => session("s1", { status: "busy", work: { startedAt: START, outputTokens: 1000 }, tokens: tokens(13_300), ...extra });
const hook = (event: string, at: number, extra: Partial<MachineHookEvent> = {}): MachineHookEvent => ({ machine: "m1", sessionId: "s1", event, at, ...extra });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  localStorage.clear();
});

test("while the session works, the line shows the star, a phrase, the time and tokens of the work, and the tool running now", async () => {
  const s = working();
  const m = machine("m1", [s]);
  await connectHub({ machines: [m], events: [hook("UserPromptSubmit", START), hook("PreToolUse", NOW - 5000, { toolName: "Bash", summary: "npm   test" })] });
  render(<Pondering machine={m} session={s} />);
  const phrase = pickPhrase(`s1/${START}`);
  expect(screen.getByRole("status").textContent).toBe(`${phrase.text}…`);
  expect(screen.getByText("(3m 12s · ↓ 12k tokens)")).toBeTruthy();
  expect(screen.getByText("Bash(npm test)")).toBeTruthy();
  // The star's ten frames, each a frame later than the last.
  const frames = document.querySelectorAll(".pondering-glyph > span");
  expect(frames).toHaveLength(10);
  expect((frames[1] as HTMLElement).style.animationDelay).toBe("120ms");
  expect(document.querySelector(".pondering-phrase")?.textContent).toBe(`${phrase.text}…`);
  expect(document.querySelector(".pondering-phrase")?.getAttribute("lang")).toBe(phrase.lang);
});

test("the line is there only while the session is busy, and shows the same work again once it is busy after waiting", async () => {
  const s = working();
  const m = machine("m1", [s]);
  await connectHub({ machines: [m] });
  const { rerender } = render(<Pondering machine={m} session={session("s1", { status: "idle", tokens: tokens(1000) })} />);
  expect(screen.queryByRole("status")).toBeNull();
  rerender(<Pondering machine={m} session={s} />);
  const first = screen.getByRole("status").textContent;
  expect(screen.getByText(/3m 12s/)).toBeTruthy();
  rerender(<Pondering machine={m} session={working({ status: "waiting" })} />);
  expect(screen.queryByRole("status")).toBeNull();
  vi.setSystemTime(NOW + 60_000);
  rerender(<Pondering machine={m} session={working({ tokens: tokens(14_500) })} />);
  expect(screen.getByRole("status").textContent).toBe(first);
  expect(screen.getByText("(4m 12s · ↓ 13k tokens)")).toBeTruthy();
  // Out of work, the Gasho server tells no work: the line goes.
  rerender(<Pondering machine={m} session={session("s1", { status: "idle", tokens: tokens(14_500) })} />);
  expect(screen.queryByRole("status")).toBeNull();
});

test("a page opened in the middle of the work, here or in another browser, shows the same time, tokens and phrase", async () => {
  const s = working();
  const m = machine("m1", [s]);
  await connectHub({ machines: [m] });
  const one = render(<Pondering machine={m} session={s} />);
  const shown = one.container.textContent;
  one.unmount();
  // Nothing of the work is kept in the browser: a reload, or another browser, starts from what the Gasho server tells.
  expect(Object.keys(localStorage)).toEqual([]);
  localStorage.clear();
  const two = render(<Pondering machine={m} session={s} />);
  expect(two.container.textContent).toBe(shown);
});

test("a session of Codex that has reported no tokens shows the time alone, and nothing when the start is not known", async () => {
  const codex = session("s1", { status: "busy", agent: "codex", work: { startedAt: START, outputTokens: 0 } });
  const m = machine("m1", [codex]);
  await connectHub({ machines: [m] });
  const { rerender } = render(<Pondering machine={m} session={codex} />);
  expect(screen.getByText("(3m 12s)")).toBeTruthy();
  rerender(<Pondering machine={m} session={session("s1", { status: "busy", agent: "codex" })} />);
  expect(screen.getByRole("status")).toBeTruthy();
  expect(screen.queryByText(/^\(.+\)$/)).toBeNull();
});

test("nothing is shown while the working server is not connected", async () => {
  const s = working();
  const m = machine("m1", [s], { connected: false });
  await connectHub({ machines: [m] });
  render(<Pondering machine={m} session={s} />);
  expect(screen.queryByRole("status")).toBeNull();
});

test("with the Pondering plugin still installed, the line shows once, and the other plugins' parts at the end stay", async () => {
  // Pondering drew its line at the end of the conversation (P13) with its web.js; the other has a view there.
  const old = hubKit({}, { id: "pondering", hub: undefined }, { name: "Pondering", wasm: undefined, web: { js: "web.js" } });
  const notes = daemonKit({ conversationEnd: [{ id: "end" }] }, { id: "notes" }, { name: "メモ" });
  const s = working();
  const m = machine("m1", [s]);
  const hub = await connectHub({ machines: [m], plugins: [old, notes] });
  render(
    <>
      <Pondering machine={m} session={s} />
      <PluginConversationEnd machine={m} session={s} />
    </>,
  );
  await open(hub, "conversation-end", tree2((t) => t.text("会話の終わり")));
  expect(await screen.findByText("会話の終わり")).toBeTruthy();
  expect(rendersOf(hub, "conversation-end").map((m) => m.plugin)).toEqual(["notes"]);
  expect(screen.getAllByText("会話の終わり")).toHaveLength(1);
  expect(document.querySelector('[data-gasho-plugin="pondering"]')).toBeNull();
  expect(screen.getAllByRole("status")).toHaveLength(1);
});
