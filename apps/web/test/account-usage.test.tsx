// The usage limits of each account of Claude Code and Codex (the Beta feature account-usage, 4rtofl/Gasho.Epic#500): in
// the rows of the accounts, beside the launch form's choices, and in a session's footer, those of its own account.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, BetaFeature, ClientToHub, MachineInfo, MachineUsage, PlanLimits, PlanUsage } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { AccountsPanel } from "@/components/accounts";
import { SessionFooter } from "@/components/session-footer";
import { accountStatusLineLimits, accountUsageLine, accountUsageOf, sessionAccount } from "@/lib/account-usage";
import { ACCOUNT_USAGE, SESSION_ACCOUNTS } from "@/lib/beta";
import { getAppState, usageKey } from "@/lib/store";
import { LaunchPanel } from "@/views/launch";
import { connectHub, machine, session, type Hub } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const feature = (id: string, epic: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic,
  status: "trial",
  default: false,
  requires: { web: "1.63.0", daemon: "1.63.0" },
  on: true,
  chosen: true,
  enabled: true,
  missing: [],
});
const featuresOn = (hub: Hub, ids: string[]) =>
  hub.say({
    type: "beta",
    beta: {
      channel: "beta",
      features: ids.map((id) => feature(id, id === ACCOUNT_USAGE ? "4rtofl/Gasho.Epic#500" : "4rtofl/Gasho.Epic#498")),
      concluded: [],
    },
  });

const hour = 3_600_000;
const home: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const work: AgentAccount = { id: "a1", status: "available", email: "work@example.com", default: false };
const away: AgentAccount = { id: "a2", status: "loginRequired", email: "old@example.com", default: false };
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], {
    name: "Linux",
    canLaunch: true,
    canReadUsage: true,
    canManageAccounts: true,
    canPickAccount: true,
    canReadAccountUsage: true,
    folders: ["/repo"],
    agents: { claude: { status: "available" }, codex: { status: "available", canLaunch: true } },
    accounts: { claude: { accounts: [home, work, away] }, codex: { accounts: [codexHome] } },
    ...extra,
  });
const plan = (fiveHour: number, sevenDay: number, extra: Partial<PlanUsage> = {}): PlanUsage => ({
  at: Date.now(),
  available: true,
  fiveHour: { percent: fiveHour, resetsAt: Date.now() + hour },
  sevenDay: { percent: sevenDay, resetsAt: Date.now() + 48 * hour },
  models: [],
  ...extra,
});
const usageGets = (hub: Hub) => hub.sent.filter((m): m is Extract<ClientToHub, { type: "usage.get" }> => m.type === "usage.get");

test("an account's usage is the latest read of it, by its name or, for the default, also without", () => {
  const m = linux();
  const older: MachineUsage = { usage: plan(10, 20, { at: 1 }) };
  const newer: MachineUsage = { usage: plan(30, 40, { at: 2, account: "home" }) };
  const named = { [usageKey("linux", "claude", "home")]: older, [usageKey("linux", "claude", "a1")]: { usage: plan(70, 80, { account: "a1" }) } };
  expect(accountUsageOf({ linux: newer }, named, m, "claude", "home")).toBe(newer);
  expect(accountUsageOf({ linux: newer }, named, m, "claude", undefined)).toBe(newer);
  expect(accountUsageOf({ linux: newer }, named, m, "claude", "a1")?.usage?.fiveHour?.percent).toBe(70);
  // Read with another account than the default now is (the default changed since): not the default's.
  expect(accountUsageOf({ linux: { usage: plan(5, 5, { account: "a1" }) } }, {}, m, "claude", "home")).toBeUndefined();
  // Codex's are never in the working server's usage.
  expect(accountUsageOf({ linux: newer }, {}, m, "codex", "home")).toBeUndefined();
  const codex: MachineUsage = { codex: { primary: { percent: 30, minutes: 300 }, at: 1 } };
  expect(accountUsageOf({}, { [usageKey("linux", "codex")]: codex }, m, "codex", "home")).toBe(codex);
});

