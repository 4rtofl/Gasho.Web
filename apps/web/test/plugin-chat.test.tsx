// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a plugin needs for a chat that belongs to no folder (plugin API 1.23, 4rtofl/Gasho.Epic#176): useLaunchSession
// with the chat's settings, and the SDK's Transcript and MessageInput, on a page of the plugin (sample-plugin.ts). Plugin
// API 1.24 (4rtofl/Gasho.Epic#209): useResumeSession and useWakeSession, to open a chat again whose session ended.
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MachineInfo, PluginInfo, TranscriptEntry } from "@gasho/protocol";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { PluginPageView } from "@/plugins/parts";
import { connectHub, machine, OLD_BETA_OFF, session } from "./hub";

beforeAll(() => {
  // The test DOM sends selectionchange as the selection is set, within CodeMirror's update (a browser sends it later).
  document.addEventListener("selectionchange", (e) => e.stopImmediatePropagation(), true);
});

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

// Files in MessageInput (4rtofl/Gasho.Epic#1002, a trial feature kept shown, 4rtofl/Gasho.Web#384).
const takesFiles: Partial<MachineInfo> = { profiles: ["chat"], features: ["files"] };
// Each test has a chat of its own: what is left in a chat's box stays between the tests.
const chatOf = (id: string) => session(id, { cwd: `/data/chats/${id}`, profile: "chat" });
const paste = (...files: File[]) => fireEvent.paste(screen.getByRole("textbox", { name: "メッセージ" }), { clipboardData: { files, types: ["Files"], getData: () => "" } });
const drop = (...files: File[]) => fireEvent.drop(screen.getByRole("textbox", { name: "メッセージ" }), { dataTransfer: { files, types: ["Files"] } });

test("MessageInput sends the files attached to it with the text, and gives them back when they are refused", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chatOf("f1")], takesFiles)], plugins: [info()] });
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
  // Known not to have been sent: it is in the box, not kept beside it.
  expect(screen.queryByRole("button", { name: /^入力欄に戻す/ })).toBeNull();
});

// A message whose result never came (4rtofl/Gasho.Epic#1636), as in the session screen's chat box (e2e/tests/connection.spec.ts).
const notice = () => screen.queryByText(/送れたか分かりません/);
const putBack = () => screen.queryByRole("button", { name: /^入力欄に戻す/ });

/** Opens the chat, sends 「これは何？」 with memo.txt, and closes the connection before the answer. */
async function sendAndLose(id: string) {
  const user = userEvent.setup();
  const machines = [machine("m1", [chatOf(id)], takesFiles)];
  const hub = await connectHub({ machines, plugins: [info()] });
  const page = render(<PluginPageView plugin="notes" page="chat" params={{ session: id }} />);
  await screen.findByRole("button", { name: "ファイルを添付" });
  await hub.say({ type: "transcript.page", machine: "m1", sessionId: id, entries: [said("u1", "assistant", "どうぞ")], start: 0, total: 1 });
  paste(new File(["a"], "memo.txt", { type: "text/plain" }));
  write("これは何？");
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", sessionId: id }));
  hub.drop();
  return { user, hub, page, machines };
}

test("MessageInput keeps a message whose result never came, with its files, and says it may not have been sent", async () => {
  const { user, page } = await sendAndLose("l1");
  await waitFor(() => expect(notice()).toBeTruthy());
  expect(putBack()?.textContent).toBe("入力欄に戻す");
  // It may have been typed into the session: not in the box until asked.
  expect(editor().state.doc.toString()).toBe("");
  expect(screen.queryByRole("list", { name: "添付ファイル" })).toBeNull();

  // Kept while another page shows.
  page.unmount();
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "l1" }} />);
  await waitFor(() => expect(putBack()).toBeTruthy());
  await user.click(putBack()!);
  expect(editor().state.doc.toString()).toBe("これは何？");
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("memo.txt");
});

test("「入力欄に戻す」 of MessageInput puts the text after what was typed since, with its files, to be sent again", async () => {
  const { user, hub, machines } = await sendAndLose("l2");
  await waitFor(() => expect(putBack()).toBeTruthy());
  const sent = await hub.reopen();
  await hub.say({ type: "snapshot", machines, notifications: [], events: [], plugins: [info()] });
  write("あ");
  await user.click(putBack()!);
  expect(editor().state.doc.toString()).toBe("あ\nこれは何？");
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("memo.txt");
  expect(putBack()).toBeNull();
  expect(notice()).toBeNull();

  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() =>
    expect(sent.findLast((m) => m.type === "session.input")).toMatchObject({ text: "あ\nこれは何？", files: [{ name: "memo.txt", data: btoa("a") }], via: "notes" }),
  );
});

test("a message of MessageInput whose result never came goes once the conversation read again shows it", async () => {
  const { hub, machines } = await sendAndLose("l3");
  await waitFor(() => expect(putBack()).toBeTruthy());
  await hub.reopen();
  await hub.say({ type: "snapshot", machines, notifications: [], events: [], plugins: [info()] });
  const read = async (...entries: TranscriptEntry[]) =>
    hub.say({ type: "transcript.page", machine: "m1", sessionId: "l3", entries: [said("u1", "assistant", "どうぞ"), ...entries], start: 0, total: 1 + entries.length });
  // Another message that only holds its text is not it.
  await read(said("u2", "user", "これは何？ と聞きました"));
  expect(putBack()).toBeTruthy();
  await read(said("u2", "user", "これは何？ と聞きました"), said("u3", "user", "これは何？\n\n@/home/me/gasho/attachments/l3/1700000000-1-memo.txt"));
  await waitFor(() => expect(putBack()).toBeNull());
  expect(notice()).toBeNull();
  expect(editor().state.doc.toString()).toBe("");
});

test("MessageInput sends no more than 10MB of files at once, and says so", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [machine("m1", [chatOf("f2")], takesFiles)], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "f2" }} />);
  await screen.findByRole("button", { name: "ファイルを添付" });
  const sixMegabytes = new Uint8Array(6 * 1024 * 1024);
  paste(new File([sixMegabytes], "a.bin"), new File([sixMegabytes], "b.bin"));
  await user.click(screen.getByRole("button", { name: "送信" }));
  expect(await screen.findByText("添付できるのは、合わせて 10MB までです。")).toBeTruthy();
  expect((await screen.findByRole("list", { name: "添付ファイル" })).textContent).toContain("b.bin");
  expect(hub.commands().filter((c) => c.type === "session.input")).toEqual([]);
});

test("a Gasho server that tells chat-attachments Off (an older one, on Stable) does not keep MessageInput from taking files", async () => {
  await connectHub({ beta: OLD_BETA_OFF, machines: [machine("m1", [chatOf("f4")], takesFiles)], plugins: [info()] });
  render(<PluginPageView plugin="notes" page="chat" params={{ session: "f4" }} />);
  expect(await screen.findByRole("button", { name: "ファイルを添付" })).toBeTruthy();
});

test("MessageInput takes no files for a working server that takes none", async () => {
  await connectHub({ machines: [machine("m1", [chatOf("f3")], { profiles: ["chat"], features: ["model"] })], plugins: [info()] });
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
