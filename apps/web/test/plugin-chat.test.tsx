// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a plugin needs for a chat that belongs to no folder (plugin API 1.23, 4rtofl/Gasho.Epic#176): useLaunchSession
// with the chat's settings, and the SDK's Transcript and MessageInput, on a page of the plugin (sample-plugin.ts). Plugin
// API 1.24 (4rtofl/Gasho.Epic#209): useResumeSession and useWakeSession, to open a chat again whose session ended.
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaInfo, MachineInfo, PluginInfo, TranscriptEntry } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { BETA_FEATURES } from "@/lib/beta";
import { PluginPageView } from "@/plugins/parts";
import { connectHub, machine, session } from "./hub";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

const info = (permissions: PluginInfo["manifest"]["permissions"] = ["session.launch", "session.input"]): PluginInfo => ({
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.23", web: { js: "web.js" }, permissions },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
});

/** The chat box's editor (CodeMirror), which user-event cannot type into in happy-dom. */
const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
function write(text: string): void {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
}

const chat = session("c1", { cwd: "/data/chats/c1", profile: "chat" });
const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

test("a plugin starts a chat with its settings, where the working server starts chats", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [], { profiles: ["chat"] })], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{}} />);
  await user.click(await screen.findByRole("button", { name: "チャットを起動" }));
  expect(hub.commands().at(-1)).toEqual({
    type: "session.launch",
    requestId: expect.any(String),
    machine: "m1",
    cwd: "/data/chats/c1",
    agent: "codex",
    model: "sonnet",
    effort: "low",
    profile: "chat",
  });
  await hub.answer({ ok: true, sessionId: "c1" });
  expect(await screen.findByText("起動しました c1")).toBeTruthy();
});

test("a chat is not asked of a working server that does not say it starts chats", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1"), machine("m2", [], { connected: false, lastSeen: 1 })], plugins: [info()] });
  const page = render(<PluginPageView plugin="notes" page="chat" params={{}} />);
  await user.click(await screen.findByRole("button", { name: "チャットを起動" }));
  expect(screen.getByText("この working server の gasho-daemon は古いため、チャットを起動できません。gasho-daemon を更新してください。")).toBeTruthy();
  page.unmount();
  render(<PluginPageView plugin="notes" page="chat" params={{ machine: "m2" }} />);
  await user.click(await screen.findByRole("button", { name: "チャットを起動" }));
  expect(screen.getByText("working server がオフラインです。")).toBeTruthy();
  expect(hub.commands().filter((c) => c.type === "session.launch")).toEqual([]);
});

test("a plugin shows a chat's conversation and sends to it with the SDK's Transcript and MessageInput", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "c1" }} />);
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
  expect(await screen.findByText("送りました")).toBeTruthy();

  // One the session refused goes back in the box, and why shows under it.
  write("もう一つ");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text: "もう一つ" }));
  await hub.answer({ ok: false, error: "セッションは終了しました。" });
  expect(await screen.findByText("セッションは終了しました。")).toBeTruthy();
  await waitFor(() => expect(editor().state.doc.toString()).toBe("もう一つ"));
});

test("MessageInput says why it cannot send: no permission, an unknown session", async () => {
  await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [info(["session.launch"])] });
  const page = render(<PluginPageView plugin="notes" page="chat" params={{ session: "c1" }} />);
  expect(await screen.findByText("メモ には、セッションに発言を送る権限がありません（gasho-plugin.json の permissions）。")).toBeTruthy();
  expect(editor().state.readOnly).toBe(true);
  page.unmount();
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "gone" }} />);
  expect((await screen.findAllByText(/このセッション（gone）は見つかりません。/)).length).toBeGreaterThan(0);
});

