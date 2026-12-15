// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The page's connection to the Gasho server: what it tells while the connection is down, what it reads again once it is
// back, what sending does meanwhile, when it connects again without waiting, a browser revoked elsewhere, and which
// pages are sent what is added to a conversation.
import type { Page } from "@playwright/test";
import type { HubToDaemon } from "@gasho/protocol";
import { commandResult, type FakeDaemon, fakeSession, goHubFrom, textEntry } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { expectConnection, onPhone, routeConnection } from "./screen.ts";

const SESSION = "5d2a7c1e-3b4f-4e8a-9c6d-1f0e2b3a4c5d";
const OTHER = "8e1b4d2f-6a7c-4b9e-8d3f-2c5a1e7b9d4f";
const BROWSER = "e2e-browser";

const sessionUrl = (d: FakeDaemon, panel = "") => `/#/s/${encodeURIComponent(d.machineId)}/${SESSION}${panel}`;
/** Scrolls the conversation to the top of what is loaded (run in the page). */
const SCROLL_TO_TOP = `(() => {
  const boxes = [...document.querySelectorAll("*")].filter(
    (el) => getComputedStyle(el).overflowY === "auto" && el.scrollHeight > el.clientHeight && (el.textContent ?? "").includes("会話の行"),
  );
  boxes.at(-1)?.scrollTo({ top: 0 });
})()`;
const countOf = (d: FakeDaemon, type: HubToDaemon["type"]) => d.received.filter((m) => m.type === type).length;

/** gasho-hub sends what is added to a conversation to the pages that show it only, from 1.12.0 (4rtofl/Gasho.Hub#56). */
const sendsToPagesShowing = () => goHubFrom("1.12.0");

async function openSession(page: Page, d: FakeDaemon): Promise<void> {
  await page.goto(sessionUrl(d));
  await expect(page.getByRole("heading", { name: "e2e-session" })).toBeVisible();
}

test("Gasho サーバーを止めると「再接続中…」になり、戻すと「接続中 · 端末名」に戻る", async ({ page, hub }) => {
  // The connection shows in a session's footer.
  await openSession(page, await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] }));
  await expectConnection(page, true, BROWSER);

  await hub.stopServer();
  await expectConnection(page, false, BROWSER);

  await hub.startServer();
  // It tries again after 1 s, 2 s, 4 s … up to 15 s, and the Gasho server may take a while to start.
  await expectConnection(page, true, BROWSER, 60_000);
});

test("つなぎ直したあと、開いていた会話と、読み込み中だったグラフ・フォルダー・ファイルを読み直す", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session", gitBranch: "main" })],
    transcripts: { [SESSION]: [textEntry("assistant", "切れる前の会話")] },
  });
  // Not answered before the connection drops: the requests are lost with it.
  d.handle("git.graph.get", () => undefined);
  d.handle("dir.get", () => undefined);
  d.handle("file.get", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  await expect(page.getByText("切れる前の会話")).toBeVisible();
  for (const [panel, type] of [["/graph", "git.graph.get"], ["/files", "dir.get"], ["/file/README.md", "file.get"]] as const) {
    await page.evaluate(`location.hash = ${JSON.stringify(sessionUrl(d, panel).slice(1))}`);
    await d.waitFor(type);
  }
  const before = countOf(d, "transcript.get");

  d.handle("file.get", (m) => ({
    type: "file",
    requestId: m.requestId,
    sessionId: m.sessionId,
    path: m.path,
    file: { path: m.path, size: 30, mtime: Date.now(), text: "つなぎ直してから読んだ中身", writable: false },
  }));
  await conn.drop();
  // Written while the page was not connected: it does not hear of it.
  d.append(SESSION, [textEntry("assistant", "切れているあいだの会話")]);

  await expect(page.getByText("つなぎ直してから読んだ中身")).toBeVisible();
  expect(conn.made).toBe(2);
  expect(countOf(d, "git.graph.get")).toBe(2);
  expect(countOf(d, "dir.get")).toBe(2);
  // On a phone the file takes the session's place: the conversation is read again once it is shown again.
  if (onPhone(page)) await page.evaluate(`location.hash = ${JSON.stringify(sessionUrl(d).slice(1))}`);
  await expect.poll(() => countOf(d, "transcript.get")).toBeGreaterThan(before);
  await expect(page.getByText("切れているあいだの会話")).toBeVisible();
});

