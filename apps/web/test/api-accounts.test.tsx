// The API connections added on a working server as accounts of Claude Code (the Beta feature api-accounts, with
// session-accounts, 4rtofl/Gasho.Epic#715): picked to start a session by their names and models, named in the session's
// header, whose chat box shows their model in place of Claude Code's, and shown apart on the accounts screen.
import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, BetaFeature, ClientToHub, MachineInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { AccountsPanel } from "@/components/accounts";
import { SessionFooter } from "@/components/session-footer";
import { ACCOUNT_USAGE, API_ACCOUNTS, BETA_FEATURES, SESSION_ACCOUNTS } from "@/lib/beta";
import { getAppState } from "@/lib/store";
import { LaunchPanel } from "@/views/launch";
import { SessionView } from "@/views/session";
import { connectHub, machine, session, type Hub } from "./hub";

beforeEach(() => {
  location.hash = "";
});

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#715",
  status: "trial",
  default: false,
  requires: { web: "1.70.0", daemon: "1.70.0" },
  on: true,
  chosen: true,
  enabled: true,
  missing: [],
});
const featuresOn = (hub: Hub, ids: string[]) => hub.say({ type: "beta", beta: { channel: "beta", features: ids.map(feature), concluded: [] } });

const home: AgentAccount = { id: "home", status: "available", email: "me@example.com", plan: "max", default: true };
// What gasho-daemon relays: a name it was given on the working server, which the screen must not take for HTML.
const api: AgentAccount = { id: "p1", status: "available", default: false, api: { name: "<b>手元</b> の Qwen", model: "qwen3-coder" } };
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], {
    name: "Linux",
    canLaunch: true,
    canReadUsage: true,
    canManageAccounts: true,
    canPickAccount: true,
    canReadAccountUsage: true,
    folders: ["/repo"],
    features: ["model", "effort"],
    agents: { claude: { status: "available" } },
    accounts: { claude: { accounts: [home, api] } },
    ...extra,
  });

test("the screen says it knows api-accounts", () => {
  expect(BETA_FEATURES).toContain(API_ACCOUNTS);
});

test("the launch form offers the API connection beside the home login only with both Beta features, and sends its id", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()] });
  render(<LaunchPanel onClose={() => {}} />);
  // Off, or with session-accounts alone: the home login is the only one, and no account is offered, as before.
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await featuresOn(hub, [SESSION_ACCOUNTS]);
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();
  await featuresOn(hub, [API_ACCOUNTS]);
  expect(screen.queryByRole("combobox", { name: "アカウント" })).toBeNull();

  await featuresOn(hub, [SESSION_ACCOUNTS, API_ACCOUNTS]);
  const picker = screen.getByRole<HTMLSelectElement>("combobox", { name: "アカウント" });
  expect([...picker.options].map((o) => o.text)).toEqual(["me@example.com（既定）", "<b>手元</b> の Qwen · qwen3-coder"]);
  expect(picker.querySelector("b")).toBeNull();
  await user.selectOptions(picker, "p1");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", cwd: "/repo", account: "p1" });
});

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;

test("a session of an API connection names it in its header, and its chat box shows its model, switching to none of Claude Code's", async () => {
  const user = userEvent.setup();
  const m = linux({ sessions: [session("s1", { name: "API で", cwd: "/repo", model: "qwen3-coder", account: "p1" })] });
  const hub = await connectHub({ machines: [m] });
  render(<SessionView machine="linux" sessionId="s1" onSessionAction={() => {}} onAskTrust={() => {}} />);
  const header = screen.getByRole("banner");
  // Off: as before, Claude Code's models.
  expect(within(header).queryByText("<b>手元</b> の Qwen")).toBeNull();
  expect(screen.getByRole("button", { name: /^モデル：qwen3-coder（選び直す）/ })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /^モデル：/ }));
  expect(within(screen.getByRole("listbox", { name: "モデル" })).getAllByRole("option").length).toBeGreaterThan(1);
  await user.keyboard("{Escape}");

  await featuresOn(hub, [SESSION_ACCOUNTS, API_ACCOUNTS]);
  const named = within(header).getByText("<b>手元</b> の Qwen");
  expect(named.closest("[title]")?.getAttribute("title")).toBe("このセッションの API 接続（qwen3-coder）");
  expect(header.querySelector("b")).toBeNull();
  await user.click(screen.getByRole("button", { name: /^モデル：qwen3-coder/ }));
  const options = within(screen.getByRole("listbox", { name: "モデル" })).getAllByRole("option");
  expect(options).toHaveLength(1);
  expect(options[0]!.textContent).toContain("API 接続のモデル");
  await user.click(options[0]!);
  act(() => editor().dispatch({ changes: { from: 0, insert: "続けて" } }));
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "続けて" }));
  expect(hub.commands().at(-1)).not.toHaveProperty("model");
});

test("the accounts screen shows the API connections apart, by name and model, without a default, a logout or a usage", async () => {
  const hub = await connectHub({ machines: [linux()] });
  render(<AccountsPanel />);
  const claude = screen.getByRole("group", { name: "Claude Code" });
  // Off: not shown.
  expect(within(claude).queryByRole("group", { name: "API 接続" })).toBeNull();
  expect(within(claude).getAllByRole("listitem")).toHaveLength(1);
  await featuresOn(hub, [SESSION_ACCOUNTS, API_ACCOUNTS, ACCOUNT_USAGE]);
  const apis = within(claude).getByRole("group", { name: "API 接続" });
  const row = within(apis).getByRole("listitem", { name: "<b>手元</b> の Qwen" });
  expect(row.textContent).toBe("<b>手元</b> の Qwenqwen3-coder");
  expect(within(row).queryByRole("button")).toBeNull();
  expect(within(claude).queryByRole("button", { name: /手元.*をログアウト/ })).toBeNull();
  expect(within(apis).queryByRole("button", { name: /既定にする|ログアウト/ })).toBeNull();
  expect(apis.textContent).toContain("API 接続の登録と削除は、working server で gasho-daemon account のコマンドで行います。");
  expect(apis.querySelector("b")).toBeNull();
  // Its usage is not read: it has no plan.
  const usageGets = hub.sent.filter((m): m is Extract<ClientToHub, { type: "usage.get" }> => m.type === "usage.get");
  expect(usageGets.map((g) => g.account)).toEqual(["home"]);
});

test("a session of an API connection shows no plan's limits in its footer, and reads none", async () => {
  const limits = { fiveHour: { percent: 20, resetsAt: Date.now() + 3_600_000 }, at: Date.now() };
  const hub = await connectHub({ machines: [linux({ sessions: [session("s1", { account: "p1" }), session("s2", { account: "home", limits })] })] });
  await featuresOn(hub, [SESSION_ACCOUNTS, API_ACCOUNTS, ACCOUNT_USAGE]);
  const m = getAppState().machines[0] as MachineInfo;
  const before = hub.sent.length;
  render(<SessionFooter machine={m} session={m.sessions[0]!} />);
  expect(screen.queryByRole("button", { name: /5時間の上限/ })).toBeNull();
  expect(hub.sent.slice(before).filter((s) => s.type === "usage.get")).toEqual([]);
});
