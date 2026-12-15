// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A part of the screen that throws while drawing, or data the screen cannot draw, leaves the rest of the screen usable
// (4rtofl/Gasho.Epic#46).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SessionInfo } from "@gasho/protocol";
import type { ReactNode } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "@/App";
import { ErrorBoundary, ScreenError } from "@/components/error-boundary";
import { Sidebar } from "@/components/ui/sidebar";
import { connectHub, machine, session } from "./hub";

const broken = vi.hoisted(() => ({ home: false }));
vi.mock("@/views/home", async (original) => {
  const actual = await original<typeof import("@/views/home")>();
  return {
    ...actual,
    HomeView: () => {
      if (broken.home) throw new Error("ホームを描けません");
      return <actual.HomeView />;
    },
  };
});

function Throws({ message }: { message: string }): never {
  throw new Error(message);
}

beforeEach(() => {
  broken.home = false;
  history.replaceState(null, "", "/");
  // React reports each error a boundary caught.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("the whole screen that throws while drawing says what went wrong, with a button that reloads the page", async () => {
  const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
  render(
    <ErrorBoundary fallback={(error) => <ScreenError error={error} />}>
      <Throws message="壊れました" />
    </ErrorBoundary>,
  );
  const alert = screen.getByRole("alert");
  expect(within(alert).getByText("画面を表示できません")).toBeTruthy();
  expect(within(alert).getByText("壊れました")).toBeTruthy();
  await userEvent.setup().click(within(alert).getByRole("button", { name: "読み込み直す" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

test("the sidebar that throws while drawing says so in its place, the rest is drawn, and it is drawn again once another item is active", () => {
  const sidebar = (active: string, icon: ReactNode) => (
    <>
      <Sidebar sections={[{ items: [{ id: "a", label: "項目", icon }] }]} activeId={active} onActiveChange={() => {}} />
      <main>本文</main>
    </>
  );
  const { rerender } = render(sidebar("a", <Throws message="項目を描けません" />));
  expect(screen.getByText("サイドバーを表示できません")).toBeTruthy();
  expect(screen.getByText("項目を描けません")).toBeTruthy();
  expect(screen.getByText("本文")).toBeTruthy();

  rerender(sidebar("b", null));
  expect(screen.queryByText("サイドバーを表示できません")).toBeNull();
  expect(screen.getByText("項目")).toBeTruthy();
});

test("the main screen that throws while drawing says so in its place, the sidebar is used to open another, and it can be drawn again", async () => {
  const user = userEvent.setup();
  broken.home = true;
  render(<App />);
  await connectHub({ machines: [machine("m1", [session("s1", { worktree: { path: "/w/a", repo: "/w/main", branch: "fix" } })])] });
  const alert = screen.getByRole("alert");
  expect(within(alert).getByText("この画面を表示できません")).toBeTruthy();
  expect(within(alert).getByText("ホームを描けません")).toBeTruthy();
  expect(screen.getAllByText("fix").length).toBeGreaterThan(0);

  await user.click(screen.getAllByText("プラグイン")[0]!);
  expect(screen.queryByText("この画面を表示できません")).toBeNull();

  await user.click(screen.getAllByText("ホーム")[0]!);
  expect(screen.getByText("この画面を表示できません")).toBeTruthy();
  broken.home = false;
  await user.click(screen.getByRole("button", { name: "もう一度" }));
  expect(screen.queryByText("この画面を表示できません")).toBeNull();
});

test("a session whose worktree does not say its repository is listed by its folder, and the rest of the screen is drawn", async () => {
  render(<App />);
  const noRepo = { path: "/w/broken-tree" } as SessionInfo["worktree"];
  await connectHub({
    machines: [
      machine("m1", [session("s1", { worktree: { path: "/w/a", repo: "/w/main", branch: "fix" } }), session("s2", { cwd: "/w/broken-tree", worktree: noRepo })]),
    ],
  });
  expect(screen.getAllByText("fix").length).toBeGreaterThan(0);
  expect(screen.getAllByText("broken-tree").length).toBeGreaterThan(0);
  expect(screen.queryByRole("alert")).toBeNull();
});
