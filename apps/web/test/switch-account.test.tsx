// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「アカウントを切り替え」 in a session's "＋" menu (the Beta feature session-account-switch, 4rtofl/Gasho.Epic#994):
// offered by a gasho-daemon that switches, not chosen mid-turn and the like (saying why, in gasho-daemon's words), and
// switching from a dialog that tells of the prompt cache, with gasho-daemon's answer when it cannot.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentAccount, BetaFeature, MachineInfo, SessionInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import {
  SWITCH_API_STAYS,
  SWITCH_BACKGROUND,
  SWITCH_IN_TURN,
  SWITCH_INPUT_WAITS,
  SWITCH_NO_TARGET,
  SWITCH_NOT_CLAUDE,
  switchBlocked,
  switchTargets,
} from "@/components/switch-account";
import { BETA_FEATURES } from "@/lib/beta";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "session-account-switch",
  name: "セッションのアカウントの切り替え",
  description: "",
  epic: "4rtofl/Gasho.Epic#994",
  status: "trial",
  default: true,
  requires: { web: "1.0.0", daemon: "1.0.0" },
  on: enabled,
  chosen: false,
  enabled,
  missing: [],
});
const beta = (enabled = true) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });

const home: AgentAccount = { id: "home", status: "available", email: "home@example.com", default: true };
const work: AgentAccount = { id: "work", status: "available", email: "work@example.com", plan: "max", default: false };
const api: AgentAccount = { id: "api", status: "available", default: false, api: { name: "社内", model: "claude-opus-5-5" } };
const out: AgentAccount = { id: "out", status: "loginRequired", email: "out@example.com", default: false };

const mac = (s: Partial<SessionInfo> = {}, extra: Partial<MachineInfo> = {}) =>
  machine("m", [session("s", s)], { canSwitchAccount: true, canPickAccount: true, features: ["files"], accounts: { claude: { accounts: [home, work, api, out] } }, ...extra });

async function view(m: MachineInfo, enabled = true) {
  const hub = await connectHub({ beta: beta(enabled), machines: [m] });
  render(<SessionView machine="m" sessionId="s" onSessionAction={() => {}} onAskTrust={() => {}} />);
  return hub;
}
const menuButton = () => screen.queryByRole("button", { name: "メニュー" });
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(menuButton()!);
  return waitFor(() => screen.getByRole("menuitem", { name: /^アカウントを切り替え/ }));
}
const dialog = () => screen.getByRole("dialog", { name: "アカウントを切り替え" });

test("the screen tells the Gasho server it knows session-account-switch", () => {
  expect(BETA_FEATURES).toContain("session-account-switch");
});

test("with the Beta feature on, a session of Claude Code has アカウントを切り替え in its ＋ menu", async () => {
  const user = userEvent.setup();
  await view(mac());
  const item = await openMenu(user);
  expect(item.getAttribute("aria-disabled")).not.toBe("true");
});

test("with the Beta feature off, there is no such item: the box keeps its attach button", async () => {
  await view(mac(), false);
  expect(menuButton()).toBeNull();
  expect(screen.getByRole("button", { name: "ファイルを添付" })).toBeTruthy();
});

test("an older gasho-daemon, which does not switch, is offered no such item", async () => {
  await view(mac({}, { canSwitchAccount: undefined }));
  expect(menuButton()).toBeNull();
});

