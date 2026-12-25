// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The chat boxes' lists of models, effort levels and tools (4rtofl/Gasho.Epic#1444): the model the default stands for
// wears 「既定」 in place of a row of its own, what is in use is told by its check alone, and no row says what it is for.
// The numbers in the tests' names are those of the conditions of 4rtofl/Gasho.Web#398.
import { EditorView } from "@codemirror/view";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CatalogModel, InputFeature, MachineInfo, PluginInfo, SessionInfo } from "@gasho/protocol";
import { beforeEach, expect, test } from "vitest";
import { EffortPicker, EffortSlider, EFFORTS, MODELS, ToolsPicker } from "@/components/session-controls";
import { PluginPageView } from "@/plugins/parts";
import { SessionView } from "@/views/session";
import { connectHub, machine, session } from "./hub";
import { CATALOG } from "./model-catalog-fixture";
import { renderCategory } from "./settings-category";

const HOUR = 3600_000;
const FEATURES: InputFeature[] = ["model", "effort", "ultracode", "fast", "files"];
const NAMED = [
  { id: "default" as const, name: "Opus 5.5" },
  { id: "opus" as const, name: "Opus 5.5" },
  { id: "fable" as const, name: "Fable 5.2" },
  { id: "sonnet" as const, name: "Sonnet 5.5" },
  { id: "haiku" as const, name: "Haiku 5.5" },
];
/** The list, its default standing for the model of this ID. */
const defaultOn = (resolvedModel: string | undefined): CatalogModel[] => CATALOG.map((m) => (m.value === "default" ? { ...m, resolvedModel } : m));

const info: PluginInfo = {
  id: "notes",
  manifest: { id: "notes", name: "メモ", version: "1.0.0", api: "1.30", web: { js: "web.js" }, permissions: ["session.launch", "session.input"] },
  dev: false,
  enabled: true,
  hash: "h1",
  web: { js: "/test/sample-plugin.ts" },
  values: {},
  shared: {},
};

// What is picked is kept per session while Gasho is open (lib/drafts): each test has a session of its own.
let sessions = 0;
let id = "d0";
beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  id = `d${++sessions}`;
});

const claudeMachine = (model: string | undefined, extra: Partial<MachineInfo> = {}, s: Partial<SessionInfo> = {}) =>
  machine("m", [session(id, { effort: "high", ...(model ? { model } : {}), ...s })], {
    features: FEATURES,
    models: NAMED,
    modelsAt: Date.now(),
    modelCatalog: CATALOG,
    ...extra,
  });

type Box = "セッションの画面" | "Just Chat";
/** Opens the chat box: the session screen's, or the SDK's MessageInput with its buttons, as Just Chat has it. */
async function open(box: Box, m: MachineInfo) {
  const hub = await connectHub({ machines: [m], plugins: [info] });
  if (box === "Just Chat") {
    render(<PluginPageView plugin="notes" page="chat" params={{ session: id, pickers: "1" }} />);
    // The sample plugin's page is on the machine "m1".
    await screen.findByText("チャットに入力");
  } else render(<SessionView machine={m.id} sessionId={id} onSessionAction={() => {}} onAskTrust={() => {}} />);
  return hub;
}
const on = (box: Box, m: MachineInfo): MachineInfo =>
  box === "Just Chat" ? { ...m, id: "m1", profiles: ["chat"], sessions: m.sessions.map((s) => ({ ...s, profile: "chat" as const })) } : m;

const modelButton = () => screen.getByRole("button", { name: /^モデル：/ });
const options = () => within(screen.getByRole("listbox")).getAllByRole("option");
const option = (name: string) => options().find((o) => o.textContent?.startsWith(name))!;
/** The names of the rows that wear 「既定」. */
const badged = () => options().filter((o) => within(o).queryByText("既定") && !o.textContent?.startsWith("既定")).map((o) => o.textContent?.replace(/既定$/, ""));
const defaultRow = () => options().find((o) => o.textContent?.startsWith("既定"));
const checkedRows = () => options().filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.textContent?.replace(/既定$/, ""));

const editor = () => EditorView.findFromDOM(screen.getByRole("textbox", { name: "メッセージ" }))!;
async function sendText(user: ReturnType<typeof userEvent.setup>, hub: Awaited<ReturnType<typeof connectHub>>, text: string) {
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } }));
  await user.click(screen.getByRole("button", { name: "送信" }));
  await waitFor(() => expect(hub.commands().at(-1)).toMatchObject({ type: "session.input", text }));
  return hub.commands().at(-1);
}

const BOXES: Box[] = ["セッションの画面", "Just Chat"];

test.each(BOXES)("1. %s：既定が指すモデルの行に「既定」バッジが付き、「既定」の行は無い", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Sonnet 5.5")));
  await user.click(modelButton());
  expect(defaultRow()).toBeUndefined();
  expect(badged()).toEqual(["Opus 5.5"]);
  expect(checkedRows()).toEqual(["Sonnet 5.5"]);
});

