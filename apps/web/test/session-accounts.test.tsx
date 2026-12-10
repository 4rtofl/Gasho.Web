// The account a session of Claude Code runs with (the Beta feature session-accounts, 4rtofl/Gasho.Epic#498): picked when
// it is launched, forked or opened again, named on its tab and in its header, and asked about before it is logged out.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, BetaFeature, MachineInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { AccountsPanel } from "@/components/accounts";
import { LaunchMenu } from "@/components/launch-menu";
import { SessionActionDialog } from "@/components/session-menu";
import { SessionHistory } from "@/components/session-history";
import { SessionTabs } from "@/components/session-tabs";
import { CODEX_ACCOUNT_SERVERS, SESSION_ACCOUNTS } from "@/lib/beta";
import { worktreesByLastUse } from "@/lib/sessions";
import { LaunchPanel } from "@/views/launch";
import { SessionView } from "@/views/session";
import { connectHub, machine, session, type Hub } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const feature: BetaFeature = {
  id: SESSION_ACCOUNTS,
  name: "セッションごとにアカウントを選ぶ",
  description: "",
  epic: "4rtofl/Gasho.Epic#498",
  status: "trial",
  default: false,
  requires: { web: "1.60.0", daemon: "1.60.0" },
  on: true,
  chosen: true,
  enabled: true,
  missing: [],
};
const featureOn = (hub: Hub) => hub.say({ type: "beta", beta: { channel: "beta", features: [feature], concluded: [] } });

const home: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const work: AgentAccount = { id: "a1", status: "available", email: "work@example.com", default: false };
const tab = session("s1", { name: "API の修正", cwd: "/repo", startedAt: 1 });
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [tab], {
    name: "Linux",
    canLaunch: true,
    canResume: true,
    daemonVersion: "0.21.4",
    folders: ["/repo"],
    canManageAccounts: true,
    canPickAccount: true,
    accounts: { claude: { accounts: [home, work] } },
    ...extra,
  });

test("the launch form picks the account beside the agent, and sends one only when it is not the default", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  render(<LaunchPanel onClose={() => {}} />);
  // Off: as it was.
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await featureOn(hub);
  const picker = screen.getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  expect(picker.value).toBe("home");
  expect([...picker.options].map((o) => o.text)).toEqual(["me@example.com（既定）", "work@example.com"]);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("account");
  await hub.answer({ ok: false, error: "だめでした" });

  await user.selectOptions(picker, "a1");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", account: "a1" });
});

test("no account is offered by a gasho-daemon that cannot pick one, nor with a single account logged in", async () => {
  const hub = await connectHub({ machines: [linux({ canPickAccount: undefined })] });
  await featureOn(hub);
  render(<LaunchPanel onClose={() => {}} />);
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await hub.say({ type: "machine", machine: linux({ accounts: { claude: { accounts: [home, { ...work, status: "loginRequired" }] } } }) });
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await hub.say({ type: "machine", machine: linux() });
  expect(screen.getByRole("combobox", { name: "アカウント" })).toBeTruthy();
});

test("the menu of a \"＋\" offers the other accounts of Claude Code", async () => {
  const hub = await connectHub({ machines: [linux()] });
  await featureOn(hub);
  const onPick = vi.fn();
  render(
    <LaunchMenu machine={linux()} onPick={onPick}>
      <button type="button">＋</button>
    </LaunchMenu>,
  );
  fireEvent.contextMenu(screen.getByRole("button", { name: "＋" }));
  expect(await screen.findByText("エージェントとアカウントを選んで起動")).toBeTruthy();
  await userEvent.setup().click(screen.getByRole("menuitem", { name: "Claude Code · work@example.com" }));
  expect(onPick).toHaveBeenCalledWith("claude", "a1");
});

