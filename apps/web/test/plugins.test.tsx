// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's page while there is none to show, its views of files and of the text selected in an answer, and its
// settings.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileContent, PluginInfo, TranscriptEntry } from "@gasho/protocol";
import { beforeEach, expect, test, vi } from "vitest";
import { MarkdownText } from "@/components/markdown";
import { Transcript } from "@/components/transcript";
import { answerSelection, answerText } from "@/lib/answer-selection";
import { PluginAnswerSelection, PluginPageView, PluginSettingsSections } from "@/plugins/parts";
import { FilePanel } from "@/views/files";
import { connectHub, machine, session } from "./hub";
import { daemonKit, give, hubKit, nth, open, rendersOf } from "./plugin-kit";
import { tree2 } from "./tree-build-2";

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
});

const info = (extra: Partial<PluginInfo> = {}, manifest: Partial<PluginInfo["manifest"]> = {}): PluginInfo =>
  hubKit({ page: [{ id: "list" }] }, { id: "notes", values: { shown: true }, ...extra }, {
    name: "メモ",
    settings: {
      shown: { label: "表示する", scope: "server", type: "boolean", default: false },
      limit: { label: "上限", scope: "server", type: "number", default: 3, min: 1 },
      mine: { label: "このブラウザーの名前", scope: "browser", type: "string", default: "" },
    },
    ...manifest,
  });
const s1 = session("s1");
const m1 = machine("m1", [s1]);

// ---- a page with nothing to draw ----

test("a page opened before the Gasho server's first snapshot is loading, not missing", async () => {
  render(<PluginPageView plugin="notes" page="list" params={{}} />);
  expect(screen.getByText("読み込み中…")).toBeTruthy();
  expect(screen.queryByText("このプラグインは、Gasho サーバーに入っていません。")).toBeNull();
  await connectHub({ machines: [m1], plugins: [] });
  expect(screen.getByText("このプラグインは、Gasho サーバーに入っていません。")).toBeTruthy();
});

test.each([
  ["a page the plugin does not have", [info()], "missing", "このページはありません。"],
  ["a disabled plugin", [info({ enabled: false })], "list", "メモ は無効になっています。"],
  ["a plugin that is not installed", [], "list", "このプラグインは、Gasho サーバーに入っていません。"],
])("%s says so in the page's place", async (_, plugins, page, why) => {
  await connectHub({ machines: [m1], plugins });
  render(<PluginPageView plugin="notes" page={page} params={{}} />);
  expect(await screen.findByText(why)).toBeTruthy();
});

test("a page of a plugin with no part that draws says so, rather than loading for ever", async () => {
  const watcher: PluginInfo = { id: "watcher", manifest: { id: "watcher", name: "見張り", version: "1.0.0", api: "1.10" }, dev: false, enabled: true, hash: "h1", values: {}, shared: {} };
  await connectHub({ machines: [m1], plugins: [watcher] });
  render(<PluginPageView plugin="watcher" page="list" params={{}} />);
  await waitFor(() => expect(screen.queryByText("読み込み中…")).toBeNull());
  expect(screen.getByText(/このページはありません。|読み込めません。/)).toBeTruthy();
});

// ---- its views of files (P20, P23) ----

const viewers = (extra: Partial<PluginInfo> = {}) =>
  daemonKit({ fileViewer: [{ id: "picture", extensions: ["png"] }], attachmentViewer: [{ id: "picture", extensions: [".PNG"] }] }, extra);
const shot = (path: string): FileContent => ({ path, size: 120, mtime: 0, image: { mime: "image/png", data: "iVBORw0KGgo=" }, writable: true });

