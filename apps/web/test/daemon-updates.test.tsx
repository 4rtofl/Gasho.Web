// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The updates on the 端末 screen's cards (4rtofl/Gasho.Epic#337): a working server's gasho-daemon, the Gasho server and
// gasho-web, one at a time from a card's 「…」 or all of them with 「すべて更新」, and what a card says of its agents.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { UPDATE_ALL_WAIT_MS } from "@/lib/daemon-update";
import { DevicesView } from "@/views/devices";
import { connectHub, machine, pageFetch, session } from "./hub";

const latest = { daemon: "0.22.0", hub: "0.8.0", checkedAt: Date.now() };
const server: ServerInfo = { version: "0.7.3", update: { canUpdate: true } };
const linux = (extra: Partial<MachineInfo> = {}) =>
  machine(
    "linux",
    [
      session("s1", { pendingInputs: 2, permissionRequests: [{ id: "p1", toolName: "Bash", input: "{}", at: 0 }] }),
      // A question read from the screen is read again after the restart: it is not counted.
      session("s2", { permissionRequests: [{ id: "question:1", toolName: "AskUserQuestion", input: "{}", at: 0 }] }),
    ],
    { name: "Linux", daemonVersion: "0.21.4", update: { canUpdate: true, previous: "0.21.3" }, ...extra },
  );

const mac = (extra: Partial<MachineInfo> = {}) => machine("mac", [], { name: "Mac", daemonVersion: "0.21.4", update: { canUpdate: true }, ...extra });

const top = () => screen.getByRole("region", { name: "全体の状態" });
const card = (name: string) => screen.getByRole("article", { name });
/** The items of a card's 「…」, opened. */
async function menuOf(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(within(card(name)).getByRole("button", { name: "その他の操作" }));
  return within(await screen.findByRole("menu"));
}
/** The lines of a working server's card for its agents, as their text. */
const agents = (name: string) => within(card(name)).queryAllByRole("listitem").map((li) => li.textContent);

test("a working server is updated after its dialog says what the update does to the work waiting there", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], latest, server });
  render(<DevicesView />);
  // The mark says what it updates to: no sentence on the card says it again.
  expect(within(card("Linux")).getByText("→ 0.22.0")).toBeTruthy();
  expect(within(card("Linux")).queryByText(/に更新できます/)).toBeNull();

  await user.click((await menuOf(user, "Linux")).getByRole("menuitem", { name: "0.22.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.22.0 に更新しますか？" });
  expect(within(dialog).getByText(/送るのを待っている入力が 2 件あります/)).toBeTruthy();
  expect(within(dialog).getByText(/権限の確認を待っているものが 1 件あります/)).toBeTruthy();
  expect(within(dialog).getByRole("link", { name: /0.21.4 からの変更を GitHub で見る/ }).getAttribute("href")).toBe(
    "https://github.com/4rtofl/Gasho.Legacy/compare/daemon-v0.21.4...daemon-v0.22.0",
  );

  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  // Escape does not close it while the answer is still to come.
  await user.keyboard("{Escape}");
  expect(within(dialog).getByRole("button", { name: "始めています…" })).toBeTruthy();
  await hub.answer({ ok: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();

  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } }) });
  expect(within(card("Linux")).getByRole("img", { name: "更新しました" })).toBeTruthy();
});

test("a working server goes back to the version it was updated from, and an update refused says why", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux({ update: { canUpdate: true, previous: "0.21.3", installed: ["0.21.3"] } })], latest, server });
  render(<DevicesView />);

  await user.click((await menuOf(user, "Linux")).getByRole("menuitem", { name: "0.21.3 に戻す" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.21.3 に戻しますか？" });
  expect(within(dialog).getByText("入っている 0.21.3 に切り替えて、gasho-daemon を動かし直します。")).toBeTruthy();
  expect(within(dialog).queryByRole("link")).toBeNull();
  await user.click(within(dialog).getByRole("button", { name: "戻す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", version: "0.21.3" });
  await hub.answer({ ok: false, error: "別の更新が進んでいます。" });
  expect(within(dialog).getByText("別の更新が進んでいます。")).toBeTruthy();
});

test("a working server that does not come back after its restart says where to look", async () => {
  const user = userEvent.setup();
  await connectHub({
    machines: [linux({ connected: false, update: { canUpdate: true, progress: { version: "0.22.0", step: "restart", at: Date.now() - 3 * 60_000 } } })],
    latest,
    server,
  });
  render(<DevicesView />);
  expect(within(top()).getByText("Linux につながりません")).toBeTruthy();
  expect(within(top()).getByText("動かし直してから2分以上たちました")).toBeTruthy();
  expect(within(card("Linux")).getByText("動かし直してから2分以上たっても、つながりません。working server のログを見てください。")).toBeTruthy();
  // Nothing to update or take back while it is away.
  expect((await menuOf(user, "Linux")).queryByRole("menuitem", { name: /に更新|に戻す/ })).toBeNull();
});

test("a gasho-daemon that cannot be updated from Gasho shows the command that makes it updatable", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [linux({ update: undefined })], latest, server });
  render(<DevicesView />);
  expect(within(card("Linux")).getByText(/Gasho から更新できません/)).toBeTruthy();
  expect(within(card("Linux")).getByRole("button", { name: "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh" })).toBeTruthy();
  expect((await menuOf(user, "Linux")).queryByRole("menuitem", { name: /に更新/ })).toBeNull();
});

