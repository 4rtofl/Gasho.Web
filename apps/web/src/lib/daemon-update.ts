// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Updating gasho-daemon from Gasho (daemon.update): what a working server's row says, and whether there is an update.
import type { DaemonUpdateStep, LatestVersions, MachineInfo } from "@gasho/protocol";

/**
 * The command that installs the latest gasho-daemon (the Rust one, 1.x) as a service: for one too old to say whether it
 * can be updated from Gasho, and for a TypeScript one (0.x), which cannot update itself to 1.x (npm has no 1.x).
 */
export const INSTALL_COMMAND = "curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh";
/** How long a restart may take before the row suggests looking at the working server's log. */
export const RESTART_SLOW_MS = 2 * 60_000;

export const STEP_LABEL: Record<DaemonUpdateStep, string> = {
  install: "新しいバージョンを取り込んでいます",
  check: "起動できるか確かめています",
  wait: "送るのを待っている入力を、送り終えるまで待っています",
  restart: "切り替えて、動かし直しています",
  trial: "新しいバージョンを確かめています",
};

/** A trial's length as the screen says it: in minutes when whole ones, else in seconds. */
export function trialLength(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000}分` : `${Math.round(ms / 1000)}秒`;
}

/** What a working server's row says while its new gasho-daemon is on trial: how long, when gasho-daemon says it. */
export function trialLabel(trialMs: number | undefined): string {
  const length = trialMs !== undefined ? `${trialLength(trialMs)}ほど。` : "";
  return `${STEP_LABEL.trial}（${length}起動できなければ、自動で前のバージョンに戻ります）`;
}

/** -1, 0 or 1 as `a` is older than, the same as, or newer than `b` (x.y.z; a missing part counts as 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/** The version a working server's gasho-daemon can be updated to now, if any. */
export function updateTo(m: MachineInfo, latest: LatestVersions | undefined): string | undefined {
  const to = latest?.daemon;
  const u = m.update;
  if (!to || !m.connected || !u?.canUpdate || (u.progress && u.progress.step !== "trial")) return undefined;
  if (needsReinstall(m, latest)) return undefined;
  return !m.daemonVersion || compareVersions(to, m.daemonVersion) > 0 ? to : undefined;
}

/**
 * Whether a working server runs a TypeScript gasho-daemon (0.x) while a Rust one (1.x and later) is the latest: it
 * updates itself from npm, which has no 1.x (it fails with ETARGET), so it is installed again with INSTALL_COMMAND.
 */
export function needsReinstall(m: MachineInfo, latest: LatestVersions | undefined): boolean {
  const to = latest?.daemon;
  return Boolean(to && m.daemonVersion && isRust(to) && !isRust(m.daemonVersion));
}

/**
 * The version the sidebar tells of (its 端末 badge): one to update to, unless gasho-daemon went back by itself from that
 * very version (it did not start; the row says why and still offers it).
 */
export function updateToTell(m: MachineInfo, latest: LatestVersions | undefined): string | undefined {
  const to = updateTo(m, latest);
  return to && m.update?.rolledBack?.from !== to ? to : undefined;
}

/** Whether a newer gasho-daemon is published than the one a working server runs (updatable from Gasho or not). */
export function newerPublished(m: MachineInfo, latest: LatestVersions | undefined): boolean {
  const to = latest?.daemon;
  return Boolean(to && m.daemonVersion && compareVersions(to, m.daemonVersion) > 0);
}

/** Where each program's Rust versions (1.x and later) are released; its TypeScript versions (0.x) are 4rtofl/Gasho's. */
const RUST_REPOSITORY = { daemon: "4rtofl/Gasho.Daemon", hub: "4rtofl/Gasho.Hub" } as const;

const isRust = (version: string) => (Number.parseInt(version.split(".")[0] ?? "", 10) || 0) >= 1;

/**
 * The changes between two versions of gasho-daemon (`daemon`) or of the Gasho server (`hub`), on GitHub: each release is
 * tagged <program>-v<version>, the TypeScript ones (0.x) in 4rtofl/Gasho and the Rust ones (1.x and later) in the
 * program's own repository. Between a TypeScript and a Rust version, which GitHub cannot compare (two repositories), the
 * newer one's release.
 */
export function releaseChangesUrl(program: keyof typeof RUST_REPOSITORY, from: string, to: string): string {
  const repository = (v: string) => (isRust(v) ? RUST_REPOSITORY[program] : "4rtofl/Gasho");
  const tag = (v: string) => `${program}-v${v}`;
  if (isRust(from) !== isRust(to)) {
    const newer = compareVersions(from, to) > 0 ? from : to;
    return `https://github.com/${repository(newer)}/releases/tag/${tag(newer)}`;
  }
  return `https://github.com/${repository(to)}/compare/${tag(from)}...${tag(to)}`;
}

/** The changes between two versions of gasho-daemon, on GitHub (releaseChangesUrl). */
export function changesUrl(from: string, to: string): string {
  return releaseChangesUrl("daemon", from, to);
}

/** What waits on a working server that an update would affect: inputs still to send, and permission requests. */
export function pendingWork(m: MachineInfo): { inputs: number; requests: number } {
  let inputs = 0;
  let requests = 0;
  for (const s of m.sessions) {
    inputs += s.pendingInputs ?? 0;
    // A question read from the session's screen ("question:…") is read again after the restart; a permission request
    // held through Claude Code's hook is not.
    requests += (s.permissionRequests ?? []).filter((r) => !r.id.startsWith("question:")).length;
  }
  return { inputs, requests };
}

/** How long 「すべて更新」 waits for one working server's update, or the Gasho server's, before going on to the next. */
export const UPDATE_ALL_WAIT_MS = 10 * 60_000;

/**
 * Where a working server's update stands, as 「すべて更新」 waits for it before the next (useDeviceUpdates): "running"
 * until it is done ("done": running the new version, on trial or past it), it failed without changing anything
 * ("failed", the row says why), or the working server is no longer registered ("gone"). `failedBefore` is the time of
 * the failure the row showed before the update was started; `seen` is whether its progress has been seen (the answer
 * to daemon.update may come before the working server's state says it started).
 */
export function updateOutcome(
  m: MachineInfo | undefined,
  version: string,
  failedBefore: number | undefined,
  seen: boolean,
): "running" | "done" | "failed" | "gone" {
  if (!m) return "gone";
  const u = m.update;
  if (!m.connected) return "running";
  if (u?.failed && u.failed.version === version && u.failed.at !== failedBefore) return "failed";
  const busy = u?.progress && u.progress.step !== "trial";
  if (busy) return "running";
  return seen || m.daemonVersion === version ? "done" : "running";
}