test("a plugin shows the files of its extensions in the file panel, and Gasho does once the plugin is disabled (P20)", async () => {
  const hub = await connectHub({ machines: [m1], plugins: [viewers()] });
  render(<FilePanel machine="m1" sessionId="s1" path="shots/a.png" docked onClose={() => {}} />);
  await hub.say({ type: "file", machine: "m1", sessionId: "s1", path: "shots/a.png", file: shot("shots/a.png") });
  const asked = await open(hub, "file-viewer", tree2((t) => t.text("a.png の表示")));
  expect(asked.view).toMatchObject({ id: "picture", sessionId: "s1", filePath: "shots/a.png" });
  expect(await screen.findByText("a.png の表示")).toBeTruthy();
  expect(screen.queryByRole("img", { name: "a.png" })).toBeNull();

  await hub.say({ type: "plugins", plugins: [viewers({ enabled: false })] });
  expect(screen.getByRole("img", { name: "a.png" })).toBeTruthy();
  expect(screen.queryByText("a.png の表示")).toBeNull();
});

test("a plugin opens a file of its extensions attached in the conversation in a dialog, with where to read it; other files stay names (P23)", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [m1], plugins: [viewers()] });
  const dir = "/home/u/.local/share/gasho/attachments/s1";
  const entries = [said("u1", "user", `見て\n\n@${dir}/20261208T090000-1-shot.png\n@${dir}/20261208T090000-2-notes.pdf`)];
  const transcript = (online: boolean) => (
    <Transcript state={{ entries, start: 0, total: 1, loading: false }} onLoadOlder={() => {}} source={{ machine: "m1", sessionId: "s1", online }} />
  );
  const { rerender } = render(transcript(true));
  const chip = await screen.findByRole("button", { name: "shot.png" });
  expect(screen.getByText("notes.pdf").closest("button")).toBeNull();

  await user.click(chip);
  const dialog = screen.getByRole("dialog", { name: "shot.png" });
  const path = encodeURIComponent(`${dir}/20261208T090000-1-shot.png`);
  const asked = await open(hub, "attachment-viewer", tree2((t) => t.text("添付の表示")));
  expect(asked.view).toMatchObject({ id: "picture", sessionId: "s1", attachment: { name: "shot.png", url: expect.stringMatching(new RegExp(`/media/m1/s1\\?path=${path}$`)) } });
  expect(await within(dialog).findByText("添付の表示")).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(chip);

  // While the working server is offline the file cannot be read. Without the plugin, Gasho shows the image itself.
  rerender(transcript(false));
  expect(screen.getByText("shot.png").closest("button")).toBeNull();
  rerender(transcript(true));
  await screen.findByRole("button", { name: "shot.png" });
  await hub.say({ type: "plugins", plugins: [viewers({ enabled: false })] });
  await user.click(screen.getByRole("button", { name: "shot.png" }));
  const own = screen.getByRole("dialog", { name: "shot.png" });
  expect(within(own).getByRole("img", { name: "shot.png" }).getAttribute("src")).toMatch(new RegExp(`/media/m1/s1\\?path=${path}$`));
  expect(screen.getByText("notes.pdf").closest("button")).toBeNull();
});

// ---- its view of the text selected in an answer (P22) ----

/** The first text node in `root` that has `text`. */
function textNode(text: string, root: Node = document.body): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue?.includes(text)) return n as Text;
  throw new Error(`「${text}」がありません`);
}

/** A range over where `text` first is in its first text node in `root`. */
function rangeOf(text: string, root?: Node): Range {
  const node = textNode(text, root);
  const at = node.nodeValue!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, at);
  range.setEnd(node, at + text.length);
  return range;
}

