// The devices screen (DevicesView): the working servers and browsers paired with the Gasho server.
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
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
