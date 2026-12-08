// The form that starts a session (views/launch.tsx).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { showNotice, useNotice } from "@/lib/notice";
import { LaunchDialog, LaunchPanel } from "@/views/launch";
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

test("「やめる」on the question whether to trust the folder gives the focus to 「起動する」, which comes back in its place", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [a] });
  render(<LaunchPanel onClose={() => {}} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  await hub.answer({ ok: false, needsTrust: true, trustWarnings: [] });
  const cancel = screen.getByRole("button", { name: "やめる" });
  expect(document.activeElement).toBe(cancel);
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("button", { name: "やめる" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "起動する" }));
});

test("the home screen's form cannot be closed while its launch waits for the answer, as the dialog's cannot", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const hub = await connectHub({ machines: [a] });
  render(<LaunchPanel onClose={onClose} />);
  await user.click(screen.getByRole("button", { name: "起動する" }));
  const close = screen.getByRole<HTMLButtonElement>("button", { name: "閉じる" });
  expect(close.disabled).toBe(true);
  await user.click(close);
  expect(onClose).not.toHaveBeenCalled();
  await hub.answer({ ok: false, error: "起動できませんでした。" });
  expect(close.disabled).toBe(false);
});

function OpensLaunch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        新しいセッション
      </button>
      <LaunchDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

test("the dialog closed without starting a session gives the focus back to what opened it", async () => {
  const user = userEvent.setup();
  await connectHub({ machines: [a] });
  render(<OpensLaunch />);
  const button = screen.getByRole("button", { name: "新しいセッション" });
  button.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("dialog", { name: "新しいセッションを起動する" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(button);
});

test("a session that starts without a default its agent does not offer says why at the top of the screen", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [a] });
  function Notice() {
    return <p role="status">{useNotice()}</p>;
  }
  render(
    <>
      <Notice />
      <LaunchPanel onClose={() => {}} />
    </>,
  );
  await user.click(screen.getByRole("button", { name: "起動する" }));
  const why = "既定のモデル「gpt-gone」は、この working server の Codex にないため、使わずに起動しました。";
  await hub.answer({ ok: true, sessionId: "s1", warning: why });
  expect(screen.getByRole("status").textContent).toBe(why);
  showNotice(undefined);
});
