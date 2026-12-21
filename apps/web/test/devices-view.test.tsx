// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The devices screen (DevicesView): the working servers and browsers paired with the Gasho server, as GET /api/devices
// lists them, renamed and revoked from their cards' 「…」.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DeviceInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { getAppState } from "@/lib/store";
import { DevicesView } from "@/views/devices";
import { connectHub, machine } from "./hub";

const browsers = () => screen.getByRole("list", { name: "ブラウザ" });
/** The items of the 「…」 of a working server's card or of a browser's row, opened. */
async function menuOf(user: ReturnType<typeof userEvent.setup>, part: HTMLElement) {
  await user.click(within(part).getByRole("button", { name: "その他の操作" }));
  return within(await screen.findByRole("menu"));
}

test("opened while the Gasho server cannot be reached, the devices are read once the page connects to it again", async () => {
  const hub = await connectHub({ machines: [machine("m1", [])] });
  hub.drop();
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  render(<DevicesView />);
  // working server, ブラウザ and Senju.
  expect(screen.getAllByText("Gasho サーバーにつながると出します。")).toHaveLength(3);
  vi.stubGlobal("fetch", async () => Response.json([{ id: "b1", kind: "browser", name: "macbook", createdAt: 0 }]));
  await hub.reopen();
  await hub.say({ type: "snapshot", machines: [machine("m1", [])], notifications: [], events: [] });
  expect(await screen.findByText("macbook")).toBeTruthy();
  expect(screen.queryByText("Gasho サーバーにつながりません。")).toBeNull();
});

test("an answer cut off before its end is a failure: the screen says so and stays, rather than going blank", async () => {
  await connectHub({ machines: [machine("m1", [])] });
  // 200, but the body cannot be read to its end: the connection dropped, or the page is being left (a reload).
  vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("network error")) }), { status: 200 }));
  render(<DevicesView />);
  expect(await screen.findByText("Gasho サーバーにつながりません。")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "端末" })).toBeTruthy();
});

test("until the devices are read, the list says it is reading them; once reading them failed, it does not list them", async () => {
  await connectHub({ machines: [machine("m1", [])] });
  let answer!: (r: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((r) => (answer = r)));
  const { unmount } = render(<DevicesView />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "ブラウザ" })).toBeNull();
  answer(Response.json([{ id: "b1", kind: "browser", name: "macbook", createdAt: 0 }]));
  expect(await screen.findByText("macbook")).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();
  unmount();

  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  render(<DevicesView />);
  expect(await screen.findByText("Gasho サーバーにつながりません。")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "ブラウザ" })).toBeNull();
  expect(screen.queryByText("読み込み中…")).toBeNull();
});

/** The Gasho server's devices, as `fetch`: GET lists them; every other call is kept in `sent`, and answered by `answer`. */
function devicesServer(devices: DeviceInfo[], answer: (method: string, path: string, body: unknown) => Response) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const server = {
    devices,
    sent,
    fetch: async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return Response.json(server.devices);
      const call = { method, path: new URL(url, location.href).pathname, body: JSON.parse(String(init?.body)) as unknown };
      sent.push(call);
      return answer(call.method, call.path, call.body);
    },
  };
  return server;
}

test("「名前を変更」は今の名前を選んだダイアログを開き、空や同じ名前では変えず、変えられなかった理由をダイアログに出し、変えると一覧の名前が変わる", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [machine("m1", [])] });
  let failed = false;
  const server = devicesServer([{ id: "b1", kind: "browser", name: "macbook", createdAt: 0 }], () => {
    if (!failed) {
      failed = true;
      return Response.json({ error: "no such device" }, { status: 404 });
    }
    server.devices = [{ ...server.devices[0]!, name: "mac-mini" }];
    return Response.json({ ok: true });
  });
  vi.stubGlobal("fetch", server.fetch);
  render(<DevicesView />);

  const row = () => within(browsers()).getByRole("listitem", { name: /mac/ });
  // Esc closes it without asking the Gasho server.
  await within(await screen.findByRole("list", { name: "ブラウザ" })).findByText("macbook");
  await user.click((await menuOf(user, row())).getByRole("menuitem", { name: "名前を変更" }));
  await waitFor(() => expect(screen.getByRole("dialog", { name: "名前を変更" })).toBeTruthy());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);

  await user.click((await menuOf(user, row())).getByRole("menuitem", { name: "名前を変更" }));
  const dialog = screen.getByRole("dialog");
  const field = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "名前" });
  await waitFor(() => expect(document.activeElement).toBe(field));
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, "macbook".length]);
  const change = within(dialog).getByRole<HTMLButtonElement>("button", { name: "変更する" });
  expect(change.disabled).toBe(true);
  await user.type(field, "   {Enter}");
  expect(change.disabled).toBe(true);
  expect(server.sent).toEqual([]);

  await user.clear(field);
  await user.type(field, "  mac-mini  {Enter}");
  expect((await within(dialog).findByRole("alert")).textContent).toBe("エラー（404）：no such device");
  expect(server.sent).toEqual([{ method: "PATCH", path: "/api/devices/b1", body: { name: "mac-mini" } }]);
  expect(screen.getByRole("dialog")).toBe(dialog);

  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("mac-mini")).toBeTruthy();
  expect(screen.queryByText("macbook")).toBeNull();
});

