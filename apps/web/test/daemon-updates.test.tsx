import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, ServerInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { DaemonUpdates } from "@/components/daemon-updates";
import { connectHub, machine, session } from "./hub";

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

const row = (name: string) => screen.getByText(name, { selector: "span" }).closest("li")!;

test("a working server is updated after its dialog says what the update does to the work waiting there", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux()], latest, server });
  render(<DaemonUpdates />);
  expect(within(row("Linux")).getByText("0.22.0 に更新できます。")).toBeTruthy();

  await user.click(within(row("Linux")).getByRole("button", { name: "0.22.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.22.0 に更新しますか？" });
  expect(within(dialog).getByText(/送るのを待っている入力が 2 件あります/)).toBeTruthy();
  expect(within(dialog).getByText(/権限の確認を待っているものが 1 件あります/)).toBeTruthy();
  expect(within(dialog).getByRole("link", { name: /0.21.4 からの変更を GitHub で見る/ }).getAttribute("href")).toBe(
    "https://github.com/4rtofl/Gasho/compare/daemon-v0.21.4...daemon-v0.22.0",
  );

  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  // Escape does not close it while the answer is still to come.
  await user.keyboard("{Escape}");
  expect(within(dialog).getByRole("button", { name: "始めています…" })).toBeTruthy();
  await hub.answer({ ok: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();

  await hub.say({ type: "machine", machine: linux({ daemonVersion: "0.22.0", update: { canUpdate: true, previous: "0.21.4" } }) });
  expect(within(row("Linux")).getByText("0.22.0 に更新しました。")).toBeTruthy();
});

test("a confirmation closed without updating gives the focus back to the button that opened it", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [linux()], latest, server });
  render(<DaemonUpdates />);
  for (const name of ["0.22.0 に更新", "0.21.3 に戻す", "0.8.0 に更新"]) {
    const button = screen.getByRole("button", { name });
    button.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement, name).toBe(button);
  }
});