// Files in MessageInput: the Beta feature chat-attachments (4rtofl/Gasho.Epic#1002).
const attachments = (enabled: boolean): BetaInfo => ({
  channel: "beta",
  features: [{ id: "chat-attachments", name: "プラグインの Chat からの添付", description: "", epic: "4rtofl/Gasho.Epic#1002", status: "trial", default: true, requires: {}, on: enabled, chosen: false, enabled, missing: [] }],
  concluded: [],
});
const takesFiles: Partial<MachineInfo> = { profiles: ["chat"], features: ["files"] };
// Each test has a chat of its own: what is left in a chat's box stays between the tests.
const chatOf = (id: string) => session(id, { cwd: `/data/chats/${id}`, profile: "chat" });
const paste = (...files: File[]) => fireEvent.paste(screen.getByRole("textbox", { name: "メッセージ" }), { clipboardData: { files, types: ["Files"], getData: () => "" } });
const drop = (...files: File[]) => fireEvent.drop(screen.getByRole("textbox", { name: "メッセージ" }), { dataTransfer: { files, types: ["Files"] } });

test("the screen tells the Gasho server it knows chat-attachments", () => {
  expect(BETA_FEATURES).toContain("chat-attachments");
});

test("MessageInput sends the files attached to it with the text, and gives them back when they are refused", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: attachments(true), machines: [machine("m1", [chatOf("f1")], takesFiles)], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "f1" }} />);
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

test("MessageInput sends no more than 10MB of files at once, and says so", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: attachments(true), machines: [machine("m1", [chatOf("f2")], takesFiles)], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "f2" }} />);
  await screen.findByRole("button", { name: "ファイルを添付" });
  const sixMegabytes = new Uint8Array(6 * 1024 * 1024);
  paste(new File([sixMegabytes], "a.bin"), new File([sixMegabytes], "b.bin"));
  await user.click(screen.getByRole("button", { name: "送信" }));
  expect(await screen.findByText("添付できるのは、合わせて 10MB までです。")).toBeTruthy();
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("b.bin");
  expect(hub.commands().filter((c) => c.type === "session.input")).toEqual([]);
});

test.each<[string, boolean, Partial<MachineInfo>]>([
  ["while chat-attachments is off", false, takesFiles],
  ["for a working server that takes no files", true, { profiles: ["chat"], features: ["model"] }],
])("MessageInput takes no files %s", async (_, enabled, extra) => {
  await connectHub({ beta: attachments(enabled), machines: [machine("m1", [chatOf("f3")], extra)], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "f3" }} />);
  await screen.findByRole("textbox", { name: "メッセージ" });
  expect(screen.queryByRole("button", { name: "ファイルを添付" })).toBeNull();
  const file = new File(["a"], "memo.txt", { type: "text/plain" });
  paste(file);
  drop(file);
  expect(screen.queryByRole("list", { name: "添付ファイル" })).toBeNull();
});

test("a plugin opens a chat again whose session ended, and gets the new session's id", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [], { profiles: ["chat"] })], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "old" }} />);
  await user.click(await screen.findByRole("button", { name: "チャットを再開" }));
  expect(hub.commands().at(-1)).toEqual({ type: "session.resume", requestId: expect.any(String), machine: "m1", sessionId: "old" });
  await hub.answer({ ok: true, sessionId: "new", warning: "モデルを切り替えられませんでした。" });
  expect(await screen.findByText("再開しました new モデルを切り替えられませんでした。")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "チャットを再開" }));
  await hub.answer({ ok: false, error: "会話が見つかりません。" });
  expect(await screen.findByText("会話が見つかりません。")).toBeTruthy();
});

test("a plugin wakes a hibernated chat", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "c1" }} />);
  await user.click(await screen.findByRole("button", { name: "チャットを起こす" }));
  expect(hub.commands().at(-1)).toEqual({ type: "session.wake", requestId: expect.any(String), machine: "m1", sessionId: "c1" });
  await hub.answer({ ok: true });
  expect(await screen.findByText("起こしました")).toBeTruthy();
});

test("opening a chat again and waking one need the permission session.launch", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chat], { profiles: ["chat"] })], plugins: [info(["session.input"])] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "c1" }} />);
  const refused = "メモ には、セッションを起動する権限がありません（gasho-plugin.json の permissions）。";
  await user.click(await screen.findByRole("button", { name: "チャットを再開" }));
  expect(await screen.findByText(refused)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "チャットを起こす" }));
  expect(screen.getByText(refused)).toBeTruthy();
  expect(hub.commands().filter((c) => c.type === "session.resume" || c.type === "session.wake")).toEqual([]);
});
