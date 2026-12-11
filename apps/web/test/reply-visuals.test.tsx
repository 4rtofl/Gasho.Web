// The gasho-ui blocks of Claude's replies as figures (the Beta feature reply-visuals, 4rtofl/Gasho.Epic#647): a figure
// in a reply with the feature on, in a card and out of one; code without it, in other Markdown, and in another language;
// a block being written as one being made; one that cannot be read with why, a table, and the rest of the reply.
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { BetaFeature, TranscriptEntry } from "@gasho/protocol";
import { describe, expect, test, vi } from "vitest";
import { MarkdownText } from "@/components/markdown";
import { VisualEnv, type VisualEnvValue } from "@/components/reply-visuals/env";
import { FenceView } from "@/components/reply-visuals/fence-view";
import { type ReplyCards, Transcript } from "@/components/transcript";
import { MarkdownBlocks, parseMarkdown } from "@/components/ui/ai-response";
import { BETA_FEATURES, REPLY_VISUALS } from "@/lib/beta";
import type { TranscriptState } from "@/lib/store";
import { connectHub, machine, session } from "./hub";

// A part that throws while drawing: its table is shown in its place.
vi.mock("@/components/ui/funnel-chart", () => ({
  FunnelChart: () => {
    throw new Error("描けません");
  },
}));

const feature = (id: string): BetaFeature => ({
  id,
  name: id,
  description: "",
  epic: "4rtofl/Gasho.Epic#647",
  status: "trial",
  default: false,
  requires: { web: "1.80.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
});

const STAT = JSON.stringify({ component: "stat-card", source: "gh pr list", stats: [{ label: "マージした PR", value: 23, previous: 17, format: { unit: "本" } }] });
const BAR = JSON.stringify({
  component: "bar-chart",
  title: "リポジトリ別の PR",
  source: "gh pr list",
  series: [{ key: "prs", label: "PR" }],
  data: [{ label: "Web", prs: 12 }, { label: "Hub", prs: 7 }],
});
const BROKEN = JSON.stringify({ component: "funnel-chart", title: "流れ", stages: [{ label: "Issue", value: 40 }, { label: "PR", value: -3 }] });
const fence = (lang: string, body: string, close = true) => `\`\`\`${lang}\n${body}${close ? "\n```" : ""}`;

const REPLY = ["今週の数です。", fence("gasho-ui", STAT), "内訳です。", fence("gasho-ui", BAR), "コマンドです。", fence("ts", "const a = 1;"), "以上です。"].join("\n\n");

const entries = (reply: string, earlier = "前の返答です。"): TranscriptEntry[] => [
  { uuid: "u0", role: "user", blocks: [{ type: "text", text: "前の質問" }] },
  { uuid: "a0", role: "assistant", blocks: [{ type: "text", text: earlier }] },
  { uuid: "u1", role: "user", blocks: [{ type: "text", text: `まとめて\n\n${fence("gasho-ui", STAT)}` }] },
  { uuid: "a1", role: "assistant", blocks: [{ type: "text", text: reply }] },
];
const stateOf = (list: TranscriptEntry[]): TranscriptState => ({ entries: list, start: 0, total: list.length, loading: false });
const source = { machine: "m1", sessionId: "s1", online: true };
const cardsValue: ReplyCards = { model: "Opus 5.5", speaker: "Claude" };

async function open({ on, cards, reply = REPLY, earlier, working = false }: { on: boolean; cards: boolean; reply?: string; earlier?: string; working?: boolean }) {
  const hub = await connectHub({ machines: [machine("m1", [session("s1", { cwd: "/repo" })])] });
  await hub.say({ type: "beta", beta: { channel: "beta", features: on ? [feature(REPLY_VISUALS)] : [], concluded: [] } });
  return render(<Transcript state={stateOf(entries(reply, earlier))} working={working} onLoadOlder={() => {}} source={source} cards={cards ? cardsValue : undefined} />);
}

const figures = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("[data-reply-visual]")].map((f) => f.dataset.replyVisual);

test("the screen says it knows reply-visuals", () => {
  expect(BETA_FEATURES).toContain(REPLY_VISUALS);
});

