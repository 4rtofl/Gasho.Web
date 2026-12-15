// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Gasho server itself (ServerInfo): updating it from Gasho (hub.update), and what a page does once the Gasho server
// serves another build of the screen than its own (after an update, or a clone's npm run web:build): it reloads, unless
// something not sent or not saved is being written in it, which reloading would lose; then a band says so.
import type { HubUpdateStep, LatestVersions, ServerInfo } from "@gasho/protocol";
import { compareVersions, releaseChangesUrl } from "./daemon-update.ts";

/** What makes the Gasho server updatable from Gasho, when it was started otherwise. */
export const HUB_INSTALL_COMMAND = "npx @4rtofl/gasho-hub@latest service install";

/** How long the Gasho server's restart may take before the 端末 screen suggests looking at its log. */
export const HUB_RESTART_SLOW_MS = 2 * 60_000;

export const HUB_STEP_LABEL: Record<HubUpdateStep, string> = {
  install: "新しいバージョンを取り込んでいます",
  check: "起動できるか、データベースを開けるかを確かめています",
  drain: "処理中の命令が終わるのを待っています",
  restart: "切り替えて、起動し直しています",
  trial: "新しいバージョンを確かめています（1分ほど。起動できなければ、自動で前のバージョンに戻ります）",
};

/** The version the Gasho server can be updated to now, if any. */
export function hubUpdateTo(server: ServerInfo | undefined, latest: LatestVersions | undefined): string | undefined {
  const to = latest?.hub;
  const u = server?.update;
  if (!to || !server || !u?.canUpdate || (u.progress && u.progress.step !== "trial")) return undefined;
  return compareVersions(to, server.version) > 0 ? to : undefined;
}

/**
 * The version the sidebar tells of (its 端末 badge): one to update to, unless the Gasho server went back by itself from
 * that very version (it did not start; the row says why and still offers it).
 */
export function hubUpdateToTell(server: ServerInfo | undefined, latest: LatestVersions | undefined): string | undefined {
  const to = hubUpdateTo(server, latest);
  return to && server?.update.rolledBack?.from !== to ? to : undefined;
}

/**
 * Where the Gasho server's update stands, as 「すべて更新」 waits for it before Web: "running" while the page is not
 * connected to it and while the update runs, its trial included (Web's new version may need the new version's protocol,
 * which going back by itself would take away again); "done" once it runs `version` past its trial; "failed" when it
 * failed or went back by itself (the row says why). `before` is the times of the failure and of the going back the row
 * showed when the update was started.
 */
export function hubUpdateOutcome(
  server: ServerInfo | undefined,
  connected: boolean,
  version: string,
  before: { failed?: number; rolledBack?: number },
): "running" | "done" | "failed" {
  const u = server?.update;
  if (!connected || !server || !u) return "running";
  if (u.failed?.version === version && u.failed.at !== before.failed) return "failed";
  if (u.rolledBack?.from === version && u.rolledBack.at !== before.rolledBack) return "failed";
  if (u.progress) return "running";
  return server.version === version ? "done" : "running";
}

/** Whether a newer Gasho server is published than the one running (updatable from Gasho or not). */
export function hubNewerPublished(server: ServerInfo | undefined, latest: LatestVersions | undefined): boolean {
  const to = latest?.hub;
  return Boolean(to && server && compareVersions(to, server.version) > 0);
}

/** The changes between two versions of the Gasho server, on GitHub (releaseChangesUrl). */
export function hubChangesUrl(from: string, to: string): string {
  return releaseChangesUrl("hub", from, to);
}

/** Whether this page (of build `own`) is out of date: the Gasho server serves another build. Never under the dev server. */
export function outOfDate(server: ServerInfo | undefined, own: string): boolean {
  return own !== "dev" && server?.web !== undefined && server.web !== own;
}

/** The last reload made by itself for a build (kept per tab), so that a page that keeps being out of date does not loop. */
export interface AutoReload {
  build: string;
  at: number;
}

/** How soon a page reloads itself again for the same build. */
export const RELOAD_AGAIN_MS = 60_000;

/**
 * What an out-of-date page does: reloads itself, or (something is being written in it, or it reloaded itself for this
 * build a moment ago) shows the band, whose button reloads it.
 */
export function onOutOfDate(o: { build: string; busy: boolean; last: AutoReload | undefined; now: number }): "reload" | "band" {
  if (o.busy) return "band";
  if (o.last && o.last.build === o.build && o.now - o.last.at < RELOAD_AGAIN_MS) return "band";
  return "reload";
}