test("a session runs with its own account, else its agent's default, and the status line tells only that account's limits", () => {
  const limits = (percent: number, at: number): PlanLimits => ({ fiveHour: { percent, resetsAt: at + hour }, at });
  const m = linux({
    sessions: [
      session("old", { limits: limits(10, 1) }),
      session("mine", { account: "home", limits: limits(20, 2) }),
      session("work", { account: "a1", limits: limits(80, 3) }),
      session("codex", { agent: "codex", account: "a1", limits: limits(99, 4) }),
    ],
  });
  expect(sessionAccount(m, session("x"))).toBe("home");
  expect(sessionAccount(m, session("x", { agent: "codex" }))).toBe("home");
  expect(sessionAccount(m, session("x", { account: "a1" }))).toBe("a1");
  expect(accountStatusLineLimits(m, "home")?.fiveHour?.percent).toBe(20);
  expect(accountStatusLineLimits(m, "a1")?.fiveHour?.percent).toBe(80);
  expect(accountStatusLineLimits(m, "a2")).toBeUndefined();
});

test("an account's usage is one line of its 5-hour and weekly limits, or Codex's windows", () => {
  const now = Date.now();
  expect(accountUsageLine({ usage: plan(12.4, 40, { sevenDaySonnet: { percent: 5 } }) }, "claude", now)).toBe("5時間 12% · 週 40%");
  expect(accountUsageLine({ codex: { primary: { percent: 30, minutes: 300 }, secondary: { percent: 55, minutes: 10_080 }, at: now } }, "codex", now)).toBe(
    "5時間 30% · 週 55%",
  );
  // A limit reset since it was read says nothing.
  expect(accountUsageLine({ usage: plan(12, 40, { fiveHour: { percent: 90, resetsAt: now - 1 } }) }, "claude", now)).toBe("週 40%");
  expect(accountUsageLine({ usage: { at: now, available: false, models: [] } }, "claude", now)).toBeUndefined();
  expect(accountUsageLine(undefined, "claude", now)).toBeUndefined();
});

test("machine.usage of an account is kept apart from the working server's, and goes with the working server", async () => {
  const hub = await connectHub({ machines: [linux()], usage: { linux: { usage: plan(10, 20) } } });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "a1", usage: { usage: plan(70, 80, { account: "a1" }) } });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "codex", usage: { reading: true } });
  expect(getAppState().usage.linux?.usage?.fiveHour?.percent).toBe(10);
  expect(getAppState().accountUsage[usageKey("linux", "claude", "a1")]?.usage?.fiveHour?.percent).toBe(70);
  expect(getAppState().accountUsage[usageKey("linux", "codex")]).toEqual({ reading: true });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "codex" });
  expect(getAppState().accountUsage[usageKey("linux", "codex")]).toBeUndefined();
  await hub.say({ type: "machine.removed", id: "linux" });
  expect(getAppState().accountUsage).toEqual({});
});

test("the accounts read each logged-in account's usage when they open, and show it in its row", async () => {
  const hub = await connectHub({ machines: [linux()] });
  await featuresOn(hub, [ACCOUNT_USAGE]);
  render(<AccountsPanel />);
  expect(usageGets(hub).map(({ agent, account }) => `${agent}:${account}`)).toEqual(["claude:home", "claude:a1", "codex:home"]);
  expect(usageGets(hub)[0]).toMatchObject({ machine: "linux", maxAgeMs: 300_000 });

  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "a1", usage: { usage: plan(70, 80, { account: "a1" }) } });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "codex", account: "home", usage: { codex: { primary: { percent: 30, minutes: 300 }, at: Date.now() } } });
  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "home", usage: { reading: true } });
  const claude = screen.getByRole("group", { name: "Claude Code" });
  expect(within(within(claude).getByRole("listitem", { name: "work@example.com" })).getByText("5時間 70% · 週 80%")).toBeTruthy();
  expect(within(within(claude).getByRole("listitem", { name: "me@example.com" })).getByText("使用量を読んでいます…")).toBeTruthy();
  const codex = screen.getByRole("group", { name: "Codex" });
  expect(within(within(codex).getByRole("listitem", { name: "me@example.com" })).getByText("5時間 30%")).toBeTruthy();

  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "home", usage: { error: "ログインし直してください。" } });
  expect(within(within(claude).getByRole("listitem", { name: "me@example.com" })).getByText("ログインし直してください。")).toBeTruthy();
});