test("a Rust gasho-daemon (1.x) is updated to a newer one, its changes on 4rtofl/Gasho.Daemon", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [mac({ daemonVersion: "1.0.2" })], latest: { ...latest, daemon: "1.1.0" }, server });
  render(<DevicesView />);
  await user.click((await menuOf(user, "Mac")).getByRole("menuitem", { name: "1.1.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Mac」の gasho-daemon を 1.1.0 に更新しますか？" });
  expect(within(dialog).getByRole("link", { name: /1.0.2 からの変更を GitHub で見る/ }).getAttribute("href")).toBe(
    "https://github.com/4rtofl/Gasho.Daemon/compare/daemon-v1.0.2...daemon-v1.1.0",
  );
});

test("a TypeScript gasho-daemon (0.x) is not offered a Rust one (1.x), which npm does not have: it shows install.sh's command", async () => {
  const user = userEvent.setup();
  // Updatable from Gasho, and one the Gasho server says cannot be (its reason tells of npm).
  const npm = "npx @4rtofl/gasho-daemon@latest service install";
  await connectHub({
    machines: [linux(), mac({ update: { canUpdate: false, reason: `working server で ${npm} を実行してください。`, command: npm } })],
    latest: { daemon: "1.0.2", checkedAt: latest.checkedAt },
    server,
  });
  render(<DevicesView />);
  expect(within(top()).getByText("1.0.2 が出ています")).toBeTruthy();
  for (const name of ["Linux", "Mac"]) {
    const c = within(card(name));
    expect(c.getByText("このバージョンは Gasho から 1.0.2 に更新できません。一度このコマンドで更新すると、次から Gasho で更新できます。")).toBeTruthy();
    expect(c.getByRole("button", { name: "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh" })).toBeTruthy();
    expect(c.queryByText(/npx|npm/)).toBeNull();
    const menu = await menuOf(user, name);
    expect(menu.queryByRole("menuitem", { name: /に更新/ })).toBeNull();
    await user.keyboard("{Escape}");
  }
  expect(screen.queryByRole("button", { name: /すべて更新/ })).toBeNull();
});

