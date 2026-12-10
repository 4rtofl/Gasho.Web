// The conversation of the session screen: how its entries are drawn, how it is read (a page at a time, from the newest),
// and where it is scrolled to.
import { readFile } from "node:fs/promises";
import type { SentFiles } from "@gasho/protocol";
import { fakeSession, textEntry, transcriptPage } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import {
  entry,
  gate,
  mediaAnswer,
  numberedEntries,
  OTHER_SESSION_ID,
  openSession,
  PNG,
  SESSION_ID,
  scrollConversation,
  sessionPath,
  toolCall,
  WEBM,
} from "./session-helpers.ts";

const ATTACHED = "/Users/e2e/.local/share/gasho/attachments/5d0c9a3e/20261118T101010-1-spec.pdf";

test("あなたの発言と添付の札、Claude の Markdown（生の HTML を出さず、リンクは新しいタブ、画像はリンク、表とコード）を描く", async ({ page, hub }) => {
  const markdown = [
    "# 調べた結果",
    "**太字** と [資料](https://example.com/doc) と ![構成図](https://example.com/arch.png) と [危ないリンク](javascript:void(0))",
    '<span data-e2e="raw">生の HTML</span>',
    "| 項目 | 値 |\n|---|---|\n| テスト | 129 件 |",
    "```ts\nconst answer = 42;\n```",
  ].join("\n\n");
  await openSession(page, hub, {
    transcript: [
      entry("user", [{ type: "text", text: `README を読んで\n@${ATTACHED}` }, { type: "image" }]),
      entry("assistant", [{ type: "text", text: markdown }]),
    ],
  });
  const conversation = page.locator(".chat-text");
  await expect(conversation.getByText("README を読んで", { exact: true })).toBeVisible();
  // A file sent from Gasho is a chip with its name, the path on hover; an image pasted into the terminal is a mark.
  await expect(conversation.getByText("spec.pdf", { exact: true })).toBeVisible();
  await expect(conversation.locator(`[title="${ATTACHED}"]`)).toBeVisible();
  await expect(conversation.getByText(ATTACHED)).toHaveCount(0);
  await expect(conversation.getByText("画像", { exact: true })).toBeVisible();

  await expect(conversation.getByRole("heading", { name: "調べた結果" })).toBeVisible();
  await expect(conversation.getByText("太字", { exact: true })).toHaveCSS("font-weight", "700");
  const link = conversation.getByRole("link", { name: "資料" });
  await expect(link).toHaveAttribute("href", "https://example.com/doc");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  // An image is a link to it: opening a conversation loads nothing from other servers.
  await expect(conversation.getByRole("link", { name: "画像：構成図" })).toHaveAttribute("href", "https://example.com/arch.png");
  await expect(page.locator('img[src="https://example.com/arch.png"]')).toHaveCount(0);
  await expect(conversation.getByText("危ないリンク")).toBeVisible();
  await expect(conversation.getByRole("link", { name: "危ないリンク" })).toHaveCount(0);
  await expect(conversation.getByText("生の HTML")).toBeVisible();
  await expect(conversation.locator("[data-e2e]")).toHaveCount(0);

  const table = conversation.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "項目" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "129 件" })).toBeVisible();
  await expect(conversation.locator("pre")).toContainText("const answer = 42;");
});

