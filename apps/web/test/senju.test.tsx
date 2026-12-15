// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The screens of Senjus (the Beta feature senju, 4rtofl/Gasho.Epic#782): the question of a session's screen tools and
// its three answers (with `holder`, moving the grant), a session's grants on its card on the home (やめさせる, 画面を
// 許す), each Senju on the 端末 screen with its policy, and none of them while the feature is Off.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, PermissionRequestInfo, SenjuInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { PermissionRequests } from "@/components/permission-card";
import { BETA_FEATURES } from "@/lib/beta";
import { getAppState } from "@/lib/store";
import { DevicesView } from "@/views/devices";
import { HomeView } from "@/views/home";
import { connectHub, machine, session } from "./hub";

const feature = (enabled: boolean): BetaFeature => ({
  id: "senju",
  name: "Senju で画面を見て操作する",
  description: "",
  epic: "4rtofl/Gasho.Epic#782",
  status: "trial",
  default: false,
  requires: { web: "1.0.0", daemon: "1.0.0" },
  on: enabled,
  chosen: true,
  enabled,
  missing: [],
});
const beta = (enabled = true) => ({ channel: "beta" as const, features: [feature(enabled)], concluded: [] });

const senju = (extra: Partial<SenjuInfo> = {}): SenjuInfo => ({
  id: "d1",
  name: "DELL-PC",
  connected: true,
  version: "0.1.0",
  platform: "windows",
  screens: [{ id: "0", primary: true, width: 2560, height: 1440 }],
  policy: "ask",
  ...extra,
});

const ask = (extra: Partial<PermissionRequestInfo> = {}): PermissionRequestInfo => ({
  id: "perm-1",
  toolName: "mcp__gasho__screenshot",
  input: "{}",
  at: 0,
  always: "このセッションのあいだ、画面を見る",
  screen: { device: "d1", deviceName: "DELL-PC", level: "view" },
  ...extra,
});

function showAsk(r: PermissionRequestInfo) {
  const s = session("s1", { status: "waiting", permissionRequests: [r] });
  return render(<PermissionRequests machine={machine("m1", [s])} session={s} />);
}

test("the screen tells the Gasho server it knows senju", () => {
  expect(BETA_FEATURES).toContain("senju");
});

test("a question of a screen tool says the Senju and the level, and is answered this once, for the session, or refused with words for the agent", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: beta() });
  const { unmount } = showAsk(ask());
  const card = screen.getByLabelText("画面の許可");
  expect(within(card).getByText("DELL-PC の画面を見る")).toBeTruthy();
  expect(within(card).getByRole("button", { name: "このセッションのあいだ" }).title).toBe("このセッションのあいだ、画面を見る");

  await user.click(within(card).getByRole("button", { name: "今回だけ" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "permission.answer", sessionId: "s1", permissionId: "perm-1", decision: "allow" });
  await hub.answer({ ok: false, error: "もう答えられません。" });

  await user.click(within(card).getByRole("button", { name: "このセッションのあいだ" }));
  expect(hub.commands().at(-1)).toMatchObject({ permissionId: "perm-1", decision: "always" });
  await hub.answer({ ok: false, error: "もう答えられません。" });

  // 断る opens a field for the agent; refused without words, nothing else goes.
  await user.click(within(card).getByRole("button", { name: "断る" }));
  await user.type(screen.getByRole("textbox", { name: "Claude に伝えること" }), "今は触らないで");
  await user.click(within(card).getByRole("button", { name: "断る" }));
  expect(hub.commands().at(-1)).toMatchObject({ permissionId: "perm-1", decision: "deny", message: "今は触らないで" });
  unmount();

  // Operating, and with the keys: 3 refuses without words.
  const keys = { escape: () => true };
  const s = session("s1", { status: "waiting", permissionRequests: [ask({ screen: { device: "d1", deviceName: "DELL-PC", level: "operate" } })] });
  render(<PermissionRequests machine={machine("m1", [s])} session={s} keys={keys} />);
  expect(screen.getByText("DELL-PC の画面を操作する")).toBeTruthy();
  await user.keyboard("3");
  expect(hub.commands().at(-1)).toMatchObject({ decision: "deny" });
  expect(hub.commands().at(-1)).not.toHaveProperty("message");
});