test("つなぎ直したとき、表示していない会話は読み直さず、開き直したときに読む", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })],
    transcripts: { [SESSION]: [textEntry("assistant", "切れる前の会話")] },
  });
  // The types of what the page sends, on each of its connections.
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", (f) => sent.push(String(JSON.parse(String(f.payload)).type))));
  const conn = await routeConnection(page);
  await openSession(page, d);
  await expect(page.getByText("切れる前の会話")).toBeVisible();
  await page.evaluate(`location.hash = "#/"`);
  await expect(page.getByRole("main").getByText("1 台の working server・1 セッション")).toBeVisible();

  await conn.drop();
  const from = sent.length;
  d.append(SESSION, [textEntry("assistant", "切れているあいだの会話")]);
  // The conversations shown are read again right after transcript.watch is sent: none is.
  await expect.poll(() => sent.slice(from)).toContain("transcript.watch");
  expect(sent.slice(from)).not.toContain("transcript.get");
  await page.evaluate(`location.hash = ${JSON.stringify(sessionUrl(d).slice(1))}`);
  await expect(page.getByText("切れているあいだの会話")).toBeVisible();
});

test("会話の追記は、その会話を開いている画面にだけ届く", async ({ page, hub, browser }) => {
  test.skip(!sendsToPagesShowing(), "会話を開いている画面にだけ追記を送る gasho-hub（1.12.0 から。GASHO_E2E_HUB_BIN）が要る");
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })],
    transcripts: { [SESSION]: [textEntry("assistant", "開いた会話")] },
  });
  // Another browser on the home screen, which keeps the types of what the Gasho server sends it.
  const context = await browser.newContext({ baseURL: hub.screenUrl, viewport: page.viewportSize() });
  try {
    await context.addCookies([await hub.browserCookie("e2e-other")]);
    const home = await context.newPage();
    const told: string[] = [];
    let watching = false;
    home.on("websocket", (ws) => {
      ws.on("framereceived", (f) => told.push(String(JSON.parse(String(f.payload)).type)));
      ws.on("framesent", (f) => (watching ||= String(f.payload).includes('"transcript.watch"')));
    });
    await home.goto("/");
    await expect(home.getByRole("main").getByText("1 台の working server・1 セッション")).toBeVisible();
    await expect.poll(() => watching).toBe(true);

    await openSession(page, d);
    await expect(page.getByText("開いた会話")).toBeVisible();
    d.append(SESSION, [textEntry("assistant", "開いている画面にだけ届く")]);
    await expect(page.getByText("開いている画面にだけ届く")).toBeVisible();
    // Sent to every page after the append (machine.sessions to a page that asks for it): what was sent to the home
    // screen before it has come.
    const toldSessions = () => told.filter((t) => t === "machine" || t === "machine.sessions").length;
    const before = toldSessions();
    d.updateSession(SESSION, { title: "あとの知らせ" });
    await expect.poll(toldSessions).toBeGreaterThan(before);
    expect(told).not.toContain("transcript.append");
  } finally {
    await context.close();
  }
});

test("接続が切れているあいだに指示を送ると「Gasho サーバーにつながっていません。」が出て、指示は入力欄に残る", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  await openSession(page, d);
  await hub.stopServer();
  await expectConnection(page, false, BROWSER);

  const box = chatBox(page);
  await box.fill("README を読んで");
  await page.getByRole("button", { name: "送信" }).click();
  await expect(page.getByText("Gasho サーバーにつながっていません。")).toBeVisible();
  await expect(box).toHaveEditorText("README を読んで");
  expect(countOf(d, "session.input")).toBe(0);
});

/** The session's chat box, its files, and the button that puts back a message whose result never came. */
function composer(page: Page) {
  return {
    box: chatBox(page),
    attached: page.getByRole("list", { name: "添付ファイル" }).getByRole("listitem"),
    putBack: page.getByRole("button", { name: /^入力欄に戻す/ }),
    notice: page.getByText(/送れたか分かりません/),
  };
}

/** Sends a message from the session's chat box, with a text file attached when `file` is given. */
async function send(page: Page, text: string, file?: string): Promise<void> {
  if (file) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "ファイルを添付" }).click();
    await (await chooser).setFiles({ name: file, mimeType: "text/plain", buffer: Buffer.from("メモ") });
  }
  await composer(page).box.fill(text);
  await page.getByRole("button", { name: "送信" }).click();
}