test("プラグインが無くても、添付の画像の札を押すとダイアログで開き、ホイールで拡大・縮小できる。画像でない添付は押せない", async ({ page, hub, isMobile }) => {
  const dir = "/Users/e2e/.local/share/gasho/attachments/5d0c9a3e";
  const shot = `${dir}/20261118T101010-1-shot.png`;
  await openSession(page, hub, {
    transcript: [entry("user", [{ type: "text", text: `見て\n\n@${shot}\n@${dir}/20261118T101010-2-spec.pdf` }])],
    setup: (d) => d.handle("media.get", (msg) => (msg.path === shot ? mediaAnswer(msg, PNG, "image/png") : { type: "media", requestId: msg.requestId, notFound: true })),
  });
  const conversation = page.locator(".chat-text");
  await expect(conversation.getByText("spec.pdf", { exact: true })).toBeVisible();
  await expect(conversation.getByRole("button", { name: "spec.pdf" })).toHaveCount(0);

  await conversation.getByRole("button", { name: "shot.png" }).click();
  const dialog = page.getByRole("dialog", { name: "shot.png" });
  const image = dialog.getByRole("img", { name: "shot.png" });
  await expect.poll(() => image.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(1);
  await expect(dialog.getByText("1 × 1 px")).toBeVisible();
  const zoom = dialog.getByTitle("倍率");
  await expect(zoom).toHaveText("100%");
  // No arrows and no size in bytes: an attachment has no folder, and its size is not known.
  await expect(dialog.getByRole("button", { name: "次の画像" })).toHaveCount(0);
  await test.step("ホイールで拡大し、「全体を表示」で戻す", async (step) => {
    // Playwright cannot turn the wheel in mobile WebKit, the webkit project's iPhone.
    step.skip(isMobile, "ホイールは、コンピューターの幅で見る");
    const box = (await image.locator("..").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -500);
    await expect(zoom).toHaveText("200%");
    await dialog.getByRole("button", { name: "全体を表示" }).click();
    await expect(zoom).toHaveText("100%");
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("ツールの呼び出しを折り畳み、続いた呼び出しを「ツール n 回」「エラー n 回」にまとめる", async ({ page, hub }) => {
  await openSession(page, hub, {
    transcript: [
      textEntry("user", "テストを流して"),
      ...toolCall("Read", { file_path: "/work/gasho/README.md" }, "中身です"),
      textEntry("assistant", "次に、テストとビルドを流します。"),
      ...toolCall("Bash", { command: "npm test" }, "テストが通りました"),
      ...toolCall("Bash", { command: "npm run build" }, "ビルドに失敗しました", true),
      ...toolCall("Read", { file_path: "/work/gasho/package.json" }, "{}"),
    ],
  });
  const conversation = page.locator(".chat-text");

  // One call: closed, with its tool and what it worked on; opened, its input and result.
  const read = conversation.locator("summary").filter({ hasText: "/work/gasho/README.md" });
  await expect(read).toContainText("Read");
  await expect(conversation.getByText("中身です")).toBeHidden();
  await read.click();
  await expect(conversation.getByText("結果（4 文字）")).toBeVisible();
  await expect(conversation.getByText("中身です")).toBeVisible();

  // Calls in a row: one fold, with how many, the latest call and how many failed.
  const group = conversation.locator("summary").filter({ hasText: "ツール 3 回" });
  await expect(group).toContainText("/work/gasho/package.json");
  await expect(group).toContainText("エラー 1 回");
  await expect(conversation.locator("summary").filter({ hasText: "npm test" })).toBeHidden();
  await group.click();
  await expect(conversation.locator("summary").filter({ hasText: "npm test" })).toBeVisible();
  const failed = conversation.locator("summary").filter({ hasText: "npm run build" });
  await expect(failed.getByRole("img", { name: "エラー" })).toBeVisible();
  await failed.click();
  await expect(conversation.getByText("エラー（10 文字）")).toBeVisible();
  await expect(conversation.getByText("ビルドに失敗しました")).toBeVisible();
});

test("続いた呼び出しを開くと、実行中・成功・エラーのアイコンで並べ、動きを減らす設定では回さず、作業が止まると実行中を外す", async ({ page, hub }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const daemon = await openSession(page, hub, {
    session: { status: "busy" },
    transcript: [
      textEntry("user", "テストを流して"),
      ...toolCall("Bash", { command: "npm test" }, "テストが通りました"),
      ...toolCall("Bash", { command: "npm run build" }, "ビルドに失敗しました", true),
      entry("assistant", [{ type: "tool_use", id: "toolu_e2e_running", name: "Bash", input: JSON.stringify({ command: "npm run e2e" }) }]),
    ],
  });
  const conversation = page.locator(".chat-text");
  await conversation.locator("summary").filter({ hasText: "ツール 3 回" }).click();
  const step = (text: string) => conversation.locator("details details summary").filter({ hasText: text });
  await expect(step("npm test").getByRole("img", { name: "成功" })).toBeVisible();
  await expect(step("npm run build").getByRole("img", { name: "エラー" })).toBeVisible();
  const running = step("npm run e2e").getByRole("img", { name: "実行中" });
  await expect(running).toBeVisible();
  await expect(running.locator("svg")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(running.locator("svg")).toHaveCSS("animation-name", "spin");

  // Opened, the running call shows its input, and that its result has not come.
  await step("npm run e2e").click();
  await expect(conversation.getByText('"command": "npm run e2e"')).toBeVisible();
  await expect(conversation.getByText("（まだありません）")).toBeVisible();

  daemon.updateSession(SESSION_ID, { status: "idle" });
  await expect(step("npm run e2e").getByRole("img", { name: "結果なし" })).toBeVisible();
  await expect(conversation.getByRole("img", { name: "実行中" })).toHaveCount(0);
});

test("長い名前のツールの行は幅に収め、会話の欄は横にスクロールしない。コードブロックは中で横にスクロールする", async ({ page, hub }) => {
  const LONG = "mcp__claude-in-chrome__list_connected_browsers_and_their_tabs";
  const longLine = `const path = "${"/work/gasho/apps/web/src/components".repeat(6)}";`;
  // A phone's width, in Chromium too (it is 393px in WebKit, as an iPhone 15).
  await page.setViewportSize({ width: 393, height: 852 });
  await openSession(page, hub, {
    transcript: [
      textEntry("user", "ブラウザーを確かめて"),
      ...toolCall(LONG, { query: "select:Monitor,mcp__claude-in-chrome__tabs_context" }, "つながっていません", true),
      textEntry("assistant", `次に、まとめて調べます。\n\n\`\`\`ts\n${longLine}\n\`\`\``),
      ...toolCall("Bash", { command: "npm test" }, "テストが通りました", true),
      ...toolCall(LONG, { query: "select:Monitor" }, "つながっていません"),
    ],
  });
  const conversation = page.locator(".chat-text");
  const scroller = conversation.locator("xpath=ancestor::*[contains(@class, 'overflow-y-auto')][1]");
  const one = conversation.locator("summary").filter({ hasText: "select:Monitor,mcp__claude-in-chrome__tabs_context" });
  const group = conversation.locator("summary").filter({ hasText: "ツール 2 回" });
  const code = conversation.locator("pre").filter({ hasText: "const path" });
  await expect(one).toContainText(LONG);
  await expect(group).toContainText(LONG);

  /** Each row of a tool is as wide as its fold at most, with how many failed still in it, and nothing pushes the conversation sideways. */
  const fits = async () => {
    for (const row of await conversation.locator("summary").all()) {
      if (!(await row.isVisible())) continue;
      const fit = await row.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const fold = el.closest("details")!.getBoundingClientRect();
        const error = [...el.querySelectorAll("span")].find((s) => s.children.length === 0 && s.textContent?.startsWith("エラー"));
        const e = error?.getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && box.right <= fold.right + 0.5 && (!e || (e.width > 0 && e.right <= box.right + 0.5));
      });
      expect(fit, await row.innerText()).toBe(true);
    }
    expect(await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // A code block scrolls sideways in a box of its own.
    expect(await code.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const scrolled = await code.evaluate((el) => {
      el.scrollLeft = 40;
      const left = el.scrollLeft;
      el.scrollLeft = 0;
      return left;
    });
    expect(scrolled).toBeGreaterThan(0);
  };

  await test.step("スマホの幅: 名前は「…」で切り、行は幅に収まる", async () => {
    await fits();
    const name = one.getByText(LONG, { exact: true });
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(one.getByText("エラー", { exact: true })).toBeVisible();
    await expect(group.getByText("エラー 1 回", { exact: true })).toBeVisible();
    // Opened, the group's rows fit too.
    await group.click();
    await expect(conversation.locator("details details summary").filter({ hasText: "select:Monitor" })).toBeVisible();
    await fits();
  });

  await test.step("PC の幅: 名前と要約がそのまま出る", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await fits();
    const name = one.getByText(LONG, { exact: true });
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test("シェルのコマンド、会話の要約、割り込み、サブエージェント、Claude が送った画像・動画・ファイルを描く", async ({ page, hub }) => {
  const sendFiles = (id: string, sent: SentFiles) => entry("assistant", [{ type: "tool_use", id, name: "SendUserFile", input: "{}", sent }]);
  await openSession(page, hub, {
    setup: (daemon) =>
      daemon.handle("media.get", (msg) =>
        msg.path.endsWith("shot.png")
          ? mediaAnswer(msg, PNG, "image/png")
          : msg.path.endsWith("demo.webm")
            ? mediaAnswer(msg, WEBM, "video/webm")
            : { type: "media", requestId: msg.requestId, notFound: true },
      ),
    transcript: [
      textEntry("user", "<bash-input>ls</bash-input>"),
      textEntry("user", "<bash-stdout>README.md\npackage.json</bash-stdout><bash-stderr></bash-stderr>"),
      textEntry("user", "<bash-input>ls nope</bash-input>"),
      textEntry("user", "<bash-stdout></bash-stdout><bash-stderr>ls: nope: No such file or directory</bash-stderr>"),
      entry("system", [{ type: "text", text: "Conversation compacted" }], { compaction: "mark" }),
      entry("system", [{ type: "text", text: "これまでの要約: README を読んだ。" }], { compaction: "summary" }),
      entry("user", [{ type: "text", text: "[Request interrupted by user]" }], { interrupted: true }),
      entry("assistant", [{ type: "text", text: "サブエージェントの報告です。" }], { isSidechain: true }),
      sendFiles("toolu_send_1", {
        files: [
          { path: "/work/gasho/shot.png", kind: "image" },
          { path: "/work/gasho/notes.txt", kind: "file" },
        ],
        caption: "画面のスクリーンショットです。",
      }),
      sendFiles("toolu_send_2", { files: [{ path: "/work/gasho/demo.webm", kind: "video" }] }),
      sendFiles("toolu_send_3", { files: [{ path: "/work/gasho/gone.mp4", kind: "video" }] }),
    ],
  });
  const conversation = page.locator(".chat-text");

  // A shell command and what it printed, as in a terminal; what a failed one printed in red.
  const listed = conversation.locator("pre").filter({ hasText: "package.json" });
  await expect(listed).toContainText("README.md");
  await expect(conversation.getByLabel("シェルのコマンド")).toHaveCount(2);
  await expect(conversation.getByText("ls nope", { exact: true })).toBeVisible();
  await expect(conversation.getByText("ls: nope: No such file or directory")).toHaveClass(/text-red/);
  await expect(conversation.getByText("<bash-input>", { exact: false })).toHaveCount(0);

  // The summary is folded under its line.
  await expect(conversation.getByText("会話を要約しました")).toBeVisible();
  await expect(conversation.getByText("これまでの要約: README を読んだ。")).toBeHidden();
  await conversation.getByText("会話を要約しました").click();
  await expect(conversation.getByText("これまでの要約: README を読んだ。")).toBeVisible();

  await expect(conversation.getByText("割り込まれました")).toBeVisible();
  await expect(conversation.getByText("[Request interrupted by user]")).toHaveCount(0);
  await expect(conversation.getByText("サブエージェント", { exact: true })).toBeVisible();
  await expect(conversation.getByText("サブエージェントの報告です。")).toBeVisible();

  // The files Claude sent: an image read from the working server, other files by name, the caption.
  const sent = conversation.getByRole("group", { name: "Claude が送ったファイル" });
  const image = sent.first().getByRole("img", { name: "shot.png" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(1);
  await expect(sent.first().getByText("notes.txt")).toBeVisible();
  await expect(sent.first().getByText("画面のスクリーンショットです。")).toBeVisible();
  // A video plays in the conversation; one the working server does not have any more says so.
  const video = sent.nth(1).locator('video[aria-label="demo.webm"]');
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v) => v.readyState)).toBeGreaterThanOrEqual(1);
  await expect(sent.nth(2).getByText("：表示できません（ファイルが消えたか、移された可能性があります）")).toBeVisible();
  await expect(sent.nth(2)).toContainText("gone.mp4");

  // Pressed, the image opens over the whole screen.
  await image.click();
  const viewer = page.getByRole("dialog", { name: "shot.png" });
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "閉じる" }).click();
  await expect(viewer).toBeHidden();
});

test("Claude が送ったただのファイル（.zip・.pdf・.csv）は、名前を押すと元と同じ中身で保存され、画像はビューアーの保存で保存される", async ({ page, hub }) => {
  // A zip of more than one part (the Gasho server reads a file 1 MiB at a time), a PDF, and a CSV with a Japanese name.
  const zip = Buffer.from(Array.from({ length: 2 * 1024 * 1024 + 123 }, (_, i) => (i * 7) % 251));
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
  const csv = Buffer.from("名前,数\nりんご,3\n<script>alert(1)</script>,0\n");
  const files: Record<string, Buffer> = { "/work/gasho/out/build.zip": zip, "/work/gasho/spec.pdf": pdf, "/work/gasho/表.csv": csv };
  await openSession(page, hub, {
    // As gasho-daemon reads them: a file that is neither an image nor a video as application/octet-stream.
    setup: (daemon) =>
      daemon.handle("media.get", (msg) => {
        const bytes = files[msg.path];
        if (bytes) return mediaAnswer(msg, bytes, "application/octet-stream");
        if (msg.path === "/work/gasho/shot.png") return mediaAnswer(msg, PNG, "image/png");
        return { type: "media", requestId: msg.requestId, notFound: true };
      }),
    transcript: [
      entry("assistant", [
        {
          type: "tool_use",
          id: "toolu_send_files",
          name: "SendUserFile",
          input: "{}",
          sent: { files: [{ path: "/work/gasho/shot.png", kind: "image" }, ...Object.keys(files).map((path) => ({ path, kind: "file" as const }))] },
        },
      ]),
    ],
  });
  const sent = page.locator(".chat-text").getByRole("group", { name: "Claude が送ったファイル" });
  await expect(sent.getByRole("img", { name: "shot.png" })).toBeVisible();

  for (const [path, bytes] of Object.entries(files)) {
    const name = path.split("/").pop()!;
    const link = sent.getByRole("link", { name });
    await expect(link).toHaveAttribute("title", `${path}（押すと保存）`);
    const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe(name);
    expect((await readFile((await download.path())!)).equals(bytes), name).toBe(true);
  }
  // Saving does not leave the conversation (nothing is opened in the page, not even the CSV's HTML).
  await expect(sent.getByRole("img", { name: "shot.png" })).toBeVisible();

  // An image is still shown, and saved from the viewer.
  await sent.getByRole("button", { name: "shot.png" }).click();
  const viewer = page.getByRole("dialog", { name: "shot.png" });
  const [download] = await Promise.all([page.waitForEvent("download"), viewer.getByRole("link", { name: "保存" }).click()]);
  expect(download.suggestedFilename()).toBe("shot.png");
  expect((await readFile((await download.path())!)).equals(PNG)).toBe(true);
  await expect(viewer).toBeVisible();
});

test("会話の読み込み中・まだ会話が無い・読み込めなかったときの文を出す", async ({ page, hub }) => {
  const EMPTY = "1c9e2d3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5";
  const answer = gate();
  const daemon = await hub.fakeDaemon({
    name: "mac",
    sessions: [
      fakeSession({ sessionId: SESSION_ID, cwd: "/work/gasho", name: "slow" }),
      fakeSession({ sessionId: OTHER_SESSION_ID, cwd: "/work/gasho", name: "broken" }),
      fakeSession({ sessionId: EMPTY, cwd: "/work/gasho", name: "new" }),
    ],
    transcripts: { [SESSION_ID]: [textEntry("assistant", "やっと読めました")], [OTHER_SESSION_ID]: [textEntry("assistant", "読み直せました")] },
  });
  let broken = true;
  daemon.handle("transcript.get", async (msg) => {
    if (msg.sessionId === OTHER_SESSION_ID && broken) {
      return { type: "transcript.page", requestId: msg.requestId, sessionId: msg.sessionId, entries: [], start: 0, total: 0, error: "会話のファイルを読めません" };
    }
    if (msg.sessionId === SESSION_ID) await answer.wait;
    return transcriptPage(daemon, msg);
  });

  await page.goto(sessionPath(daemon, SESSION_ID));
  await expect(page.getByText("読み込み中…")).toBeVisible();
  answer.open();
  await expect(page.getByText("やっと読めました")).toBeVisible();
  await expect(page.getByText("読み込み中…")).toHaveCount(0);

  await page.goto(sessionPath(daemon, OTHER_SESSION_ID));
  await expect(page.getByText("会話を読み込めませんでした：会話のファイルを読めません")).toBeVisible();
  // Asked for once as the session opens: read again with 「もう一度」, once the working server can.
  broken = false;
  await page.getByRole("button", { name: "もう一度" }).click();
  await expect(page.getByText("読み直せました")).toBeVisible();
  await expect(page.getByText("会話を読み込めませんでした：会話のファイルを読めません")).toHaveCount(0);

  await page.goto(sessionPath(daemon, EMPTY));
  await expect(page.getByText("まだ会話がありません")).toBeVisible();
});

test("上へスクロールすると前の会話を 80 件ずつ読み、読み込み中・失敗の文と「もう一度」を出す", async ({ page, hub }) => {
  const firstTry = gate();
  let older = 0;
  const daemon = await openSession(page, hub, {
    transcript: numberedEntries(200),
    setup: (daemon) =>
      daemon.handle("transcript.get", async (msg) => {
        if (msg.before !== undefined && ++older === 1) {
          await firstTry.wait;
          return { type: "transcript.page", requestId: msg.requestId, sessionId: msg.sessionId, entries: [], start: 0, total: 0, error: "時間切れ" };
        }
        return transcriptPage(daemon, msg);
      }),
  });
  // The newest page: the last 80 entries, from the bottom.
  await expect(page.getByText("発言 200", { exact: true })).toBeInViewport();
  await expect(page.getByText("発言 121", { exact: true })).toBeAttached();
  await expect(page.getByText("発言 120", { exact: true })).toHaveCount(0);

  await scrollConversation(page, "top");
  await expect(page.getByText("前の会話を読み込んでいます…")).toBeVisible();
  const asked = await daemon.waitFor("transcript.get", (m) => m.before !== undefined);
  expect(asked).toMatchObject({ before: 120, limit: 80 });
  firstTry.open();
  await expect(page.getByText("会話を読み込めませんでした：時間切れ")).toBeVisible();

  await page.getByRole("button", { name: "もう一度" }).click();
  await expect(page.getByText("発言 41", { exact: true })).toBeAttached();
  await expect(page.getByText("発言 40", { exact: true })).toHaveCount(0);
  // What was on screen stays there as the older entries are put above it.
  await expect(page.getByText("発言 121", { exact: true })).toBeInViewport();
  await expect(page.getByText("会話を読み込めませんでした：時間切れ")).toHaveCount(0);

  await scrollConversation(page, "top");
  await expect(page.getByText("発言 1", { exact: true })).toBeAttached();
  await expect(page.getByText("発言 41", { exact: true })).toBeInViewport();
  expect(daemon.received.filter((m) => m.type === "transcript.get").map((m) => m.before)).toEqual([undefined, 120, 120, 40]);
});

test("一番下にいないと「最新の発言へ」が出て、押すと下へ動く。新しい発言は一番下にいるときだけ追う", async ({ page, hub }) => {
  const daemon = await openSession(page, hub, { transcript: numberedEntries(60) });
  const newest = page.getByRole("button", { name: "最新の発言へ" });
  await expect(page.getByText("発言 60", { exact: true })).toBeInViewport();
  await expect(newest).toHaveCount(0);

  // At the bottom, a new entry is followed.
  daemon.append(SESSION_ID, [textEntry("assistant", "発言 61")]);
  await expect(page.getByText("発言 61", { exact: true })).toBeInViewport();

  // Scrolled up, the conversation stays where the reader is.
  await scrollConversation(page, "top");
  await expect(newest).toBeVisible();
  await expect(page.getByText("発言 1", { exact: true })).toBeInViewport();
  daemon.append(SESSION_ID, [textEntry("assistant", "発言 62")]);
  await expect(page.getByText("発言 62", { exact: true })).toBeAttached();
  await expect(page.getByText("発言 1", { exact: true })).toBeInViewport();
  await expect(page.getByText("発言 62", { exact: true })).not.toBeInViewport();

  await newest.click();
  await expect(page.getByText("発言 62", { exact: true })).toBeInViewport();
  await expect(newest).toHaveCount(0);

  // A message sent from here is shown, wherever the conversation was scrolled to.
  await scrollConversation(page, "top");
  await expect(newest).toBeVisible();
  await chatBox(page).fill("上から送る");
  await page.getByRole("button", { name: "送信" }).click();
  await expect(page.locator(".chat-text").getByText("上から送る")).toBeInViewport();
});

test("返答を読んでいて送った文が画面の外に出ると、上端のピルに出し、押すと開く送った文の一覧からその文へ移る。ピルは会話の 1 行の高さ（4rtofl/Gasho.Epic#247）", async ({ page, hub }) => {
  const answer = (n: number) => Array.from({ length: 40 }, (_, i) => `返答 ${n} の ${i + 1} 段落目。`).join("\n\n");
  const daemon = await openSession(page, hub, {
    transcript: [textEntry("user", "最初の依頼"), textEntry("assistant", answer(1)), textEntry("user", "二つめの依頼"), textEntry("assistant", answer(2))],
  });
  const rows = page.locator(".chat-text");
  const pill = page.getByRole("button", { name: /^送った文：/ });

  // At the bottom, reading the end of the second answer, whose message is far above.
  await expect(rows.getByText("返答 2 の 40 段落目。")).toBeInViewport();
  await expect(pill).toHaveAccessibleName("送った文：二つめの依頼");
  // As tall as a line of the conversation's text, and within the screen's width.
  const line = await rows.getByText("返答 2 の 40 段落目。").evaluate((p) => {
    const w = globalThis as unknown as { getComputedStyle(e: unknown): { lineHeight: string } };
    return Number.parseFloat(w.getComputedStyle(p).lineHeight);
  });
  const box = await pill.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(line + 0.5);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  // Picked from the bottom as Claude goes on: an entry that comes once the scroll has set off, still near the bottom,
  // does not take the conversation back there. (A click on the pill as it comes in can scroll the conversation:
  // Playwright scrolls what it clicks into view while it moves.)
  await pill.click();
  await scrollConversation(page, "bottom");
  const setOff = rows.evaluate((r) => new Promise<void>((done) => r.closest(".overflow-y-auto")?.addEventListener("scroll", () => done(), { once: true })));
  await page.getByRole("menu", { name: "送った文" }).getByRole("menuitem", { name: /^最初の依頼/ }).click();
  await setOff;
  daemon.append(SESSION_ID, [textEntry("assistant", "返答 2 の続き。")]);
  await expect(rows.getByText("最初の依頼")).toBeInViewport();

  // The second message's bubble at the top, in view: no pill. Back into the first answer: the first message.
  await rows.getByText("二つめの依頼").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect(pill).toHaveCount(0);
  await rows.getByText("返答 1 の 20 段落目。").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect(pill).toHaveAccessibleName("送った文：最初の依頼");

  // The list, newest first: picking one scrolls to it, and the pill goes, its message in view.
  await pill.click();
  const menu = page.getByRole("menu", { name: "送った文" });
  await expect(menu.getByRole("menuitem")).toHaveText([/^二つめの依頼/, /^最初の依頼/]);
  await menu.getByRole("menuitem", { name: /^二つめの依頼/ }).click();
  await expect(menu).toHaveCount(0);
  await expect(rows.getByText("二つめの依頼")).toBeInViewport();
  await expect(rows.getByText("返答 1 の 20 段落目。")).not.toBeInViewport();
  await expect(pill).toHaveCount(0);
});

test("一番下で画面に見えている送った文を一覧から選んでも、続く返答に付いていく（4rtofl/Gasho.Epic#247）", async ({ page, hub }) => {
  const answer = (n: number) => Array.from({ length: 40 }, (_, i) => `返答 ${n} の ${i + 1} 段落目。`).join("\n\n");
  const daemon = await openSession(page, hub, {
    transcript: [textEntry("user", "最初の依頼"), textEntry("assistant", answer(1)), textEntry("user", "二つめの依頼"), textEntry("assistant", "短い返答。")],
  });
  const rows = page.locator(".chat-text");
  await expect(rows.getByText("二つめの依頼")).toBeInViewport();
  await page.getByRole("button", { name: "送った文：最初の依頼" }).click();
  await scrollConversation(page, "bottom");
  await page.getByRole("menu", { name: "送った文" }).getByRole("menuitem", { name: /^二つめの依頼/ }).click();
  daemon.append(SESSION_ID, [textEntry("assistant", answer(2))]);
  await expect(rows.getByText("返答 2 の 40 段落目。")).toBeInViewport();
});

test("送った文の一覧から、読み込んだ中で一番古い文を選ぶと、前の会話が届いてもその文の位置で止まる（4rtofl/Gasho.Epic#247）", async ({ page, hub }) => {
  const answer = (n: number) => Array.from({ length: 20 }, (_, i) => `返答 ${n} の ${i + 1} 段落目。`).join("\n\n");
  const transcript = Array.from({ length: 60 }, (_, i) => [textEntry("user", `依頼 ${i + 1}`), textEntry("assistant", answer(i + 1))]).flat();
  const daemon = await openSession(page, hub, { transcript });
  const rows = page.locator(".chat-text");
  // The newest page: the last 80 entries, from 依頼 21.
  await expect(rows.getByText("返答 60 の 20 段落目。")).toBeInViewport();
  await expect(rows.getByText("依頼 20", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "送った文：依頼 60" }).click();
  await page.getByRole("menu", { name: "送った文" }).getByRole("menuitem", { name: /^依頼 21/ }).click();
  // Near the top of what is loaded, the page before is asked for, and put above once the scroll has got there.
  await daemon.waitFor("transcript.get", (m) => m.before !== undefined);
  await expect(rows.getByText("依頼 20", { exact: true })).toBeAttached();
  await expect(rows.getByText("依頼 21", { exact: true })).toBeInViewport();
});

test("設定で選んだ文字の大きさが、会話の文字に出る", async ({ page, hub }) => {
  const daemon = await openSession(page, hub, { transcript: [textEntry("user", "大きさの見本"), textEntry("assistant", "返事の見本")] });
  const reply = page.locator(".chat-text").getByText("返事の見本");
  await expect(reply).toHaveCSS("font-size", "14px");

  await page.goto("/#/settings");
  await page.getByRole("button", { name: "会話の文字の大きさ" }).click();
  await page.getByRole("button", { name: "大きくする" }).click();
  await page.getByRole("button", { name: "大きくする" }).click();
  await expect(page.getByText("16px")).toBeVisible();

  await page.goto(sessionPath(daemon));
  await expect(reply).toHaveCSS("font-size", "16px");
  await expect(page.locator(".chat-text").getByText("大きさの見本")).toHaveCSS("font-size", "16px");
  // Kept in this browser.
  await page.reload();
  await expect(reply).toHaveCSS("font-size", "16px");
});

test("会話を読み込めなかった理由に空白の無い長いパスがあっても、会話の欄の端で折り返し、はみ出さない", async ({ page, hub }) => {
  const path = "/Users/me/.claude/projects/feature_with_a_very_long_name_that_has_no_spaces_or_hyphens_in_it_at_all/session.jsonl";
  const daemon = await hub.fakeDaemon({ name: "mac", sessions: [fakeSession({ sessionId: SESSION_ID, cwd: "/work/gasho", name: "broken" })] });
  daemon.handle("transcript.get", (msg) => ({
    type: "transcript.page",
    requestId: msg.requestId,
    sessionId: msg.sessionId,
    entries: [],
    start: 0,
    total: 0,
    error: `EACCES: permission denied, open '${path}'`,
  }));
  await page.goto(sessionPath(daemon));
  const reason = page.getByText(path, { exact: false });
  await expect(reason).toBeVisible();
  const { right, edge } = await reason.evaluate((el) => ({ right: el.getBoundingClientRect().right, edge: el.parentElement!.getBoundingClientRect().right }));
  expect(right).toBeLessThanOrEqual(edge);
  const { scroll, client } = await reason.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
});