test("「取り消す」は端末の名前と注意の文のダイアログで確かめてから取り消し、このブラウザを取り消すときはそう分かる文を出す", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [machine("m1", [], { name: "macbook" })] });
  const server = devicesServer(
    [
      { id: "b1", kind: "browser", name: "iPhone", createdAt: 0, current: true },
      { id: "m1", kind: "machine", name: "macbook", createdAt: 1 },
    ],
    (method) => {
      if (method === "DELETE") server.devices = server.devices.filter((d) => d.id !== "m1");
      return Response.json({ ok: true });
    },
  );
  vi.stubGlobal("fetch", server.fetch);
  render(<DevicesView />);
  await screen.findByRole("list", { name: "ブラウザ" });
  const revokeOf = async (part: HTMLElement) => user.click((await menuOf(user, part)).getByRole("menuitem", { name: "登録を取り消す" }));
  const card = () => screen.getByRole("article", { name: "macbook" });

  await revokeOf(card());
  let dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("heading").textContent).toBe("working server「macbook」の登録を取り消しますか？");
  expect(within(dialog).getByText("取り消すと、もう一度登録するまで使えません。")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(server.sent).toEqual([]);

  await revokeOf(card());
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "登録を取り消す" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(server.sent).toEqual([{ method: "DELETE", path: "/api/devices/m1", body: {} }]);

  await revokeOf(within(browsers()).getByRole("listitem", { name: "iPhone" }));
  dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("heading").textContent).toBe("このブラウザの登録を取り消しますか？");
  expect(within(dialog).getByText(/^いま開いているこのブラウザ（「iPhone」）です。/)).toBeTruthy();
  expect(getAppState().auth).not.toBe("unregistered");
  await user.click(within(dialog).getByRole("button", { name: "登録を取り消す" }));
  await waitFor(() => expect(getAppState().auth).toBe("unregistered"));
  expect(server.sent.at(-1)).toEqual({ method: "POST", path: "/api/logout", body: {} });
});

test("取り消せなかったときは、理由をダイアログの中に出してダイアログを閉じず、このブラウザなら未登録にしない（revokeDevice・unregisterThisBrowser）", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [machine("m1", [], { name: "macbook" })] });
  const server = devicesServer(
    [
      { id: "b1", kind: "browser", name: "iPhone", createdAt: 0, current: true },
      { id: "m1", kind: "machine", name: "macbook", createdAt: 1 },
    ],
    (method) => {
      // The working server's: the Gasho server refuses it. This browser's: no answer at all.
      if (method === "DELETE") return Response.json({ error: "disk full" }, { status: 500 });
      throw new TypeError("Failed to fetch");
    },
  );
  vi.stubGlobal("fetch", server.fetch);
  render(<DevicesView />);
  await screen.findByRole("list", { name: "ブラウザ" });
  const revokeOf = async (part: HTMLElement) => user.click((await menuOf(user, part)).getByRole("menuitem", { name: "登録を取り消す" }));
  /** Revokes from the dialog opened, and returns it once it tells why it could not. */
  const failsIn = async (dialog: HTMLElement) => {
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "登録を取り消す" }));
    return (await within(dialog).findByRole("alert")).textContent;
  };

  await revokeOf(screen.getByRole("article", { name: "macbook" }));
  let dialog = screen.getByRole("alertdialog");
  expect(await failsIn(dialog)).toBe("エラー（500）：disk full");
  expect(server.sent).toEqual([{ method: "DELETE", path: "/api/devices/m1", body: {} }]);
  // Still open, the reason in it only, and it can be tried again or cancelled.
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "登録を取り消す" }).disabled).toBe(false);
  await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // Not revoked: still listed.
  expect(screen.getByRole("article", { name: "macbook" })).toBeTruthy();

  await revokeOf(within(browsers()).getByRole("listitem", { name: "iPhone" }));
  dialog = screen.getByRole("alertdialog");
  expect(await failsIn(dialog)).toBe("Gasho サーバーにつながりません。");
  expect(server.sent.at(-1)).toEqual({ method: "POST", path: "/api/logout", body: {} });
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(getAppState().auth).not.toBe("unregistered");
  expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "登録を取り消す" }).disabled).toBe(false);
});