test("送った直後に接続が切れると、結果が分からないと出て、指示は「入力欄に戻す」を押したときだけ戻る（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  // Typed into the session, but its result is lost with the connection.
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "README を読んで", "notes.txt");
  await d.waitFor("session.input");
  await conn.drop();
  await expect(c.notice).toBeVisible();
  await expect(c.box).toHaveEditorText("");
  await expect(c.attached).toHaveCount(0);

  // A phone has no ↑ key to recall it.
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("README を読んで");
  await expect(c.attached).toHaveCount(1);
  await expect(c.putBack).toHaveCount(0);
  await expect(c.notice).toHaveCount(0);
});

test("結果が分からない指示が会話に出ると、「入力欄に戻す」は消える（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "README を読んで");
  await d.waitFor("session.input");
  // Typed into the session after all (it waited there while Claude worked): the conversation shows it once read again.
  d.transcripts[SESSION] = [...(d.transcripts[SESSION] ?? []), textEntry("user", "README を読んで")];
  await conn.drop();
  await expect(page.getByText("README を読んで", { exact: true })).toBeVisible();
  await expect(c.putBack).toHaveCount(0);
  await expect(c.notice).toHaveCount(0);
});

test("結果が分からない指示は、似た指示が会話に出ても残り、「閉じる」で消える（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  // The first message is lost with the connection; the next one is typed into the session.
  let lose = true;
  d.handle("session.input", (m) => {
    if (lose) return undefined;
    d.append(SESSION, [textEntry("user", m.text), textEntry("assistant", "レビューします")]);
    return commandResult(m);
  });
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "https://github.com/4rtofl/Gasho/pull/118 をレビューしてください。", "notes.txt");
  await d.waitFor("session.input");
  const before = countOf(d, "transcript.get");
  lose = false;
  await conn.drop();
  await expect(c.notice).toBeVisible();
  // Connected again: the conversation is read again.
  await expect.poll(() => countOf(d, "transcript.get")).toBeGreaterThan(before);

  // It starts as the first one does.
  await send(page, "https://github.com/4rtofl/Gasho/pull/119 をレビューしてください。");
  await expect(page.getByText("レビューします")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(c.putBack).toHaveText("入力欄に戻す");

  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(c.notice).toHaveCount(0);
  await expect(c.box).toHaveEditorText("");
});

test("結果が分からない指示が 2 件あると、「閉じる」は古いものだけを消し、次の指示は「入力欄に戻す」で戻せる（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "1 件目");
  await send(page, "README を読んで", "notes.txt");
  await expect.poll(() => countOf(d, "session.input")).toBe(2);
  await conn.drop();
  await expect(c.putBack).toHaveText("入力欄に戻す（残り 2 件）");

  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(c.putBack).toHaveText("入力欄に戻す");
  await expect(c.box).toHaveEditorText("");
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("README を読んで");
  await expect(c.attached).toHaveCount(1);
  await expect(c.notice).toHaveCount(0);
});

test("届いた「はい」の行を画面が受け取る前に送った「はい」は、結果が分からないと、その行が出ても「入力欄に戻す」が残る（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  let first = true;
  d.handle("session.input", (m) => {
    if (!first) return undefined;
    first = false;
    // Recorded, but the page is not told: its connection has stopped.
    d.transcripts[SESSION] = [...(d.transcripts[SESSION] ?? []), textEntry("user", m.text)];
    return commandResult(m);
  });
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "はい");
  await d.waitFor("session.input");
  await send(page, "はい");
  await expect.poll(() => countOf(d, "session.input")).toBe(2);
  const before = countOf(d, "transcript.get");
  await conn.drop();
  await expect.poll(() => countOf(d, "transcript.get")).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("はい");
});

test("同じ文の指示 2 件の結果が分からず、1 件目だけが会話に出ると、2 件目は「入力欄に戻す」で戻せる（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "続けて");
  await send(page, "続けて");
  await expect.poll(() => countOf(d, "session.input")).toBe(2);
  // The first one was typed into the session once Claude's work was over; the second never reached it.
  d.transcripts[SESSION] = [...(d.transcripts[SESSION] ?? []), textEntry("user", "続けて")];
  const before = countOf(d, "transcript.get");
  await conn.drop();
  await expect.poll(() => countOf(d, "transcript.get")).toBeGreaterThan(before);
  await expect(c.putBack).toHaveText("入力欄に戻す");
  await page.waitForTimeout(500);
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("続けて");
  await expect(c.notice).toHaveCount(0);
});