test("a fork runs with the session's account unless another is picked", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  await featureOn(hub);
  const own = { ...tab, account: "a1" };
  render(<SessionActionDialog request={{ action: "fork", machine: linux(), session: own }} onClose={() => {}} />);
  const picker = screen.getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  expect(picker.value).toBe("a1");
  expect(picker.selectedOptions[0]!.text).toBe("work@example.com（元のセッションと同じ）");
  await user.click(screen.getByRole("button", { name: "フォークする" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("account");
  await hub.answer({ ok: false, error: "だめでした" });
  await user.selectOptions(picker, "home");
  await user.click(screen.getByRole("button", { name: "フォークする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.fork", sessionId: "s1", account: "home" });
});

test("a past conversation opens with the account it ran with, or the one picked above the list", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  await featureOn(hub);
  const [worktree] = worktreesByLastUse([linux()]);
  render(<SessionHistory worktree={worktree!} />);
  await user.click(screen.getByRole("button", { name: "過去の会話" }));
  await waitFor(() => expect(hub.commands().map((c) => c.type)).toContain("session.history"));
  await hub.answer({ ok: true, history: [{ sessionId: "old", title: "前の会話", cwd: "/repo", lastActivityAt: Date.now() }] });
  const popover = screen.getByRole("dialog");
  const picker = within(popover).getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  expect(picker.value).toBe("");
  await user.click(within(popover).getByRole("button", { name: /前の会話/ }));
  expect(hub.commands().at(-1)).toEqual(expect.objectContaining({ type: "session.resume", sessionId: "old" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("account");
  await hub.answer({ ok: false, error: "だめでした" });
  await user.selectOptions(picker, "a1");
  await user.click(within(popover).getByRole("button", { name: /前の会話/ }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.resume", sessionId: "old", account: "a1" });
});

test("a session's tab marks an account other than the default", async () => {
  const m = linux({ sessions: [tab, session("s2", { name: "仕事", cwd: "/repo", startedAt: 2, account: "a1" })] });
  const hub = await connectHub({ machines: [m] });
  const [worktree] = worktreesByLastUse([m]);
  render(<SessionTabs worktree={worktree!} current="s1" onAction={() => {}} onAskTrust={() => {}} />);
  expect(screen.queryByRole("img", { name: "アカウント：work@example.com" })).toBeNull();
  await featureOn(hub);
  const marked = screen.getByRole("img", { name: "アカウント：work@example.com" });
  expect(marked.closest("button")?.getAttribute("title")).toBe("仕事（work@example.com）");
  expect(screen.getAllByRole("img", { name: /^アカウント：/ })).toHaveLength(1);
});

test("a session's header names an account other than the default", async () => {
  const m = linux({ sessions: [{ ...tab, account: "a1" }] });
  const hub = await connectHub({ machines: [m] });
  render(<SessionView machine="linux" sessionId="s1" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const header = screen.getByRole("banner");
  expect(within(header).queryByText("work@example.com")).toBeNull();
  await featureOn(hub);
  expect(within(header).getByText("work@example.com")).toBeTruthy();
  await hub.say({ type: "machine", machine: linux({ sessions: [{ ...tab, account: "home" }] }) });
  expect(within(header).queryByText("me@example.com")).toBeNull();
});

test("an account that sessions run with is logged out only once the person has seen which", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  render(<AccountsPanel />);
  const claude = screen.getByRole("group", { name: "Claude Code" });
  await user.click(within(claude).getByRole("button", { name: "work@example.com をログアウト" }));
  await user.click(within(claude).getByRole("button", { name: "ログアウトする" }));
  expect(hub.commands().at(-1)).toEqual(expect.objectContaining({ type: "account.logout", account: "a1" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("force");
  await hub.answer({ ok: false, error: "使っているセッションがあります", inUse: ["s1", "gone"] });
  const asked = within(claude).getByRole("alert");
  expect(asked.textContent).toContain("work@example.com は、次のセッションが使っています");
  expect(within(asked).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["API の修正", "gone"]);
  expect(within(claude).queryByText("work@example.com をログアウトしました。")).toBeNull();
  await user.click(within(claude).getByRole("button", { name: "ログアウトする" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.logout", account: "a1", force: true });
  await hub.answer({ ok: true });
  expect(within(claude).getByText("work@example.com をログアウトしました。")).toBeTruthy();
});

// Codex's accounts (the Beta feature codex-account-servers, 4rtofl/Gasho.Epic#499): one app-server per account.
const codexOn = (hub: Hub) =>
  hub.say({
    type: "beta",
    beta: { channel: "beta", features: [feature, { ...feature, id: CODEX_ACCOUNT_SERVERS, epic: "4rtofl/Gasho.Epic#499" }], concluded: [] },
  });
const codexHome: AgentAccount = { id: "home", status: "available", email: "me@example.com", default: true };
const codexWork: AgentAccount = { id: "c1", status: "available", email: "team@example.com", default: false };
const withCodex = (extra: Partial<MachineInfo> = {}) =>
  linux({
    agents: { codex: { status: "available", version: "0.170.0", canLaunch: true, operations: ["fork"] } },
    canPickCodexAccount: true,
    accounts: { claude: { accounts: [home, work] }, codex: { accounts: [codexHome, codexWork] } },
    ...extra,
  });

test("a session of Codex picks its account only with codex-account-servers and gasho-daemon's canPickCodexAccount", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [withCodex()] });
  await featureOn(hub);
  render(<LaunchPanel onClose={() => {}} />);
  await user.selectOptions(screen.getByRole("combobox", { name: "エージェント" }), "codex");
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await codexOn(hub);
  const picker = screen.getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  expect([...picker.options].map((o) => o.text)).toEqual(["me@example.com（既定）", "team@example.com"]);
  await hub.say({ type: "machine", machine: withCodex({ canPickCodexAccount: undefined }) });
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await hub.say({ type: "machine", machine: withCodex() });
  await user.selectOptions(screen.getByRole("combobox", { name: "アカウント" }), "c1");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", agent: "codex", account: "c1" });
});

test("where Codex runs an app-server per account, switching its default asks nothing about turns", async () => {
  const user = userEvent.setup();
  const busy = session("busy", { agent: "codex", status: "busy" });
  const hub = await connectHub({ machines: [withCodex({ sessions: [busy] })] });
  render(<AccountsPanel />);
  const codex = screen.getByRole("group", { name: "Codex" });
  await user.click(within(within(codex).getByRole("listitem", { name: "team@example.com" })).getByRole("button", { name: "既定にする" }));
  expect(within(codex).queryByRole("alert")).toBeNull();
  expect(hub.commands().at(-1)).toMatchObject({ type: "account.default.set", agent: "codex", account: "c1" });
  await hub.answer({ ok: true, stoppedTurns: 0 });
  expect(within(codex).getByText("team@example.com に切り替えました。新しく始めるセッションから使います。")).toBeTruthy();
});