test("off, or with a gasho-daemon that does not read each account's usage, the accounts read none and show none", async () => {
  const hub = await connectHub({ machines: [linux({ canReadAccountUsage: undefined })], usage: { linux: { usage: plan(10, 20) } } });
  render(<AccountsPanel />);
  await featuresOn(hub, [ACCOUNT_USAGE]);
  await featuresOn(hub, []);
  expect(usageGets(hub)).toEqual([]);
  expect(screen.queryByText(/5時間/)).toBeNull();
  await hub.say({ type: "machine", machine: linux() });
  expect(usageGets(hub)).toEqual([]);
  expect(screen.queryByText(/5時間/)).toBeNull();
});

test("the launch form's accounts show their usage", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], usage: { linux: { usage: plan(10, 20, { account: "home" }) } } });
  await featuresOn(hub, [SESSION_ACCOUNTS]);
  render(<LaunchPanel onClose={() => {}} />);
  const picker = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  // Without account-usage: as it was.
  expect([...picker().options].map((o) => o.text)).toEqual(["me@example.com（既定）", "work@example.com"]);
  expect(usageGets(hub)).toEqual([]);

  await featuresOn(hub, [SESSION_ACCOUNTS, ACCOUNT_USAGE]);
  expect(usageGets(hub).map(({ agent, account }) => `${agent}:${account}`)).toEqual(["claude:home", "claude:a1"]);
  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "a1", usage: { usage: plan(70, 80, { account: "a1" }) } });
  expect([...picker().options].map((o) => o.text)).toEqual(["me@example.com（既定） · 5時間 10% · 週 20%", "work@example.com · 5時間 70% · 週 80%"]);
  await user.selectOptions(picker(), "a1");
  expect(picker().value).toBe("a1");
});

const footerMachine = (extra: Partial<MachineInfo> = {}) =>
  linux({
    sessions: [
      session("mine", { account: "home", limits: { fiveHour: { percent: 20, resetsAt: Date.now() + hour }, at: Date.now() + 2 } }),
      session("work", { account: "a1", limits: { fiveHour: { percent: 85, resetsAt: Date.now() + hour }, at: Date.now() + 3 } }),
    ],
    ...extra,
  });
const limitsButton = () => screen.getByRole("button", { name: /5時間の上限/ });

test("a session's footer shows the limits of its own account, read with it", async () => {
  const hub = await connectHub({ machines: [footerMachine()], usage: { linux: { usage: plan(10, 20, { account: "home", at: 1 }) } } });
  await featuresOn(hub, [SESSION_ACCOUNTS, ACCOUNT_USAGE]);
  const m = getAppState().machines[0] as MachineInfo;
  const view = render(<SessionFooter machine={m} session={m.sessions[0]!} />);
  // The default account's: read as before, told every page.
  expect(usageGets(hub).at(-1)).toEqual({ type: "usage.get", machine: "linux", maxAgeMs: 300_000 });
  expect(limitsButton().getAttribute("aria-label")).toMatch(/^5時間の上限 20%、週の上限（すべてのモデル） 20%/);
  view.unmount();

  render(<SessionFooter machine={m} session={m.sessions[1]!} />);
  expect(usageGets(hub).at(-1)).toEqual({ type: "usage.get", machine: "linux", maxAgeMs: 300_000, agent: "claude", account: "a1" });
  // Not the other account's: the status line of its own sessions only, until its own is read.
  expect(limitsButton().getAttribute("aria-label")).toMatch(/^5時間の上限 85%。/);
  await hub.say({ type: "machine.usage", machine: "linux", agent: "claude", account: "a1", usage: { usage: plan(90, 60, { account: "a1", at: Date.now() + 10 }) } });
  expect(limitsButton().getAttribute("aria-label")).toMatch(/^5時間の上限 90%、週の上限（すべてのモデル） 60%/);
});

test("off, or with a gasho-daemon that does not read each account's usage, a session's footer shows the working server's limits", async () => {
  const hub = await connectHub({ machines: [footerMachine({ canReadAccountUsage: undefined })], usage: { linux: { usage: plan(10, 20, { at: 1 }) } } });
  await featuresOn(hub, [SESSION_ACCOUNTS, ACCOUNT_USAGE]);
  const m = getAppState().machines[0] as MachineInfo;
  render(<SessionFooter machine={m} session={m.sessions[0]!} />);
  expect(usageGets(hub)).toEqual([{ type: "usage.get", machine: "linux", maxAgeMs: 300_000 }]);
  // The latest status line of any session, as before.
  expect(limitsButton().getAttribute("aria-label")).toMatch(/^5時間の上限 85%、週の上限（すべてのモデル） 20%/);
});
