// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「CVP」 after the model's name of a session that the Cyber Verification Program is on for (the Beta feature
// cvp-model-label, 4rtofl/Gasho.Epic#1069): on the home screen's card, the reply card and the chat box's model picker,
// with what a pointer on it tells; and the switch 「CVP が有効」 in the 「…」 of an account of Claude Code
// (unified-accounts), which sends account.cvp.set. Off, neither shows.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, BetaFeature, BetaInfo, MachineAccounts, MachineInfo, SessionCvp, SessionInfo, TranscriptEntry } from "@gasho/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { AccountsPanel } from "@/components/accounts";
import { BETA_FEATURES } from "@/lib/beta";
import { cvpCovers, cvpModelName, cvpModelOptions, cvpTitle, tierName } from "@/lib/cvp";
import { HomeView } from "@/views/home";
import { connectHub, machine, session } from "./hub";
import { turnsOf } from "./pages";

const feature = (id: string, enabled: boolean): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#1069",
  status: "trial",
  default: false,
  requires: {},
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
/** cvp-model-label on or off, with unified-accounts on (the list whose rows have a 「…」). */
const beta = (enabled = true): BetaInfo => ({ channel: "beta", features: [feature("cvp-model-label", enabled), feature("unified-accounts", true)], concluded: [] });

const BY_ACCOUNT: SessionCvp = { enabled: true, source: "account" };
// What gasho-daemon sends from 4rtofl/Gasho.Epic#1080 on (the state read from a refusal of the API): the screen is
// ready for it, the protocol having the fields.
const BY_REFUSAL: SessionCvp = { enabled: true, tier: "defense", source: "refusal" };
const NOT_BY_REFUSAL: SessionCvp = { enabled: false, source: "refusal" };

beforeEach(() => {
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  location.hash = "";
});

test("the screen tells the Gasho server it knows cvp-model-label", () => {
  expect(BETA_FEATURES).toContain("cvp-model-label");
});

test("the name gets 「CVP」 only while CVP is on, and the pointer tells the tier or where it was known from", () => {
  expect(cvpModelName("Opus 5.5", BY_ACCOUNT)).toEqual({ name: "Opus 5.5 CVP", title: "アカウントの設定で CVP が有効" });
  expect(cvpModelName("Opus 5.5", BY_REFUSAL)).toEqual({ name: "Opus 5.5 CVP", title: "CVP（Defense Access）" });
  expect(cvpModelName("Opus 5.5", NOT_BY_REFUSAL)).toEqual({ name: "Opus 5.5" });
  expect(cvpModelName("Opus 5.5", undefined)).toEqual({ name: "Opus 5.5" });
  expect(cvpTitle({ enabled: true, source: "refusal" })).toBe("CVP が有効");
  expect(cvpTitle({ enabled: true, tier: "red_team", source: "refusal" })).toBe("CVP（Red Team Access）");
  expect(cvpTitle({ enabled: true, tier: "specialized", source: "refusal" })).toBe("CVP（Specialized Access）");
  // A tier this screen does not know is as none.
  expect(cvpTitle({ enabled: true, tier: "other", source: "refusal" })).toBe("CVP が有効");
  expect(tierName("toString")).toBeUndefined();
});

test("only Opus, Sonnet and Mythos get 「CVP」: not Fable, Haiku, another name nor none", () => {
  for (const name of ["Opus 5.5", "Sonnet 5.5", "Mythos 5.2", "opus", "SONNET 5"]) expect(cvpModelName(name, BY_ACCOUNT).name).toBe(`${name} CVP`);
  for (const name of ["Fable 5.2", "Haiku 5.5", "Opusculum", "GPT-5", "既定", ""]) expect(cvpModelName(name, BY_ACCOUNT)).toEqual({ name });
  expect(cvpCovers(" Mythos 5.2")).toBe(true);
});

const card = async (name: string) => screen.findByRole("button", { name: new RegExp(name) });

