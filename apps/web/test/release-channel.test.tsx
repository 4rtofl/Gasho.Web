// The release channel (4rtofl/Gasho.Epic#261, Gasho.Web#130): the settings' 「Beta を有効にする」, asked before it is
// turned Off, Stable's versions, and the 端末 screen's rows saying a program newer than Stable's stays as it is.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaInfo, LatestVersions, MachineInfo, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { App } from "@/App";
import { DaemonUpdates } from "@/components/daemon-updates";
import { ReleaseChannelSection } from "@/components/release-channel-settings";
import { WebRowView } from "@/components/web-update-row";
import { AHEAD_TEXT, STABLE_CONFIRM_LINES, daemonAhead, hubAhead, webAhead } from "@/lib/channel";
import { webUpdateTo } from "@/lib/web-update";
import { hubUpdateTo } from "@/lib/server-update";
import { updateTo } from "@/lib/daemon-update";
import { connectHub, machine, pageFetch } from "./hub";

const server = (extra: Partial<ServerInfo> = {}): ServerInfo => ({
  version: "1.43.0",
  update: { canUpdate: true },
  releaseChannel: "beta",
  ...extra,
});
const betaLatest: LatestVersions = {
  channel: "beta",
  hub: "1.44.0",
  daemon: "1.44.0",
  checkedAt: Date.now(),
};
const stableLatest: LatestVersions = {
  channel: "stable",
  hub: "1.42.0",
  daemon: "1.42.0",
  hubAhead: true,
  checkedAt: Date.now(),
};
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine("linux", [], {
    name: "Linux",
    daemonVersion: "1.43.0",
    update: { canUpdate: true },
    ...extra,
  });
const beta = (channel: "beta" | "stable"): BetaInfo => ({
  channel,
  features: [
    {
      id: "sample",
      name: "試験の機能",
      description: "試験のための機能。",
      epic: "4rtofl/Gasho.Epic#262",
      status: "trial",
      default: true,
      requires: {},
      on: true,
      chosen: false,
      enabled: channel === "beta",
      missing: [],
    },
  ],
  concluded: [],
});

const theSwitch = () => screen.getByRole("switch", { name: "Beta を有効にする" });

test("a Gasho server that knows no channel shows no switch; on Beta (the default) it is On", async () => {
  const hub = await connectHub({
    server: server({ releaseChannel: undefined }),
  });
  render(<ReleaseChannelSection />);
  expect(screen.queryByRole("switch", { name: "Beta を有効にする" })).toBeNull();
  await hub.say({ type: "server", server: server() });
  expect(theSwitch().getAttribute("aria-checked")).toBe("true");
});

test("turning it Off says what changes first, and switches to Stable only once that is confirmed", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ server: server(), latest: betaLatest });
  render(<ReleaseChannelSection />);

  await user.click(theSwitch());
  let dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText("Beta を Off にしますか？")).toBeTruthy();
  for (const line of STABLE_CONFIRM_LINES) expect(within(dialog).getByText(line)).toBeTruthy();
  expect(STABLE_CONFIRM_LINES).toEqual([
    "Stable に切り替わります。",
    "バージョンは、Stable が追いつくまで今のままです。",
    "Beta 機能は Off になり、サイドバーの「Beta 機能」も消えます。",
  ]);
  // Cancelled: nothing is sent, and it stays On.
  await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
  expect(hub.sent.some((m) => m.type === "server.channel.set")).toBe(false);
  expect(theSwitch().getAttribute("aria-checked")).toBe("true");

  await user.click(theSwitch());
  dialog = screen.getByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Off にする" }));
  expect(hub.sent.at(-1)).toMatchObject({
    type: "server.channel.set",
    channel: "stable",
  });
  await hub.answer({ ok: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await hub.say({
    type: "server",
    server: server({ releaseChannel: "stable" }),
  });
  expect(theSwitch().getAttribute("aria-checked")).toBe("false");
});

test("a channel the Gasho server refuses keeps the dialog open with why", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ server: server() });
  render(<ReleaseChannelSection />);
  await user.click(theSwitch());
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Off にする",
    }),
  );
  await hub.answer({
    ok: false,
    error: "チャネルの指定が正しくありません（beta か stable）。",
  });
  expect(within(screen.getByRole("alertdialog")).getByText("チャネルの指定が正しくありません（beta か stable）。")).toBeTruthy();
});

test("turning it On again switches to Beta at once", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({
    server: server({ releaseChannel: "stable" }),
    latest: stableLatest,
  });
  render(<ReleaseChannelSection />);
  await user.click(theSwitch());
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(hub.sent.at(-1)).toMatchObject({
    type: "server.channel.set",
    channel: "beta",
  });
});

test("on Stable the section says Stable's versions, and that a newer one running stays until Stable catches up", async () => {
  const user = userEvent.setup();
  const web: WebUpdateInfo = {
    version: "1.43.0",
    canUpdate: true,
    channel: "stable",
    latest: { version: "1.42.0" },
    ahead: true,
  };
  await connectHub(
    {
      server: server({ releaseChannel: "stable" }),
      latest: stableLatest,
      machines: [linux(), machine("mac", [], { name: "Mac", daemonVersion: "1.42.0" })],
    },
    pageFetch(() => ({ status: 200, body: web }), []),
  );
  render(<ReleaseChannelSection />);
  await user.click(screen.getByText("Beta を有効にする"));
  const rowOf = (label: string) => screen.getByText(label, { selector: "span" }).closest("li")!;
  expect(screen.getByText("Stable の今のバージョン")).toBeTruthy();
  expect(rowOf("Gasho サーバー").textContent).toBe(`Gasho サーバー1.42.0${AHEAD_TEXT}`);
  expect(rowOf("gasho-daemon（Linux）").textContent).toContain(AHEAD_TEXT);
  // The same version as Stable's: nothing to say.
  expect(rowOf("gasho-daemon（Mac）").textContent).toBe("gasho-daemon（Mac）1.42.0");
  await vi.waitFor(() => expect(rowOf("Web（gasho-web）").textContent).toBe(`Web（gasho-web）1.42.0${AHEAD_TEXT}`));
});