test("切れているあいだに、つなぎ直して読む分より会話が進むと、上に遡って確かめるよう知らせる（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "README を読んで");
  await d.waitFor("session.input");
  // Typed into the session, and Claude went on far, while the connection was closed.
  const more = Array.from({ length: 120 }, (_, i) => textEntry("assistant", `読んだところ ${i + 1}`));
  d.transcripts[SESSION] = [...(d.transcripts[SESSION] ?? []), textEntry("user", "README を読んで"), ...more];
  await conn.drop();
  await expect(page.getByText("読んだところ 120", { exact: true })).toBeVisible();
  await expect(c.notice).toContainText("上に遡ると読み込みます");
});

test("結果を待つあいだに /clear で ID が変わり、結果が分からなくなった指示は、新しい会話に出ると「入力欄に戻す」が消える（#106）", async ({ page, hub }) => {
  const start = Array.from({ length: 5 }, (_, i) => textEntry(i % 2 ? "assistant" : "user", `前の会話 ${i + 1}`));
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })],
    transcripts: { [SESSION]: start },
  });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "README を読んで");
  await d.waitFor("session.input");
  d.transcripts[OTHER] = [];
  d.setSessions([fakeSession({ sessionId: OTHER, cwd: "/work/gasho", name: "e2e-session", previousSessionIds: [SESSION] })]);
  await expect(page).toHaveURL(new RegExp(OTHER));
  // Typed into the new conversation, while the connection was closed.
  d.transcripts[OTHER] = [textEntry("user", "README を読んで")];
  const before = countOf(d, "transcript.get");
  await conn.drop();
  await expect.poll(() => countOf(d, "transcript.get")).toBeGreaterThan(before);
  await expect(page.getByText("README を読んで", { exact: true })).toBeVisible();
  await expect(c.notice).toHaveCount(0);
});

test("結果を待つあいだに別の会話へ移っても、戻ると「入力欄に戻す」で指示を戻せる（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [
      fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" }),
      fakeSession({ sessionId: OTHER, cwd: "/work/gasho", name: "e2e-other" }),
    ],
  });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);
  const goTo = async (sessionId: string, name: string) => {
    await page.evaluate(`location.hash = ${JSON.stringify(`/s/${encodeURIComponent(d.machineId)}/${sessionId}`)}`);
    await expect(page.getByRole("heading", { name })).toBeVisible();
  };

  await send(page, "README を読んで", "notes.txt");
  await d.waitFor("session.input");
  await goTo(OTHER, "e2e-other");
  await conn.drop();
  await expect(c.notice).toHaveCount(0);
  await goTo(SESSION, "e2e-session");
  await expect(c.notice).toBeVisible();
  // Leaving it once it shows keeps it too.
  await goTo(OTHER, "e2e-other");
  await goTo(SESSION, "e2e-session");
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("README を読んで");
  await expect(c.attached).toHaveCount(1);
});

test("結果が分からない指示が 2 件あると、古いものから 1 件ずつ、入力欄に書いた文の後ろに戻る（#106）", async ({ page, hub, browserName }) => {
  // WebKit on Linux, under load, at times does not empty the box with fill(""): what it had stays, whole or without its
  // first letter, and the second instruction goes after it. Most likely the Delete that fill presses comes before the
  // editor has seen all its text selected. 4 runs in 24 with 8 workers in Playwright's Docker image (v1.64.1-noble,
  // arm64), none in 5 there alone, none in 24 with 8 workers on macOS.
  test.fixme(process.platform === "linux" && browserName === "webkit", "Linux の WebKit では、負荷が高いと fill(\"\") で入力欄が空にならないことがある");
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "1 件目", "notes.txt");
  await send(page, "2 件目");
  await expect.poll(() => countOf(d, "session.input")).toBe(2);
  await conn.drop();
  await expect(c.putBack).toHaveText("入力欄に戻す（残り 2 件）");

  await c.box.fill("あ");
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("あ\n1 件目");
  await expect(c.attached).toHaveCount(1);
  await expect(c.putBack).toHaveText("入力欄に戻す");

  await c.box.fill("");
  await page.getByRole("button", { name: "notes.txt を外す" }).click();
  await c.putBack.click();
  await expect(c.box).toHaveEditorText("2 件目");
  await expect(c.putBack).toHaveCount(0);
});

