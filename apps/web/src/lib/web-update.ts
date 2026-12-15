// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-web, which serves the screen, updated from the 端末 screen as the Gasho server is (server-update.ts): its
// version, the latest release, the steps of an update while it runs, going back by itself and 「前の版に戻す」. gasho-web
// answers /web/update itself, on the page's own origin; a page that gasho-hub serves gets 404 there and shows no row.
import type { CommandResult, WebUpdateInfo, WebUpdateStep } from "@gasho/protocol";
import { compareVersions } from "./daemon-update.ts";

/** What makes gasho-web updatable from Gasho, when it was started otherwise. */
export const WEB_INSTALL_COMMAND = "curl -fsSL https://gasho.4rtofl.org/web/install.sh | sh";

export const WEB_STEP_LABEL: Record<WebUpdateStep, string> = {
  install: "新しいバージョンを取り込んでいます",
  check: "起動できるかを確かめています",
  restart: "切り替えて、起動し直しています",
  trial: "新しいバージョンを確かめています（1分ほど。起動できなければ、自動で前のバージョンに戻ります）",
};

/** How often the 端末 screen reads /web/update again: while an update runs, and otherwise. */
export const WEB_POLL_BUSY_MS = 2000;
export const WEB_POLL_MS = 15_000;
/** How long gasho-web may take to answer again after it restarted before the row says to look at its log. */
export const WEB_RESTART_SLOW_MS = 2 * 60_000;

/** An update under way, before its trial. */
export function webBusy(info: WebUpdateInfo | undefined): boolean {
  return Boolean(info?.progress && info.progress.step !== "trial");
}

/** The version gasho-web can be updated to now, if any (not one that needs a newer gasho-hub: `blocked` says so). */
export function webUpdateTo(info: WebUpdateInfo | undefined): string | undefined {
  const to = info?.latest?.version;
  if (!to || !info.canUpdate || info.blocked || webBusy(info)) return undefined;
  return compareVersions(to, info.version) > 0 ? to : undefined;
}

/**
 * The version 「すべて更新」 updates gasho-web to, if any: webUpdateTo's, or, when it updates the Gasho server first
 * (`hubFirst`), the latest that needs a newer gasho-hub (`blocked` is read again once the Gasho server is updated). Not
 * one it went back from by itself (the row still offers it), as the sidebar's badge does for the Gasho server.
 */
export function webUpdateAllTo(info: WebUpdateInfo | undefined, hubFirst: boolean): string | undefined {
  const to = info?.latest?.version;
  if (!to || !info.canUpdate || (info.blocked && !hubFirst) || webBusy(info) || info.rolledBack?.from === to) return undefined;
  return compareVersions(to, info.version) > 0 ? to : undefined;
}

/** Whether a newer gasho-web is published than the one running (updatable from Gasho or not). */
export function webNewerPublished(info: WebUpdateInfo | undefined): boolean {
  const to = info?.latest?.version;
  return Boolean(to && info && compareVersions(to, info.version) > 0);
}

/** The version 「前の版に戻す」 goes back to, if any: not while an update runs, nor the one 「更新」 offers already. */
export function webGoBackTo(info: WebUpdateInfo | undefined): string | undefined {
  if (!info?.canUpdate || webBusy(info) || !info.previous) return undefined;
  return info.previous === webUpdateTo(info) ? undefined : info.previous;
}

/** The changes between two versions of gasho-web, on GitHub (its releases are tagged web-v<version>). */
export function webChangesUrl(from: string, to: string): string {
  return `https://github.com/4rtofl/Gasho.Web/compare/web-v${from}...web-v${to}`;
}

/** What GET /web/update answered: gasho-web's state, none (gasho-hub serves the page), or why it could not be read. */
export type WebUpdateRead = { kind: "info"; info: WebUpdateInfo } | { kind: "none" } | { kind: "error"; error: string };

function errorOf(data: unknown): string | undefined {
  const e = typeof data === "object" && data !== null ? (data as { error?: unknown }).error : undefined;
  return typeof e === "string" && e ? e : undefined;
}

function parse(text: string): unknown {
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether `data` is gasho-web's state, enough for the row to draw it. */
function isInfo(data: unknown): data is WebUpdateInfo {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Partial<WebUpdateInfo>;
  return typeof d.version === "string" && typeof d.canUpdate === "boolean";
}

/** Reads gasho-web's state (GET /web/update, on the page's own origin). */
export async function readWebUpdate(fetcher: typeof fetch = fetch): Promise<WebUpdateRead> {
  let res: Response;
  try {
    res = await fetcher("/web/update", { cache: "no-store", credentials: "same-origin" });
  } catch {
    return { kind: "error", error: "Web（gasho-web）につながりません。" };
  }
  const data = parse(await res.text().catch(() => ""));
  // gasho-hub serves the page (it has no /web/update), or a gasho-web from before updates from Gasho.
  if (res.status === 404) return { kind: "none" };
  if (!res.ok) return { kind: "error", error: errorOf(data) ?? `Web（gasho-web）の状態を読めませんでした（${res.status}）。` };
  // A gasho-hub that answers any path with the page.
  if (!isInfo(data)) return { kind: "none" };
  return { kind: "info", info: data };
}

/** Asks gasho-web to update to (or go back to) `version` (POST /web/update). */
export async function startWebUpdate(version: string, fetcher: typeof fetch = fetch): Promise<CommandResult> {
  let res: Response;
  try {
    res = await fetcher("/web/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version }),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "Web（gasho-web）につながりません。" };
  }
  const data = parse(await res.text().catch(() => ""));
  if (typeof data === "object" && data !== null && typeof (data as { ok?: unknown }).ok === "boolean") return data as CommandResult;
  return { ok: false, error: errorOf(data) ?? `更新を始められませんでした（${res.status}）。` };
}
