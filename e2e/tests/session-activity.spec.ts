// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The session screen while the agent works (4rtofl/Gasho.Epic#548), with the replies in cards (#361): while
// the agent works on a turn, or has said it waits to go on (SessionInfo.awaiting), only its activity shows, with no card;
// once the turn is done, only the card of its answer, with the work that runs on.
import type { Page } from "@playwright/test";
import type { SessionInfo, TranscriptEntry } from "@gasho/protocol";
import { commandResult, type FakeDaemon, type GashoHub } from "../harness/index.ts";
import { chatBox, expect, test } from "./fixtures.ts";
import { frames } from "./home-sidebar.ts";
import { entry, openSession, scrollConversation, SESSION_ID, toolCall } from "./session-helpers.ts";

async function open(page: Page, hub: GashoHub, session: Partial<SessionInfo>, transcript: TranscriptEntry[]): Promise<FakeDaemon> {
  const d = await openSession(page, hub, { session: { worktree: { path: "/work/gasho", repo: "/work/gasho", branch: "main" }, ...session }, transcript });
  await expect(chatBox(page)).toBeVisible();
  return d;
}

const said = (text: string) => entry("assistant", [{ type: "text", text }]);
const WAIT = "gasho-daemon session wait --for 'Web のリリース' --then '/cur で報告'";