test("a working server goes back to the version it was updated from, and an update refused says why", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [linux({ update: { canUpdate: true, previous: "0.21.3", installed: ["0.21.3"] } })], latest, server });
  render(<DaemonUpdates />);

  await user.click(screen.getByRole("button", { name: "0.21.3 に戻す" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Linux」の gasho-daemon を 0.21.3 に戻しますか？" });
  expect(within(dialog).getByText("入っている 0.21.3 に切り替えて、gasho-daemon を動かし直します。")).toBeTruthy();
  expect(within(dialog).queryByRole("link")).toBeNull();
  await user.click(within(dialog).getByRole("button", { name: "戻す" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", version: "0.21.3" });
  await hub.answer({ ok: false, error: "別の更新が進んでいます。" });
  expect(within(dialog).getByText("別の更新が進んでいます。")).toBeTruthy();
});

test("a working server that does not come back after its restart says where to look", async () => {
  await connectHub({
    machines: [linux({ connected: false, update: { canUpdate: true, progress: { version: "0.22.0", step: "restart", at: Date.now() - 3 * 60_000 } } })],
    latest,
    server,
  });
  render(<DaemonUpdates />);
  expect(within(row("Linux")).getByText(/0.22.0 に更新しています：切り替えて、動かし直しています/)).toBeTruthy();
  expect(within(row("Linux")).getByText(/2分以上たっても、つながりません/)).toBeTruthy();
  expect(within(row("Linux")).queryByRole("button")).toBeNull();
});

test("a gasho-daemon that cannot be updated from Gasho shows the command that makes it updatable", async () => {
  await connectHub({ machines: [linux({ update: undefined })], latest, server });
  render(<DaemonUpdates />);
  expect(within(row("Linux")).getByText(/Gasho からは更新できません/)).toBeTruthy();
  expect(within(row("Linux")).getByRole("button", { name: "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh" })).toBeTruthy();
  expect(within(row("Linux")).queryByRole("button", { name: /に更新/ })).toBeNull();
});

test("a Rust gasho-daemon (1.x) is updated to a newer one, its changes on 4rtofl/Gasho.Daemon", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [mac({ daemonVersion: "1.0.2" })], latest: { ...latest, daemon: "1.1.0" }, server });
  render(<DaemonUpdates />);
  await user.click(within(row("Mac")).getByRole("button", { name: "1.1.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "「Mac」の gasho-daemon を 1.1.0 に更新しますか？" });
  expect(within(dialog).getByRole("link", { name: /1.0.2 からの変更を GitHub で見る/ }).getAttribute("href")).toBe(
    "https://github.com/4rtofl/Gasho.Daemon/compare/daemon-v1.0.2...daemon-v1.1.0",
  );
});

test("a TypeScript gasho-daemon (0.x) is not offered a Rust one (1.x), which npm does not have: it shows install.sh's command", async () => {
  // Updatable from Gasho, and one the Gasho server says cannot be (its reason tells of npm).
  const npm = "npx @4rtofl/gasho-daemon@latest service install";
  await connectHub({
    machines: [linux(), mac({ update: { canUpdate: false, reason: `working server で ${npm} を実行してください。`, command: npm } })],
    latest: { ...latest, daemon: "1.0.2" },
    server,
  });
  render(<DaemonUpdates />);
  for (const name of ["Linux", "Mac"]) {
    const r = within(row(name));
    expect(r.getByText("1.0.2 が公開されています。")).toBeTruthy();
    expect(r.getByText(/Gasho からは 1.0.2 に更新できません/)).toBeTruthy();
    expect(r.queryByRole("button", { name: /に更新/ })).toBeNull();
    expect(r.getByRole("button", { name: "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh" })).toBeTruthy();
    expect(r.queryByText(/npx|npm/)).toBeNull();
  }
  expect(screen.queryByRole("button", { name: /すべて更新/ })).toBeNull();
});

test("the Gasho server is updated through its own message, and the latest versions are looked up again on request", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [], latest, server });
  render(<DaemonUpdates />);
  expect(screen.getByText(/公開されている最新のバージョン：Gasho サーバー 0.8.0・gasho-daemon 0.22.0/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "今すぐ調べる" }));
  expect(hub.sent.at(-1)).toEqual({ type: "latest.check" });

  await user.click(within(row("Gasho サーバー")).getByRole("button", { name: "0.8.0 に更新" }));
  const dialog = screen.getByRole("alertdialog", { name: "Gasho サーバーを 0.8.0 に更新しますか？" });
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "hub.update", version: "0.8.0" });
  await hub.answer({ ok: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("the Gasho server's row says that its writes to hub.db fail, until they work again", async () => {
  const hub = await connectHub({ machines: [], latest, server });
  render(<DaemonUpdates />);
  const failing = /データベース（hub.db）に書き込めていません/;
  // An older Gasho server, or one whose writes work, says nothing of them.
  expect(within(row("Gasho サーバー")).queryByText(failing)).toBeNull();

  const at = Date.now();
  await hub.say({ type: "server", server: { ...server, dbWriteFailed: { since: at - 12.5 * 60_000, at, error: "database or disk is full" } } });
  expect(within(row("Gasho サーバー")).getByText(failing).textContent).toMatch(/（12分前から。最後の失敗はたった今）.*database or disk is full$/);

  await hub.say({ type: "server", server });
  expect(within(row("Gasho サーバー")).queryByText(failing)).toBeNull();
});

test("a working server's row says whether Codex can be used, and what to do when it cannot", async () => {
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
  render(<DaemonUpdates />);

  expect(within(row("Linux")).getByText("Codex 0.170.0").parentElement?.textContent).toBe("Codex 0.170.0：使えます");
  expect(within(row("Linux")).queryByText(/より古いバージョンです/)).toBeNull();
  expect(within(row("Linux")).queryByRole("button", { name: "codex login" })).toBeNull();

  expect(within(row("Login")).getByText("Codex 0.170.0").parentElement?.textContent).toBe("Codex 0.170.0：ログインしていません");
  expect(within(row("Login")).getByText("codex login")).toBeTruthy();

  expect(within(row("Old")).getByText("Gasho で確かめた版（0.170.0）より古いバージョンです。")).toBeTruthy();

  expect(within(row("Unknown")).getByText("Codex").parentElement?.textContent).toBe("Codex：状態を確かめられませんでした");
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
  render(<DaemonUpdates />);
  for (const name of ["Linux", "Older", "Offline"]) expect(within(row(name)).queryByText(/^Codex/)).toBeNull();
});

test("a working server's row says which Claude Code it has, above Codex, and how to log in", async () => {
  await connectHub({
    machines: [
      linux({ agents: { claude: { status: "available", version: "2.1.327" }, codex: { status: "available", version: "0.170.0" } } }),
      machine("out", [], { name: "Out", daemonVersion: "0.30.0", agents: { claude: { status: "loginRequired", version: "2.1.327" } } }),
    ],
    latest,
    server,
  });
  render(<DaemonUpdates />);
  const claude = within(row("Linux")).getByText("Claude Code 2.1.327");
  const codex = within(row("Linux")).getByText("Codex 0.170.0");
  expect(claude.parentElement?.textContent).toBe("Claude Code 2.1.327：使えます");
  expect(claude.compareDocumentPosition(codex) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(row("Out")).getByText("Claude Code 2.1.327").parentElement?.textContent).toBe("Claude Code 2.1.327：ログインしていません");
  expect(within(row("Out")).getByText("claude auth login")).toBeTruthy();
  expect(within(row("Out")).queryByText(/^Codex/)).toBeNull();
});

test("「すべて更新」 updates the working servers one after another, each once the one before is done, and goes on past one that fails", async () => {
  const user = userEvent.setup();
  // Not counted: the Gasho server, one that cannot be updated from Gasho, and one offline.
  const hub = await connectHub({
    machines: [linux(), mac(), machine("old", [], { name: "Old", daemonVersion: "0.10.0" }), mac({ id: "away", name: "Away", connected: false })],
    latest,
    server,
  });
  render(<DaemonUpdates />);
  await user.click(screen.getByRole("button", { name: "すべて更新（2）" }));

  const dialog = screen.getByRole("alertdialog", { name: "2 台の gasho-daemon を更新しますか？" });
  const items = within(within(dialog).getByRole("list", { name: "更新するもの" })).getAllByRole("listitem");
  expect(items.map((i) => i.textContent)).toEqual([expect.stringContaining("Linux0.21.4 → 0.22.0"), expect.stringContaining("Mac0.21.4 → 0.22.0")]);
  expect(within(items[0]!).getByText(/送るのを待っている入力が 2 件あります/)).toBeTruthy();
  expect(within(dialog).getByText(/Gasho サーバーは含みません/)).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  // The first: started, and waited for.
  expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "linux", version: "0.22.0" });
  expect(screen.getByRole("button", { name: "更新しています（1/2）：Linux" })).toHaveProperty("disabled", true);
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: linux({ update: { canUpdate: true, progress: { version: "0.22.0", step: "install", at: Date.now() } } }) });
  expect(hub.commands()).toHaveLength(1);
  await hub.say({ type: "machine", machine: linux({ update: { canUpdate: true, failed: { version: "0.22.0", error: "npm error 404", at: Date.now() } } }) });
  expect(within(row("Linux")).getByText(/0.22.0 への更新に失敗しました（たった今）。何も変えていません。npm error 404/)).toBeTruthy();

  // The next, though the first failed; refused, the row says why.
  await vi.waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "daemon.update", machine: "mac", version: "0.22.0" }));
  expect(screen.getByRole("button", { name: "更新しています（2/2）：Mac" })).toBeTruthy();
  await hub.answer({ ok: false, error: "gasho-daemon は別の更新の途中です。" });
  expect(within(row("Mac")).getByText("0.22.0 への更新を始められませんでした。gasho-daemon は別の更新の途中です。")).toBeTruthy();
  expect(screen.getByRole("button", { name: "すべて更新（2）" })).toBeTruthy();
});

test("「すべて更新」 is not shown when no gasho-daemon can be updated", async () => {
  await connectHub({ machines: [linux({ daemonVersion: "0.22.0" }), machine("old", [], { name: "Old", daemonVersion: "0.10.0" })], latest, server });
  render(<DaemonUpdates />);
  expect(screen.queryByRole("button", { name: /すべて更新/ })).toBeNull();
});