/** Selects `range` in the page, as a reader does. */
function select(range?: Range) {
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  if (range) selection.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

test("an answer's text is what the conversation shows, a line for each of its blocks, and a selection across its marks is found in it (P22)", () => {
  const answer = ["Gasho の **hub** が中継する。", "", "- 1 つ目", "- 2 つ目", "", "```ts", "const a = 1;", "```", "", "| 名前 | 数 |", "| --- | --- |", "| hub | 1 |"].join("\n");
  const { container } = render(
    <div data-answer="">
      <MarkdownText text={answer} />
    </div>,
  );
  const root = container.firstElementChild!;
  // Without the code block's language and its copy button.
  expect(answerText(root).text.trimEnd()).toBe("Gasho の hub が中継する。\n1 つ目\n2 つ目\nconst a = 1;\n名前\t数\nhub\t1");

  const range = document.createRange();
  range.setStart(textNode("Gasho の"), "Gasho ".length);
  range.setEnd(textNode("が中継する"), " が".length);
  const found = answerSelection(range, container);
  expect(found?.text).toBe("の hub が");
  expect(found && found.answer.slice(found.start, found.end)).toBe("の hub が");
  // From the code block's copy button: from the code block on.
  const code = document.createRange();
  code.setStart(textNode("コピー"), 0);
  code.setEnd(textNode("const a"), "const".length);
  expect(answerSelection(code, container)?.text).toBe("const");
  // White space only, and outside an answer: nothing.
  const space = document.createRange();
  space.setStart(textNode("Gasho の"), "Gasho".length);
  space.setEnd(textNode("Gasho の"), "Gasho ".length);
  expect(answerSelection(space, container)).toBeUndefined();
  expect(answerSelection(rangeOf("Gasho"), document.createElement("div"))).toBeUndefined();
});

const said = (uuid: string, role: TranscriptEntry["role"], text: string): TranscriptEntry => ({ uuid, role, blocks: [{ type: "text", text }] });

test("a plugin's view shows by text selected in Claude's answers, with the answer and where the text is in it, and not by what the user wrote (P22)", async () => {
  // The page has no layout here, so the popup is always out of view (hidden, with no names for a screen reader): it
  // is found by its mark and its text, and pressed all the same.
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  const kit = (extra: Partial<PluginInfo> = {}) => daemonKit({ answerSelection: [{ id: "meaning", label: "意味を調べる" }] }, extra);
  const hub = await connectHub({ machines: [m1], plugins: [kit()] });
  const entries = [said("u1", "user", "hub とは？"), said("a1", "assistant", "Gasho の **hub** が中継する。")];
  render(
    <Transcript
      state={{ entries, start: 0, total: 2, loading: false }}
      onLoadOlder={() => {}}
      selection={(selection, close) => <PluginAnswerSelection machine={m1} session={s1} selection={selection} onClose={close} />}
    />,
  );
  const answer = () => document.querySelector("[data-answer]")!;
  const popup = () => document.querySelector<HTMLElement>("[data-answer-selection]");
  const asked = (n: number) => nth(() => rendersOf(hub, "answer-selection"), n);
  const meaning = (word: string) => tree2((t) => t.column([t.text(`「${word}」とは`), t.button("意味", "ask", {}, "ask")]));

  // What the user wrote shows nothing.
  select(rangeOf("hub とは"));
  await act(() => new Promise((r) => setTimeout(r, 400)));
  expect(popup()).toBeNull();

  select(rangeOf("hub", answer()));
  await waitFor(() => expect(popup()).toBeTruthy());
  const shown = popup()!;
  expect(shown.getAttribute("aria-label")).toBe("選んだ文");
  const first = await asked(1);
  expect(first.view).toMatchObject({ selectedText: "hub", replyText: "Gasho の hub が中継する。", sessionId: "s1" });
  await give(hub, first, meaning("hub"));
  // Pressing a button in it keeps it.
  await user.click(await within(shown).findByText("意味"));
  await act(() => new Promise((r) => setTimeout(r, 400)));
  expect(popup()).toBe(shown);
  // Pressing its text clears the selection, and keeps it too.
  await user.click(within(shown).getByText("「hub」とは"));
  await act(() => new Promise((r) => setTimeout(r, 400)));
  expect(document.getSelection()?.toString()).toBe("");
  expect(popup()).toBe(shown);
  // Another selection while it shows (a long press on a phone does not press outside it): the view is drawn anew.
  select(rangeOf("中継", answer()));
  const second = await asked(2);
  expect(second.view).toMatchObject({ selectedText: "中継" });
  await give(hub, second, meaning("中継"));
  expect(await screen.findByText("「中継」とは")).toBeTruthy();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(popup()).toBeNull());

  // Gone once nothing is selected.
  select(rangeOf("中継", answer()));
  await waitFor(() => expect(popup()).toBeTruthy());
  select();
  await waitFor(() => expect(popup()).toBeNull());

  // And once the plugin is disabled.
  select(rangeOf("中継", answer()));
  await waitFor(() => expect(popup()).toBeTruthy());
  await hub.say({ type: "plugins", plugins: [kit({ enabled: false })] });
  expect(popup()).toBeNull();
});