test("the Gasho server is updated through its own message, and the latest versions are looked up again on request", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [], latest, server });
  render(<DevicesView />);
  expect(within(top()).getByText("0.8.0 が出ています")).toBeTruthy();
  expect(within(card("Gasho サーバー")).getByText("→ 0.8.0")).toBeTruthy();

  await user.click(within(top()).getByRole("button", { name: "今すぐ調べる" }));
  expect(hub.sent.at(-1)).toEqual({ type: "latest.check" });

  await user.click((await menuOf(user, "Gasho サーバー")).getByRole("menuitem", { name: "0.8.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "Gasho サーバーを 0.8.0 に更新しますか？" });
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" });
  await hub.answer({ ok: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("the Gasho server's card says that its writes to hub.db fail, until they work again", async () => {
  const hub = await connectHub({ machines: [], latest, server });
  render(<DevicesView />);
  const failing = /データベース（hub.db）に書き込めていません/;
  // An older Gasho server, or one whose writes work, says nothing of them.
  expect(within(card("Gasho サーバー")).queryByText(failing)).toBeNull();

  const at = Date.now();
  await hub.say({ type: "server", server: { ...server, dbWriteFailed: { since: at - 12.5 * 60_000, at, error: "database or disk is full" } } });
  expect(within(card("Gasho サーバー")).getByText(failing).textContent).toMatch(/（12分前から。最後の失敗はたった今）/);
  expect(within(card("Gasho サーバー")).getByText("database or disk is full")).toBeTruthy();

  await hub.say({ type: "server", server });
  expect(within(card("Gasho サーバー")).queryByText(failing)).toBeNull();
});

test("a working server's card says whether Codex can be used, and what to do when it cannot", async () => {
  await connectHub({
    machines: [
      linux({ agents: { codex: { status: "available", version: "0.170.0" } } }),
      machine("login", [], { name: "Login", daemonVersion: "0.30.0", agents: { codex: { status: "loginRequired", version: "0.170.0" } } }),
      machine("old", [], { name: "Old", daemonVersion: "0.30.0", agents: { codex: { status: "available", version: "0.169.9" } } }),
      machine("unknown", [], { name: "Unknown", daemonVersion: "0.30.0", agents: { codex: { status: "unknown" } } }),
    ],
    latest,
    server,
  });
  render(<DevicesView />);

  // It can be used: its version only.
  expect(agents("Linux")).toEqual(["Codex0.170.0"]);
  expect(within(card("Linux")).queryByRole("button", { name: "codex login" })).toBeNull();

  expect(agents("Login")).toEqual([expect.stringMatching(/^Codex0\.170\.0ログインしていません/)]);
  expect(within(card("Login")).getByRole("button", { name: "codex login" })).toBeTruthy();

  expect(agents("Old")).toEqual(["Codex0.169.9Gasho で確かめた 0.170.0 より古い版"]);

  expect(agents("Unknown")).toEqual(["Codex状態を確かめられませんでした"]);
});

test("a working server without Codex, or offline, says nothing about it", async () => {
  await connectHub({
    machines: [
      linux({ agents: {} }),
      machine("older", [], { name: "Older", daemonVersion: "0.29.0" }),
      machine("offline", [], { name: "Offline", daemonVersion: "0.30.0", connected: false, agents: { codex: { status: "available", version: "0.170.0" } } }),
    ],
    latest,
    server,
  });
  render(<DevicesView />);
  for (const name of ["Linux", "Older", "Offline"]) expect(within(card(name)).queryByText(/^Codex/)).toBeNull();
});

test("a working server's card says which Claude Code it has, above Codex, and how to log in", async () => {
  await connectHub({
    machines: [
      linux({ agents: { claude: { status: "available", version: "2.1.327" }, codex: { status: "available", version: "0.170.0" } } }),
      machine("out", [], { name: "Out", daemonVersion: "0.30.0", agents: { claude: { status: "loginRequired", version: "2.1.327" } } }),
    ],
    latest,
    server,
  });
  render(<DevicesView />);
  expect(agents("Linux")).toEqual(["Claude Code2.1.327", "Codex0.170.0"]);
  expect(agents("Out")).toEqual([expect.stringMatching(/^Claude Code2\.1\.327ログインしていません/)]);
  expect(within(card("Out")).getByRole("button", { name: "claude auth login" })).toBeTruthy();
});

test("「すべて更新」 updates the working servers one after another, each once the one before is done, and goes on past one that fails", async () => {
  const user = userEvent.setup();
  // Not counted: one that cannot be updated from Gasho, one offline, and the Gasho server, which runs the latest.
  const hub = await connectHub({
    machines: [linux(), mac(), machine("old", [], { name: "Old", daemonVersion: "0.10.0" }), mac({ id: "away", name: "Away", connected: false })],
    latest,
    server: { ...server, version: "0.8.0" },
  });
  render(<DevicesView />);
  await user.click(within(top()).getByRole("button", { name: "すべて更新（2）" }));

  const dialog = screen.getByRole("alertdialog", { name: "2 つを 0.22.0 に更新しますか？" });
  const items = within(within(dialog).getByRole("list", { name: "更新するもの" })).getAllByRole("listitem");
  expect(items.map((i) => i.textContent)).toEqual(["Linux0.21.4 → 0.22.0", "Mac0.21.4 → 0.22.0"]);
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  // The first: started, and waited for; the next waits, and nothing else is updated meanwhile.
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  expect(within(top()).getByText("更新しています（1/2）")).toBeTruthy();
  expect(within(card("Mac")).getByText("待っています")).toBeTruthy();
  expect((await menuOf(user, "Mac")).getByRole("menuitem", { name: "0.22.0 に更新" }).getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Escape}");
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: linux({ update: { canUpdate: true, progress: { version: "0.22.0", step: "install", at: Date.now() } } }) });
  expect(hub.commands()).toHaveLength(1);
  await hub.say({ type: "machine", machine: linux({ update: { canUpdate: true, failed: { version: "0.22.0", error: "npm error 404", at: Date.now() } } }) });
  expect(within(card("Linux")).getByText("0.22.0 への更新に失敗しました（たった今）。何も変えていません。")).toBeTruthy();
  expect(within(card("Linux")).getByText("npm error 404")).toBeTruthy();

  // The next, though the first failed; refused, its card says why.
  await vi.waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "mac", version: "0.22.0" }));
  expect(within(top()).getByText("更新しています（2/2）")).toBeTruthy();
  await hub.answer({ ok: false, error: "gasho-daemon は別の更新の途中です。" });
  expect(within(card("Mac")).getByText("0.22.0 への更新を始められませんでした。gasho-daemon は別の更新の途中です。")).toBeTruthy();
  expect(within(top()).getByRole("button", { name: "すべて更新（2）" })).toBeTruthy();
});