test("working server がオフラインのあいだに「入力欄に戻す」を押すと、戻せなかった添付はボタンに残る（#106）", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  d.handle("session.input", () => undefined);
  const conn = await routeConnection(page);
  await openSession(page, d);
  const c = composer(page);

  await send(page, "README を読んで", "notes.txt");
  await d.waitFor("session.input");
  await conn.drop();
  await expect(c.notice).toBeVisible();
  await d.disconnect();
  await expect(page.getByText("working server がオフラインです。", { exact: true })).toBeVisible();

  await c.putBack.click();
  await expect(c.box).toHaveEditorText("README を読んで");
  await expect(c.attached).toHaveCount(0);
  await expect(c.putBack).toBeDisabled();

  await d.connect();
  await c.putBack.click();
  await expect(c.attached).toHaveCount(1);
  await expect(c.putBack).toHaveCount(0);
});

test("つなぎ直したあとも、遡って読み込んだ会話が残る（#106）", async ({ page, hub }) => {
  const row = (i: number) => `会話の行 ${String(i).padStart(3, "0")}`;
  const d = await hub.fakeDaemon({
    name: "mac",
    sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })],
    transcripts: { [SESSION]: Array.from({ length: 200 }, (_, i) => textEntry("assistant", row(i))) },
  });
  const conn = await routeConnection(page);
  await openSession(page, d);
  await expect(page.getByText(row(199), { exact: true })).toBeVisible();

  // The screen reads the older pages (80 entries each) as it is scrolled up.
  const older = page.getByText(row(50), { exact: true });
  await expect
    .poll(async () => {
      await page.evaluate(SCROLL_TO_TOP);
      return older.count();
    })
    .toBe(1);

  // Written while the page was not connected: once it shows, the latest page read after reconnecting has come.
  d.transcripts[SESSION] = [...(d.transcripts[SESSION] ?? []), textEntry("assistant", row(200))];
  // Only the latest page is read from now on: the older rows have to be kept, not read again (at the top, the screen
  // would read them again at once).
  d.handle("transcript.get", (m) => {
    if (m.before !== undefined) return undefined;
    const all = d.transcripts[m.sessionId] ?? [];
    const start = Math.max(0, all.length - m.limit);
    return { type: "transcript.page", requestId: m.requestId, sessionId: m.sessionId, entries: all.slice(start), start, total: all.length };
  });
  await conn.drop();
  await expect(page.getByText(row(200), { exact: true })).toBeAttached();
  await expect(older).toBeAttached();
});

test("画面を隠して戻したときと online のときは、待たずにつなぎ直す", async ({ page, hub }) => {
  const d = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] });
  // The clock stands still: the page's own next try (after 1 s) never comes, only the events make it connect.
  await page.clock.install();
  const conn = await routeConnection(page);
  await openSession(page, d);
  await expectConnection(page, true, BROWSER);
  await page.clock.pauseAt(Date.now() + 1000);
  // The drawer's animations stand still too: on a phone, the top bar tells it.
  const down = onPhone(page) ? page.getByRole("banner").getByText("再接続中…", { exact: true }) : page.getByText(`再接続中… · ${BROWSER}`, { exact: true });

  for (const [what, fire] of [
    ["visibilitychange", () => page.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`)],
    ["online", () => page.evaluate(`window.dispatchEvent(new Event("online"))`)],
  ] as const) {
    const made = conn.made;
    await conn.drop();
    await expect(down, what).toBeVisible();
    await page.waitForTimeout(1500);
    expect(conn.made, `${what}: 時計が止まっているので、自分ではつなぎ直さない`).toBe(made);
    await fire();
    await expect(down, what).toBeHidden({ timeout: 5000 });
    expect(conn.made).toBe(made + 1);
  }
});

test("別のブラウザーからこの端末を取り消すと、登録の画面に戻る", async ({ page, hub, browser }) => {
  await openSession(page, await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION, cwd: "/work/gasho", name: "e2e-session" })] }));
  await expectConnection(page, true, BROWSER);

  const other = await browser.newContext({ baseURL: hub.screenUrl });
  try {
    await other.addCookies([await hub.browserCookie("e2e-other")]);
    const otherPage = await other.newPage();
    await otherPage.goto("/#/devices");
    // The browser's line in the list of the browsers, and its 「…」.
    const line = otherPage.getByRole("list", { name: "ブラウザ" }).getByRole("listitem", { name: BROWSER, exact: true });
    await line.getByRole("button", { name: "その他の操作" }).click();
    await otherPage.getByRole("menuitem", { name: "登録を取り消す", exact: true }).click();
    await otherPage.getByRole("alertdialog").getByRole("button", { name: "登録を取り消す" }).click();
    await expect(line).toHaveCount(0);
  } finally {
    await other.close();
  }
  await expect(page.getByText("このブラウザを登録する")).toBeVisible();
});