test.each(BOXES)("1. %s：既定が指すモデルが「その他のモデル」の中にあれば、その中の行に付く", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Sonnet 5.5", { modelCatalog: defaultOn("claude-opus-4-8") })));
  await user.click(modelButton());
  expect(defaultRow()).toBeUndefined();
  expect(badged()).toEqual([]);
  await user.click(option("その他のモデル"));
  expect(badged()).toEqual(["Opus 4.8"]);
});

test.each(BOXES)("1. %s：既定で動いているセッション自身の名前は、一覧の既定より先に見る", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Sonnet 5.5 (default)")));
  await user.click(modelButton());
  expect(defaultRow()).toBeUndefined();
  expect(badged()).toEqual(["Sonnet 5.5"]);
  expect(checkedRows()).toEqual(["Sonnet 5.5"]);
});

test.each(BOXES)("1. %s：一覧が無ければ、working server が 1 日以内に読んだ名前の行に付く", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Sonnet 5.5", { modelCatalog: undefined, modelsAt: Date.now() - 23 * HOUR })));
  await user.click(modelButton());
  expect(options().map((o) => o.textContent)).toEqual(["Opus 5.5既定", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
});

test.each(BOXES)("2. %s：既定で動いているセッションでは既定の行にチェックが付き、選んで送ってもモデルを切り替えない", async (box) => {
  const user = userEvent.setup();
  const hub = await open(box, on(box, claudeMachine("Opus 5.5 (default)")));
  expect(modelButton().getAttribute("aria-label")).toBe("モデル：Opus 5.5（選び直す）");
  await user.click(modelButton());
  expect(checkedRows()).toEqual(["Opus 5.5"]);
  await user.click(option("Opus 5.5"));
  expect(await sendText(user, hub, "そのまま")).not.toHaveProperty("model");
  await hub.answer({ ok: true });

  // Also after another was picked, and put back.
  await user.click(modelButton());
  await user.click(option("Haiku 5.5"));
  await user.click(modelButton());
  await user.click(option("Opus 5.5"));
  expect(await sendText(user, hub, "戻して")).not.toHaveProperty("model");
});

test.each(BOXES)("2. %s：別のモデルから既定の行を選ぶとそのモデルに切り替え、既定で動き出したら、次は送らない", async (box) => {
  const user = userEvent.setup();
  const hub = await open(box, on(box, claudeMachine("Sonnet 5.5")));
  await user.click(modelButton());
  await user.click(option("Opus 5.5"));
  expect(await sendText(user, hub, "既定で")).toMatchObject({ model: "opus" });
  await hub.answer({ ok: true });
  await hub.say({ type: "machine", machine: on(box, claudeMachine("Opus 5.5 (default)")) });
  expect(await sendText(user, hub, "続けて")).not.toHaveProperty("model");
});

const UNKNOWN: [string, string | undefined, Partial<MachineInfo>, string][] = [
  ["名前をまだ読めていない", "Sonnet", { modelCatalog: undefined, models: undefined, modelsAt: undefined }, "既定"],
  ["読んでから 1 日を過ぎた", "Sonnet 5.5", { modelCatalog: undefined, modelsAt: Date.now() - 25 * HOUR }, "既定"],
  ["一覧の既定と同じモデルの行が無い", "Sonnet 5.5", { modelCatalog: defaultOn("claude-opus-6") }, "既定"],
  ["一覧の既定が何を指すか分からない", "Sonnet 5.5", { modelCatalog: defaultOn(undefined) }, "既定"],
  ["セッション自身の既定の名前の行が無い", "Opus 6 (default)", {}, "既定（Opus 6）"],
];
test.each(UNKNOWN)("3. %s：セッションの画面に「既定」の行が出て、バッジはどの行にも付かない", async (_, model, extra, name) => {
  const user = userEvent.setup();
  const hub = await open("セッションの画面", claudeMachine(model, extra));
  await user.click(modelButton());
  expect(defaultRow()?.textContent).toBe(name);
  expect(badged()).toEqual([]);
  const own = model?.includes("(default)") ?? false;
  expect(defaultRow()?.getAttribute("aria-selected")).toBe(String(own));
  await user.click(defaultRow()!);
  const sent = await sendText(user, hub, "既定で");
  if (own) expect(sent).not.toHaveProperty("model");
  else expect(sent).toMatchObject({ model: "default" });
});

test("3. Just Chat には、もともと「既定」の行が無い：分からなければ、セッションのモデルの行が先頭に出る", async () => {
  const user = userEvent.setup();
  await open("Just Chat", on("Just Chat", claudeMachine("Opus 6 (default)")));
  await user.click(modelButton());
  expect(options()[0]?.textContent).toBe("Opus 6");
  expect(checkedRows()).toEqual(["Opus 6"]);
  expect(badged()).toEqual([]);
});

/** What the models of the list are for, as Gasho says it, and as Claude Code does. */
const MODEL_NOTES = [...MODELS.map((m) => m.description), ...CATALOG.map((m) => m.description).filter((d): d is string => Boolean(d))];

test.each(BOXES)("4. %s：「いま」バッジとモデルの説明が出ず、「その他のモデル」の下には選択中のモデル名が出る", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Opus 4.8")));
  await user.click(modelButton());
  const plain = () => {
    const text = screen.getByRole("listbox").textContent ?? "";
    expect(text).not.toContain("いま");
    for (const note of MODEL_NOTES) expect(text).not.toContain(note);
  };
  plain();
  expect(option("その他のモデル").textContent).toBe("その他のモデルOpus 4.8");
  await user.click(option("その他のモデル"));
  plain();
  expect(checkedRows()).toEqual(["Opus 4.8"]);
});

