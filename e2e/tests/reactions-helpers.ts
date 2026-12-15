// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the scenarios of the Reactions (4rtofl/Gasho.Epic#823, Beta feature reactions) share: the Beta feature turned On
// or Off for the page, and a gasho-daemon that runs the mocks of the agents (GASHO_MOCK_AGENTS, docs/mock-agents.md of
// 4rtofl/Gasho.Daemon), with its sample Reactions and their runs.
//
// gasho-hub enables reactions only for gasho-web and gasho-daemon 1.91.0 and later, and those built from source (as
// the tests run them) say an older version. So, as prompt-tools.spec.ts does, the test tells the page, in place of what
// gasho-hub tells of the Beta features, that reactions is enabled or not: the rest (the automations, the commands and
// the runs) is the real gasho-hub's and gasho-daemon's.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { BetaFeature, BetaInfo } from "@gasho/protocol";
import { type GashoHub, type RealDaemon, runsGo, runsRust } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";
import { CLIENT_SOCKET, onPhone } from "./screen.ts";

/** The working server's name, as the conversation's heading says it (「mac · Claude」). */
export const MACHINE = "mac";

/** The sample folder of the mocks (GASHO_MOCK_AGENTS_FOLDER), from HOME: where the sample Reactions run. */
export const SAMPLE_FOLDER = "work/mock";

/** The sample Reactions of the mocks (reactions.rs of 4rtofl/Gasho.Daemon), by their names. */
export const SAMPLES = {
  morning: "朝のまとめ",
  release: "リリースを見張る",
  night: "夜の片付け",
  comment: "コメントに返す",
  weekly: "weekly report",
  draft: "nightly-e2e",
} as const;

const feature = (enabled: boolean): BetaFeature => ({
  id: "reactions",
  name: "Reactions",
  description: "",
  epic: "4rtofl/Gasho.Epic#823",
  status: "trial",
  default: true,
  requires: {},
  on: enabled,
  chosen: !enabled,
  enabled,
  missing: [],
});

/** What the page is told of the Beta features: gasho-hub's, with reactions enabled or not. */
function withReactions(beta: BetaInfo | undefined, enabled: boolean): BetaInfo {
  const features = (beta?.features ?? []).filter((f) => f.id !== "reactions");
  return { channel: "beta", concluded: [], ...beta, features: [...features, feature(enabled)] };
}

export interface ReactionsBeta {
  /** Whether gasho-hub told the page of a working server that keeps the automations as Reactions (canReactions). */
  relayed(): boolean;
}

/**
 * Tells every page of the context, in place of what gasho-hub tells of the Beta features, that reactions is enabled or
 * not. Set before the page opens.
 */
export async function reactionsBeta(context: BrowserContext, enabled: boolean): Promise<ReactionsBeta> {
  let relayed = false;
  await context.routeWebSocket(CLIENT_SOCKET, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((text) => {
      if (typeof text !== "string") return ws.send(text);
      const m = JSON.parse(text) as { type: string; beta?: BetaInfo; machines?: { canReactions?: boolean }[]; machine?: { canReactions?: boolean } };
      if ([...(m.machines ?? []), ...(m.machine ? [m.machine] : [])].some((x) => x.canReactions === true)) relayed = true;
      if (m.type !== "snapshot" && m.type !== "beta") return ws.send(text);
      ws.send(JSON.stringify({ ...m, beta: withReactions(m.beta, enabled) }));
    });
  });
  return { relayed: () => relayed };
}

/**
 * Starts gasho-daemon with the mocks of the agents, as the working server MACHINE: the sample Reactions and their runs
 * are put back as it starts, and their conversations are the mock Claude's. The test is skipped unless gasho-hub and
 * gasho-daemon keep the Reactions (4rtofl/Gasho.Hub#248, 4rtofl/Gasho.Daemon#247 and after; the TypeScript ones never).
 */
export async function startMockDaemon(hub: GashoHub, name = MACHINE): Promise<RealDaemon> {
  test.skip(!runsGo("hub") || !runsRust("daemon"), "Reactions を扱う Go の gasho-hub と Rust の gasho-daemon（GASHO_E2E_HUB_BIN・GASHO_E2E_DAEMON_BIN）が要る");
  return hub.startDaemon({
    name,
    folders: [SAMPLE_FOLDER],
    env: {
      GASHO_MOCK_AGENTS: "1",
      GASHO_MOCK_AGENTS_FOLDER: `${hub.home}/${SAMPLE_FOLDER}`,
      // Its replies written soon: the tests wait for them.
      GASHO_MOCK_AGENTS_DELAY_MS: "10",
    },
  });
}

/**
 * Opens `path` of the screen once the working server is there, and skips the test unless gasho-hub relays the Reactions
 * (an older Go gasho-hub, of the hub-ref given to the workflow, does not tell canReactions).
 */
export async function openScreen(page: Page, beta: ReactionsBeta, path = "/"): Promise<void> {
  await page.goto(path);
  await expect.poll(() => beta.relayed(), { timeout: 20_000 }).toBe(true).catch(() => undefined);
  test.skip(!beta.relayed(), "Reactions を中継する gasho-hub（4rtofl/Gasho.Hub#248 から）が要る");
}

/** The sidebar's Reactions: its heading and AvatarStack (in the drawer on a phone, which this opens). */
export async function sidebarReactions(page: Page): Promise<Locator> {
  if (onPhone(page)) {
    const drawer = page.getByRole("dialog", { name: "サイドバー" });
    if (!(await drawer.isVisible())) await page.getByRole("button", { name: "サイドバーを開く" }).click();
    await expect(drawer).toBeVisible();
    return drawer;
  }
  return page.getByRole("complementary").filter({ has: page.getByRole("navigation", { name: "メニュー" }) });
}

/** The AvatarStack of the sidebar's Reactions. */
export const avatarStack = (sidebar: Locator) => sidebar.getByRole("group", { name: "Reactions" });

/** The avatar of a Reaction in the AvatarStack: its button, named 「<name> の会話を開く」. */
export const avatar = (sidebar: Locator, name: string) => avatarStack(sidebar).getByRole("button", { name: `${name} の会話を開く`, exact: true });

/** The list of the Reactions screen (on a phone, shown while no conversation is). */
export const reactionList = (page: Page) => page.getByRole("complementary", { name: "Reactions の一覧" });

/** A Reaction's row in the list, by its name (its dots add to what the row is called). */
export const reactionRow = (page: Page, name: string) =>
  reactionList(page)
    .getByRole("navigation", { name: "Reaction" })
    .getByRole("button")
    .filter({ has: page.getByText(name, { exact: true }) });

/**
 * The column on the right of the Reactions screen (the conversation or the records), or the screen of another page:
 * the innermost main, within the one of the whole screen.
 */
export const pane = (page: Page) => page.getByRole("main").filter({ hasNot: page.getByRole("main") });

/** The open conversation: the Reactions screen's column on the right, with the Reaction's heading. */
export const conversation = (page: Page) => pane(page).filter({ has: page.getByRole("heading", { level: 2 }) });

/** The conversation's chat box (its placeholder is the conversation's: 「いつ何をするかを書く」 for a draft's first). */
export const reactionChatBox = (page: Page) => pane(page).getByRole("textbox", { name: "メッセージ" });