test.describe("作業中は Activity、完了したら AI Response", () => {
  test("ツールを使っている間は Activity だけが出て、実行中と 1 つ前の作業が見え、「ほか N 件の作業」でその前が出て「たたむ」で戻る", async ({ page, hub }) => {
    const transcript = [
      entry("user", [{ type: "text", text: "テストを流して" }]),
      ...toolCall("Bash", { command: "npm ci" }, "ok"),
      ...toolCall("Bash", { command: "npm run typecheck" }, "ok"),
      ...toolCall("Bash", { command: "npm run lint" }, "ok"),
      said("テストを流します。"),
      entry("assistant", [{ type: "tool_use", id: "toolu_run", name: "Bash", input: JSON.stringify({ command: "npm test" }) }]),
    ];
    await open(page, hub, { status: "busy" }, transcript);
    const main = page.getByRole("main");
    const activity = main.getByRole("region", { name: "Activity" });

    await expect(activity).toBeVisible();
    await expect(main.getByRole("article", { name: "AI の返答" })).toHaveCount(0);
    // The header is 「Activity」, not 「作業の流れ」, only says how it goes, and the activity has no card around it.
    await expect(activity.getByText("Activity", { exact: true })).toBeVisible();
    await expect(activity.getByRole("button", { name: /Activity/ })).toHaveCount(0);
    await expect(main.getByText("作業の流れ")).toHaveCount(0);
    // What it said last is 「いまの様子」.
    await expect(main.getByRole("region", { name: "いまの様子" })).toContainText("テストを流します。");

    // The step running and the one before it; the rest in a line. Pressing the header changes nothing.
    const steps = activity.locator("[data-activity-status]");
    const latest = [/テストを流します。/, /npm test/];
    await expect(steps).toHaveText(latest);
    await activity.getByText("Activity", { exact: true }).click();
    await expect(steps).toHaveText(latest);

    // The line puts the ones before over the latest two and turns into 「たたむ」, still over the steps.
    const more = activity.getByRole("button", { name: "ほか 3 件の作業" });
    await more.click();
    const fold = activity.getByRole("button", { name: "たたむ" });
    await expect(steps).toHaveText([/npm ci/, /npm run typecheck/, /npm run lint/, ...latest]);
    expect((await fold.boundingBox())!.y).toBeLessThan((await steps.first().boundingBox())!.y);
    await expect(activity.getByRole("button", { name: /ほか/ })).toHaveCount(0);

    await fold.click();
    await expect(steps).toHaveText(latest);
    await expect(more).toBeVisible();
  });

  test("待ちの状態が載ると、ターンが終わっても AI Response は出ず、いまの様子に待っている内容と書いた文が出て、wait の呼び出しは出ない", async ({ page, hub }) => {
    const now = Date.now();
    const transcript = [
      entry("user", [{ type: "text", text: "リリースまで進めて" }]),
      ...toolCall("Bash", { command: "gh pr merge --auto --squash" }, "ok"),
      said("リリースを待ちます。\n\n決めたこと：**版は 1.68.0** にしました。違う扱いにしたければ教えてください。"),
      ...toolCall("Bash", { command: WAIT }, "ok"),
    ];
    const background = [{ id: "b1", kind: "shell" as const, title: "リリースを待つ", command: "gh release view", startedAt: now - 60_000 }];
    const d = await open(page, hub, { status: "idle", awaiting: { for: "Web のリリース", then: "/cur で報告", at: now }, background }, transcript);
    const main = page.getByRole("main");
    const activity = main.getByRole("region", { name: "Activity" });
    const note = main.getByRole("region", { name: "いまの様子" });

    await expect(activity).toBeVisible();
    await expect(main.getByRole("article", { name: "AI の返答" })).toHaveCount(0);
    await expect(activity.getByText("待機中")).toBeVisible();
    await expect(note).toContainText("Web のリリース");
    await expect(note).toContainText("/cur で報告");
    // What it wrote is folded under its first line; it opens whole, as Markdown, with the activity closed, and folds again.
    const told = note.getByRole("button", { name: "リリースを待ちます。" });
    await expect(told).toHaveAttribute("aria-expanded", "false");
    await expect(note.getByText("版は 1.68.0", { exact: true })).toHaveCount(0);
    await told.click();
    await expect(told).toHaveAttribute("aria-expanded", "true");
    await expect(note.getByText("版は 1.68.0", { exact: true })).toHaveJSProperty("tagName", "STRONG");
    await expect(note).toContainText("違う扱いにしたければ教えてください。");
    await told.press("Enter");
    await expect(told).toHaveAttribute("aria-expanded", "false");
    await expect(note.getByText("版は 1.68.0", { exact: true })).toHaveCount(0);
    await told.press(" ");
    await expect(note.getByText("版は 1.68.0", { exact: true })).toBeVisible();
    // The wait is neither a step nor counted: the two steps before it show, with no line for more.
    await expect(activity.locator("[data-activity-status]")).toHaveText([/gh pr merge --auto --squash/, /リリースを待ちます。/]);
    await expect(activity.getByRole("button", { name: /ほか|たたむ/ })).toHaveCount(0);
    await expect(main.getByText(/session wait/)).toHaveCount(0);

    // The work in the background is in the activity, and stopped from there.
    // …and only there: the panel above the chat box is hidden while the activity shows it.
    await expect(page.getByRole("region", { name: "バックグラウンドで実行中" })).toHaveCount(1);
    const running = main.getByRole("region", { name: "作業中" }).getByRole("region", { name: "バックグラウンドで実行中" });
    d.handle("session.stopTask", (m) => commandResult(m));
    await running.getByRole("button", { name: "リリースを待つ を止める" }).click();
    expect(await d.waitFor("session.stopTask")).toMatchObject({ sessionId: SESSION_ID, taskId: "b1" });

    // Once nothing is awaited, the activity goes and the answer is in the card.
    d.append(SESSION_ID, [said("リリースが出ました。")]);
    d.updateSession(SESSION_ID, { awaiting: undefined });
    const card = main.getByRole("article", { name: "AI の返答" });
    await expect(card.getByText("リリースが出ました。")).toBeVisible();
    await expect(main.getByRole("region", { name: "Activity" })).toHaveCount(0);
  });

  test("reduced motion の設定では、待つあいだの本文が動きなしで開閉する", async ({ page, hub }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const transcript = [
      entry("user", [{ type: "text", text: "リリースまで進めて" }]),
      ...toolCall("Bash", { command: "gh pr merge --auto --squash" }, "ok"),
      said("- 確かめたこと\n- " + Array.from({ length: 8 }, (_, i) => `項目 ${i + 1}`).join("\n- ")),
      ...toolCall("Bash", { command: WAIT }, "ok"),
    ];
    await open(page, hub, { status: "idle", awaiting: { for: "Web のリリース", then: "/cur で報告", at: Date.now() } }, transcript);
    const note = page.getByRole("main").getByRole("region", { name: "いまの様子" });
    const told = note.getByRole("button", { name: "確かめたこと" });
    await told.click();
    // Right after the press, already at its full height: not on its way from 0.
    const body = page.locator(`[id="${await told.getAttribute("aria-controls")}"]`);
    const [height, full] = await body.evaluate((el) => [el.getBoundingClientRect().height, el.scrollHeight]);
    expect(full).toBeGreaterThan(100);
    expect(Math.abs(height - full)).toBeLessThan(1);
    await told.click();
    await expect(body).toHaveCount(0);
  });

  test("待ちの状態が載らずにターンが終わると AI Response に回答が出て、動き続けているものはそこから止められる", async ({ page, hub }) => {
    const transcript = [
      entry("user", [{ type: "text", text: "サーバーを立ち上げて" }]),
      ...toolCall("Bash", { command: "npm run dev", run_in_background: true }, "started"),
      said("開発サーバーを起動しました。"),
    ];
    const background = [{ id: "dev", kind: "shell" as const, title: "npm run dev", command: "npm run dev", startedAt: Date.now() - 5_000 }];
    const d = await open(page, hub, { status: "idle", background }, transcript);
    const main = page.getByRole("main");
    const card = main.getByRole("article", { name: "AI の返答" });

    await expect(card.getByText("開発サーバーを起動しました。")).toBeVisible();
    await expect(main.getByRole("region", { name: "Activity" })).toHaveCount(0);
    await expect(main.getByRole("region", { name: "作業の流れ" })).toHaveCount(0);
    // The card's icon is the agent's.
    await expect(card.getByRole("img", { name: "Claude Code" })).toBeVisible();

    const still = card.getByRole("region", { name: "動き続けているもの" });
    await expect(still).toBeVisible();
    // Not above the chat box too.
    await expect(page.getByRole("region", { name: "バックグラウンドで実行中" })).toHaveCount(0);
    d.handle("session.stopTask", (m) => commandResult(m));
    await still.getByRole("button", { name: "npm run dev を止める" }).click();
    expect(await d.waitFor("session.stopTask")).toMatchObject({ sessionId: SESSION_ID, taskId: "dev" });
    d.updateSession(SESSION_ID, { background: undefined });
    await expect(still).toHaveCount(0);

    // With the latest turn not a card (a shell command run after it), the panel above the chat box shows it again.
    d.updateSession(SESSION_ID, { background });
    await expect(still).toBeVisible();
    d.append(SESSION_ID, [entry("user", [{ type: "text", text: "<bash-input>ls</bash-input>" }]), entry("user", [{ type: "text", text: "<bash-stdout>a</bash-stdout><bash-stderr></bash-stderr>" }])]);
    await expect(still).toHaveCount(0);
    await expect(page.getByRole("region", { name: "バックグラウンドで実行中" })).toBeVisible();
  });

  test("Antigravity のセッションでは、AI Response のアイコンが Antigravity のものになる", async ({ page, hub }) => {
    await open(page, hub, { agent: "antigravity", status: "idle" }, [entry("user", [{ type: "text", text: "こんにちは" }]), said("はい、どうぞ。")]);
    const card = page.getByRole("main").getByRole("article", { name: "AI の返答" });
    await expect(card.getByText("はい、どうぞ。")).toBeVisible();
    await expect(card.getByRole("img", { name: "Antigravity" })).toBeVisible();
  });

});

