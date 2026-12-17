// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The bubble 「✋質問」 under a session's tab when the session comes to wait for an answer (the Beta feature
// tab-question-bubble, 4rtofl/Gasho.Epic#958): which sessions owe one (lib/question-bubbles), and the tab that shows it
// once in view (components/question-bubble). The bubble's following the tab as the row scrolls, and its going after
// 5 seconds, are seen in the browser (e2e/tests/question-bubble.spec.ts).
import { act, render, screen } from "@testing-library/react";
import type { BetaFeature, MachineInfo, SessionInfo } from "@gasho/protocol";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { SessionTabs } from "@/components/session-tabs";
import { BETA_FEATURES } from "@/lib/beta";
import { followQuestionBubbles, owesQuestionBubble, questionBubbleShown } from "@/lib/question-bubbles";
import { worktreesByLastUse } from "@/lib/sessions";
import { connectHub, type Hub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "tab-question-bubble",
  name: "回答待ちのタブの吹き出し",
  description: "",
  epic: "4rtofl/Gasho.Epic#958",
  status: "trial",
  default: true,
  requires: {},
  on: enabled,
  chosen: false,
  enabled,
  missing: [],
});
const beta = (enabled = true) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });

// The sessions seen stay between the tests of this file: each test has a working server of its own.
const work = (status: SessionInfo["status"], extra: Partial<SessionInfo> = {}) => session("s1", { name: "作業", cwd: "/repo", status, startedAt: 1, ...extra });
const other = (status: SessionInfo["status"]) => session("s2", { name: "ほか", cwd: "/repo", status, startedAt: 2 });
const mac = (id: string, sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) => machine(id, sessions, { name: "Mac", ...extra });

let stop: () => void;
beforeAll(() => {
  stop = followQuestionBubbles();
});
afterAll(() => stop());

/** Connects with `sessions` on the working server `id`, as the page first sees them. */
async function connect(id: string, sessions: SessionInfo[], enabled = true): Promise<Hub> {
  return connectHub({ beta: beta(enabled), machines: [mac(id, sessions)] });
}
const tell = (hub: Hub, id: string, sessions: SessionInfo[], extra: Partial<MachineInfo> = {}) => hub.say({ type: "machine", machine: mac(id, sessions, extra) });

test("the screen tells the Gasho server it knows tab-question-bubble", () => {
  expect(BETA_FEATURES).toContain("tab-question-bubble");
});

test("a session owes its bubble when it comes to wait, not when it was waiting as the page first saw it", async () => {
  const hub = await connect("owe", [work("waiting"), other("busy")]);
  expect(owesQuestionBubble("owe", "s1")).toBe(false);
  await tell(hub, "owe", [work("waiting"), other("waiting")]);
  expect(owesQuestionBubble("owe", "s1")).toBe(false);
  expect(owesQuestionBubble("owe", "s2")).toBe(true);
});

test("it owes it no longer once it stops waiting, and again when it comes to wait once more", async () => {
  const hub = await connect("stops", [work("busy")]);
  await tell(hub, "stops", [work("waiting")]);
  expect(owesQuestionBubble("stops", "s1")).toBe(true);
  await tell(hub, "stops", [work("busy")]);
  expect(owesQuestionBubble("stops", "s1")).toBe(false);
  await tell(hub, "stops", [work("waiting")]);
  expect(owesQuestionBubble("stops", "s1")).toBe(true);
});

test("once shown, it is not owed again while the session waits on", async () => {
  const hub = await connect("once", [work("busy")]);
  await tell(hub, "once", [work("waiting")]);
  questionBubbleShown("once", "s1");
  expect(owesQuestionBubble("once", "s1")).toBe(false);
  await tell(hub, "once", [work("waiting", { waitingFor: "permission prompt" })]);
  expect(owesQuestionBubble("once", "s1")).toBe(false);
});