test("after turning it Off, the sidebar's 「Beta 機能」 goes away as the Gasho server sends the Beta features again", async () => {
  const user = userEvent.setup();
  location.hash = "#/settings";
  render(<App />);
  const hub = await connectHub({
    server: server(),
    latest: betaLatest,
    beta: beta("beta"),
  });
  expect(screen.getAllByText("Beta 機能").length).toBeGreaterThan(0);
  await user.click(theSwitch());
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Off にする",
    }),
  );
  expect(hub.sent.at(-1)).toMatchObject({
    type: "server.channel.set",
    channel: "stable",
  });
  // What gasho-hub does on server.channel.set (docs/release-channel.md of 4rtofl/Gasho.Hub).
  await hub.answer({ ok: true });
  await hub.say({
    type: "server",
    server: server({ releaseChannel: "stable" }),
  });
  await hub.say({ type: "beta", beta: beta("stable") });
  expect(screen.queryByText("Beta 機能")).toBeNull();
  location.hash = "#/";
});

test("on Stable no older version is offered as an update, and each program newer than Stable's says it stays", async () => {
  const s = server({ releaseChannel: "stable" });
  expect(hubUpdateTo(s, stableLatest)).toBeUndefined();
  expect(hubAhead(s, stableLatest)).toBe(true);
  // Without hubAhead (said by the version alone), and not on Beta.
  expect(hubAhead(s, { ...stableLatest, hubAhead: undefined })).toBe(true);
  expect(hubAhead(s, { ...stableLatest, hub: "1.43.0", hubAhead: undefined })).toBe(false);
  expect(hubAhead(server({ version: "1.45.0" }), betaLatest)).toBe(false);
  // Stable newer than the running one: an update, as on Beta.
  expect(hubUpdateTo(server({ version: "1.41.0" }), stableLatest)).toBe("1.42.0");

  expect(updateTo(linux(), stableLatest)).toBeUndefined();
  expect(daemonAhead(linux(), stableLatest)).toBe(true);
  expect(daemonAhead(linux({ daemonVersion: "1.42.0" }), stableLatest)).toBe(false);
  expect(daemonAhead(linux(), { ...betaLatest, daemon: "1.40.0" })).toBe(false);

  const web: WebUpdateInfo = {
    version: "1.43.0",
    canUpdate: true,
    channel: "stable",
    latest: { version: "1.42.0" },
  };
  expect(webUpdateTo(web)).toBeUndefined();
  expect(webAhead(web)).toBe(true);
  expect(webAhead({ ...web, channel: "beta" })).toBe(false);
  expect(webAhead({ ...web, channel: undefined })).toBe(false);
});

test("the 端末 screen says Stable's versions, and a row newer than Stable's that it stays as it is", async () => {
  await connectHub(
    {
      server: server({ releaseChannel: "stable" }),
      latest: stableLatest,
      machines: [linux()],
    },
    pageFetch(
      () => ({
        status: 200,
        body: {
          version: "1.43.0",
          canUpdate: true,
          channel: "stable",
          latest: { version: "1.42.0" },
          ahead: true,
        },
      }),
      [],
    ),
  );
  render(<DaemonUpdates />);
  expect(screen.getByText(/^Stable の今のバージョン：Gasho サーバー 1\.42\.0・gasho-daemon 1\.42\.0/)).toBeTruthy();
  const rows = screen.getAllByText(AHEAD_TEXT);
  // The Gasho server and the working server; gasho-web once /web/update is read.
  expect(rows.length).toBeGreaterThanOrEqual(2);
  await vi.waitFor(() => expect(screen.getAllByText(AHEAD_TEXT).length).toBe(3));
  expect(screen.queryByRole("button", { name: /1\.42\.0 に更新/ })).toBeNull();
});

test("the gasho-web row says it stays on Stable, and that it is the latest on Beta", () => {
  const { unmount } = render(
    <ul>
      <WebRowView
        info={{
          version: "1.43.0",
          canUpdate: true,
          channel: "stable",
          latest: { version: "1.42.0" },
          ahead: true,
        }}
        now={Date.now()}
        updated={false}
        to={undefined}
        back={undefined}
        onUpdate={() => {}}
      />
    </ul>,
  );
  expect(screen.getByText(AHEAD_TEXT)).toBeTruthy();
  unmount();
  render(
    <ul>
      <WebRowView
        info={{
          version: "1.43.0",
          canUpdate: true,
          channel: "beta",
          latest: { version: "1.43.0" },
        }}
        now={Date.now()}
        updated={false}
        to={undefined}
        back={undefined}
        onUpdate={() => {}}
      />
    </ul>,
  );
  expect(screen.getByText("最新のバージョンです。")).toBeTruthy();
});
