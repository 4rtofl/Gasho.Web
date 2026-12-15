// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen's card for gasho-web, as gasho-web answers /web/update, and what it says (webNotes).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WebUpdateInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { webNotes, webPart } from "@/lib/devices-cards";
import { DevicesView } from "@/views/devices";
import { connectHub, pageFetch } from "./hub";

const base: WebUpdateInfo = { version: "0.1.0", canUpdate: true, latest: { version: "0.2.0", hubProtocol: 1 }, previous: "0.0.9" };

const card = () => screen.getByRole("article", { name: "Web" });
/** The labels of the Web card's 「…」 (none when it has none). */
async function items(user: ReturnType<typeof userEvent.setup>) {
  const more = within(card()).queryByRole("button", { name: "その他の操作" });
  if (!more) return [];
  await user.click(more);
  const labels = within(await screen.findByRole("menu"))
    .getAllByRole("menuitem")
    .map((i) => i.textContent);
  await user.keyboard("{Escape}");
  return labels;
}

test("gasho-web is updated from its card's 「…」, which then shows the steps and, once it runs it, that it was updated", async () => {
  const user = userEvent.setup();
  let state: WebUpdateInfo = base;
  const posted: unknown[] = [];
  await connectHub({}, pageFetch(() => ({ status: 200, body: state }), posted));
  render(<DevicesView />);
  await vi.waitFor(() => expect(within(card()).getByText("→ 0.2.0")).toBeTruthy());
  expect(within(card()).getByText("gasho-web 0.1.0")).toBeTruthy();
  // The mark says what it updates to: no sentence on the card says it again.
  expect(within(card()).queryByText(/に更新できます/)).toBeNull();
  expect(await items(user)).toEqual(["0.2.0 に更新", "0.0.9 に戻す"]);

  await user.click(within(card()).getByRole("button", { name: "その他の操作" }));
  await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "0.2.0 に更新" }));
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText("Web（gasho-web）を 0.2.0 に更新しますか？")).toBeTruthy();
  expect(within(dialog).getByRole("link", { name: /0\.1\.0 からの変更/ }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Web/compare/web-v0.1.0...web-v0.2.0");
  state = { ...base, progress: { version: "0.2.0", step: "install", at: Date.now() } };
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(posted).toEqual([{ version: "0.2.0" }]);
  const top = () => within(screen.getByRole("region", { name: "全体の状態" }));
  await vi.waitFor(() => expect(top().getByText("Web：新しいバージョンを取り込んでいます")).toBeTruthy());
  expect(within(card()).getByRole("img", { name: "更新しています" })).toBeTruthy();
  expect(await items(user)).toEqual([]);

  state = { ...base, version: "0.2.0", previous: "0.1.0", progress: undefined };
  await vi.waitFor(() => expect(within(card()).getByRole("img", { name: "更新しました" })).toBeTruthy(), { timeout: 5000 });
  expect(top().getByText("0.2.0 に更新しました")).toBeTruthy();
  expect(await items(user)).toEqual(["0.1.0 に戻す"]);
});

test("a page that gasho-hub serves (no /web/update) has no gasho-web card", async () => {
  await connectHub({}, pageFetch(() => ({ status: 404, body: { error: "not found" } }), []));
  render(<DevicesView />);
  // The Gasho server's card is drawn; gasho-web's never comes.
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByRole("article", { name: "Gasho サーバー" })).toBeTruthy();
  expect(screen.queryByRole("article", { name: "Web" })).toBeNull();
});

const notes = (info: WebUpdateInfo, o: { unreachableSince?: number; lost?: boolean } = {}) =>
  webNotes(info, { unreachableSince: o.unreachableSince, now: Date.now(), lost: o.lost ?? false }).map((n) => [n.text, n.detail, n.command].filter(Boolean).join(" "));

test("the card says when the latest needs a newer Gasho server, went back by itself, failed, or cannot be updated from Gasho", () => {
  const now = Date.now();
  expect(notes({ ...base, blocked: "Gasho サーバーを先に上げてください。" })).toEqual(["0.2.0 が公開されています。Gasho サーバーを先に上げてください。"]);
  expect(notes({ ...base, latest: { version: "0.1.0" }, rolledBack: { from: "0.2.0", to: "0.1.0", error: "exit status 1", at: now }, failed: { version: "0.3.0", error: "sha256 mismatch", at: now } })).toEqual([
    "0.2.0 が起動しなかったので、0.1.0 に自動で戻しました（たった今）。 exit status 1",
    "0.3.0 への更新に失敗しました（たった今）。何も変えていません。 sha256 mismatch",
  ]);
  expect(notes({ ...base, canUpdate: false, reason: "install.sh で入れた gasho-web ではありません。" })).toEqual([
    "install.sh で入れた gasho-web ではありません。 curl -fsSL https://gasho.4rtofl.org/web/install.sh | sh",
  ]);
});

test("a gasho-web that restarts and does not come back says where to look", () => {
  const at = Date.now() - 3 * 60_000;
  const info: WebUpdateInfo = { ...base, progress: { version: "0.2.0", step: "restart", at } };
  const part = webPart(info, { unreachableSince: at, now: Date.now() });
  expect(part.updating?.label).toBe("切り替えて、起動し直しています");
  expect(part.lost).toBe("restart");
  expect(notes(info, { unreachableSince: at, lost: true })).toEqual([expect.stringMatching(/^起動し直してから2分以上たっても、答えがありません。.*journalctl --user -u gasho-web/)]);
});
