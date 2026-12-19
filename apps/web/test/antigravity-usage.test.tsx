// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The usage limits of Antigravity's accounts (the Beta feature antigravity-usage, 4rtofl/Gasho.Epic#1053): each group of
// models' 5-hour and weekly ones in the accounts' rows, and in the footer of a session of Antigravity those of its
// model's group. Read only from a gasho-daemon that says it reads them, and nothing shown where agy told none.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, AntigravityUsage, BetaFeature, BetaInfo, ClientToHub, MachineInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { AccountsPanel } from "@/components/accounts";
import { SessionFooter } from "@/components/session-footer";
import { antigravityUsageLines } from "@/lib/account-usage";
import { antigravityRows, shortLabel } from "@/lib/plan-usage";
import { getAppState } from "@/lib/store";
import { connectHub, machine, session, type Hub } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const hour = 3_600_000;
const feature = (id: string, enabled = true): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#1053",
  status: "trial",
  default: true,
  requires: {},
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (usage = true): BetaInfo => ({ channel: "beta", features: [feature("unified-accounts"), feature("antigravity-usage", usage)], concluded: [] });

const agyHome: AgentAccount = { id: "home", status: "available", email: "me@gmail.com", default: true };
const agyWork: AgentAccount = { id: "g1", status: "available", email: "work@gmail.com", default: false };
const models = [
  { id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: [] },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", efforts: [] },
];
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [session("agy", { agent: "antigravity", model: "gemini-4-neon" })], {
    name: "Linux",
    canManageAccounts: true,
    canManageAntigravityAccounts: true,
    canReadUsage: true,
    canReadAccountUsage: true,
    canReadAntigravityUsage: true,
    agents: { antigravity: { status: "available", canLaunch: true, models } },
    accounts: { antigravity: { accounts: [agyHome, agyWork] } },
    ...extra,
  });
const read = (gemini: [number, number], other: [number, number]): AntigravityUsage => ({
  at: Date.now(),
  groups: [
    {
      name: "Gemini Models",
      models: ["Gemini 4 Neon", "Gemini 4 Carbon"],
      fiveHour: { percent: gemini[0], resetsAt: Date.now() + 2 * hour },
      weekly: { percent: gemini[1], resetsAt: Date.now() + 40 * hour },
    },
    { name: "Claude and GPT models", models: ["Claude Opus 5.5"], fiveHour: { percent: other[0] }, weekly: { percent: other[1] } },
  ],
});
const usageGets = (hub: Hub) => hub.sent.filter((m): m is Extract<ClientToHub, { type: "usage.get" }> => m.type === "usage.get");

test("the limits of a model's group, or of every group named when no group has the model", () => {
  const usage = read([10, 36], [0, 5]);
  const own = antigravityRows(usage, "Gemini 4 Neon");
  expect(own.map((r) => r.label)).toEqual(["5時間の上限（Gemini Models）", "週の上限（Gemini Models）"]);
  expect(own.map((r) => shortLabel(r, false))).toEqual(["5時間", "週"]);
  const all = antigravityRows(usage, "Some other model");
  expect(all.map((r) => shortLabel(r, true))).toEqual(["Gemini Models 5h", "Gemini Models 週", "Claude and GPT models 5h", "Claude and GPT models 週"]);
  // A single group needs no name; none read, no rows.
  expect(antigravityRows({ at: 1, groups: [usage.groups[0]!] }).map((r) => shortLabel(r, false))).toEqual(["5時間", "週"]);
  expect(antigravityRows(undefined, "Gemini 4 Neon")).toEqual([]);
});

test("an account's usage is a line for each group, without a limit reset since", () => {
  const now = Date.now();
  expect(antigravityUsageLines({ antigravity: read([10, 36], [0, 5]) }, now)).toEqual(["Gemini Models 5時間 10% · 週 36%", "Claude and GPT models 5時間 0% · 週 5%"]);
  expect(antigravityUsageLines({ antigravity: read([10, 36], [0, 5]) }, now + 3 * hour)).toEqual(["Gemini Models 週 36%", "Claude and GPT models 5時間 0% · 週 5%"]);
  // Not logged in: agy told no group.
  expect(antigravityUsageLines({ antigravity: { at: now, groups: [] } }, now)).toEqual([]);
  expect(antigravityUsageLines(undefined, now)).toEqual([]);
});

test("the accounts read each logged-in account of Antigravity and show each group's limits in its row", async () => {
  const hub = await connectHub({ beta: beta(), machines: [linux()] });
  render(<AccountsPanel />);
  expect(usageGets(hub).map(({ agent, account }) => `${agent}:${account}`)).toEqual(["antigravity:home", "antigravity:g1"]);
  await hub.say({ type: "machine.usage", machine: "linux", agent: "antigravity", account: "home", usage: { antigravity: read([12, 40], [0, 0]) } });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "antigravity", account: "g1", usage: { antigravity: { at: Date.now(), groups: [] } } });
  const home = screen.getByRole("listitem", { name: "Antigravity me@gmail.com" });
  expect(within(home).getByText("Gemini Models 5時間 12% · 週 40%")).toBeTruthy();
  expect(within(home).getByText("Claude and GPT models 5時間 0% · 週 0%")).toBeTruthy();
  // agy told none (not logged in): the row shows no usage, and no error.
  const work = screen.getByRole("listitem", { name: "Antigravity work@gmail.com" });
  expect(within(work).queryByText(/5時間|週|読め/)).toBeNull();
});

test("without the Beta feature, or from a gasho-daemon that does not say it reads them, Antigravity's usage is neither read nor shown", async () => {
  for (const [info, m] of [
    [beta(false), linux()],
    [beta(), linux({ canReadAntigravityUsage: undefined })],
  ] as const) {
    const hub = await connectHub({ beta: info, machines: [m] });
    const view = render(<AccountsPanel />);
    expect(usageGets(hub).filter((g) => g.agent === "antigravity")).toEqual([]);
    view.unmount();
    const shown = getAppState().machines[0] as MachineInfo;
    const footer = render(<SessionFooter machine={shown} session={shown.sessions[0]!} />);
    expect(usageGets(hub).filter((g) => g.agent === "antigravity")).toEqual([]);
    expect(screen.queryByRole("button", { name: /上限/ })).toBeNull();
    footer.unmount();
  }
});

test("a session of Antigravity shows its model's group's limits in its footer, read with its account", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta(), machines: [linux()] });
  const m = getAppState().machines[0] as MachineInfo;
  render(<SessionFooter machine={m} session={m.sessions[0]!} />);
  expect(usageGets(hub).at(-1)).toEqual({ type: "usage.get", machine: "linux", maxAgeMs: 300_000, agent: "antigravity", account: "home" });
  // None until read.
  expect(screen.queryByRole("button", { name: /上限/ })).toBeNull();
  await hub.say({ type: "machine.usage", machine: "linux", agent: "antigravity", account: "home", usage: { antigravity: read([12, 40], [90, 95]) } });
  const limits = screen.getByRole("button", { name: /5時間の上限/ });
  expect(limits.getAttribute("aria-label")).toMatch(/^5時間の上限（Gemini Models） 12%、週の上限（Gemini Models） 40%。/);
  await user.click(limits);
  const details = screen.getByRole("dialog", { name: "使用量" });
  expect(within(details).getByText(/agy usage から読んだ値/)).toBeTruthy();
  expect(within(details).queryByText(/Claude and GPT models/)).toBeNull();
});
