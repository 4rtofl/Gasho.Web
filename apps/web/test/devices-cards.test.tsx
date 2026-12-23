// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen (4rtofl/Gasho.Epic#337): the sentence at the top, the cards, what
// their 「…」 do, the 「＋」 that registers, and 「すべて更新」, which goes on while the page connects again.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DeviceInfo, LatestVersions, MachineInfo, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { machinePart, markOf, summarize, type Part } from "@/lib/devices-cards";
import { DevicesView } from "@/views/devices";
import { copyToClipboard } from "@/lib/utils";
import { connectHub, machine } from "./hub";

vi.mock("@/lib/utils", async (actual) => ({ ...(await actual<typeof import("@/lib/utils")>()), copyToClipboard: vi.fn(async () => true) }));

const latest: LatestVersions = { daemon: "0.22.0", hub: "0.7.3", checkedAt: Date.now() };
const server: ServerInfo = { version: "0.7.3", update: { canUpdate: true } };
const linux = (extra: Partial<MachineInfo> = {}) => machine("linux", [], { name: "Linux", daemonVersion: "0.21.4", update: { canUpdate: true }, ...extra });
const mac = (extra: Partial<MachineInfo> = {}) => machine("mac", [], { name: "Mac", daemonVersion: "0.22.0", update: { canUpdate: true }, ...extra });

/**
 * The page's fetch: GET /api/devices lists `devices`, POST /api/pairing-codes issues a code, /web/update is gasho-web
 * (404, none, unless `web` is given; the versions posted to it are kept in `posted`), and the rest answers as GET /api/me.
 */
function pageFetch(o: { devices?: DeviceInfo[]; web?: () => WebUpdateInfo; posted?: unknown[] } = {}): typeof globalThis.fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), location.href).pathname;
    const method = init?.method ?? "GET";
    if (path === "/web/update") {
      if (!o.web) return Response.json({ error: "not found" }, { status: 404 });
      if (method === "POST") {
        o.posted?.push(JSON.parse(String(init?.body)));
        return Response.json({ ok: true });
      }
      return Response.json(o.web());
    }
    if (path === "/api/devices" && method === "GET") return Response.json(o.devices ?? []);
    if (path === "/api/pairing-codes") return Response.json({ code: "K7QM2XPD", expiresAt: Date.now() + 10 * 60_000 });
    return Response.json({ id: "browser", kind: "browser", name: "test", createdAt: 0 });
  };
}

const top = () => screen.getByRole("region", { name: "全体の状態" });
const card = (name: string) => screen.getByRole("article", { name });

async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(within(card(name)).getByRole("button", { name: "その他の操作" }));
  return screen.findByRole("menu");
}

test("the screen is the sentence at the top and a card for each part", async () => {
  await connectHub({ machines: [linux()], latest, server }, pageFetch());
  render(<DevicesView />);
  expect(top()).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "登録コード" })).toBeNull();
  // The working server once, as a card.
  expect(screen.getAllByText("Linux")).toHaveLength(1);
  expect(card("Linux")).toBeTruthy();
});

test("the sentence at the top says an update is out, runs, is on trial and is done; the cards say it with a mark only", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], latest, server }, pageFetch());
  render(<DevicesView />);

  expect(within(top()).getByText("0.22.0 が出ています")).toBeTruthy();
  expect(within(top()).getByText("working server 1 台を更新できます")).toBeTruthy();
  expect(within(top()).getByRole("button", { name: "すべて更新（1）" })).toBeTruthy();
  expect(within(card("Linux")).getByText("→ 0.22.0")).toBeTruthy();

  // One at a time, from its 「…」: the dialog is the one the screen had before.
  await user.click(within(await openMenu(user, "Linux")).getByRole("menuitem", { name: "0.22.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.22.0 に更新しますか？" });
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  await hub.answer({ ok: true });

  await hub.say({ type: "machine", machine: linux({ update: { canUpdate: true, progress: { version: "0.22.0", step: "install", at: Date.now() } } }) });
  expect(within(top()).getByText("0.22.0 に更新しています")).toBeTruthy();
  expect(within(top()).getByText("Linux：新しいバージョンを取り込んでいます")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "更新しています" })).toBeTruthy();

  // Restarted on the new version: updated already, while gasho-daemon still watches it for a minute.
  const trial = { version: "0.22.0", step: "trial" as const, at: Date.now() };
  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4", trialMs: 60_000, progress: trial } }) });
  expect(within(top()).getByText("0.22.0 に更新しました")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "更新しました" })).toBeTruthy();
  expect(screen.queryByRole("img", { name: /更新しています|確かめています/ })).toBeNull();

  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } }) });
  expect(within(top()).getByText("0.22.0 に更新しました")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "更新しました" })).toBeTruthy();
});