test("while another session operates the Senju, the question offers to move it here, not this once", async () => {
  const user = userEvent.setup();
  const other = session("s2", { name: "GPUI の確かめ" });
  const hub = await connectHub({ beta: beta(), machines: [machine("m1", [other], { name: "devbox" })] });
  showAsk(ask({ always: undefined, screen: { device: "d1", deviceName: "DELL-PC", level: "operate", holder: { machine: "m1", sessionId: "s2" } } }));
  const card = screen.getByLabelText("画面の許可");
  expect(within(card).queryByRole("button", { name: "今回だけ" })).toBeNull();
  expect(within(card).getByText(/今は「GPUI の確かめ（devbox）」が操作しています/)).toBeTruthy();
  await user.click(within(card).getByRole("button", { name: "このセッションに移す" }));
  expect(hub.commands().at(-1)).toMatchObject({ permissionId: "perm-1", decision: "always" });
});

test("with senju Off, a question with screen is a permission request as any other", async () => {
  await connectHub({ beta: beta(false) });
  showAsk(ask());
  expect(screen.queryByLabelText("画面の許可")).toBeNull();
  expect(screen.getByText("権限の確認")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "今回だけ" })).toBeNull();
});

test("a session's card shows its grants, takes one back, and grants another Senju, moving it from the session operating it", async () => {
  const user = userEvent.setup();
  const s = session("s1", {
    name: "画面のセッション",
    lastActivityAt: Date.now(),
    screenGrants: [{ device: "d1", deviceName: "DELL-PC", level: "operate" }],
  });
  const other = session("s2", { name: "GPUI の確かめ", lastActivityAt: Date.now() });
  const hub = await connectHub({
    beta: beta(),
    machines: [machine("m1", [s, other], { name: "devbox" })],
    senju: [senju(), senju({ id: "d2", name: "Mac mini", platform: "macos", operator: { machine: "m1", sessionId: "s2" } }), senju({ id: "d3", name: "封じた", policy: "off" })],
  });
  render(<HomeView />);
  // The card still opens the session with its button; the grants are beside it, not in it.
  const open = await screen.findByRole("button", { name: /画面のセッション/ });
  const grants = screen.getByRole("group", { name: "画面の許可" });
  expect(open.contains(grants)).toBe(false);
  expect(within(grants).getByText("DELL-PC・操作する")).toBeTruthy();
  // Only the session with grants has the strip.
  expect(screen.getAllByRole("group", { name: "画面の許可" })).toHaveLength(1);

  await user.click(within(grants).getByRole("button", { name: "DELL-PC をやめさせる" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "screen.revoke", machine: "m1", sessionId: "s1", device: "d1" });
  await hub.answer({ ok: true });

  await user.click(within(grants).getByRole("button", { name: "画面を許す" }));
  const dialog = await screen.findByRole("dialog", { name: "画面を許す" });
  // A Senju set to 使わせない cannot be picked.
  expect(within(dialog).getByRole<HTMLInputElement>("radio", { name: /封じた/ }).disabled).toBe(true);
  await user.click(within(dialog).getByRole("radio", { name: /Mac mini/ }));
  await user.click(within(dialog).getByRole("radio", { name: /操作する/ }));
  expect(within(dialog).getByText(/今は「GPUI の確かめ（devbox）」が操作しています。許すと、このセッションに移ります。/)).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "GPUI の確かめ（devbox） から移す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "screen.grant", machine: "m1", sessionId: "s1", device: "d2", level: "operate" });
  await hub.answer({ ok: true });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  // Viewing moves nothing: the button only grants.
  await user.click(within(grants).getByRole("button", { name: "画面を許す" }));
  const again = await screen.findByRole("dialog", { name: "画面を許す" });
  await user.click(within(again).getByRole("radio", { name: /Mac mini/ }));
  expect(within(again).queryByText(/操作しています/)).toBeNull();
  await user.click(within(again).getByRole("button", { name: "許す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "screen.grant", device: "d2", level: "view" });
});

test("with senju Off, a session's card shows no grants", async () => {
  const s = session("s1", { name: "画面のセッション", lastActivityAt: Date.now(), screenGrants: [{ device: "d1", deviceName: "DELL-PC", level: "view" }] });
  await connectHub({ beta: beta(false), machines: [machine("m1", [s])], senju: [senju()] });
  render(<HomeView />);
  await screen.findByRole("button", { name: /画面のセッション/ });
  expect(screen.queryByRole("group", { name: "画面の許可" })).toBeNull();
  expect(screen.queryByText(/DELL-PC/)).toBeNull();
});

test("the 端末 screen shows each Senju, how it stands and who operates it, and changes its policy", async () => {
  const user = userEvent.setup();
  const s = session("s2", { name: "GPUI の確かめ" });
  const hub = await connectHub({
    beta: beta(),
    machines: [machine("m1", [s], { name: "devbox" })],
    senju: [senju({ operator: { machine: "m1", sessionId: "s2" } }), senju({ id: "d2", name: "Mac mini", platform: "macos", needsHuman: "画面収録の許可を確かめてください" })],
  });
  render(<DevicesView />);
  const dell = screen.getByRole("article", { name: "DELL-PC" });
  expect(within(dell).getByText(/接続中・Windows/)).toBeTruthy();
  expect(within(dell).getByText("gasho-senju 0.1.0")).toBeTruthy();
  expect(within(dell).getByText("GPUI の確かめ（devbox）")).toBeTruthy();
  expect(within(dell).getByRole<HTMLInputElement>("radio", { name: /毎回聞く/ }).checked).toBe(true);
  const mac = screen.getByRole("article", { name: "Mac mini" });
  expect(within(mac).getByText(/人の操作が要ります/)).toBeTruthy();
  expect(within(mac).getByText("画面収録の許可を確かめてください")).toBeTruthy();

  await user.click(within(dell).getByRole("radio", { name: /見るのは聞かない/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "senju.policy.set", device: "d1", policy: "view" });
  await hub.answer({ ok: false, error: "Senju が見つかりません。" });
  expect(within(dell).getByRole("alert").textContent).toBe("Senju が見つかりません。");
  // Refused: it stays as the Gasho server says it is.
  expect(within(dell).getByRole<HTMLInputElement>("radio", { name: /毎回聞く/ }).checked).toBe(true);

  await user.click(within(dell).getByRole("radio", { name: /聞かずに操作させる/ }));
  await hub.answer({ ok: true });
  // The Gasho server tells every browser again: the screen shows it, stopped now.
  await hub.say({ type: "senju", devices: [senju({ policy: "operate", stopped: true })] });
  expect(getAppState().senju).toHaveLength(1);
  const after = screen.getByRole("article", { name: "DELL-PC" });
  expect(within(after).getByRole<HTMLInputElement>("radio", { name: /聞かずに操作させる/ }).checked).toBe(true);
  expect(within(after).getByText(/止めるスイッチが入っています/)).toBeTruthy();
  expect(screen.queryByRole("article", { name: "Mac mini" })).toBeNull();
});

test("with senju Off, the 端末 screen has no Senju", async () => {
  await connectHub({ beta: beta(false), machines: [machine("m1", [])], senju: [senju()] });
  render(<DevicesView />);
  expect(screen.queryByRole("heading", { name: "Senju" })).toBeNull();
  expect(screen.queryByText("DELL-PC")).toBeNull();
});