test("a session that waited on while its working server was away does not owe it when the server is back", async () => {
  const hub = await connect("away", [work("busy")]);
  await tell(hub, "away", [work("waiting")]);
  questionBubbleShown("away", "s1");
  await tell(hub, "away", [work("waiting")], { connected: false });
  await tell(hub, "away", [work("waiting")]);
  expect(owesQuestionBubble("away", "s1")).toBe(false);
});

test("while the Beta feature is Off, no session owes one", async () => {
  const hub = await connect("off", [work("busy")], false);
  await tell(hub, "off", [work("waiting")]);
  expect(owesQuestionBubble("off", "s1")).toBe(false);
});

/** The tabs' IntersectionObserver, which the test DOM has not: a test says how much of each tab is in the row. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly els: Element[] = [];
  constructor(private readonly cb: IntersectionObserverCallback) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.els.push(el);
    this.cb([{ target: el, intersectionRatio: ratio.get(nameOf(el)) ?? 1 } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect() {
    FakeObserver.all = FakeObserver.all.filter((o) => o !== this);
  }
  /** Says again how much of each tab is in the row, as after the row scrolled. */
  static scrolled() {
    for (const o of FakeObserver.all) for (const el of o.els) o.cb([{ target: el, intersectionRatio: ratio.get(nameOf(el)) ?? 1 } as unknown as IntersectionObserverEntry], o as unknown as IntersectionObserver);
  }
}
/** How much of a tab is in the row, by its session's name (1 unless said). */
const ratio = new Map<string, number>();
const nameOf = (tab: Element) => tab.querySelector("button")?.title ?? "";
beforeEach(() => {
  location.hash = "";
  ratio.clear();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => {
  FakeObserver.all = [];
});

async function tabs(id: string, sessions: SessionInfo[], enabled = true): Promise<Hub> {
  const hub = await connect(id, sessions, enabled);
  const draw = (m: MachineInfo) => <SessionTabs worktree={worktreesByLastUse([m])[0]!} current="s2" onAction={() => {}} onAskTrust={() => {}} />;
  const view = render(draw(mac(id, sessions)));
  const say = hub.say;
  // The tabs are drawn again with what the working server says, as the worktree's page does.
  return {
    ...hub,
    say: async (m) => {
      await say(m);
      if (m.type === "machine") view.rerender(draw(m.machine));
    },
  };
}
const bubble = () => document.querySelector("[data-question-bubble]");
const told = (name: string) => screen.queryByText(`「${name}」が質問しています`);

test("the tab of a session that comes to wait shows 「✋質問」 under it, and says so to screen readers", async () => {
  const hub = await tabs("shows", [work("busy"), other("idle")]);
  expect(bubble()).toBeNull();
  await tell(hub, "shows", [work("waiting"), other("idle")]);
  expect(bubble()?.textContent).toBe("✋質問");
  expect(told("作業")).not.toBeNull();
  expect(owesQuestionBubble("shows", "s1")).toBe(false);
});

test("a tab scrolled out of the row shows it once scrolled into view", async () => {
  ratio.set("作業", 0.3);
  const hub = await tabs("scroll", [work("busy"), other("idle")]);
  await tell(hub, "scroll", [work("waiting"), other("idle")]);
  expect(bubble()).toBeNull();
  expect(owesQuestionBubble("scroll", "s1")).toBe(true);
  ratio.set("作業", 0.8);
  act(() => FakeObserver.scrolled());
  expect(bubble()?.textContent).toBe("✋質問");
});

test("while the page is hidden, it waits until the page is seen", async () => {
  const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const hub = await tabs("hidden", [work("busy"), other("idle")]);
  await tell(hub, "hidden", [work("waiting"), other("idle")]);
  expect(bubble()).toBeNull();
  state.mockReturnValue("visible");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(bubble()?.textContent).toBe("✋質問");
  state.mockRestore();
});

test("while the Beta feature is Off, no tab shows it", async () => {
  const hub = await tabs("tabs-off", [work("busy"), other("idle")], false);
  await tell(hub, "tabs-off", [work("waiting"), other("idle")]);
  expect(bubble()).toBeNull();
  expect(told("作業")).toBeNull();
});
