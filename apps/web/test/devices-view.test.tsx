// The devices screen (DevicesView): the working servers and browsers paired with the Gasho server.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DeviceInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { getAppState } from "@/lib/store";
import { DevicesView } from "@/views/devices";
import { connectHub, machine } from "./hub";

test("opened while the Gasho server cannot be reached, the devices are read once the page connects to it again", async () => {
  const hub = await connectHub({ machines: [machine("m1", [])] });
  hub.drop();
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  render(<DevicesView />);
  expect(await screen.findByText("Gasho サーバーにつながりません。")).toBeTruthy();
  vi.stubGlobal("fetch", async () => Response.json([{ id: "m1", kind: "machine", name: "macbook", createdAt: 0 }]));
  await hub.reopen();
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

test("until the devices are read, the list says it is reading them; once reading them failed, it does not say there are none", async () => {
  await connectHub({ machines: [machine("m1", [])] });
  let answer!: (r: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((r) => (answer = r)));
  const { unmount } = render(<DevicesView />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByText("登録済みの端末はありません。")).toBeNull();
  answer(Response.json([{ id: "m1", kind: "machine", name: "macbook", createdAt: 0 }]));
  expect(await screen.findByText("macbook")).toBeTruthy();
  expect(screen.queryByText("読み込み中…")).toBeNull();
  unmount();

  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  render(<DevicesView />);
  expect(await screen.findByText("Gasho サーバーにつながりません。")).toBeTruthy();
  expect(screen.queryByText("登録済みの端末はありません。")).toBeNull();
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
  const server = devicesServer([{ id: "m1", kind: "machine", name: "macbook", createdAt: 0 }], () => {
    if (!failed) {
      failed = true;
      return Response.json({ error: "no such device" }, { status: 404 });
    }
    server.devices = [{ ...server.devices[0]!, name: "mac-mini" }];
    return Response.json({ ok: true });
  });
  vi.stubGlobal("fetch", server.fetch);
  render(<DevicesView />);

  // Esc closes it without asking the Gasho server.
  await user.click(await screen.findByRole("button", { name: "名前を変更" }));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);

  await user.click(screen.getByRole("button", { name: "名前を変更" }));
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
  expect(server.sent).toEqual([{ method: "PATCH", path: "/api/devices/m1", body: { name: "mac-mini" } }]);
  expect(screen.getByRole("dialog")).toBe(dialog);

  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("mac-mini")).toBeTruthy();
  expect(screen.queryByText("macbook")).toBeNull();
});

test("「取り消す」は端末の名前と注意の文のダイアログで確かめてから取り消し、このブラウザを取り消すときはそう分かる文を出す", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [machine("m1", [])] });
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
  await screen.findByText("macbook");
  // Registered first first: this browser, then the working server.
  const revokeOf = (i: number) => screen.getAllByRole("button", { name: "取り消す" })[i]!;

  await user.click(revokeOf(1));
  let dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("heading").textContent).toBe("working server「macbook」の登録を取り消しますか？");
  expect(within(dialog).getByText("取り消すと、もう一度登録するまで使えません。")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(server.sent).toEqual([]);

  await user.click(revokeOf(1));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "登録を取り消す" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(server.sent).toEqual([{ method: "DELETE", path: "/api/devices/m1", body: {} }]);
  expect(screen.queryByText("macbook")).toBeNull();

  await user.click(revokeOf(0));
  dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("heading").textContent).toBe("このブラウザの登録を取り消しますか？");
  expect(within(dialog).getByText(/^いま開いているこのブラウザ（「iPhone」）です。/)).toBeTruthy();
  expect(getAppState().auth).not.toBe("unregistered");
  await user.click(within(dialog).getByRole("button", { name: "登録を取り消す" }));
  await waitFor(() => expect(getAppState().auth).toBe("unregistered"));
  expect(server.sent.at(-1)).toEqual({ method: "POST", path: "/api/logout", body: {} });
});