/** gasho-web 0.1.0, whose latest (0.2.0) needs the Gasho server's next protocol: it waits for the Gasho server. */
const blockedWeb: WebUpdateInfo = {
  version: "0.1.0",
  canUpdate: true,
  latest: { version: "0.2.0", hubProtocol: 2 },
  hubProtocol: 1,
  blocked: "Gasho サーバーを先に上げてください。",
};

test("「すべて更新」 updates the gasho-daemons, then the Gasho server, and Web once the page is connected again to the Gasho server past its trial", async () => {
  const user = userEvent.setup();
  let web: WebUpdateInfo = blockedWeb;
  const posted: unknown[] = [];
  const hub = await connectHub({ machines: [linux(), machine("old", [], { name: "Old", daemonVersion: "0.10.0" })], latest, server }, pageFetch(() => ({ status: 200, body: web }), posted));
  render(<DevicesView />);

  // Web counts, though its latest needs a newer Gasho server: the Gasho server is updated before it.
  await user.click(await within(top()).findByRole("button", { name: "すべて更新（3）" }));
  const dialog = screen.getByRole("alertdialog", { name: "3 つを更新しますか？" });
  const items = within(within(dialog).getByRole("list", { name: "更新するもの" })).getAllByRole("listitem");
  expect(items.map((i) => i.textContent)).toEqual(["Linux0.21.4 → 0.22.0", "Gasho サーバー0.7.3 → 0.8.0", "Web0.1.0 → 0.2.0"]);
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));

  // The gasho-daemon first, done once it runs the new version.
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } }) });

  // Then the Gasho server, whose restart drops the page's connection.
  await vi.waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" }));
  expect(within(top()).getByText("更新しています（2/3）")).toBeTruthy();
  // Its own update waits, as the working servers' do.
  expect((await menuOf(user, "Gasho サーバー")).getByRole("menuitem", { name: "0.8.0 に更新" }).getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Escape}");
  await hub.answer({ ok: true });
  await hub.say({ type: "server", server: { ...server, update: { canUpdate: true, progress: { version: "0.8.0", step: "restart", at: Date.now() } } } });
  hub.drop();
  await hub.reopen();
  // Connected again, on its trial: Web waits, as a going back by itself would take its protocol away again.
  await hub.say({ type: "server", server: { version: "0.8.0", update: { canUpdate: true, previous: "0.7.3", progress: { version: "0.8.0", step: "trial", at: Date.now() } } } });
  web = { ...blockedWeb, hubProtocol: 2, blocked: undefined };
  await new Promise((r) => setTimeout(r, 50));
  expect(posted).toEqual([]);

  // Past its trial: Web, read again (no longer blocked), is updated.
  await hub.say({ type: "server", server: { version: "0.8.0", update: { canUpdate: true, previous: "0.7.3" } } });
  await vi.waitFor(() => expect(posted).toEqual([{ version: "0.2.0" }]));
  expect(within(card("Gasho サーバー")).getByRole("img", { name: "更新しました" })).toBeTruthy();
  expect(within(card("Web")).queryByText(/更新しませんでした|始められませんでした/)).toBeNull();
});