test("a new version on trial is told of as updated, wherever its update was started, until it stops and goes back by itself", async () => {
  const at = Date.now();
  const hub = await connectHub(
    { machines: [linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4", trialMs: 60_000, progress: { version: "0.22.0", step: "trial", at } } })], latest, server },
    pageFetch(),
  );
  render(<DevicesView />);
  expect(within(top()).getByText("0.22.0 に更新しました")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "更新しました" })).toBeTruthy();

  await hub.say({
    type: "machine",
    machine: linux({ update: { canUpdate: true, previous: "0.21.4", rolledBack: { from: "0.22.0", to: "0.21.4", error: "exit status 1", at } } }),
  });
  expect(within(top()).getByText("0.22.0 にできなかったものがあります")).toBeTruthy();
  expect(within(card("Linux")).getByText("0.22.0 が起動しなかったので、0.21.4 に自動で戻しました（たった今）。")).toBeTruthy();
  expect(within(card("Linux")).getByText("exit status 1")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "自動で戻しました" })).toBeTruthy();
});

test("a card says something only when something is to be done about it, and the sentence at the top tells of it", async () => {
  const hub = await connectHub(
    {
      machines: [
        mac({ agents: { claude: { status: "available", version: "2.1.341" } } }),
        linux({ update: { canUpdate: true, failed: { version: "0.22.0", error: "disk full", at: Date.now() } } }),
        machine("old", [], { name: "Old", daemonVersion: "0.21.0" }),
        mac({ id: "out", name: "Out", agents: { claude: { status: "loginRequired", version: "2.1.341" } } }),
      ],
      latest,
      server,
    },
    pageFetch(),
  );
  render(<DevicesView />);

  expect(within(top()).getByText("0.22.0 にできなかったものがあります")).toBeTruthy();
  expect(within(top()).getByText("1 つは前のバージョンのままです")).toBeTruthy();
  expect(within(card("Linux")).getByText("0.22.0 への更新に失敗しました（たった今）。何も変えていません。")).toBeTruthy();
  expect(within(card("Linux")).getByText("disk full")).toBeTruthy();
  expect(within(card("Linux")).getByRole("img", { name: "更新できませんでした" })).toBeTruthy();
  // One that cannot be updated from Gasho: the command that makes it updatable.
  expect(within(card("Old")).getByRole("button", { name: "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh" })).toBeTruthy();
  // Not logged in: the command, on its agent's line.
  const login = within(within(card("Out")).getByRole("list", { name: "エージェント" })).getByRole("listitem");
  expect(within(login).getByText("ログインしていません")).toBeTruthy();
  expect(within(login).getByRole("button", { name: "claude auth login" })).toBeTruthy();
  // The one with nothing to do says nothing but what it is.
  expect(within(card("Mac")).queryByRole("button", { name: /curl|auth/ })).toBeNull();
  expect(card("Mac").textContent).toBe("Mac接続中・gasho-daemon 0.22.0Claude Code2.1.341");

  // Once the update that failed is done, the sentence tells of the one not logged in.
  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true } }) });
  expect(within(top()).getByText("Claude Code にログインしていません")).toBeTruthy();
  expect(within(top()).getByText("Out で Claude Code を使えません")).toBeTruthy();
});

