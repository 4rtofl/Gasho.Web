// The form that starts a session (views/launch.tsx).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { LaunchPanel } from "@/views/launch";
import { connectHub, machine } from "./hub";

const a = machine("a", [], { name: "A", canLaunch: true, daemonVersion: "0.21.4", folders: ["/a/one"] });
const b = machine("b", [], { name: "B", canLaunch: true, daemonVersion: "0.21.4", folders: ["/b/one"] });

test("when the working server picked goes offline, the form starts the session in a folder of the one it shows instead", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [a, b] });
  render(<LaunchPanel onClose={() => {}} />);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "フォルダー" }).value).toBe("/a/one");
  await hub.say({ type: "machine", machine: { ...a, connected: false } });
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "working server" }).value).toBe("b");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "フォルダー" }).value).toBe("/b/one");
  await user.click(screen.getByRole("button", { name: "起動する" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.launch", machine: "b", cwd: "/b/one" });
});
