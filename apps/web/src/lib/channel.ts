// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The release channel (4rtofl/Gasho.Epic#261): Beta, the latest releases (the default), or Stable, the set of them raised
// by hand (4rtofl/Gasho.Epic's stable.json). The Gasho server keeps it, the same for every browser, and looks the
// latest versions up on it; gasho-web looks its own up on it too. No version is taken back on Stable: a program newer
// than Stable's version stays as it is until Stable catches up, and an older version is never offered as an update
// (the rows offer one only when compareVersions(...) > 0). Going back by hand (「前の版に戻す」) works on either.
import type { LatestVersions, MachineInfo, ReleaseChannel, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import { compareVersions } from "./daemon-update.ts";

/** What a row says of a program newer than Stable's version. */
export const AHEAD_TEXT = "Stable が追いつくまで、今の版のままです。";

/** What the settings say before turning Beta Off (switching to Stable). */
export const STABLE_CONFIRM_LINES = [
  "Stable に切り替わります。",
  "バージョンは、Stable が追いつくまで今のままです。",
  "Beta 機能は Off になり、サイドバーの「Beta 機能」も消えます。",
];

/** The channel the Gasho server is on: undefined from an older one, which knows none (it is on Beta). */
export function channelOf(server: ServerInfo | undefined): ReleaseChannel | undefined {
  return server?.releaseChannel;
}

/** Whether the latest versions the Gasho server looked up are Stable's. */
export const latestOnStable = (latest: LatestVersions | undefined): boolean => latest?.channel === "stable";

/** On Stable: the Gasho server runs a newer version than Stable's. */
export function hubAhead(server: ServerInfo | undefined, latest: LatestVersions | undefined): boolean {
  if (!latestOnStable(latest) || !server) return false;
  if (latest?.hubAhead) return true;
  return Boolean(latest?.hub && compareVersions(server.version, latest.hub) > 0);
}

/** On Stable: the working server runs a newer gasho-daemon than Stable's. */
export function daemonAhead(m: MachineInfo, latest: LatestVersions | undefined): boolean {
  return Boolean(latestOnStable(latest) && latest?.daemon && m.daemonVersion && compareVersions(m.daemonVersion, latest.daemon) > 0);
}

/** On Stable: gasho-web runs a newer version than Stable's. */
export function webAhead(info: WebUpdateInfo | undefined): boolean {
  if (info?.channel !== "stable") return false;
  if (info.ahead) return true;
  return Boolean(info.latest && compareVersions(info.version, info.latest.version) > 0);
}
