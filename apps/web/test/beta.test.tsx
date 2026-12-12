// The Beta features (4rtofl/Gasho.Epic#262): what the page says of itself, the 「Beta 機能」 screen (its cards, and its
// list and detail of beta-screen-columns, 4rtofl/Gasho.Epic#659), the sidebar's item on the Beta channel only, and
// useBetaFeature.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaFeature, BetaInfo } from "@gasho/protocol";
import { expect, test, vi } from "vitest";
import { App } from "@/App";
import { BETA_FEATURES, BETA_SCREEN_COLUMNS, findFeatures, issueUrl, missingText } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";
import { BetaView } from "@/views/beta";
import { connectHub } from "./hub";

/** A Beta feature the tests make: the screen has none of its own. */
const sample = (extra: Partial<BetaFeature> = {}): BetaFeature => ({
  id: "sample",
  name: "試験の機能",
  description: "試験のための機能です。",
  epic: "4rtofl/Gasho.Epic#262",
  status: "trial",
  default: true,
  requires: { web: "1.43.0" },
  on: true,
  chosen: false,
  enabled: true,
  missing: [],
  ...extra,
});

const info = (features: BetaFeature[], extra: Partial<BetaInfo> = {}): BetaInfo => ({ channel: "beta", features, concluded: [], ...extra });

test("the page says the Beta features it knows when it connects, and again on each connection", async () => {
  const hub = await connectHub();
  const said = hub.sent.find((m) => m.type === "features");
  expect(said).toMatchObject({ type: "features", features: ["machine.sessions"], beta: [...BETA_FEATURES] });
  hub.drop();
  const again = await hub.reopen();
  expect(again.find((m) => m.type === "features")).toMatchObject({ beta: [...BETA_FEATURES] });
});

function Probe() {
  return <p>{useBetaFeature("sample") ? "sample は有効" : "sample は無効"}</p>;
}

test("useBetaFeature follows what the Gasho server says, and is false while it says nothing", async () => {
  render(<Probe />);
  expect(screen.getByText("sample は無効")).toBeTruthy();
  const hub = await connectHub({ beta: info([sample({ enabled: false, missing: [{ part: "web", need: "1.43.0", reason: "undeclared" }] })]) });
  expect(screen.getByText("sample は無効")).toBeTruthy();
  await hub.say({ type: "beta", beta: info([sample()]) });
  expect(screen.getByText("sample は有効")).toBeTruthy();
  await hub.say({ type: "beta", beta: info([sample({ on: false, chosen: true, enabled: false })]) });
  expect(screen.getByText("sample は無効")).toBeTruthy();
});

