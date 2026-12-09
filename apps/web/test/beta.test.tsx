// The Beta features (4rtofl/Gasho.Epic#262): what the page says of itself, the 「Beta 機能」 screen, the sidebar's item
// on the Beta channel only, and useBetaFeature.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BetaConcluded, BetaFeature, BetaInfo } from "@gasho/protocol";
import { expect, test } from "vitest";
import { App } from "@/App";
import { BETA_FEATURES, issueUrl, missingText } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";
import { BetaView } from "@/views/beta";
import { connectHub } from "./hub";

const hello = (extra: Partial<BetaFeature> = {}): BetaFeature => ({
  id: "hello",
  name: "Beta 機能の試し",
  description: "Beta 機能の仕組みを試すためのものです。",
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

const dropped: BetaConcluded = {
  id: "old-list",
  name: "古い一覧",
  description: "セッションを古い形で並べる。",
  epic: "4rtofl/Gasho.Epic#200",
  judge: "4rtofl/Gasho.Epic#201",
  result: "plugin",
  reason: "使う人が限られるため、プラグインにした。",
  plugin: "old-list",
};

const info = (features: BetaFeature[], extra: Partial<BetaInfo> = {}): BetaInfo => ({ channel: "beta", features, concluded: [], ...extra });

test("the page says the Beta features it knows when it connects, and again on each connection", async () => {
  const hub = await connectHub();
  const said = hub.sent.find((m) => m.type === "features");
  expect(said).toMatchObject({ type: "features", features: ["machine.sessions"], beta: [...BETA_FEATURES] });
  expect(BETA_FEATURES).toContain("hello");
  hub.drop();
  const again = await hub.reopen();
  expect(again.find((m) => m.type === "features")).toMatchObject({ beta: [...BETA_FEATURES] });
});

function Probe() {
  return <p>{useBetaFeature("hello") ? "hello は有効" : "hello は無効"}</p>;
}

test("useBetaFeature follows what the Gasho server says, and is false while it says nothing", async () => {
  render(<Probe />);
  expect(screen.getByText("hello は無効")).toBeTruthy();
  const hub = await connectHub({ beta: info([hello({ enabled: false, missing: [{ part: "web", need: "1.43.0", reason: "undeclared" }] })]) });
  expect(screen.getByText("hello は無効")).toBeTruthy();
  await hub.say({ type: "beta", beta: info([hello()]) });
  expect(screen.getByText("hello は有効")).toBeTruthy();
  await hub.say({ type: "beta", beta: info([hello({ on: false, chosen: true, enabled: false })]) });
  expect(screen.getByText("hello は無効")).toBeTruthy();
});

test("a card's switch turns the feature On or Off with beta.set, and 既定に戻す sends null", async () => {
  const user = userEvent.setup();
  const hub = await connectHub({ beta: info([hello()]) });
  render(<BetaView />);
  const card = screen.getByRole("listitem", { name: "Beta 機能の試し" });
  expect(card.textContent).toContain("試用中");
  expect(card.textContent).toContain("有効");
  expect(card.textContent).toContain("要る部品：gasho-web 1.43.0 以上");
  expect(within(card).getByRole("link", { name: "4rtofl/Gasho.Epic#262" }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/262");
  expect(card.textContent).toContain("判定の Issue：まだありません");
  // The word of hello, at the top of the screen.
  expect(screen.getByRole("status").textContent).toContain("Beta 機能の試しが On です");

  await user.click(within(card).getByRole("switch", { name: "Beta 機能の試し を On にする" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "hello", on: false });
  await hub.answer({ ok: true });
  await hub.say({ type: "beta", beta: info([hello({ on: false, chosen: true, enabled: false })]) });
  expect(screen.queryByRole("status")).toBeNull();
  expect(within(card).getByRole("switch").getAttribute("aria-checked")).toBe("false");

  await user.click(within(card).getByRole("button", { name: "既定に戻す" }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "beta.set", id: "hello", on: null });
  await hub.answer({ ok: false, error: "この Beta 機能は、この Gasho サーバーの一覧にありません。" });
  expect(card.textContent).toContain("この Beta 機能は、この Gasho サーバーの一覧にありません。");
});

test("a feature whose parts are not there is not enabled, and its card says which parts are missing", async () => {
  await connectHub({
    beta: info([
      hello({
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
  const card = screen.getByRole("listitem", { name: "Beta 機能の試し" });
  expect(card.textContent).toContain("部品が足りないので、有効になっていません");
  expect(card.textContent).toContain("要る部品：gasho-web 1.43.0 以上、gasho-daemon 1.30.0 以上");
  const missing = within(card).getByRole("list", { name: "足りない部品" });
  expect(missing.textContent).toContain("gasho-web の更新が要ります（1.43.0 以上。今は 1.42.0）。");
  expect(missing.textContent).toContain("mac の gasho-daemon の更新が要ります（1.30.0 以上。今は 1.29.1）。");
  expect(screen.queryByRole("status")).toBeNull();
});

test("the features whose trial is over are listed with what became of them and why, a plugin with a link to the plugins", async () => {
  await connectHub({ beta: info([], { concluded: [dropped] }) });
  render(<BetaView />);
  expect(screen.getByRole("region", { name: "試している機能" }).textContent).toContain("今は、試している機能はありません。");
  const card = within(screen.getByRole("region", { name: "判定を終えた機能" })).getByRole("listitem", { name: "古い一覧" });
  expect(card.textContent).toContain("プラグインになった");
  expect(card.textContent).toContain("理由：使う人が限られるため、プラグインにした。");
  expect(within(card).getByRole("link", { name: "プラグインの画面を開く" }).getAttribute("href")).toBe("#/plugins");
  expect(within(card).getByRole("link", { name: "4rtofl/Gasho.Epic#201" }).getAttribute("href")).toBe("https://github.com/4rtofl/Gasho.Epic/issues/201");
});

test("the sidebar shows 「Beta 機能」 on the Beta channel only, and a Gasho server without them shows none", async () => {
  location.hash = "#/";
  render(<App />);
  const hub = await connectHub({ beta: info([hello()]) });
  expect(screen.getAllByText("Beta 機能").length).toBeGreaterThan(0);
  await hub.say({ type: "beta", beta: info([hello({ enabled: false })], { channel: "stable" }) });
  expect(screen.queryByText("Beta 機能")).toBeNull();
  await hub.say({ type: "beta", beta: info([hello()]) });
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