test("one 「すべて更新」 gave up waiting on is told of as not updated until it runs the version it was updated to", () => {
  const failure = "0.22.0 への更新が10分たっても終わらないので、待たずに次に進みました。";
  const now = Date.now();
  const title = (part: Part) => summarize({ parts: [part], connected: true, synced: true, latest, logins: [], dbFailing: false, now }).title;
  const before = machinePart(linux(), { latest, now, to: "0.22.0", started: "0.22.0", failure });
  expect(markOf(before, false)).toEqual({ kind: "failed" });
  expect(title(before)).toBe("0.22.0 にできなかったものがあります");
  // Its update was done later, while the screen was open.
  const after = machinePart(linux({ daemonVersion: "0.22.0" }), { latest, now, started: "0.22.0", failure });
  expect(markOf(after, false)).toEqual({ kind: "done" });
  expect(title(after)).toBe("0.22.0 に更新しました");
});

test("a card's 「…」 takes it back to its previous version, renames it and revokes its registration; a browser's renames and revokes", async () => {
  const user = userEvent.setup();
  const devices: DeviceInfo[] = [
    { id: "b1", kind: "browser", name: "iPhone", createdAt: 0, current: true },
    { id: "linux", kind: "machine", name: "Linux", createdAt: 1 },
  ];
  const hub = await connectHub({ machines: [linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.3" } })], latest, server }, pageFetch({ devices }));
  render(<DevicesView />);
  await screen.findByRole("list", { name: "ブラウザ" });

  let menu = await openMenu(user, "Linux");
  expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["0.21.3 に戻す", "名前を変更", "登録を取り消す"]);
  await user.click(within(menu).getByRole("menuitem", { name: "0.21.3 に戻す" }));
  await user.click(within(screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.21.3 に戻しますか？" })).getByRole("button", { name: "キャンセル" }));

  menu = await openMenu(user, "Linux");
  await user.click(within(menu).getByRole("menuitem", { name: "名前を変更" }));
  expect(within(screen.getByRole("dialog", { name: "名前を変更" })).getByRole<HTMLInputElement>("textbox", { name: "名前" }).value).toBe("Linux");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  menu = await openMenu(user, "Linux");
  await user.click(within(menu).getByRole("menuitem", { name: "登録を取り消す" }));
  expect(screen.getByRole("alertdialog", { name: "working server「Linux」の登録を取り消しますか？" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

  const browser = within(screen.getByRole("list", { name: "ブラウザ" })).getByRole("listitem", { name: "iPhone" });
  expect(within(browser).getByText("この端末")).toBeTruthy();
  await user.click(within(browser).getByRole("button", { name: "その他の操作" }));
  expect(within(await screen.findByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["名前を変更", "登録を取り消す"]);
  await user.click(screen.getByRole("menuitem", { name: "登録を取り消す" }));
  expect(screen.getByRole("alertdialog", { name: "このブラウザの登録を取り消しますか？" })).toBeTruthy();
});

test("the 「＋」 by a section opens the registration code, on the tab of what it registers", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], latest, server }, pageFetch());
  render(<DevicesView />);
  // No section of its own for the code.
  expect(screen.queryByText("登録コード")).toBeNull();

  await user.click(screen.getByRole("button", { name: "working server を登録" }));
  let dialog = screen.getByRole("dialog", { name: "端末を登録" });
  expect(await within(dialog).findByText("K7QM2XPD")).toBeTruthy();
  expect(within(dialog).getByRole("tab", { name: "working server" }).getAttribute("aria-selected")).toBe("true");
  expect(within(dialog).getByRole("button", { name: /^curl -fsSL https:\/\/gasho\.4rtofl\.org\/daemon\/install\.sh \| sh -s -- --server .+ --code K7QM2XPD$/ })).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "閉じる" }));

  await user.click(screen.getByRole("button", { name: "ブラウザを登録" }));
  dialog = screen.getByRole("dialog", { name: "端末を登録" });
  await within(dialog).findByText("K7QM2XPD");
  expect(within(dialog).getByRole("tab", { name: "ブラウザ" }).getAttribute("aria-selected")).toBe("true");
  expect(within(dialog).getByText("新しい端末で Gasho を開き、このコードを入力します。")).toBeTruthy();
});

test("the button by the registration code copies it, and shows a check and says so for a while", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], latest, server }, pageFetch());
  render(<DevicesView />);
  await user.click(screen.getByRole("button", { name: "ブラウザを登録" }));
  const dialog = screen.getByRole("dialog", { name: "端末を登録" });
  await within(dialog).findByText("K7QM2XPD");
  const copy = within(dialog).getByRole("button", { name: "登録コードをコピー" });
  const status = within(dialog).getByRole("status");
  expect(status.textContent).toBe("");
  vi.mocked(copyToClipboard).mockClear();

  await user.click(copy);
  expect(copyToClipboard).toHaveBeenCalledWith("K7QM2XPD");
  expect(status.textContent).toBe("コピーしました");
  expect(copy.querySelector(".lucide-check")).toBeTruthy();
  await waitFor(() => expect(status.textContent).toBe(""), { timeout: 3000 });
  expect(copy.querySelector(".lucide-copy")).toBeTruthy();

  // The code itself still copies with a click.
  await user.click(within(dialog).getByRole("button", { name: "K7QM2XPD" }));
  expect(copyToClipboard).toHaveBeenLastCalledWith("K7QM2XPD");
});