test.each(BOXES)("4. %s：一覧に無いモデルのセッションでも、名前だけの行になる", async (box) => {
  const user = userEvent.setup();
  await open(box, on(box, claudeMachine("Opus 3.9")));
  await user.click(modelButton());
  expect(options()[0]?.textContent).toBe("Opus 3.9");
  expect(checkedRows()).toEqual(["Opus 3.9"]);
});

test.each(BOXES)("4. %s：API 接続のモデルには「API 接続のモデル（切り替えられません）」が出る", async (box) => {
  const user = userEvent.setup();
  const accounts: MachineInfo["accounts"] = {
    claude: {
      accounts: [
        { id: "home", status: "available", default: true },
        { id: "p1", status: "available", default: false, api: { name: "手元の Qwen", model: "qwen3-coder" } },
      ],
    },
  };
  await open(box, on(box, claudeMachine("qwen3-coder", { canPickAccount: true, accounts }, { account: "p1" })));
  await user.click(modelButton());
  expect(options().map((o) => o.textContent)).toEqual(["qwen3-coderAPI 接続のモデル（切り替えられません）"]);
});

test("5. Effort のメニューは、名前とチェックだけになる", async () => {
  const user = userEvent.setup();
  render(<EffortPicker value="medium" current="medium" onChange={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Effort：Medium" }));
  const items = screen.getAllByRole("menuitemradio");
  expect(items.map((i) => i.textContent)).toEqual(EFFORTS.map((e) => e.name));
  expect(items.filter((i) => i.getAttribute("aria-checked") === "true").map((i) => i.textContent)).toEqual(["Medium"]);
});

test("5. Effort のスライダーは、名前だけになる", async () => {
  const user = userEvent.setup();
  render(<EffortSlider value="high" current="high" onChange={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Effort：High" }));
  const text = (await screen.findByRole("dialog", { name: "Effort" })).textContent ?? "";
  expect(text).toBe(`EffortHigh${EFFORTS.map((e) => e.name).join("")}`);
});

test("6. ツールのメニューは名前とスイッチだけになり、今と変わっているときは、ボタンに黄色い点が出る", async () => {
  const user = userEvent.setup();
  const choice = (value: boolean, current: boolean) => ({ value, current, onChange: () => {} });
  const { rerender } = render(<ToolsPicker ultracode={choice(false, false)} fast={choice(true, true)} />);
  const names = () => screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent);
  const dot = () => document.querySelector("button .bg-amber-400");
  await user.click(screen.getByRole("button", { name: "ツール：Fast オン" }));
  expect(names()).toEqual(["Ultracode", "Fast"]);
  expect(dot()).toBeNull();

  rerender(<ToolsPicker ultracode={choice(true, false)} fast={choice(true, true)} />);
  expect(names()).toEqual(["Ultracode", "Fast"]);
  expect(dot()).toBeTruthy();
  expect(document.querySelector('button[title="送るときに切り替えます"]')?.getAttribute("aria-label")).toBe("ツール：Ultracode・Fast オン（送るときに切り替えます）");
});

test("7. 設定の「既定のモデル」と「既定の Effort」は、行も説明も変わらない", async () => {
  const server = { version: "1.51.0", update: { canUpdate: false }, defaultEffort: "high" as const };
  const cards = () => within(screen.getByRole("radiogroup", { name: "Claude Code の既定のモデル" })).getAllByRole("radio").map((r) => r.textContent);
  await connectHub({ server });
  renderCategory("claude");
  expect(cards()).toEqual([
    "既定working server の Claude Code の設定のまま",
    "Opus複雑な作業にも、普段の作業にも",
    "Fableいちばん難しい課題に",
    "Sonnet簡単な作業を効率よく",
    "Haiku短い質問に、いちばん速く答える",
  ]);
  expect(screen.getByText("じっくり考える")).toBeTruthy();
  cleanup();

  await connectHub({ server, machines: [machine("m1", [], { modelCatalog: CATALOG })] });
  renderCategory("claude");
  expect(cards()).toEqual([
    "既定working server の Claude Code の設定のまま",
    "Opus 5.5複雑な作業にも、普段の作業にも",
    "Fable 5.2いちばん難しい課題に",
    "Sonnet 5.5簡単な作業を効率よく",
    "Haiku 5.5短い質問に、いちばん速く答える",
    "Mythos 5.2",
  ]);
});