// ---- its settings ----

test("the settings screen opened for a plugin opens its section and scrolls to it once it is drawn, also when opened before the snapshot", async () => {
  const scrolled: Element[] = [];
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    scrolled.push(this);
  });
  location.hash = "#/settings/p/notes";
  render(<PluginSettingsSections />);
  expect(scrolled).toEqual([]);
  await connectHub({ machines: [m1], plugins: [info({ id: "aaa" }, { name: "前のプラグイン" }), info()] });
  const section = screen.getByRole("region", { name: "メモ" });
  expect(scrolled).toEqual([section]);
  expect(within(section).getByRole("checkbox", { name: "表示する" })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "前のプラグイン" })).queryByRole("checkbox")).toBeNull();
  vi.restoreAllMocks();
});

test("the settings of a plugin are kept on the Gasho server or in this browser, as each says", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(<PluginSettingsSections />);
  const section = screen.getByRole("region", { name: "メモ" });
  await user.click(within(section).getByRole("button", { name: "メモ" }));

  await user.click(within(section).getByRole("checkbox", { name: "表示する" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "plugin.setting", plugin: "notes", key: "shown", value: false });
  await hub.answer({ ok: true });

  const limit = within(section).getByRole("spinbutton", { name: "上限" });
  await user.clear(limit);
  await user.tab();
  expect(within(section).getByText("数を入れてください。")).toBeTruthy();
  // Folded and opened again, what was typed and not saved stays, and so does what went wrong with it.
  const heading = within(section).getByRole("button", { name: "メモ" });
  await user.click(heading);
  await waitFor(() => expect(within(section).queryByRole("spinbutton")).toBeNull());
  await user.click(heading);
  expect(within(section).getByRole("spinbutton", { name: "上限" })).toHaveProperty("value", "");
  expect(within(section).getByText("数を入れてください。")).toBeTruthy();
  await user.type(limit, "7{Enter}");
  expect(hub.sent.at(-1)).toMatchObject({ type: "plugin.setting", key: "limit", value: 7 });
  await hub.answer({ ok: true });

  const sent = hub.sent.length;
  await user.type(within(section).getByRole("textbox", { name: "このブラウザーの名前" }), "仕事用{Enter}");
  expect(localStorage.getItem("gasho.plugin.notes.mine")).toBe('"仕事用"');
  expect(hub.sent).toHaveLength(sent);
});

test("what is typed in a setting while the value before it is being saved stays once that save is done", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ machines: [m1], plugins: [info()] });
  render(<PluginSettingsSections />);
  const section = screen.getByRole("region", { name: "メモ" });
  await user.click(within(section).getByRole("button", { name: "メモ" }));
  const limit = within(section).getByRole("spinbutton", { name: "上限" });
  await user.clear(limit);
  await user.type(limit, "7{Enter}");
  expect(hub.sent.at(-1)).toMatchObject({ type: "plugin.setting", key: "limit", value: 7 });
  // Typed on while the Gasho server has not answered yet.
  await user.type(limit, "8");
  await hub.answer({ ok: true });
  expect(limit).toHaveProperty("value", "78");
});