test("without the Gasho server, and without a working server, the screen says so in its sections", async () => {
  const hub = await connectHub({ machines: [], latest, server }, pageFetch());
  render(<DevicesView />);
  expect(screen.getByText("working server はまだありません")).toBeTruthy();
  expect(within(top()).getByText("すべて最新です")).toBeTruthy();

  hub.drop();
  expect(await within(top()).findByText("Gasho サーバーにつながっていません")).toBeTruthy();
  // working server, ブラウザ and Senju.
  expect(screen.getAllByText("Gasho サーバーにつながると出します。")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "working server を登録" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "ブラウザを登録" })).toHaveProperty("disabled", true);
  expect(within(card("Gasho サーバー")).getByText("gasho-hub・バージョンは不明")).toBeTruthy();
});

test("「すべて更新」 asks with the list and a line, and goes on to Web after the Gasho server's restart, as the page connects again", async () => {
  const user = userEvent.setup();
  let web: WebUpdateInfo = { version: "0.1.0", canUpdate: true, latest: { version: "0.2.0", hubProtocol: 2 }, hubProtocol: 1, blocked: "Gasho サーバーを先に上げてください。" };
  const posted: unknown[] = [];
  const hubLatest = { ...latest, hub: "0.8.0" };
  const hub = await connectHub({ machines: [linux()], latest: hubLatest, server }, pageFetch({ web: () => web, posted }));
  render(<DevicesView />);

  await user.click(await within(top()).findByRole("button", { name: "すべて更新（3）" }));
  const dialog = screen.getByRole("alertdialog", { name: "3 つを更新しますか？" });
  const items = within(within(dialog).getByRole("list", { name: "更新するもの" })).getAllByRole("listitem");
  expect(items.map((i) => i.textContent)).toEqual(["Linux0.21.4 → 0.22.0", "Gasho サーバー0.7.3 → 0.8.0", "Web0.1.0 → 0.2.0"]);
  expect(within(dialog).getByText("上から順に更新します。セッションは止まりません。この画面を離れると、残りは更新しません。")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));

  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  expect(within(top()).getByText("更新しています（1/3）")).toBeTruthy();
  expect(within(card("Web")).getByText("待っています")).toBeTruthy();
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } }) });

  await vi.waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" }));
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: { ...server, update: { canUpdate: true, progress: { version: "0.8.0", step: "restart", at: Date.now() } } } });
  hub.drop();
  await hub.reopen();
  // Connected again: the snapshot of the Gasho server on its trial. The run goes on.
  await hub.say({
    type: "snapshot",
    machines: [linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } })],
    notifications: [],
    events: [],
    latest: hubLatest,
    server: { version: "0.8.0", update: { canUpdate: true, previous: "0.7.3", progress: { version: "0.8.0", step: "trial", at: Date.now() } } },
  });
  expect(within(top()).getByText("更新しています（2/3）")).toBeTruthy();
  web = { ...web, hubProtocol: 2, blocked: undefined };

  await hub.say({ type: "server", server: { version: "0.8.0", update: { canUpdate: true, previous: "0.7.3" } } });
  await vi.waitFor(() => expect(posted).toEqual([{ version: "0.2.0" }]));
});
