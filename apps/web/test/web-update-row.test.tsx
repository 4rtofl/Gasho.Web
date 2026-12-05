// The 端末 screen's row for gasho-web (web-update-row.tsx), as gasho-web answers /web/update.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WebUpdateInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { DaemonUpdates } from "@/components/daemon-updates";
import { WebRowView } from "@/components/web-update-row";
import { connectHub } from "./hub";

const ME = { id: "browser", kind: "browser", name: "test", createdAt: 0 };
const base: WebUpdateInfo = { version: "0.1.0", canUpdate: true, latest: { version: "0.2.0", hubProtocol: 1 }, previous: "0.0.9" };

/** The page's fetch, with gasho-web answering /web/update with `web()` (a status and a body) and recording what was posted. */
function pageFetch(web: () => { status: number; body: unknown }, posted: unknown[]) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/web/update") {
      if (init?.method === "POST") {
        posted.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true });
      }
      const { status, body } = web();
      return Response.json(body, { status });
    }
    return Response.json(ME);
  };
}

const row = () => screen.getByText("Web", { selector: "span" }).closest("li")!;

test("gasho-web is updated from its row, which then shows the steps and, once it runs it, that it was updated", async () => {
  const user = userEvent.setup();
  let state: WebUpdateInfo = base;
  const posted: unknown[] = [];
  await connectHub({}, pageFetch(() => ({ status: 200, body: state }), posted));
  render(<DaemonUpdates />);
  await vi.waitFor(() => expect(within(row()).getByText("0.2.0 に更新できます。")).toBeTruthy());
  expect(within(row()).getByText("gasho-web 0.1.0")).toBeTruthy();
  expect(within(row()).getByRole("button", { name: "0.0.9 に戻す" })).toBeTruthy();

  await user.click(within(row()).getByRole("button", { name: "0.2.0 に更新" }));
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText("Web（gasho-web）を 0.2.0 に更新しますか？")).toBeTruthy();
  expect(within(dialog).getByRole("link", { name: /0\.1\.0 からの変更/ }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Web/compare/web-v0.1.0...web-v0.2.0");
  state = { ...base, progress: { version: "0.2.0", step: "install", at: Date.now() } };
  await user.click(within(dialog).getByRole("button", { name: "更新する" }));
  expect(posted).toEqual([{ version: "0.2.0" }]);
  await vi.waitFor(() => expect(within(row()).getByText("0.2.0 に更新しています：新しいバージョンを取り込んでいます")).toBeTruthy());
  expect(within(row()).queryByRole("button", { name: /に更新$|に戻す$/ })).toBeNull();

  state = { ...base, version: "0.2.0", previous: "0.1.0", progress: undefined };
  await vi.waitFor(() => expect(within(row()).getByText("0.2.0 に更新しました。")).toBeTruthy(), { timeout: 5000 });
  expect(within(row()).getByRole("button", { name: "0.1.0 に戻す" })).toBeTruthy();
});

test("a page that gasho-hub serves (no /web/update) has no gasho-web row", async () => {
  await connectHub({}, pageFetch(() => ({ status: 404, body: { error: "not found" } }), []));
  render(<DaemonUpdates />);
  // The Gasho server's row is drawn; gasho-web's never comes.
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Web", { selector: "span" })).toBeNull();
});

const view = (info: WebUpdateInfo, extra: { unreachableSince?: number; to?: string; back?: string } = {}) =>
  render(
    <ul>
      <WebRowView info={info} now={Date.now()} updated={false} to={extra.to} back={extra.back} unreachableSince={extra.unreachableSince} onUpdate={() => {}} />
    </ul>,
  );

test("the row says when the latest needs a newer Gasho server, went back by itself, failed, or cannot be updated from Gasho", () => {
  const now = Date.now();
  view({ ...base, blocked: "Gasho サーバーを先に上げてください。" });
  expect(screen.getByText("0.2.0 が公開されています。Gasho サーバーを先に上げてください。")).toBeTruthy();
  view({ ...base, latest: { version: "0.1.0" }, rolledBack: { from: "0.2.0", to: "0.1.0", error: "exit status 1", at: now }, failed: { version: "0.3.0", error: "sha256 mismatch", at: now } });
  expect(screen.getByText(/0\.2\.0 がうまく起動しなかったので、0\.1\.0 に自動で戻しました.*exit status 1/)).toBeTruthy();
  expect(screen.getByText(/0\.3\.0 への更新に失敗しました.*sha256 mismatch/)).toBeTruthy();
  view({ ...base, canUpdate: false, reason: "install.sh で入れた gasho-web ではありません。" });
  expect(screen.getByText("install.sh で入れた gasho-web ではありません。")).toBeTruthy();
  expect(screen.getByText("curl -fsSL https://gasho.4rtofl.org/web/install.sh | sh")).toBeTruthy();
});

test("a gasho-web that restarts and does not come back says where to look", () => {
  const at = Date.now() - 3 * 60_000;
  view({ ...base, progress: { version: "0.2.0", step: "restart", at } }, { unreachableSince: at });
  expect(screen.getByText("0.2.0 に更新しています：切り替えて、起動し直しています")).toBeTruthy();
  expect(screen.getByText(/journalctl --user -u gasho-web/)).toBeTruthy();
});
