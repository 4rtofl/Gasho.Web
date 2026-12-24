// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a plugin needs for a chat that belongs to no folder (4rtofl/Gasho.Epic#176): the `transcript` and the
// `message-input` of its tree, on a page of the plugin.
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, PluginManifest, TranscriptEntry } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { PluginPageView } from "@/plugins/parts";
import { connectHub, machine, OLD_BETA_OFF, session, type Hub } from "./hub";
import { hubKit, nth, open, sentOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

const notes = (permissions: PluginManifest["permissions"] = ["session.input"]) => hubKit({ page: [{ id: "chat" }] }, { id: "notes" }, { name: "メモ", permissions });
/** The plugin's page, with the conversation of a session and the box under it. */
async function chatPage(hub: Hub, sessionId: string) {
  hub.sent.length = 0;
  const page = render(<PluginPageView plugin="notes" page="chat" params={{}} />);
  const ref = { machine: "m1", sessionId };
  await open(hub, "page", tree2((t) => t.column([t.add("transcript", ref), t.add("message-input", { session: ref, placeholder: "チャットに入力", onSent: "sent" }, "box")])));
  return page;
}

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}

const chat = session("c1", { cwd: "/data/chats/c1", profile: "chat" });
const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

test("a plugin shows a chat's conversation and sends to it with the transcript and the message-input of its tree", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [notes()] });
  await chatPage(hub, "c1");
  // The conversation is asked for, and what the session adds is sent to this page.
  await waitFor(() => expect(hub.sent).toContainEqual({ type: "transcript.get", machine: "m1", sessionId: "c1", before: undefined, limit: expect.any(Number), turns: true }));
  expect(hub.sent).toContainEqual({ type: "transcript.watch", sessions: [{ machine: "m1", sessionId: "c1" }] });
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: "c1", entries: [said("u1", "user", "こんにちは"), said("u2", "assistant", "**どうぞ**")], start: 0, total: 2 });
  expect(await screen.findByText("どうぞ")).toBeTruthy();

  expect(screen.getByText("チャットに入力")).toBeTruthy();
  write("天気は？");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input" }));
  expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", machine: "m1", sessionId: "c1", text: "天気は？", via: "notes" });
  // Shown at once, until the conversation has it.
  expect(screen.getByText("天気は？")).toBeTruthy();
  await hub.answer({ ok: true });
  // Its handle is told that it was.
  expect(await nth(() => sentOf(hub, "plugin.view.event"))).toMatchObject({ event: { action: "sent" } });

  // One the session refused goes back in the box, and why shows under it.
  write("もう一つ");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "もう一つ" }));
  await hub.answer({ ok: false, error: "セッションは終了しました。" });
  expect(await screen.findByText("セッションは終了しました。")).toBeTruthy();
  await waitFor(() => expect(editor().state.doc.toString()).toBe("もう一つ"));
});

test("message-input says why it cannot send: no permission, an unknown session", async () => {
  const hub = await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [notes(["session.launch"])] });
  const page = await chatPage(hub, "c1");
  expect(await screen.findByText("メモ には、セッションに発言を送る権限がありません（gasho-plugin.json の permissions）。")).toBeTruthy();
  expect(editor().state.readOnly).toBe(true);
  page.unmount();
  await chatPage(hub, "gone");
  expect((await screen.findAllByText(/このセッション（gone）は見つかりません。/)).length).toBeGreaterThan(0);
});

// Files in message-input (4rtofl/Gasho.Epic#1002, a trial feature kept shown, 4rtofl/Gasho.Web#384).
const takesFiles: Partial<MachineInfo> = { profiles: ["chat"], features: ["files"] };
// Each test has a chat of its own: what is left in a chat's box stays between the tests.
const chatOf = (id: string) => session(id, { cwd: `/data/chats/${id}`, profile: "chat" });
const paste = (...files: File[]) => fireEvent.paste(screen.getByRole("textbox", { name: "メッセージ" }), { clipboardData: { files, types: ["Files"], getData: () => "" } });
const drop = (...files: File[]) => fireEvent.drop(screen.getByRole("textbox", { name: "メッセージ" }), { dataTransfer: { files, types: ["Files"] } });

test("message-input sends the files attached to it with the text, and gives them back when they are refused", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chatOf("f1")], takesFiles)], plugins: [notes()] });
  await chatPage(hub, "f1");
  expect(await screen.findByRole("button", { name: "ファイルを添付" })).toBeTruthy();
  paste(new File(["a"], "memo.txt", { type: "text/plain" }));
  drop(new File(["b"], "shot.png", { type: "image/png" }));
  write("これは何？");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input" }));
  expect(hub.commands().at(-1)).toMatchObject({
    sessionId: "f1",
    text: "これは何？",
    files: [
      { name: "memo.txt", data: btoa("a") },
      { name: "shot.png", data: btoa("b") },
    ],
    via: "notes",
  });
  expect(screen.queryByRole("list", { name: "添付ファイル" })).toBeNull();

  await hub.answer({ ok: false, error: "Antigravity のチャットに添付できるのは、画像だけです。" });
  expect(await screen.findByText("Antigravity のチャットに添付できるのは、画像だけです。")).toBeTruthy();
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("memo.txt");
  expect(editor().state.doc.toString()).toBe("これは何？");
});

test("message-input sends no more than 10MB of files at once, and says so", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chatOf("f2")], takesFiles)], plugins: [notes()] });
  await chatPage(hub, "f2");
  await screen.findByRole("button", { name: "ファイルを添付" });
  const sixMegabytes = new Uint8Array(6 * 1024 * 1024);
  paste(new File([sixMegabytes], "a.bin"), new File([sixMegabytes], "b.bin"));
  await user.click(screen.getByRole("button", { name: "送信" }));
  expect(await screen.findByText("添付できるのは、合わせて 10MB までです。")).toBeTruthy();
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("b.bin");
  expect(hub.commands().filter((c) => c.type === "session.input")).toEqual([]);
});

test("a Gasho server that tells chat-attachments Off (an older one, on Stable) does not keep message-input from taking files", async () => {
  const hub = await connectHub({ beta: OLD_BETA_OFF, machines: [machine("m1", [chatOf("f4")], takesFiles)], plugins: [notes()] });
  await chatPage(hub, "f4");
  expect(await screen.findByRole("button", { name: "ファイルを添付" })).toBeTruthy();
});

test("message-input takes no files for a working server that takes none", async () => {
  const hub = await connectHub({ machines: [machine("m1", [chatOf("f3")], { profiles: ["chat"], features: ["model"] })], plugins: [notes()] });
  await chatPage(hub, "f3");
  await screen.findByRole("textbox", { name: "メッセージ" });
  expect(screen.queryByRole("button", { name: "ファイルを添付" })).toBeNull();
  const file = new File(["a"], "memo.txt", { type: "text/plain" });
  paste(file);
  drop(file);
  expect(screen.queryByRole("list", { name: "添付ファイル" })).toBeNull();
});
