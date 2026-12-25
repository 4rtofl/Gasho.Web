// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The chat box of the session screen: what it sends to gasho-daemon and how, what it says about the session, and what
// it keeps.
import { devices, type Locator, type Page } from "@playwright/test";
import type { AgentInfo } from "@gasho/protocol";
import { commandResult, fakeSession, goHubFrom, textEntry } from "../harness/index.ts";
import { caretAt, chatBox, editorCaret, expect, test } from "./fixtures.ts";
import {
  dataTransfer,
  gate,
  keydown,
  OTHER_SESSION_ID,
  openSession,
  paste,
  PNG,
  SESSION_ID,
  sessionPath,
} from "./session-helpers.ts";
import { sidebarWidth } from "./screen.ts";

const conversation = (page: Page) => page.locator(".chat-text");
const sendButton = (page: Page) => page.getByRole("button", { name: "送信", exact: true });

/** gasho-hub relays the models of an agent's list (AgentInfo.models) from 1.12.0 (4rtofl/Gasho.Hub#60). */
const relaysAgentModels = () => goHubFrom("1.12.0");
const attachments = (page: Page) => page.getByRole("list", { name: "添付ファイル" }).getByRole("listitem");
const MB = 1024 * 1024;

/** Picks files with the chat box's attach button. */
async function attach(page: Page, files: { name: string; size?: number }[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "ファイルを添付" }).click();
  await (await chooser).setFiles(files.map((f) => ({ name: f.name, mimeType: "text/plain", buffer: Buffer.alloc(f.size ?? 1, "a") })));
}

test("送った発言は「送信中…」から会話の発言に変わる。working server で待つと「送信待ち」になる", async ({ page, hub }) => {
  const answer = gate();
  const daemon = await openSession(page, hub);
  daemon.handle("session.input", async (msg) => {
    await answer.wait;
    return commandResult(msg);
  });
  await chatBox(page).fill("README を読んで");
  await sendButton(page).click();
  await expect(chatBox(page)).toHaveEditorText("");
  await expect(conversation(page).getByText("README を読んで")).toBeVisible();
  await expect(conversation(page).getByText("送信中…")).toBeVisible();
  answer.open();
  await daemon.waitFor("session.input");
  daemon.append(SESSION_ID, [textEntry("user", "README を読んで")]);
  await expect(conversation(page).getByText("送信中…")).toHaveCount(0);
  await expect(conversation(page).getByText("README を読んで", { exact: true })).toHaveCount(1);

  // The working server keeps it until the session has finished its work.
  daemon.handle("session.input", (msg) => commandResult(msg, { ok: true, queued: true }));
  await chatBox(page).fill("テストも流して");
  await sendButton(page).click();
  await expect(conversation(page).getByText("送信待ち（作業が終わったら送ります）")).toBeVisible();
  daemon.updateSession(SESSION_ID, { status: "busy", pendingInputs: 1 });
  await expect(page.getByText("送信待ち 1 件。作業が終わったら順に送ります。")).toBeVisible();
  daemon.updateSession(SESSION_ID, { status: "idle", pendingInputs: 0 });
  await expect(conversation(page).getByText("送信待ち（作業が終わったら送ります）")).toHaveCount(0);
  await expect(conversation(page).getByText("送信中…")).toBeVisible();
  daemon.append(SESSION_ID, [textEntry("user", "テストも流して")]);
  await expect(conversation(page).getByText("送信中…")).toHaveCount(0);
  await expect(page.getByText("送信待ち 1 件。作業が終わったら順に送ります。")).toHaveCount(0);
});

test("PC では Enter で送信・Shift+Enter で改行、タッチでは Enter で改行。⌘/Ctrl+Enter はどちらでも送信", async ({ page, hub, isMobile }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  await box.click();
  await page.keyboard.type("1 行目");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("2 行目");
  await expect(box).toHaveEditorText("1 行目\n2 行目");
  await page.keyboard.press("Enter");
  if (isMobile) {
    await expect(box).toHaveEditorText("1 行目\n2 行目\n");
    await page.keyboard.press("ControlOrMeta+Enter");
  }
  // What is sent is trimmed.
  expect(await daemon.waitFor("session.input")).toMatchObject({ sessionId: SESSION_ID, text: "1 行目\n2 行目" });
  await expect(box).toHaveEditorText("");

  await page.keyboard.type("3 行目");
  await page.keyboard.press("ControlOrMeta+Enter");
  await daemon.waitFor("session.input", (m) => m.text === "3 行目");
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(2);
});