test("a card's switch turns the feature On or Off with beta.set, and 既定に戻す sends null", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: info([sample()]) });
  render(<BetaView />);
  const card = screen.getByRole("listitem", { name: "試験の機能" });
  expect(card.textContent).toContain("試用中");
  expect(card.textContent).toContain("有効");
  expect(card.textContent).toContain("要る部品：gasho-web 1.43.0 以上");
  expect(within(card).getByRole("link", { name: "4rtofl/Gasho.Epic#262" }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/262");
  expect(card.textContent).toContain("判定の Issue：まだありません");

  await user.click(within(card).getByRole("switch", { name: "試験の機能 を On にする" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "sample", on: false });
  await hub.answer({ ok: true });
  await hub.say({ type: "beta", beta: info([sample({ on: false, chosen: true, enabled: false })]) });
  expect(card.textContent).toContain("Off");
  expect(within(card).getByRole("switch").getAttribute("aria-checked")).toBe("false");

  await user.click(within(card).getByRole("button", { name: "既定に戻す" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "sample", on: null });
  await hub.answer({ ok: false, error: "この Beta 機能は、この Gasho サーバーの一覧にありません。" });
  expect(card.textContent).toContain("この Beta 機能は、この Gasho サーバーの一覧にありません。");
});

test("a feature whose parts are not there is not enabled, and its card says which parts are missing", async () => {
  await connectHub({
    beta: info([
      sample({
        enabled: false,
        requires: { web: "1.43.0", daemon: "1.30.0" },
        missing: [
          { part: "web", need: "1.43.0", reason: "version", have: "1.42.0" },
          { part: "daemon", need: "1.30.0", reason: "version", have: "1.29.1", machine: "m1", name: "mac" },
        ],
      }),
    ]),
  });
  render(<BetaView />);
  const card = screen.getByRole("listitem", { name: "試験の機能" });
  expect(card.textContent).toContain("部品が足りないので、有効になっていません");
  expect(card.textContent).toContain("要る部品：gasho-web 1.43.0 以上、gasho-daemon 1.30.0 以上");
  const missing = within(card).getByRole("list", { name: "足りない部品" });
  expect(missing.textContent).toContain("gasho-web の更新が要ります（1.43.0 以上。今は 1.42.0）。");
  expect(missing.textContent).toContain("mac の gasho-daemon の更新が要ります（1.30.0 以上。今は 1.29.1）。");
});

test("the screen has its heading and 「機能」 right below it, without the features whose trial is over", async () => {
  await connectHub({
    beta: info([], {
      concluded: [{ id: "old-list", name: "古い一覧", description: "セッションを古い形で並べる。", epic: "4rtofl/Gasho.Epic#200", result: "drop", reason: "使われなかった。" }],
    }),
  });
  const { container } = render(<BetaView />);
  const heading = screen.getByRole("heading", { name: "Beta 機能", level: 1 });
  const features = screen.getByRole("region", { name: "機能" });
  expect(heading.nextElementSibling).toBe(features);
  expect(features.textContent).toContain("今は、機能はありません。");
  expect(container.textContent).not.toContain("判定を終えた機能");
  expect(container.textContent).not.toContain("古い一覧");
  expect(container.textContent).not.toContain("すべての端末で同じになります");
  expect(screen.queryByRole("status")).toBeNull();
});

test("the sidebar shows 「Beta 機能」 on the Beta channel only, and a Gasho server without them shows none", async () => {
  location.hash = "#/";
  render(<App />);
  const hub = await connectHub({ beta: info([sample()]) });
  expect(screen.getAllByText("Beta 機能").length).toBeGreaterThan(0);
  await hub.say({ type: "beta", beta: info([sample({ enabled: false })], { channel: "stable" }) });
  expect(screen.queryByText("Beta 機能")).toBeNull();
  await hub.say({ type: "beta", beta: info([sample()]) });
  expect(screen.getAllByText("Beta 機能").length).toBeGreaterThan(0);
  await hub.say({ type: "snapshot", machines: [], notifications: [], events: [] });
  expect(screen.queryByText("Beta 機能")).toBeNull();
});

test("the words for a missing part and the links of Issues", () => {
  expect(missingText({ part: "web", need: "1.43.0", reason: "undeclared", have: "1.43.0" })).toBe("gasho-web（1.43.0）は、この機能に対応していません。");
  expect(missingText({ part: "daemon", need: "1.30.0", reason: "offline" })).toBe("gasho-daemon（1.30.0 以上）がつながっていません。");
  expect(missingText({ part: "daemon", need: "1.30.0", reason: "version", machine: "m1" })).toBe("m1 の gasho-daemon の更新が要ります（1.30.0 以上。版が分かりません）。");
  expect(issueUrl("4rtofl/Gasho.Epic#262")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/262");
  expect(issueUrl("not an issue")).toBeUndefined();
});

// ---- the list and the detail (beta-screen-columns) ----

const columns = sample({ id: BETA_SCREEN_COLUMNS, name: "一覧と詳細に分けた Beta 機能の画面", epic: "4rtofl/Gasho.Epic#659", requires: { web: "1.80.0" } });
const later = sample({ id: "later", name: "後の機能", status: "iterate", judge: "4rtofl/Gasho.Epic#700", on: false, chosen: true, enabled: false });
const lacking = sample({
  id: "lacking",
  name: "部品の要る機能",
  enabled: false,
  requires: { web: "1.43.0", daemon: "1.30.0" },
  missing: [{ part: "daemon", need: "1.30.0", reason: "version", have: "1.29.1", machine: "m1", name: "mac" }],
});
const phone = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
const list = () => screen.getByRole("list", { name: "機能" });
/** A row's button, whose name may begin with its mark (部品が足りない) and end with 改善中. */
const row = (name: string) => within(list()).getByRole("button", { name: new RegExp(name) });
const detail = (name: string) => screen.getByRole("region", { name });

test("with beta-screen-columns a row each, marked only when improved or lacking a part, beside the detail of the first", async () => {
  location.hash = "#/beta";
  await connectHub({ beta: info([columns, sample(), later, lacking]) });
  render(<BetaView />);
  expect(within(list()).getAllByRole("listitem")).toHaveLength(4);
  expect(list().textContent).not.toContain("試用中");
  expect(list().textContent).not.toContain("有効");
  expect(within(list()).getAllByText("改善中")).toHaveLength(1);
  expect(within(row("部品の要る機能")).getByRole("img", { name: "部品が足りない" })).toBeTruthy();
  expect(within(list()).getAllByRole("img", { name: "部品が足りない" })).toHaveLength(1);
  expect(screen.getByText("4 件のうち 2 件が有効")).toBeTruthy();
  expect(row("一覧と詳細に分けた Beta 機能の画面").getAttribute("aria-current")).toBe("true");
  expect(detail("一覧と詳細に分けた Beta 機能の画面")).toBeTruthy();
  expect(screen.queryByRole("listitem", { name: "試験の機能" })).toBeNull();

  await userEvent.setup().click(row("試験の機能"));
  expect(location.hash).toBe("#/beta/sample");
  const shown = detail("試験の機能");
  expect(row("試験の機能").getAttribute("aria-current")).toBe("true");
  expect(shown.textContent).toContain("有効");
  expect(shown.textContent).toContain("試験のための機能です。");
  expect(within(shown).getByText("ID").closest("dl")?.textContent).toBe("IDsample要る部品gasho-web 1.43.0 以上既定On元の Issue4rtofl/Gasho.Epic#262判定の Issueまだありません");
  expect(within(shown).getByRole("link", { name: "4rtofl/Gasho.Epic#262" }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/262");
  expect(within(shown).queryByRole("button", { name: /既定/ })).toBeNull();

  await userEvent.setup().click(row("部品の要る機能"));
  const lack = detail("部品の要る機能");
  expect(lack.textContent).toContain("部品が足りないので、有効になっていません");
  expect(within(lack).getByRole("list", { name: "足りない部品" }).textContent).toBe("mac の gasho-daemon の更新が要ります（1.30.0 以上。今は 1.29.1）。");

  await userEvent.setup().click(row("後の機能"));
  const improved = detail("後の機能");
  expect(improved.textContent).toContain("Off");
  expect(improved.textContent).toContain("改善中");
  expect(within(improved).getByRole("link", { name: "4rtofl/Gasho.Epic#700" }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/700");
});

test("a row's switch and the detail's change the feature with beta.set, 既定に戻す sends null, and what could not change shows under its state", async () => {
  const user = userEvent.setup();
  location.hash = "#/beta/sample";
  const hub = await connectHub({ beta: info([columns, sample(), later]) });
  render(<BetaView />);
  await user.click(within(detail("試験の機能")).getByRole("switch", { name: "試験の機能 を On にする" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "sample", on: false });
  await hub.answer({ ok: false, error: "この Beta 機能は、この Gasho サーバーの一覧にありません。" });
  expect(within(detail("試験の機能")).getByRole("alert").textContent).toBe("この Beta 機能は、この Gasho サーバーの一覧にありません。");

  // Another row's switch shows that feature's detail, where what it answers goes.
  await user.click(within(list()).getByRole("switch", { name: "後の機能 を On にする" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "later", on: true });
  expect(location.hash).toBe("#/beta/later");
  await hub.answer({ ok: true });
  await hub.say({ type: "beta", beta: info([columns, sample(), { ...later, on: true, enabled: true }]) });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(within(detail("後の機能")).getByRole("switch").getAttribute("aria-checked")).toBe("true");
  expect(within(list()).getByRole("switch", { name: "後の機能 を On にする" }).getAttribute("aria-checked")).toBe("true");

  await user.click(within(detail("後の機能")).getByRole("button", { name: "既定（On）に戻す" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "later", on: null });
});

test("the search finds features by name or id, and takes the detail away with the feature it leaves out", async () => {
  const user = userEvent.setup();
  location.hash = "#/beta/sample";
  await connectHub({ beta: info([columns, sample(), later, lacking]) });
  render(<BetaView />);
  const search = screen.getByRole("searchbox", { name: "名前や ID で探す" });
  await user.type(search, "LACK");
  expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
  expect(row("部品の要る機能")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
  await user.clear(search);
  await user.type(search, "後の");
  expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
  await user.type(search, "zzz");
  expect(screen.getByText("当てはまる機能はありません。")).toBeTruthy();
  await user.clear(search);
  expect(detail("試験の機能")).toBeTruthy();
  expect(findFeatures([sample(), lacking], " Sample ")).toEqual([sample()]);
});

test("while the Gasho server is not connected, the switches and 既定に戻す cannot be pressed", async () => {
  location.hash = "#/beta/later";
  const hub = await connectHub({ beta: info([columns, later]) });
  render(<BetaView />);
  hub.drop();
  for (const s of screen.getAllByRole("switch")) expect((s as HTMLButtonElement).disabled).toBe(true);
  expect((within(detail("後の機能")).getByRole("button", { name: "既定（On）に戻す" }) as HTMLButtonElement).disabled).toBe(true);
});

test("on a phone the list comes first, a row opens its detail and 「Beta 機能」 goes back, and a row says what could not change", async () => {
  phone();
  const user = userEvent.setup();
  location.hash = "#/beta";
  const hub = await connectHub({ beta: info([columns, sample(), later]) });
  // The page scrolls in `main`, which App keeps where it is between the list and a detail (pageOf).
  const main = document.body.appendChild(document.createElement("main"));
  render(<BetaView />, { container: main });
  expect(screen.queryByRole("region")).toBeNull();
  expect(row("試験の機能").getAttribute("aria-current")).toBeNull();

  main.scrollTop = 300;
  await user.click(row("試験の機能"));
  expect(location.hash).toBe("#/beta/sample");
  expect(detail("試験の機能")).toBeTruthy();
  expect(main.scrollTop).toBe(0);
  expect(screen.queryByRole("list", { name: "機能" })).toBeNull();
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  main.scrollTop = 300;
  await user.click(screen.getByRole("button", { name: "Beta 機能" }));
  expect(location.hash).toBe("#/beta");
  expect(main.scrollTop).toBe(0);

  await user.click(within(list()).getByRole("switch", { name: "後の機能 を On にする" }));
  expect(location.hash).toBe("#/beta");
  await hub.answer({ ok: false, error: "変えられませんでした。" });
  expect(row("後の機能").textContent).toContain("変えられませんでした。");
});

test("the list shows its shape while the page does not know the features, and the cards are back with beta-screen-columns Off", async () => {
  location.hash = "#/beta";
  render(<BetaView />);
  expect(screen.getByRole("status", { name: "読み込み中" })).toBeTruthy();
  const hub = await connectHub({ beta: info([columns, sample()]) });
  expect(screen.queryByRole("status")).toBeNull();
  expect(list()).toBeTruthy();
  await hub.say({ type: "beta", beta: info([{ ...columns, on: false, chosen: true, enabled: false }, sample()]) });
  expect(screen.getByRole("listitem", { name: "試験の機能" })).toBeTruthy();
  expect(screen.queryByRole("list", { name: "機能" })).toBeNull();
});