describe("in the conversation", () => {
  for (const cards of [false, true]) {
    test(`with reply-visuals, a reply's gasho-ui blocks are figures, ${cards ? "in" : "out of"} a card; other code is code`, async () => {
      const { container } = await open({ on: true, cards });
      await screen.findByRole("figure", { name: "リポジトリ別の PR" });
      expect(figures(container)).toEqual(["stat-card", "bar-chart"]);
      expect(screen.getByText("マージした PR")).toBeTruthy();
      expect(screen.getAllByText("gh pr list")).toHaveLength(2);
      // Code in another language, and the block in the person's own message, are as before.
      expect(screen.getByText("const a = 1;")).toBeTruthy();
      expect(screen.getByText(/"component":"stat-card"/)).toBeTruthy();
      expect(screen.getByText("以上です。")).toBeTruthy();
    });

    test(`without reply-visuals, gasho-ui blocks are code, ${cards ? "in" : "out of"} a card`, async () => {
      const { container } = await open({ on: false, cards });
      await screen.findByText("以上です。");
      expect(figures(container)).toEqual([]);
      expect(screen.getAllByText(/"component":"stat-card"/)).toHaveLength(2);
      expect(screen.getByText(/"component":"bar-chart"/)).toBeTruthy();
    });
  }

  test("「表で見る」 shows the figure's numbers as a table, and closes it", async () => {
    await open({ on: true, cards: false });
    const figure = await screen.findByRole("figure", { name: "リポジトリ別の PR" });
    // The chart, loaded when it is first used, has a table of its own for screen readers.
    await within(figure).findByRole("table");
    fireEvent.click(within(figure).getByRole("button", { name: "表で見る" }));
    const table = within(figure).getAllByRole("table")[1]!;
    expect(within(table).getAllByRole("row").map((r) => r.textContent)).toEqual(["項目PR", "Web12", "Hub7"]);
    fireEvent.click(within(figure).getByRole("button", { name: "表を閉じる" }));
    expect(within(figure).getAllByRole("table")).toHaveLength(1);
  });

  test("a block that cannot be read says why, with a table, and the rest of the reply is drawn", async () => {
    const { container } = await open({ on: true, cards: true, reply: ["前置き。", fence("gasho-ui", BROKEN), "続きの文。"].join("\n\n") });
    const note = await screen.findByRole("note");
    expect(note.textContent).toContain("図を描けませんでした（funnel-chart）");
    expect(within(note).getByText("stages[1].value")).toBeTruthy();
    expect(within(note).getByText("負の値は書けません")).toBeTruthy();
    expect(within(note).getAllByRole("row").map((r) => r.textContent)).toEqual(["labelvalue", "Issue40", "PR-3"]);
    expect(within(note).getByText("元のブロックを見る")).toBeTruthy();
    expect(figures(container)).toEqual([]);
    expect(screen.getByText("前置き。")).toBeTruthy();
    expect(screen.getByText("続きの文。")).toBeTruthy();
  });

  for (const cards of [false, true]) {
    test(`while the latest turn is at its work, its block that cannot be read yet is being made; an earlier turn's is not (${cards ? "card" : "no card"})`, async () => {
      const half = `${fence("gasho-ui", '{ "component": "bar-chart", "series": [', false)}`;
      const { unmount } = await open({ on: true, cards, reply: `書いています。\n\n${half}`, earlier: `前です。\n\n${fence("gasho-ui", BROKEN)}`, working: true });
      expect((await screen.findByRole("status", { name: "図を用意しています" })).textContent).toContain("Bar Chart");
      // The earlier turn was done: its block says why it cannot be drawn.
      expect(screen.getByRole("note").textContent).toContain("図を描けませんでした");
      unmount();
    });
  }

  test("once the turn is done, a block that still cannot be read says why", async () => {
    await open({ on: true, cards: false, reply: `書きました。\n\n${fence("gasho-ui", '{ "component": "bar-chart", "series": [', false)}` });
    expect((await screen.findByRole("note")).textContent).toContain("JSON として読めません");
    expect(screen.queryByRole("status", { name: "図を用意しています" })).toBeNull();
  });

  test("a part that throws while drawing leaves its table, and the reply goes on", async () => {
    const funnel = JSON.stringify({ component: "funnel-chart", title: "流れ", source: "gh", stages: [{ label: "Issue", value: 40 }, { label: "PR", value: 30 }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await open({ on: true, cards: false, reply: `流れです。\n\n${fence("gasho-ui", funnel)}\n\n以上。` });
    const figure = await screen.findByRole("figure", { name: "流れ" });
    expect(await within(figure).findByRole("table")).toBeTruthy();
    expect(within(figure).getAllByRole("row").map((r) => r.textContent)).toEqual(["段階数前の段階から最初から", "Issue40100%", "PR3075%75%"]);
    expect(screen.getByText("以上。")).toBeTruthy();
    vi.mocked(console.error).mockRestore();
  });
});

describe("the entry of a code block", () => {
  const env = (v: Partial<VisualEnvValue>): VisualEnvValue => ({ enabled: true, animate: false, streaming: false, ...v });

  test("Markdown that is not an agent's reply (a file, a plan) shows gasho-ui blocks as code", () => {
    const { container } = render(<MarkdownText text={fence("gasho-ui", STAT)} />);
    expect(figures(container)).toEqual([]);
    expect(screen.getByText(/"component":"stat-card"/)).toBeTruthy();
  });

  test("the parser says which blocks are not closed", () => {
    expect(parseMarkdown("```ts\na\n```\n\n```gasho-ui\n{")).toEqual([
      { type: "code", lang: "ts", code: "a", open: false },
      { type: "code", lang: "gasho-ui", code: "{", open: true },
    ]);
  });

  test("while the reply is written, an open block is being made, and a figure once it can be read", async () => {
    const half = fence("gasho-ui", STAT.slice(0, 40), false);
    const { rerender, container } = render(
      <VisualEnv.Provider value={env({ streaming: true })}>
        <MarkdownBlocks text={half} />
      </VisualEnv.Provider>,
    );
    expect(screen.getByRole("status", { name: "図を用意しています" }).textContent).toContain("Stat Card");
    rerender(
      <VisualEnv.Provider value={env({ streaming: true })}>
        <MarkdownBlocks text={fence("gasho-ui", STAT)} />
      </VisualEnv.Provider>,
    );
    expect(figures(container)).toEqual(["stat-card"]);
  });

  test("a closed block that cannot be read says why even while the reply is written", () => {
    render(
      <VisualEnv.Provider value={env({ streaming: true })}>
        <MarkdownBlocks text={fence("gasho-ui", "{ x")} />
      </VisualEnv.Provider>,
    );
    expect(screen.getByRole("note").textContent).toContain("JSON として読めません");
  });

  test("off, or in another language, a block is code", () => {
    const { container } = render(
      <>
        <VisualEnv.Provider value={env({ enabled: false })}>
          <FenceView language="gasho-ui" code={STAT} />
        </VisualEnv.Provider>
        <VisualEnv.Provider value={env({})}>
          <FenceView language="json" code={BAR} />
        </VisualEnv.Provider>
      </>,
    );
    expect(figures(container)).toEqual([]);
    expect(screen.getByText(/"component":"stat-card"/)).toBeTruthy();
    expect(screen.getByText(/"component":"bar-chart"/)).toBeTruthy();
  });
});