test("↑/↓ で送った文を 30 件までさかのぼる。カーソルが先頭（↑）・末尾（↓）にあるときだけ", async ({ page, hub }) => {
  // 31 messages are sent and called back one by one.
  test.slow();
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  for (let i = 1; i <= 31; i++) {
    await box.fill(`メッセージ ${i}`);
    await box.press("ControlOrMeta+Enter");
    await expect(box).toHaveEditorText("");
  }
  await daemon.waitFor("session.input", (m) => m.text === "メッセージ 31");

  await box.fill("書きかけ");
  await caretAt(box, "end");
  await box.press("ArrowUp");
  await expect(box).toHaveEditorText("書きかけ");
  await caretAt(box, "start");
  await box.press("ArrowUp");
  await expect(box).toHaveEditorText("メッセージ 31");
  // A text called back has the caret at its start, so that ↑ goes on further back.
  await expect.poll(() => editorCaret(box)).toBe(0);
  // Back down to what was being written.
  await box.press("ArrowDown");
  await expect(box).toHaveEditorText("メッセージ 31");
  await caretAt(box, "end");
  await box.press("ArrowDown");
  await expect(box).toHaveEditorText("書きかけ");

  await caretAt(box, "start");
  for (let i = 31; i >= 2; i--) {
    await box.press("ArrowUp");
    await expect(box).toHaveEditorText(`メッセージ ${i}`);
    await expect.poll(() => editorCaret(box)).toBe(0);
  }
  // The 31st message before is not kept.
  await box.press("ArrowUp");
  await expect(box).toHaveEditorText("メッセージ 2");
  await caretAt(box, "end");
  await box.press("ArrowDown");
  await expect(box).toHaveEditorText("メッセージ 3");
});

test("作業中は、入力欄が空なら送信ボタンが「停止」になり、押すか Esc で止める。文があれば送れる（#289）", async ({ page, hub }) => {
  let interrupts = 0;
  const daemon = await openSession(page, hub, { session: { status: "busy" } });
  daemon.handle("session.interrupt", (msg) =>
    ++interrupts === 1 ? commandResult(msg, { ok: true, warning: "止められなかった作業があります" }) : commandResult(msg, { ok: false, error: "止められませんでした" }),
  );
  const stop = page.getByRole("button", { name: "停止" });
  await expect(sendButton(page)).toHaveCount(0);
  await stop.click();
  await daemon.waitFor("session.interrupt", (m) => m.sessionId === SESSION_ID);
  await expect(page.getByText("止められなかった作業があります")).toBeVisible();

  // With text in the box, the button sends it, and Esc still stops.
  const box = chatBox(page);
  await box.fill("次はテストも");
  await expect(stop).toHaveCount(0);
  await expect(sendButton(page)).toBeEnabled();
  await box.press("Escape");
  await expect(page.getByText("止められませんでした")).toBeVisible();
  expect(interrupts).toBe(2);
  await expect(box).toHaveEditorText("次はテストも");
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(0);
  await box.press("ControlOrMeta+Enter");
  expect(await daemon.waitFor("session.input")).toMatchObject({ sessionId: SESSION_ID, text: "次はテストも" });
  await expect(box).toHaveEditorText("");
  await expect(stop).toBeVisible();

  daemon.updateSession(SESSION_ID, { status: "idle" });
  await expect(stop).toHaveCount(0);
  await box.fill("終わった？");
  await expect(sendButton(page)).toBeEnabled();
});

