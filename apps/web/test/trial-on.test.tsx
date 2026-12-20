// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho.Web keeps the trial features of the Beta features shown until it is retired (4rtofl/Gasho.Web#384,
// 4rtofl/Gasho.Epic#1016): it has no 「Beta 機能」 screen and no switch between Beta and Stable, reads neither what a
// Gasho server tells of the Beta features nor its release channel, and offers the latest versions whatever channel an
// older Gasho server says it is on. Each trial feature is shown with a Gasho server that tells it Off in its own test
// (OLD_BETA_OFF of ./hub); these are the rest.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LatestVersions, MachineInfo, ServerInfo } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { LaunchPanel } from "@/views/launch";
import { DevicesView } from "@/views/devices";
import { connectHub, machine, OLD_BETA_OFF, pageFetch } from "./hub";

beforeEach(() => {
  location.hash = "#/";
  localStorage.clear();
});

/** What an older Gasho server said of itself: on the release channel `channel` (4rtofl/Gasho.Epic#261). */
const oldServer = (channel: "beta" | "stable", extra: Partial<ServerInfo> = {}): ServerInfo => ({ version: "1.43.0", update: { canUpdate: true }, releaseChannel: channel, ...extra }) as ServerInfo;
/** The Beta features as an older Gasho server on the Beta channel told them, the trial ones On. */
const OLD_BETA_ON = { ...OLD_BETA_OFF, channel: "beta", features: OLD_BETA_OFF.features.map((f) => ({ ...f, on: true, enabled: true })) };
const linux = (extra: Partial<MachineInfo> = {}) => machine("linux", [], { name: "Linux", daemonVersion: "1.43.0", update: { canUpdate: true }, ...extra });
const nav = () => screen.getByRole("navigation", { name: "メニュー" });

test("the page says no Beta features it knows when it connects, nor when it connects again", async () => {
  const hub = await connectHub();
  const said = hub.sent.find((m) => m.type === "features");
  expect(said).toMatchObject({ type: "features", features: ["machine.sessions"] });
  expect(said).not.toHaveProperty("beta");
  hub.drop();
  const again = await hub.reopen();
  expect(again.find((m) => m.type === "features")).not.toHaveProperty("beta");
});

test("the sidebar has no 「Beta 機能」, also with an older Gasho server on the Beta channel that tells of them", async () => {
  render(<App />);
  await connectHub({ beta: OLD_BETA_ON, server: oldServer("beta") });
  await within(nav()).findByRole("button", { name: "端末" });
  expect(within(nav()).queryByRole("button", { name: "Beta 機能" })).toBeNull();
});

test("the old link of the 「Beta 機能」 screen opens the home", async () => {
  location.hash = "#/beta/session-tab-pin";
  render(<App />);
  await connectHub({ beta: OLD_BETA_ON, server: oldServer("beta") });
  expect(await screen.findByRole("heading", { name: "ホーム", level: 1 })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Beta 機能" })).toBeNull();
});

test("設定 › このアプリについて has no switch between Beta and Stable, on either channel of an older Gasho server", async () => {
  for (const channel of ["beta", "stable"] as const) {
    location.hash = "#/settings/about";
    const view = render(<App />);
    await connectHub({ beta: channel === "beta" ? OLD_BETA_ON : OLD_BETA_OFF, server: oldServer(channel) });
    await screen.findAllByRole("heading", { name: /^バージョン/ });
    expect(screen.queryByRole("switch", { name: "Beta を有効にする" })).toBeNull();
    expect(screen.queryByText(/Stable/)).toBeNull();
    view.unmount();
  }
});

test("with a Gasho server that tells neither Beta features nor a channel, the home, the 端末 screen and the settings work, and the page asks for neither", async () => {
  const user = userEvent.setup();
  render(<App />);
  const hub = await connectHub({ server: { version: "1.99.0", update: { canUpdate: true } }, machines: [linux()] });
  expect(await screen.findByRole("heading", { name: "ホーム", level: 1 })).toBeTruthy();
  await user.click(within(nav()).getByRole("button", { name: "端末" }));
  expect(await screen.findByRole("region", { name: "全体の状態" })).toBeTruthy();
  await user.click(within(nav()).getByRole("button", { name: "設定" }));
  location.hash = "#/settings/about";
  expect((await screen.findAllByRole("heading", { name: /^バージョン/ })).length).toBeGreaterThan(0);
  expect(hub.sent.filter((m) => (m.type as string) === "beta.set" || (m.type as string) === "server.channel.set")).toEqual([]);
});

test("a session started from the screen asks gasho-daemon for the rules of data-table (tables), a trial feature kept on", async () => {
  const user = userEvent.setup();
  const a = machine("a", [], { name: "A", canLaunch: true, canLaunchTables: true, daemonVersion: "1.99.0", folders: ["/a/one"] });
  const hub = await connectHub({ beta: OLD_BETA_OFF, machines: [a] });
  render(<LaunchPanel onClose={() => {}} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", machine: "a", cwd: "/a/one", tables: true });
});

test("a gasho-daemon that does not say it takes tables (an older one, which refuses a field it does not know) is not sent it", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("a", [], { name: "A", canLaunch: true, daemonVersion: "1.99.0", folders: ["/a/one"] })] });
  render(<LaunchPanel onClose={() => {}} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", machine: "a", cwd: "/a/one" });
  expect(hub.commands().at(-1)).not.toHaveProperty("tables");
});

test("the 端末 screen offers the latest versions as updates, even those an older Gasho server looked up on Stable, and says nothing of Stable", async () => {
  const latest = { channel: "stable", hub: "1.44.0", daemon: "1.44.0", hubAhead: false, checkedAt: Date.now() } as LatestVersions;
  await connectHub(
    { server: oldServer("stable"), latest, machines: [linux()] },
    pageFetch(() => ({ status: 200, body: { version: "1.43.0", canUpdate: true, latest: { version: "1.44.0" } } }), []),
  );
  render(<DevicesView />);
  const top = within(screen.getByRole("region", { name: "全体の状態" }));
  expect(top.getByText("1.44.0 が出ています")).toBeTruthy();
  await vi.waitFor(() => expect(screen.getByRole("article", { name: "Web" })).toBeTruthy());
  for (const name of ["Gasho サーバー", "Web", "Linux"]) expect(within(screen.getByRole("article", { name })).getByText("→ 1.44.0")).toBeTruthy();
  expect(screen.queryByText(/Stable/)).toBeNull();
});

test("what an older Gasho server and gasho-web said of running newer than Stable's is not said: the 端末 screen is up to date", async () => {
  const latest = { channel: "stable", hub: "1.42.0", daemon: "1.42.0", hubAhead: true, checkedAt: Date.now() } as LatestVersions;
  await connectHub(
    { server: oldServer("stable"), latest, machines: [linux()] },
    pageFetch(() => ({ status: 200, body: { version: "1.43.0", canUpdate: true, channel: "stable", latest: { version: "1.42.0" }, ahead: true } }), []),
  );
  render(<DevicesView />);
  const top = within(screen.getByRole("region", { name: "全体の状態" }));
  await waitFor(() => expect(top.getByText("すべて最新です")).toBeTruthy());
  expect(screen.queryByText(/Stable/)).toBeNull();
  expect(screen.queryByRole("button", { name: /すべて更新/ })).toBeNull();
});