test("the home screen's card says 「Opus 5.5 CVP」 for a session that CVP is on for, and the model alone otherwise and with the feature Off", async () => {
  const sessions: SessionInfo[] = [
    session("on", { name: "CVP のセッション", model: "Opus 5.5 (default)", cvp: BY_ACCOUNT, lastActivityAt: Date.now() }),
    session("tier", { name: "段階つき", model: "Opus 5.5", cvp: BY_REFUSAL, lastActivityAt: Date.now() }),
    session("refused", { name: "記録で無効", model: "Opus 5.5", cvp: NOT_BY_REFUSAL, lastActivityAt: Date.now() }),
    session("plain", { name: "ふつうのセッション", model: "Opus 5.5", lastActivityAt: Date.now() }),
    session("fable", { name: "Fable のセッション", model: "Fable 5.2", cvp: BY_ACCOUNT, lastActivityAt: Date.now() }),
    session("haiku", { name: "Haiku のセッション", model: "Haiku 5.5", cvp: BY_ACCOUNT, lastActivityAt: Date.now() }),
  ];
  await connectHub({ beta: beta(), machines: [machine("m", sessions)] });
  const { unmount } = render(<HomeView />);
  const on = within(await card("CVP のセッション")).getByText("Opus 5.5 CVP");
  expect(on.getAttribute("title")).toBe("アカウントの設定で CVP が有効");
  expect(within(await card("段階つき")).getByText("Opus 5.5 CVP").getAttribute("title")).toBe("CVP（Defense Access）");
  expect(within(await card("記録で無効")).getByText("Opus 5.5").getAttribute("title")).toBeNull();
  expect(within(await card("ふつうのセッション")).queryByText(/CVP/)).toBeNull();
  // CVP on for the account, but not for these models.
  expect(within(await card("Fable のセッション")).getByText("Fable 5.2").getAttribute("title")).toBeNull();
  expect(within(await card("Haiku のセッション")).queryByText(/CVP/)).toBeNull();
  unmount();

  await connectHub({ beta: beta(false), machines: [machine("m", sessions)] });
  render(<HomeView />);
  const off = within(await card("CVP のセッション")).getByText("Opus 5.5");
  expect(off.getAttribute("title")).toBeNull();
  expect(screen.queryByText(/CVP$/)).toBeNull();
});

const MODELS = [
  { id: "default" as const, name: "Opus 5.5" },
  { id: "opus" as const, name: "Opus 5.5" },
  { id: "fable" as const, name: "Fable 5.2" },
  { id: "sonnet" as const, name: "Sonnet 5.5" },
  { id: "haiku" as const, name: "Haiku 5.5" },
];
let n = 0;
const said = (role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid: `v${++n}`, role, blocks: [{ type: "text", text }] });

/** The session screen of a session that CVP is on for, on its pages, with the Beta feature on or off. */
async function openSession(enabled: boolean, cvp: SessionCvp | undefined, extra: Partial<MachineInfo> = {}, model = "Opus 5.5") {
  cleanup();
  const sessionId = `s${++n}`;
  location.hash = `#/s/m1/${sessionId}`;
  const s = session(sessionId, { name: "作業", model, managed: true, cvp });
  const hub = await connectHub({ beta: beta(enabled), machines: [machine("m1", [s], { features: ["model", "effort", "files"], models: MODELS, ...extra })] });
  render(<App />);
  const entries = [said("user", "調べて"), said("assistant", "調べました。")];
  const turns = turnsOf(entries);
  await hub.say({ type: "transcript.page", machine: "m1", sessionId, entries, start: 0, total: entries.length, turns });
  await screen.findByText("1 / 1");
  return hub;
}