// The steps beside the card (4rtofl/Gasho.Epic#734): once the turn is over while the agent waits with steps of set_steps not
// done, the card of its answer shows, with the steps beside it.
test.describe("待つあいだは AI Response と作業工程", () => {
  const steps = (...list: [string, "pending" | "in_progress" | "completed"][]) =>
    toolCall("mcp__gasho__set_steps", { steps: list.map(([title, status]) => ({ title, status })) }, "ok");
  const transcript = () => [
    entry("user", [{ type: "text", text: "Issue を立てて実装を任せて" }]),
    ...steps(["親の Issue を起票", "completed"], ["sub-issue を立てる", "completed"], ["実装のセッションを起動", "completed"], ["sub PR と必須のチェック", "in_progress"], ["自動マージ", "pending"], ["/cur で報告", "pending"]),
    ...toolCall("Bash", { command: "gasho-daemon session launch --name 219-pair-otp-input" }, "ok"),
    said("起票を済ませ、実装は別のセッションに任せました。\n\n- **親の Issue**：4rtofl/Gasho.Epic#700\n- **sub-issue**：4rtofl/Gasho.Web#219"),
    ...toolCall("Bash", { command: "gasho-daemon session wait --for 'sub PR のチェック' --then '自動マージを見届ける'" }, "ok"),
  ];
  const at = new Date(2026, 11, 14, 18, 44).getTime();

  test("工程が残っていれば、カードが「作業中 · HH:MM から」で出て、幅が広ければ右に、狭ければ上に畳んで工程が出る", async ({ page, hub }, info) => {
    const wide = info.project.name === "chromium";
    if (wide) await page.setViewportSize({ width: 1600, height: 900 });
    const d = await open(page, hub, { status: "idle", awaiting: { for: "sub PR のチェック", then: "自動マージを見届ける", at } }, transcript());
    const main = page.getByRole("main");
    const card = main.getByRole("article", { name: "AI の返答" });

    await expect(card.getByText("起票を済ませ、実装は別のセッションに任せました。")).toBeVisible();
    await expect(card.getByRole("status")).toHaveText("作業中 · 18:44 から");
    await expect(main.getByRole("region", { name: "Activity" })).toHaveCount(0);
    await expect(main.getByText(/session wait|set_steps/)).toHaveCount(0);

    const aside = main.getByRole("complementary", { name: "作業工程" });
    const line = main.getByRole("region", { name: "作業工程" });
    if (wide) {
      await expect(aside).toBeVisible();
      await expect(line).toBeHidden();
      await expect(aside).toContainText("4 / 6");
      const now = aside.locator('[aria-current="step"]');
      await expect(now).toContainText("sub PR と必須のチェック");
      await expect(now).toContainText("待っているもの");
      await expect(now).toContainText("sub PR のチェック");
      await expect(now).toContainText("自動マージを見届ける");
      // At the right of the card, its heading level with the card's header, and inside the screen.
      const [c, a, h, s] = await Promise.all([card.boundingBox(), aside.boundingBox(), card.locator("header").boundingBox(), aside.getByRole("heading").boundingBox()]);
      expect(a!.x).toBeGreaterThan(c!.x + c!.width);
      expect(Math.abs(h!.y + h!.height / 2 - (s!.y + s!.height / 2))).toBeLessThan(6);
      expect(a!.x + a!.width).toBeLessThanOrEqual(1600);
      for (const dark of [true, false]) {
        await page.locator("html").evaluate((el, on) => el.classList.toggle("dark", on), dark);
        await page.screenshot({ path: info.outputPath(`waiting-steps-${dark ? "dark" : "light"}.png`) });
      }
      await page.locator("html").evaluate((el) => el.classList.add("dark"));
      // Narrower: the line over the card in its place.
      await page.setViewportSize({ width: 900, height: 900 });
    }
    await expect(aside).toBeHidden();
    const button = line.getByRole("button", { name: /作業工程 4 \/ 6/ });
    await expect(button).toContainText("sub PR と必須のチェック");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    const [l, c] = await Promise.all([line.boundingBox(), card.boundingBox()]);
    expect(l!.y + l!.height).toBeLessThanOrEqual(c!.y);
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(line.getByRole("list", { name: "作業工程" })).toContainText("自動マージを見届ける");
    await page.screenshot({ path: info.outputPath("waiting-steps-narrow.png") });
    await button.click();
    await expect(line.getByRole("list")).toHaveCount(0);

    // The next turn begins: the activity again, with no card.
    d.updateSession(SESSION_ID, { status: "busy", awaiting: undefined });
    d.append(SESSION_ID, [entry("user", [{ type: "text", text: "チェックが通りました" }]), entry("assistant", [{ type: "tool_use", id: "toolu_next", name: "Bash", input: JSON.stringify({ command: "gh pr view" }) }])]);
    await expect(main.getByRole("region", { name: "作業中" })).toBeVisible();
    await expect(aside).toHaveCount(0);
  });

  // 4rtofl/Gasho.Web#247: a long answer and more steps than the box has room for.
  test("幅が広ければ、カードの上端を過ぎると工程が上端に貼り付いてついてきて、入力欄に隠れずに中だけスクロールし、カードの下端を過ぎると一緒に流れる", async ({ page, hub }, info) => {
    test.skip(info.project.name !== "chromium", "工程がカードの右に出るのは、会話の箱が 1000px 以上のときだけ");
    await page.setViewportSize({ width: 1600, height: 760 });
    const many = Array.from({ length: 14 }, (_, i): [string, "pending" | "in_progress" | "completed"] => [`工程 ${i + 1}`, i < 6 ? "completed" : i === 6 ? "in_progress" : "pending"]);
    const answer = Array.from({ length: 70 }, (_, i) => `段落 ${i + 1}：起票を済ませ、実装は別のセッションに任せました。`).join("\n\n");
    await open(page, hub, { status: "idle", awaiting: { for: "sub PR のチェック", then: "自動マージを見届ける", at } }, [
      entry("user", [{ type: "text", text: "Issue を立てて実装を任せて" }]),
      ...steps(...many),
      said(answer),
      ...toolCall("Bash", { command: "gasho-daemon session wait --for 'sub PR のチェック' --then '自動マージを見届ける'" }, "ok"),
    ]);
    const main = page.getByRole("main");
    const card = main.getByRole("article", { name: "AI の返答" });
    const aside = main.getByRole("complementary", { name: "作業工程" });
    const heading = aside.getByRole("heading", { name: "作業工程" });
    const list = aside.locator("[data-waiting-steps-scroll]");
    await expect(aside).toBeVisible();
    await expect(card.getByText("段落 70：")).toBeAttached();

    // The conversation's box, the row of the card and the steps, and the chat box's footer, as the screen has them now.
    const rows = page.locator(".chat-text");
    const scroller = rows.locator("xpath=ancestor::div[contains(@class, 'overflow-y-auto')][1]");
    const footer = rows.locator("xpath=following-sibling::div[1]");
    const row = main.locator("[data-card-with-steps]");
    const boxes = async () => {
      const [b, f, r, c, a, h, s] = await Promise.all([scroller, footer, row, card.locator("header"), aside, heading, list].map((l) => l.boundingBox()));
      return { box: b!, footer: f!, row: r!, header: c!, aside: a!, heading: h!, list: s! };
    };
    // Scrolls the conversation so that the card's top is `by` px under the box's top (over it when negative).
    const cardTopAt = async (by: number) => {
      await scroller.evaluate((el, by) => {
        const card = el.querySelector("[data-card-with-steps]")!;
        el.scrollTop += card.getBoundingClientRect().top - el.getBoundingClientRect().top - by;
      }, by);
      // The scroll's frame: what sticks has moved.
      await frames(page);
    };
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`waiting-steps-sticky-${name}.png`) });

    // Before it sticks: the heading level with the card's header, as before.
    await cardTopAt(40);
    let b = await boxes();
    expect(Math.abs(b.header.y + b.header.height / 2 - (b.heading.y + b.heading.height / 2))).toBeLessThan(6);
    expect(b.aside.y).toBeGreaterThan(b.box.y + 30);
    await shot("before");

    // The card's top over the box's top: the steps at its top, 10px down (the heading 34px), under the pill at the top
    // and over the chat box's blur; what does not fit scrolls in the list, the heading staying.
    await cardTopAt(-800);
    b = await boxes();
    expect(Math.abs(b.aside.y - (b.box.y + 10))).toBeLessThanOrEqual(1);
    expect(Math.abs(b.heading.y - (b.box.y + 34))).toBeLessThanOrEqual(2);
    const pill = main.getByRole("button", { name: /^送った文：/ });
    await expect(pill).toBeVisible();
    const p = (await pill.boundingBox())!;
    expect(b.heading.y).toBeGreaterThanOrEqual(p.y + p.height + 6);
    // Over the blur over the chat box, 40px over it.
    expect(b.aside.y + b.aside.height).toBeLessThanOrEqual(b.footer.y - 40 + 1);
    expect(b.aside.y + b.aside.height).toBeGreaterThan(b.footer.y - 60);
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight + 40)).toBe(true);
    await expect(aside.locator('[aria-current="step"]')).toBeInViewport();
    await shot("stuck");
    const last = aside.locator("li").last();
    await expect(last).not.toBeInViewport({ ratio: 1 });
    await list.hover();
    await page.mouse.wheel(0, 2000);
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(heading).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await heading.boundingBox())!.y - (b.box.y + 34))).toBeLessThanOrEqual(2);

    // At the end of the conversation the card's bottom (48px over the chat box) is over where the steps' bottom would
    // stick (40px over it): they go up with it, their bottom at its bottom.
    await scrollConversation(page, "bottom");
    await frames(page);
    b = await boxes();
    expect(Math.abs(b.aside.y + b.aside.height - (b.row.y + b.row.height))).toBeLessThanOrEqual(1);
    expect(b.aside.y).toBeLessThan(b.box.y + 10 - 4);
    await shot("bottom");
  });

  test("reduced motion の設定では、いまの工程の輪が点滅しない", async ({ page, hub }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, hub, { status: "idle", awaiting: { for: "sub PR のチェック", then: "自動マージを見届ける", at } }, transcript());
    const pulses = page.getByRole("main").locator("[data-step-pulse]");
    await expect(pulses.first()).toBeAttached();
    for (const p of await pulses.all()) await expect(p).toHaveCSS("display", "none");
  });

});
