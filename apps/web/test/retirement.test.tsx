// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The notice that Gasho.Web is retired (4rtofl/Gasho.Epic#1020): at the top of the screen until it is closed, and in
// the settings after that. What it says to run is what README.md says.
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { RETIREMENT_CLOSED_KEY, STOP_COMMANDS } from "@/lib/retirement";
import { setSettingsQuery } from "@/lib/settings-categories";
import { connectHub, machine, session } from "./hub";

const notice = () => screen.queryByRole("region", { name: "Gasho.Web の終了のお知らせ" });
const APPS = ["gasho-gpui-darwin-arm64.zip", "gasho-gpui-windows-x64.zip", "gasho-gpui-linux-x64.tar.gz"];

const NO_WAY_BACK = "Gasho サーバーを 1.128.0 以前の版に戻せなくなります";

/** The guide's links to the apps, how to connect, and the commands that stop gasho-web, all in `at`. */
function expectGuide(at: HTMLElement): void {
  const links = within(at)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));
  for (const file of APPS) expect(links).toContain(`https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/${file}`);
  expect(at.textContent).toContain("Gasho Canary");
  expect(at.textContent).toContain("スマートフォン用のアプリは、まだ配っていません");
  // The Gasho server the app is told.
  expect(at.textContent).toContain(location.origin);
  const commands = within(at)
    .getAllByTitle("コピー")
    .map((b) => b.textContent);
  expect(commands).toEqual([STOP_COMMANDS.linux, STOP_COMMANDS.mac]);
  // gasho-hub is updated first: it takes over 7740, where working servers and apps may be registered. web.env stays.
  const text = at.textContent ?? "";
  expect(text).toContain("先に Gasho サーバーを最新の版に更新");
  expect(text.indexOf("先に Gasho サーバーを最新の版に更新")).toBeLessThan(text.indexOf(STOP_COMMANDS.linux));
  // Without gasho-web's files, gasho-hub cannot go back to a version that needs it: said before the commands.
  expect(text).toContain(NO_WAY_BACK);
  expect(text.indexOf(NO_WAY_BACK)).toBeLessThan(text.indexOf(STOP_COMMANDS.linux));
  for (const command of Object.values(STOP_COMMANDS)) expect(command).not.toContain("web.env");
}

afterEach(() => {
  vi.unstubAllGlobals();
  setSettingsQuery("");
});

test("the notice opens with the screen; closed, it does not come back, and the settings still have the guide", async () => {
  const user = userEvent.setup();
  location.hash = "#/";
  render(<App />);
  await connectHub({ machines: [machine("m1", [session("s1")])] });
  const shown = notice();
  expect(shown?.textContent).toContain("Gasho.Web は、この版で終わります");
  expect(shown?.textContent).toContain("Gasho Canary");

  await user.click(within(shown!).getByRole("button", { name: "閉じる" }));
  expect(notice()).toBeNull();
  expect(localStorage.getItem(RETIREMENT_CLOSED_KEY)).toBe("1");

  // Opened again: still closed.
  cleanup();
  render(<App />);
  expect(notice()).toBeNull();

  await user.click(within(screen.getByRole("navigation", { name: "メニュー" })).getByRole("button", { name: "設定" }));
  await user.click(within(screen.getByRole("navigation", { name: "メニュー" })).getByRole("button", { name: /^Gasho\.Web の終了/ }));
  expect(location.hash).toBe("#/settings/retirement");
  expect(screen.getByRole("heading", { level: 1, name: "Gasho.Web の終了" })).toBeTruthy();
  expectGuide(screen.getByRole("main"));
});

test("「移り方を見る」 opens the guide in the notice, and folds it again; the screen under it stays", async () => {
  localStorage.removeItem(RETIREMENT_CLOSED_KEY);
  vi.resetModules();
  const user = userEvent.setup();
  location.hash = "#/";
  const { App: Fresh } = await import("@/App");
  const hub = await import("./hub");
  render(<Fresh />);
  await hub.connectHub({ machines: [hub.machine("m1", [hub.session("s1")])] });
  const shown = notice()!;
  expect(within(shown).queryAllByRole("link")).toEqual([]);

  await user.click(within(shown).getByRole("button", { name: "移り方を見る" }));
  expectGuide(shown);
  expect(screen.getByRole("main")).toBeTruthy();
  await user.click(within(shown).getByRole("button", { name: "移り方をたたむ" }));
  expect(within(shown).queryAllByRole("link")).toEqual([]);

  // Its button to the 端末 screen folds it, so that it does not cover the screen it opened.
  await user.click(within(shown).getByRole("button", { name: "移り方を見る" }));
  await user.click(within(shown).getAllByRole("button", { name: "「端末」の画面" })[0]!);
  expect(location.hash).toBe("#/devices");
  expect(within(shown).queryAllByRole("link")).toEqual([]);
});

test("the commands that stop gasho-web are README.md's", () => {
  const readme = readFileSync(path.join(import.meta.dirname, "../../../README.md"), "utf8");
  const section = /^## gasho-web の止め方\n([\s\S]*?)(?=^## )/m.exec(readme)?.[1] ?? "";
  const block = (system: string) => new RegExp(`^### ${system}\\n[\\s\\S]*?^\`\`\`sh\\n([\\s\\S]*?)\\n\`\`\`$`, "m").exec(section)?.[1];
  expect(block("Linux")).toBe(STOP_COMMANDS.linux);
  expect(block("Mac")).toBe(STOP_COMMANDS.mac);
  expect(section).toContain("1.128.0 以前の版に戻せなくなります");
});

test("README.md begins by saying that it is a record, and where the screen and the issues went", () => {
  const read = (file: string) => readFileSync(path.join(import.meta.dirname, "../../..", file), "utf8");
  for (const [file, record] of [
    ["README.md", "**記録用のリポジトリで、今は使いません。**"],
    ["README.en.md", "**This repository is kept as a record and is no longer in use.**"],
  ] as const) {
    // What comes before the first section.
    const head = read(file).split(/^## /m)[0]!;
    expect(head).toContain(record);
    expect(head).toContain("Gasho Canary");
    expect(head).toContain("(https://github.com/4rtofl/Gasho.GPUI)");
    expect(head).toContain("(https://github.com/4rtofl/Gasho.Epic/issues)");
  }
});