test("the reply card's badge and the model picker say 「Opus 5.5 CVP」, with the tier on a pointer", async () => {
  await openSession(true, BY_REFUSAL);
  const replyCard = screen.getAllByRole("article", { name: "AI の返答" })[0]!;
  const badge = within(replyCard).getByText("Opus 5.5 CVP");
  expect(badge.getAttribute("title")).toBe("CVP（Defense Access）");
  const picker = screen.getByRole("button", { name: "モデル：Opus 5.5 CVP（選び直す）" });
  expect(picker.getAttribute("title")).toBe("CVP（Defense Access）");
  expect(picker.textContent).toContain("CVP");
});

test("the picker's default gets 「CVP」 by the model it stands for, inside: 「既定（Sonnet 5.5 CVP）」; none for a default of no known model", () => {
  const options = cvpModelOptions(
    [
      { id: "default", name: "既定（Sonnet 5.5）" },
      { id: "default", name: "既定（Fable 5.2）" },
      { id: "default", name: "既定" },
      { id: "opus", name: "Opus 5.5" },
      { id: "haiku", name: "Haiku 5.5" },
    ],
    BY_ACCOUNT,
  );
  expect(options.map((o) => [o.name, o.mark?.text])).toEqual([
    ["既定（Sonnet 5.5 CVP）", undefined],
    ["既定（Fable 5.2）", undefined],
    ["既定", undefined],
    ["Opus 5.5", "CVP"],
    ["Haiku 5.5", undefined],
  ]);
  expect(options[0]!.mark?.title).toBe("アカウントの設定で CVP が有効");
  expect(cvpModelOptions([{ id: "default", name: "既定（Sonnet 5.5）" }], undefined)[0]!.name).toBe("既定（Sonnet 5.5）");
});

test("the picker's list says 「CVP」 after Opus, Sonnet and the default that stands for Opus, not after Fable and Haiku; picking Fable drops it", async () => {
  const user = userEvent.setup();
  await openSession(true, BY_ACCOUNT, { claudeSubscriptionType: "max", modelsAt: Date.now() });
  await user.click(screen.getByRole("button", { name: "モデル：Opus 5.5 CVP（選び直す）" }));
  const options = within(screen.getByRole("listbox", { name: "モデル" })).getAllByRole("option");
  const names = options.map((o) => o.textContent ?? "");
  expect(names.find((t) => t.startsWith("既定"))).toContain("既定（Opus 5.5 CVP）");
  expect(names.find((t) => t.startsWith("既定"))).not.toContain("） CVP");
  expect(names.filter((t) => /^(Opus 5\.5|Sonnet 5\.5) CVP/.test(t))).toHaveLength(2);
  expect(names.find((t) => t.startsWith("Fable 5.2"))).not.toContain("CVP");
  expect(names.find((t) => t.startsWith("Haiku 5.5"))).not.toContain("CVP");
  await user.click(options.find((o) => o.textContent?.startsWith("Fable 5.2"))!);
  const picker = screen.getByRole("button", { name: /^モデル：/ });
  expect(picker.getAttribute("aria-label")).toMatch(/^モデル：Fable 5\.2（/);
  expect(picker.textContent).not.toContain("CVP");
});

test("a session of Fable or Haiku says the model alone, CVP on for its account", async () => {
  for (const model of ["Fable 5.2", "Haiku 5.5"]) {
    await openSession(true, BY_ACCOUNT, { claudeSubscriptionType: "max" }, model);
    const replyCard = screen.getAllByRole("article", { name: "AI の返答" })[0]!;
    expect(within(replyCard).getByText(model).getAttribute("title")).toBeNull();
    expect(within(replyCard).queryByText(/CVP/)).toBeNull();
    const picker = screen.getByRole("button", { name: /^モデル：/ });
    expect(picker.getAttribute("aria-label")).toBe(`モデル：${model}（選び直す）`);
    expect(picker.textContent).not.toContain("CVP");
  }
});