test("「すべて更新」 goes on past the Gasho server's update that could not start, and the Web card says why it was left as it was", async () => {
  const user = userEvent.setup();
  const posted: unknown[] = [];
  const hub = await connectHub({ machines: [], latest, server }, pageFetch(() => ({ status: 200, body: blockedWeb }), posted));
  render(<DevicesView />);
  await user.click(await within(top()).findByRole("button", { name: "すべて更新（2）" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "更新する" }));

  await vi.waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" }));
  await hub.answer({ ok: false, error: "処理中の命令が2分たっても終わりません。" });
  expect(within(card("Gasho サーバー")).getByText("0.8.0 への更新を始められませんでした。処理中の命令が2分たっても終わりません。")).toBeTruthy();
  // Web goes on, and is still blocked: not updated, and its card says why.
  await vi.waitFor(() => expect(within(card("Web")).getByText("Gasho サーバーが、0.2.0 が必要とするバージョンになっていないので、更新しませんでした。")).toBeTruthy());
  expect(posted).toEqual([]);
  expect(within(top()).getByRole("button", { name: "すべて更新（2）" })).toBeTruthy();
});

/** gasho-web 0.1.0, whose latest (0.2.0) it can be updated to now. */
const updatableWeb: WebUpdateInfo = { version: "0.1.0", canUpdate: true, latest: { version: "0.2.0", hubProtocol: 1 }, hubProtocol: 1 };

test("「すべて更新」 says on the Web card that its update could not start, when gasho-web refuses it", async () => {
  const user = userEvent.setup();
  const posted: unknown[] = [];
  // pageFetch's, but gasho-web refuses the update (POST /web/update).
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (String(input) === "/web/update" && init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return Response.json({ ok: false, error: "別の更新の途中です。" });
    }
    return pageFetch(() => ({ status: 200, body: updatableWeb }), [])(input, init);
  };
  await connectHub({ machines: [], latest, server: { ...server, version: "0.8.0" } }, fetch);
  render(<DevicesView />);
  await user.click(await within(top()).findByRole("button", { name: "すべて更新（1）" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "更新する" }));

  await vi.waitFor(() => expect(within(card("Web")).getByText("0.2.0 への更新を始められませんでした。別の更新の途中です。")).toBeTruthy());
  expect(posted).toEqual([{ version: "0.2.0" }]);
  expect(within(top()).getByRole("button", { name: "すべて更新（1）" })).toBeTruthy();
});

test("「すべて更新」 goes on to Web when the Gasho server's update is still running after UPDATE_ALL_WAIT_MS, and its card says why", async () => {
  // Only setTimeout: the wait is passed at once, and the page's other timers (useNow's, the store's) run as they do.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const posted: unknown[] = [];
    const hub = await connectHub({ machines: [], latest, server }, pageFetch(() => ({ status: 200, body: updatableWeb }), posted));
    render(<DevicesView />);
    await user.click(await within(top()).findByRole("button", { name: "すべて更新（2）" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "更新する" }));

    await vi.waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" }));
    await hub.answer({ ok: true });
    // Its update runs, and does not end (hubUpdateOutcome stays "running").
    await hub.say({ type: "server", server: { ...server, update: { canUpdate: true, progress: { version: "0.8.0", step: "install", at: Date.now() } } } });
    await act(() => vi.advanceTimersByTimeAsync(UPDATE_ALL_WAIT_MS - 1_000));
    expect(posted).toEqual([]);
    expect(within(top()).getByText("更新しています（1/2）")).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(within(card("Gasho サーバー")).getByText("0.8.0 への更新が10分たっても終わらないので、待たずに次に進みました。")).toBeTruthy();
    await vi.waitFor(() => expect(posted).toEqual([{ version: "0.2.0" }]));
  } finally {
    vi.useRealTimers();
  }
});

test("「すべて更新」 is not shown when nothing can be updated, nor counts a Web whose latest needs a Gasho server it does not update", async () => {
  await connectHub(
    { machines: [linux({ daemonVersion: "0.22.0" }), machine("old", [], { name: "Old", daemonVersion: "0.10.0" })], latest, server: { ...server, version: "0.8.0" } },
    pageFetch(() => ({ status: 200, body: blockedWeb }), []),
  );
  render(<DevicesView />);
  await vi.waitFor(() => expect(within(card("Web")).getByText("0.2.0 が公開されています。Gasho サーバーを先に上げてください。")).toBeTruthy());
  expect(screen.queryByRole("button", { name: /すべて更新/ })).toBeNull();
});