test("「!」で始めるとシェルモードになる（札・枠・「実行」・添付できない）", async ({ page, hub, browserName }) => {
  // WebKit on Linux at times drops the text put in the box after the file chooser: "!pwd" never gets in (the box stays
  // empty; fill and typing the keys one by one alike), while the key that sends still arrives, and the files go alone.
  // 3 to 4 runs in 10 in Playwright's Docker image (v1.64.1-noble, arm64), none in 10 on macOS.
  test.fixme(process.platform === "linux" && browserName === "webkit", "Linux の WebKit では、ファイルを選んだあとに入力欄へ入れた文字が届かないことがある");
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  const shellMark = page.getByTitle("「!」で始まる入力は、Claude Code のシェルモードで、そのままシェルのコマンドとして実行します");
  const inAmberFrame = () => box.evaluate((el) => el.closest('[class*="ring-amber"]') !== null);

  await expect(shellMark).toHaveCount(0);
  expect(await inAmberFrame()).toBe(false);
  await box.fill("!");
  await expect(shellMark).toBeVisible();
  await expect(page.getByRole("textbox", { name: "シェルのコマンド" })).toBeVisible();
  expect(await inAmberFrame()).toBe(true);
  // Nothing to run yet, and a command carries no files.
  await expect(page.getByRole("button", { name: "実行" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toBeDisabled();

  await box.fill("!ls");
  await page.getByRole("button", { name: "実行" }).click();
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: "!ls" });
  // The command runs as long as the session works.
  daemon.updateSession(SESSION_ID, { status: "busy" });
  await expect(conversation(page).getByText("ls", { exact: true })).toBeVisible();
  await expect(conversation(page).getByText("実行中…")).toBeVisible();
  daemon.updateSession(SESSION_ID, { status: "idle" });

  // Files attached before the "!" was typed are not sent with the command.
  await box.fill("");
  await attach(page, [{ name: "notes.txt" }]);
  await expect(attachments(page)).toHaveCount(1);
  await box.fill("!pwd");
  await box.press("ControlOrMeta+Enter");
  await expect(page.getByText("シェルのコマンドには、ファイルを添付できません。添付を外してください。")).toBeVisible();
  await expect(box).toHaveEditorText("!pwd");
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(1);
});

test("「n/20000」で文字数を出し、20000 文字を超えると送れない。スマホでは上限に近づいたときだけ入力欄の中に出す", async ({ page, hub, isMobile }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  await box.fill("あいう");
  if (isMobile) {
    await expect(page.getByText("3/20000")).toHaveCount(0);
    await box.fill("あ".repeat(17_001));
    await expect(page.getByText("17001/20000")).toBeVisible();
  } else {
    await expect(page.getByText("3/20000")).toBeVisible();
    await box.fill("");
    await expect(page.getByText("0/20000")).toBeVisible();
  }

  await box.fill("あ".repeat(20_001));
  const count = page.getByText("20001/20000");
  await expect(count).toBeVisible();
  await expect(count).toHaveClass(/text-rose/);
  await expect(sendButton(page)).toBeDisabled();
  await box.press("ControlOrMeta+Enter");

  await box.fill("あ".repeat(20_000));
  await expect(page.getByText("20000/20000")).not.toHaveClass(/text-rose/);
  await sendButton(page).click();
  const input = await daemon.waitFor("session.input");
  expect(input.text).toHaveLength(20_000);
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(1);
});

test("ボタン・ドロップ・貼り付けで添付し、外すボタンで外して、ファイルを送る", async ({ page, hub }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  // Nothing adds to the "＋" menu here, so the attach button stays as it was (4rtofl/Gasho.Epic#849).
  await expect(page.getByRole("button", { name: "メニュー" })).toHaveCount(0);
  await attach(page, [{ name: "a.txt" }]);
  await expect(attachments(page)).toHaveCount(1);

  await box.dispatchEvent("drop", { dataTransfer: await dataTransfer(page, [{ name: "b.txt", type: "text/plain", text: "B" }]) });
  await expect(attachments(page).filter({ hasText: "b.txt" })).toBeVisible();
  await paste(box, await dataTransfer(page, [{ name: "c.txt", type: "text/plain", text: "C" }]));
  await expect(attachments(page).filter({ hasText: "c.txt" })).toBeVisible();
  await expect(attachments(page)).toHaveCount(3);

  await attachments(page).filter({ hasText: "b.txt" }).getByRole("button").click();
  await expect(attachments(page)).toHaveCount(2);
  await expect(attachments(page).filter({ hasText: "b.txt" })).toHaveCount(0);

  await box.fill("この 2 つを読んで");
  await sendButton(page).click();
  const input = await daemon.waitFor("session.input");
  expect(input).toMatchObject({ text: "この 2 つを読んで", files: [{ name: "a.txt", data: Buffer.from("a").toString("base64") }, { name: "c.txt", data: Buffer.from("C").toString("base64") }] });
  await expect(attachments(page)).toHaveCount(0);
  // The message being sent shows its files.
  await expect(conversation(page).getByText("c.txt")).toBeVisible();
});

test("添付は 5 個・1 個 10MB・合計 10MB まで。超えると文を出して添付しない・送らない", async ({ page, hub }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  const alert = page.getByRole("alert");

  await attach(page, [1, 2, 3, 4, 5, 6].map((n) => ({ name: `f${n}.txt` })));
  await expect(attachments(page)).toHaveCount(5);
  await expect(attachments(page).filter({ hasText: "f6.txt" })).toHaveCount(0);
  await expect(alert).toContainText("5");
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toBeDisabled();
  for (let n = 1; n <= 5; n++) await attachments(page).filter({ hasText: `f${n}.txt` }).getByRole("button").click();
  await expect(attachments(page)).toHaveCount(0);

  await attach(page, [{ name: "big.txt", size: 10 * MB + 1 }]);
  await expect(alert).toContainText("big.txt");
  await expect(attachments(page)).toHaveCount(0);

  // Each under 10MB, more than 10MB in all.
  await attach(page, [
    { name: "half1.txt", size: 6 * MB },
    { name: "half2.txt", size: 6 * MB },
  ]);
  await expect(attachments(page)).toHaveCount(2);
  await box.fill("大きいファイル");
  await sendButton(page).click();
  await expect(page.getByText("添付できるのは、合わせて 10MB までです。")).toBeVisible();
  await expect(alert).toHaveText("送れませんでした。入力は欄に戻しました。");
  await expect(box).toHaveEditorText("大きいファイル");
  await expect(attachments(page)).toHaveCount(2);
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(0);
});

test("モデル（「既定」の札）・Effort・Ultracode は、いまと違うものを選ぶと次に送るときに切り替わり、Effort とツールのボタンには切り替わるまで琥珀色の点が付く", async ({ page, hub }) => {
  const daemon = await openSession(page, hub, {
    session: { model: "Opus 5.5", effort: "medium", ultracode: false },
    daemon: {
      capabilities: {
        models: [
          { id: "default", name: "Sonnet 5.5" },
          { id: "opus", name: "Opus 5.5" },
          { id: "fable", name: "Fable 5.2" },
          { id: "sonnet", name: "Sonnet 5.5" },
          { id: "haiku", name: "Haiku 5.5" },
        ],
        modelsAt: Date.now(),
      },
    },
  });
  await page.getByRole("button", { name: "モデル：Opus 5.5（選び直す）" }).click();
  const models = page.getByRole("listbox", { name: "モデル" });
  // The model the default stands for wears 「既定」, in place of a row of its own; the one in use is checked.
  await expect(models.getByRole("option")).toHaveText(["Opus 5.5", "Fable 5.2", "Sonnet 5.5既定", "Haiku 5.5"]);
  await expect(models.getByRole("option", { name: /Opus 5\.5/ })).toHaveAttribute("aria-selected", "true");
  await models.getByRole("option", { name: /Sonnet 5\.5/ }).click();
  await expect(page.getByRole("button", { name: "モデル：Sonnet 5.5（選び直す）" })).toBeVisible();

  // The amber dot on the button, while what is picked differs from what the session runs with.
  const dot = (button: Locator) => button.locator(".bg-amber-400");
  const effort = page.getByRole("button", { name: /^Effort：/ });
  await expect(dot(effort)).toHaveCount(0);
  await page.getByRole("button", { name: "Effort：Medium" }).click();
  await expect(page.getByRole("menuitemradio", { name: /Medium/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: /High/ }).first().click();
  await expect(page.getByRole("button", { name: "Effort：High（送るときに切り替えます）" })).toBeVisible();
  await expect(dot(effort)).toBeVisible();

  // Ultracode is in the button of tools beside it (4rtofl/Gasho.Epic#780), whose menu stays open after it is turned over.
  const tools = page.getByRole("button", { name: /^ツール/ });
  await tools.click();
  const ultracode = page.getByRole("menuitemcheckbox", { name: /Ultracode/ });
  await expect(ultracode).toHaveAttribute("aria-checked", "false");
  await ultracode.click();
  await expect(ultracode).toHaveAttribute("aria-checked", "true");
  await expect(ultracode).toHaveText("Ultracode");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "ツール：Ultracode オン（送るときに切り替えます）" })).toBeVisible();
  await expect(dot(tools)).toBeVisible();

  await chatBox(page).fill("切り替えて続けて");
  await sendButton(page).click();
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: "切り替えて続けて", model: "sonnet", effort: "high", ultracode: true });

  // Once the session runs with them, the dots go.
  daemon.updateSession(SESSION_ID, { model: "Sonnet 5.5 (default)", effort: "high", ultracode: true });
  await expect(page.getByRole("button", { name: "Effort：High" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ツール：Ultracode オン" })).toBeVisible();
  await expect(dot(effort)).toHaveCount(0);
  await expect(dot(tools)).toHaveCount(0);

  // What the working server could not switch is dropped, and the session keeps what it had.
  daemon.handle("session.input", (msg) =>
    commandResult(msg, { ok: true, unapplied: ["effort", "ultracode"], warning: "Effort と Ultracode を切り替えられませんでした" }),
  );
  await tools.click();
  await expect(ultracode).toHaveAttribute("aria-checked", "true");
  await ultracode.click();
  await expect(ultracode).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Effort：High" }).click();
  await page.getByRole("menuitemradio", { name: /Max/ }).click();
  await expect(page.getByRole("button", { name: "Effort：Max（送るときに切り替えます）" })).toBeVisible();
  await expect(dot(effort)).toBeVisible();
  await chatBox(page).fill("もう一度");
  await sendButton(page).click();
  expect(await daemon.waitFor("session.input", (m) => m.text === "もう一度")).toMatchObject({ effort: "max", ultracode: false });
  await expect(page.getByText("Effort と Ultracode を切り替えられませんでした")).toBeVisible();
  await expect(page.getByRole("button", { name: "Effort：High" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ツール：Ultracode オン" })).toBeVisible();
  await expect(dot(effort)).toHaveCount(0);
  await expect(dot(tools)).toHaveCount(0);
});

test("古い gasho-daemon では、モデル・Effort・Ultracode・添付のうち、できないものを出さない", async ({ page, hub }) => {
  // gasho-daemon older than 0.6 does not list what it can do: 0.5 switches the model and carries files, older ones neither.
  const old = await hub.fakeDaemon({ name: "old", version: "0.4.0", capabilities: { features: undefined }, sessions: [fakeSession({ sessionId: SESSION_ID, cwd: "/work/old", name: "old-session" })] });
  const v05 = await hub.fakeDaemon({ name: "v05", version: "0.5.0", capabilities: { features: undefined }, sessions: [fakeSession({ sessionId: OTHER_SESSION_ID, cwd: "/work/v05", name: "v05-session" })] });

  await page.goto(sessionPath(old, SESSION_ID));
  await expect(chatBox(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^モデル：/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Effort：/ })).toHaveCount(0);
  await expect(page.getByRole("menuitemcheckbox", { name: /Ultracode/ })).toHaveCount(0);
  // A file dropped on the box is not attached.
  await chatBox(page).dispatchEvent("drop", { dataTransfer: await dataTransfer(page, [{ name: "b.txt", type: "text/plain", text: "B" }]) });
  await expect(attachments(page)).toHaveCount(0);

  await page.goto(sessionPath(v05, OTHER_SESSION_ID));
  await expect(page.getByRole("button", { name: "ファイルを添付" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^モデル：/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Effort：/ })).toHaveCount(0);
  await expect(page.getByRole("menuitemcheckbox", { name: /Ultracode/ })).toHaveCount(0);
});

test("Codex のセッションでは、Codex のモデルと、そのモデルの Effort だけを選んで送る。モデルを知らせない gasho-daemon では出さない（4rtofl/Gasho.Epic#53）", async ({ page, hub }) => {
  test.skip(!relaysAgentModels(), "Codex のモデルの一覧を画面に伝える gasho-hub（Go 版の 1.12.0 から。GASHO_E2E_HUB_BIN）が要る");
  const codex: AgentInfo = {
    status: "available",
    canLaunch: true,
    operations: ["model", "effort"],
    models: [
      { id: "gpt-a", name: "GPT-A", efforts: ["low", "high"], defaultEffort: "low" },
      { id: "gpt-b", name: "GPT-B", efforts: ["medium", "ultra"], defaultEffort: "medium" },
    ],
  };
  const daemon = await openSession(page, hub, {
    session: { agent: "codex", model: "gpt-a", agentEffort: "high" },
    daemon: { capabilities: { agents: { codex } } },
  });
  await page.getByRole("button", { name: /^モデル：GPT-A/ }).click();
  const models = page.getByRole("listbox", { name: "モデル" });
  await expect(models.getByRole("option")).toHaveText(["GPT-A", "GPT-B"]);
  await models.getByRole("option", { name: /GPT-B/ }).click();
  // GPT-B has no High: its default goes with it.
  await page.getByRole("button", { name: "Effort：Medium（送るときに切り替えます）" }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText([/Medium/, /Ultra/]);
  await page.getByRole("menuitemradio", { name: /Ultra/ }).click();
  await chatBox(page).fill("切り替えて続けて");
  await sendButton(page).click();
  const input = await daemon.waitFor("session.input");
  expect(input).toMatchObject({ text: "切り替えて続けて", agentModel: "gpt-b", agentEffort: "ultra" });
  expect(input).not.toHaveProperty("model");
  daemon.updateSession(SESSION_ID, { model: "gpt-b", agentEffort: "ultra" });
  await expect(page.getByRole("button", { name: "Effort：Ultra" })).toBeVisible();

  daemon.setCapabilities({ agents: { codex: { ...codex, operations: [], models: undefined } } });
  await expect(page.getByRole("button", { name: /^モデル：/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Effort：/ })).toHaveCount(0);
});

test("オフライン・送信待ち・Gasho で答えられない確認待ちのときは、その文を出す", async ({ page, hub }) => {
  const daemon = await openSession(page, hub, { session: { status: "waiting", waitingFor: "input needed" } });
  // A question that did not reach Gasho says why, and where to answer it.
  await expect(page.getByText(/この質問は Gasho に届いていないため、端末か公式アプリで答えてください。/)).toBeVisible();
  daemon.updateSession(SESSION_ID, { waitingFor: "permission prompt" });
  await expect(page.getByText("確認を待っています。端末か公式アプリで答えてください。")).toBeVisible();
  // A permission Gasho can answer is shown as a card instead.
  daemon.updateSession(SESSION_ID, { permissionRequests: [{ id: "p1", toolName: "Bash", input: '{\n  "command": "npm test"\n}', summary: "npm test", at: Date.now() }] });
  await expect(page.getByText("確認を待っています。端末か公式アプリで答えてください。")).toHaveCount(0);

  daemon.updateSession(SESSION_ID, { status: "busy", waitingFor: undefined, permissionRequests: undefined, pendingInputs: 2 });
  await expect(page.getByText("送信待ち 2 件。作業が終わったら順に送ります。")).toBeVisible();

  await daemon.disconnect();
  await expect(page.getByText("working server がオフラインです。")).toBeVisible();
  await expect(chatBox(page)).toBeDisabled();
  // The state says so too: in the header on a computer, in the top bar on a phone.
  await expect(page.getByText("オフライン", { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test("送れなかったときは「送れませんでした。入力は欄に戻しました。」を出し、入力と添付を欄に戻す", async ({ page, hub }) => {
  const daemon = await openSession(page, hub);
  daemon.handle("session.input", (msg) => commandResult(msg, { ok: false, error: "端末に入力できませんでした" }));
  await chatBox(page).fill("失敗する指示");
  await attach(page, [{ name: "a.txt" }]);
  await sendButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("送れませんでした。入力は欄に戻しました。");
  await expect(page.getByText("端末に入力できませんでした")).toBeVisible();
  await expect(chatBox(page)).toHaveEditorText("失敗する指示");
  await expect(attachments(page)).toHaveCount(1);
  await expect(conversation(page).getByText("失敗する指示")).toHaveCount(0);
});

test("書きかけ（文・添付・選んだもの）はセッションごとに残り、別のセッションへ移って戻っても残る", async ({ page, hub }) => {
  const daemon = await openSession(page, hub, {
    daemon: { sessions: [fakeSession({ sessionId: OTHER_SESSION_ID, cwd: "/work/other", name: "other-session" })] },
  });
  await chatBox(page).fill("A の書きかけ");
  await attach(page, [{ name: "a.txt" }]);
  await page.getByRole("button", { name: /^ツール/ }).click();
  await page.getByRole("menuitemcheckbox", { name: /Ultracode/ }).click();
  await page.keyboard.press("Escape");

  await page.goto(sessionPath(daemon, OTHER_SESSION_ID));
  await expect(page.getByRole("heading", { name: "other-session" })).toBeVisible();
  await expect(chatBox(page)).toHaveEditorText("");
  await expect(attachments(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^ツール/ })).not.toHaveAccessibleName(/Ultracode オン/);
  await chatBox(page).fill("B の書きかけ");

  await page.goto("/#/");
  await page.goto(sessionPath(daemon));
  await expect(page.getByRole("heading", { name: "e2e-session" })).toBeVisible();
  await expect(chatBox(page)).toHaveEditorText("A の書きかけ");
  await expect(attachments(page).filter({ hasText: "a.txt" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^ツール/ })).toHaveAccessibleName(/Ultracode オン/);

  await page.goto(sessionPath(daemon, OTHER_SESSION_ID));
  await expect(chatBox(page)).toHaveEditorText("B の書きかけ");
});

test("日本語の変換中の Enter では送らない", async ({ page, hub, browserName }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  await box.click();
  if (browserName === "chromium") {
    // A composition as an input method makes one: Chromium marks the keys pressed meanwhile as composing.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "にほんご", selectionStart: 4, selectionEnd: 4 });
    await expect(box).toHaveEditorText("にほんご");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+Enter");
    await cdp.send("Input.insertText", { text: "日本語" });
    await expect(box).toHaveEditorText(/日本語/);
    await box.fill("日本語");
  } else {
    // WebKit cannot be made to compose: the keydowns of a composition, as Chromium sends them and as Safari sends the
    // Enter that ends one (keyCode 229, no longer composing).
    await box.fill("日本語");
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      expect(await keydown(box, { key: "Enter", ...init })).toBe(false);
      expect(await keydown(box, { key: "Enter", ctrlKey: true, metaKey: true, ...init })).toBe(false);
    }
  }
  // The same keys, not composing, send.
  await box.press("ControlOrMeta+Enter");
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: "日本語" });
  expect(daemon.received.filter((m) => m.type === "session.input")).toHaveLength(1);
});

test("「:」に続けて名前を打つと絵文字の候補を出し、Enter か行を押すと「:名前」を絵文字に置き換える。変換中は出さない（4rtofl/Gasho.Epic#241）", async ({ page, hub, isMobile, browserName }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  const list = page.getByRole("listbox", { name: "絵文字" });
  await box.click();
  await page.keyboard.type("できた :tad");
  await expect(list.getByRole("option")).toHaveText(["🎉:tada:"]);
  // A phone puts it by a tap on the row, and keeps its keyboard: the keys after it still go to the box.
  if (isMobile) await list.getByRole("option").tap();
  else await page.keyboard.press("Enter");
  await expect(box).toHaveEditorText("できた 🎉");
  await expect(list).toBeHidden();
  if (browserName === "chromium") {
    // A ":" and a name composed by an input method, and the Enter that ends the conversion.
    const cdp = await page.context().newCDPSession(page);
    await page.keyboard.type(" ");
    await cdp.send("Input.imeSetComposition", { text: ":tad", selectionStart: 4, selectionEnd: 4 });
    await expect(box).toHaveEditorText("できた 🎉 :tad");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await cdp.send("Input.insertText", { text: "ね" });
    // No emoji was put in. The Enter pressed through CDP also adds lines after the word, which an input method's does not.
    await expect(box).toHaveEditorText(/^できた 🎉 ね\n*$/);
  }
  // With no list, the keys send as before.
  await page.keyboard.press(isMobile ? "ControlOrMeta+Enter" : "Enter");
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: isMobile ? "できた 🎉" : "できた 🎉 ね" });
});

test("入力欄は Markdown の記号を隠して整形し、カーソルのある所だけ記号を出す。送る文は打ったまま。シェルのコマンドは整形しない（#317）", async ({ page, hub }) => {
  const daemon = await openSession(page, hub);
  const box = chatBox(page);
  const typed = "**太字** と `~/Project`";
  await box.fill(typed);
  // The cursor is at the end, next to the code: its marks are shown, the bold's are not.
  await expect(box).toHaveText("太字 と `~/Project`");
  await expect(box.locator(".cm-md-strong")).toHaveCSS("font-weight", "700");
  await expect(box.locator(".cm-md-code")).toHaveCSS("font-family", /mono/i);
  await caretAt(box, "start");
  await expect(box).toHaveText("**太字** と ~/Project");
  await box.blur();
  await expect(box).toHaveText("太字 と ~/Project");
  await expect(box).toHaveEditorText(typed);

  await box.press("ControlOrMeta+Enter");
  expect(await daemon.waitFor("session.input")).toMatchObject({ text: typed });
  // In the conversation, as it is being sent and once recorded, it is Markdown like Claude's text.
  await expect(conversation(page).getByText("太字", { exact: true })).toHaveCSS("font-weight", "700");
  await expect(conversation(page).locator("code", { hasText: "~/Project" })).toBeVisible();
  daemon.append(SESSION_ID, [textEntry("user", typed)]);
  await expect(conversation(page).getByText("送信中…")).toHaveCount(0);
  await expect(conversation(page).getByText("太字", { exact: true })).toHaveCSS("font-weight", "700");
  await expect(conversation(page).getByText(/\*\*/)).toHaveCount(0);

  await box.fill("!echo **a** `b`");
  await expect(box).toHaveText("!echo **a** `b`");
  await expect(box.locator(".cm-md-strong, .cm-md-code")).toHaveCount(0);
  await box.fill("**a**");
  await expect(box.locator(".cm-md-strong")).toHaveCount(1);
});

test("整形した文の隣で日本語を変換しても、文字は打ったとおりに入り、確定すると記号がまた隠れる（#317）", async ({ page, hub, browserName }) => {
  test.skip(browserName !== "chromium", "変換を作れるのは Chromium だけ");
  await openSession(page, hub);
  const box = chatBox(page);
  // Right after the code's closing mark: its marks are shown while the composition begins there.
  await box.fill("`コード`");
  await expect(box).toHaveText("`コード`");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "にほんご", selectionStart: 4, selectionEnd: 4 });
  await expect(box).toHaveEditorText("`コード`にほんご");
  await cdp.send("Input.insertText", { text: "日本語" });
  await expect(box).toHaveEditorText("`コード`日本語");
  await expect(box).toHaveText("コード日本語");
});

test("添付のエラーと、添付を外すボタンの名前を日本語で出す（#108）", async ({ page, hub }) => {
  await openSession(page, hub);
  await attach(page, [1, 2, 3, 4, 5, 6].map((n) => ({ name: `f${n}.txt` })));
  await expect(page.getByRole("alert")).toHaveText("添付できるファイルは 5 個までです");
  await expect(page.getByRole("button", { name: "f1.txt を外す" })).toBeVisible();
  for (let n = 1; n <= 5; n++) await attachments(page).filter({ hasText: `f${n}.txt` }).getByRole("button").click();
  await attach(page, [{ name: "big.txt", size: 10 * MB + 1 }]);
  await expect(page.getByRole("alert")).toHaveText("big.txt は 10 MB を超えています");
});

test("添付できないセッションと、文字も載っている貼り付けでは、文字を貼り付ける（#108）", async ({ page, hub, browserName }) => {
  test.skip(browserName !== "chromium", "クリップボードに文字と画像を一緒に載せられるのは Chromium だけ");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const daemon = await openSession(page, hub);
  const old = await hub.fakeDaemon({ name: "old", version: "0.4.0", capabilities: { features: undefined }, sessions: [fakeSession({ sessionId: OTHER_SESSION_ID, cwd: "/work/old", name: "old-session" })] });
  // As Excel puts a cell on the clipboard: its text, and a picture of it.
  const copyTextAndImage = () =>
    page.evaluate(async (png) => {
      const w = globalThis as unknown as {
        navigator: { clipboard: { write(items: unknown[]): Promise<void> } };
        ClipboardItem: new (items: Record<string, Blob>) => unknown;
      };
      await w.navigator.clipboard.write([
        new w.ClipboardItem({ "text/plain": new Blob(["貼った文字"], { type: "text/plain" }), "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }) }),
      ]);
    }, [...PNG]);

  for (const [d, id] of [[old, OTHER_SESSION_ID], [daemon, SESSION_ID]] as const) {
    await page.goto(sessionPath(d, id));
    await copyTextAndImage();
    await chatBox(page).click();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(chatBox(page)).toHaveEditorText("貼った文字");
    await expect(attachments(page)).toHaveCount(0);
  }
});

test("Mac 以外の PC では、チャット欄で Ctrl+B を押すとサイドバーを開閉する", async ({ page, hub, isMobile }) => {
  test.skip(isMobile, "サイドバーは 768px 以上の幅で開閉する");
  // Desktop Chrome's User-Agent is that of Windows, where Ctrl+B does nothing in a text box.
  await openSession(page, hub);
  // Open, and then folded into its icons (56px) and opened again.
  await expect.poll(() => sidebarWidth(page)).toBe(248);
  const box = chatBox(page);
  await box.fill("ab");
  await box.press("Control+B");
  await expect.poll(() => sidebarWidth(page)).toBe(56);
  await box.press("Control+B");
  await expect.poll(() => sidebarWidth(page)).toBe(248);
  // Not made bold, nor anything else written in the box.
  await expect(box).toHaveEditorText("ab");
});

test.describe("Mac の Chrome", () => {
  test.use({ userAgent: devices["Desktop Chrome"].userAgent.replace(/\([^)]*\)/, "(Macintosh; Intel Mac OS X 10_15_7)") });

  test("Mac では、チャット欄で Ctrl+B を押してもサイドバーを開閉しない（#108）", async ({ page, hub, isMobile }) => {
    test.skip(isMobile, "サイドバーは 768px 以上の幅で開閉する");
    await openSession(page, hub);
    await expect.poll(() => sidebarWidth(page)).toBe(248);
    const box = chatBox(page);
    await box.fill("ab");
    await box.press("Control+B");
    // Typed after it: by then the screen has done what Ctrl+B does.
    await box.press("x");
    await expect(box).toHaveEditorText(/x/);
    expect(await sidebarWidth(page)).toBe(248);
  });
});