test("without CVP, and with the feature Off, the badge and the picker say the model alone", async () => {
  for (const [enabled, cvp] of [
    [true, undefined],
    [true, NOT_BY_REFUSAL],
    [false, BY_ACCOUNT],
  ] as const) {
    await openSession(enabled, cvp);
    const replyCard = screen.getAllByRole("article", { name: "AI の返答" })[0]!;
    expect(within(replyCard).getByText("Opus 5.5").getAttribute("title")).toBeNull();
    expect(within(replyCard).queryByText(/CVP/)).toBeNull();
    const picker = screen.getByRole("button", { name: /^モデル：/ });
    expect(picker.getAttribute("aria-label")).toBe("モデル：Opus 5.5（選び直す）");
    expect(picker.textContent).not.toContain("CVP");
  }
});

const claudeHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true, cvp: true };
const claudeWork: AgentAccount = { id: "a1", status: "available", email: "work@example.com", plan: "pro", default: false };
const api: AgentAccount = { id: "p1", status: "available", default: false, api: { name: "ローカルの Qwen", model: "qwen3" } };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "plus", default: true };
const accounts: MachineAccounts = { claude: { accounts: [claudeHome, claudeWork, api] }, codex: { accounts: [codexHome] } };
const agents = { claude: { status: "available" as const, canLaunch: true }, codex: { status: "available" as const, canLaunch: true } };
const linux = (extra: Partial<MachineInfo> = {}) => machine("linux", [], { name: "Linux", agents, canManageAccounts: true, canSetAccountCvp: true, accounts, ...extra });

const list = () => screen.getByRole("list", { name: "Linux のアカウント" });
const row = (name: string) => within(list()).getByRole("listitem", { name });
const openRowMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("button", { name: `${name} の操作` }));
const cvpItem = () => screen.queryByRole("menuitemcheckbox", { name: /CVP が有効/ });

test("the 「…」 of an account of Claude Code switches CVP with account.cvp.set, and its row says 「CVP」", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux()] });
  render(<AccountsPanel />);
  expect(row("Claude Code me@example.com").textContent).toContain("Claude Code · Max · CVP");
  expect(row("Claude Code work@example.com").textContent).not.toContain("CVP");

  await openRowMenu(user, "Claude Code work@example.com");
  expect(cvpItem()!.getAttribute("aria-checked")).toBe("false");
  await user.click(cvpItem()!);
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.cvp.set", machine: "linux", agent: "claude", account: "a1", enabled: true });
  await hub.answer({ ok: true });
  expect(screen.getByRole("status").textContent).toBe("work@example.com の CVP を有効にしました。このアカウントの Opus・Sonnet・Mythos のセッションで、モデル名に「CVP」と出します。");

  await openRowMenu(user, "Claude Code me@example.com");
  expect(cvpItem()!.getAttribute("aria-checked")).toBe("true");
  await user.click(cvpItem()!);
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.cvp.set", account: "home", enabled: false });
  await hub.answer({ ok: false, error: "切り替えられませんでした。" });
  expect(screen.getByRole("alert").textContent).toBe("切り替えられませんでした。");

  // Not for Codex, nor an API connection.
  await openRowMenu(user, "Codex me@example.com");
  expect(cvpItem()).toBeNull();
  await user.keyboard("{Escape}");
  await openRowMenu(user, "API 接続 ローカルの Qwen");
  expect(cvpItem()).toBeNull();
});

test("no switch where gasho-daemon does not keep CVP, and neither switch nor 「CVP」 with the feature Off", async () => {
  const user = userEvent.setup();
  await connectHub({ beta: beta(), machines: [linux({ canSetAccountCvp: undefined })] });
  const { unmount } = render(<AccountsPanel />);
  await openRowMenu(user, "Claude Code work@example.com");
  expect(cvpItem()).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Claude Code の既定にする" })).toBeTruthy();
  await user.keyboard("{Escape}");
  unmount();

  await connectHub({ beta: beta(false), machines: [linux()] });
  render(<AccountsPanel />);
  expect(row("Claude Code me@example.com").textContent).not.toContain("CVP");
  await openRowMenu(user, "Claude Code work@example.com");
  expect(cvpItem()).toBeNull();
});