test("mid-turn the item cannot be chosen and says why, in gasho-daemon's words", async () => {
  const user = userEvent.setup();
  await view(mac({ status: "waiting" }));
  const item = await openMenu(user);
  expect(item.getAttribute("aria-disabled")).toBe("true");
  expect(item.textContent).toContain(SWITCH_IN_TURN);
  await user.click(item);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("what keeps a session from being switched, in order, and a hibernated one is switched whatever it was doing", () => {
  expect(switchBlocked(mac(), session("s"))).toBeUndefined();
  expect(switchBlocked(mac(), session("s", { agent: "codex" }))).toBe(SWITCH_NOT_CLAUDE);
  expect(switchBlocked(mac(), session("s", { account: "api" }))).toBe(SWITCH_API_STAYS);
  expect(switchBlocked(mac(), session("s", { status: "busy" }))).toBe(SWITCH_IN_TURN);
  expect(switchBlocked(mac(), session("s", { hibernation: "resuming" }))).toBe(SWITCH_IN_TURN);
  expect(switchBlocked(mac(), session("s", { pendingInputs: 1 }))).toBe(SWITCH_INPUT_WAITS);
  expect(switchBlocked(mac(), session("s", { background: [{ id: "t", kind: "shell", title: "npm test" }] }))).toBe(SWITCH_BACKGROUND);
  expect(switchBlocked(mac(), session("s", { hibernation: "hibernated", status: "unknown", pendingInputs: 1 }))).toBeUndefined();
  const alone = mac({}, { accounts: { claude: { accounts: [home, out] } } });
  expect(switchBlocked(alone, session("s"))).toBe(SWITCH_NO_TARGET);
});

test("a session of Codex shows the item but cannot be switched", async () => {
  const user = userEvent.setup();
  await view(mac({ agent: "codex" }));
  const item = await openMenu(user);
  expect(item.getAttribute("aria-disabled")).toBe("true");
  expect(item.textContent).toContain(SWITCH_NOT_CLAUDE);
});

test("a conversation of an API connection stays on it; one of another account may go to an API connection", async () => {
  const user = userEvent.setup();
  await view(mac({ account: "api" }));
  const item = await openMenu(user);
  expect(item.textContent).toContain(SWITCH_API_STAYS);
  expect(switchTargets(mac(), session("s")).map((a) => a.id)).toEqual(["work", "api"]);
});

test("the accounts to switch to are those logged in, but the session's own", () => {
  expect(switchTargets(mac(), session("s", { account: "work" })).map((a) => a.id)).toEqual(["home", "api"]);
});

test("choosing it asks first, telling that the prompt cache goes, and switching sends the session and the account picked", async () => {
  const user = userEvent.setup();
  const hub = await view(mac());
  await user.click(await openMenu(user));
  const d = dialog();
  expect(d.textContent).toContain("プロンプトのキャッシュが切れる");
  expect(d.textContent).toContain("今のアカウント：home@example.com");
  expect(within(d).getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual(["work", "api"]);
  await user.click(within(d).getByRole("radio", { name: /社内/ }));
  await user.click(within(d).getByRole("button", { name: "切り替える" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.switchAccount", machine: "m", sessionId: "s", account: "api" });
  // While gasho-daemon switches, the dialog stays and cannot be pressed again.
  expect((within(d).getByRole("button", { name: "切り替え中…" }) as HTMLButtonElement).disabled).toBe(true);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeNull();
  await hub.answer({ ok: true });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("when gasho-daemon cannot switch, the dialog stays open with its reason", async () => {
  const user = userEvent.setup();
  const hub = await view(mac());
  await user.click(await openMenu(user));
  await user.click(within(dialog()).getByRole("button", { name: "切り替える" }));
  const why = "セッションの中で予約した作業があります。終わるか取り消してから切り替えてください。";
  await hub.answer({ ok: false, error: why });
  await waitFor(() => expect(dialog().textContent).toContain(why));
  expect((within(dialog()).getByRole("button", { name: "切り替える" }) as HTMLButtonElement).disabled).toBe(false);
});

test("a session that starts working while the dialog is open cannot be switched from it", async () => {
  const user = userEvent.setup();
  const hub = await view(mac());
  await user.click(await openMenu(user));
  await hub.say({ type: "machine", machine: mac({ status: "waiting" }) });
  expect(dialog().textContent).toContain(SWITCH_IN_TURN);
  expect((within(dialog()).getByRole("button", { name: "切り替える" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a hibernated session is told it takes the account when it wakes", async () => {
  const user = userEvent.setup();
  await view(mac({ hibernation: "hibernated" }));
  await user.click(await openMenu(user));
  expect(dialog().textContent).toContain("休止中のセッションは、次に再開するときに、選んだアカウントで動きます。");
});
