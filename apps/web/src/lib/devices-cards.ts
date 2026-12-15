// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen (4rtofl/Gasho.Epic#337, views/devices-cards.tsx): where each part
// (the Gasho server, gasho-web, each working server's gasho-daemon) stands with its updates, the sentence at the top that
// says it of all of them at once, the mark at the right of each card, and the notes a card shows only when something is
// to be done about it (failed, went back by itself, not updatable from Gasho, not answering, not logged in). What the
// rows of the screen before it said (daemon-updates.tsx, web-update-row.tsx) is said here once, at the top.
import type { AgentKind, LatestVersions, MachineInfo, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import {
  AGENT_LOGIN_COMMAND,
  AGENT_NAME,
  AGENT_STATUS_LABEL,
  ANTIGRAVITY_HUB_VERSION,
  CODEX_CHECKED_VERSION,
  antigravityAbsence,
  codexOutdated,
} from "./agents.ts";
import { AHEAD_TEXT } from "./channel.ts";
import { compareVersions, INSTALL_COMMAND, needsReinstall, newerPublished, RESTART_SLOW_MS, STEP_LABEL, trialLength } from "./daemon-update.ts";
import { elapsedTime, relativeTime } from "./format.ts";
import { hubOrigin } from "./hub-url.ts";
import { HUB_INSTALL_COMMAND, HUB_RESTART_SLOW_MS, HUB_STEP_LABEL, hubNewerPublished } from "./server-update.ts";
import { WEB_INSTALL_COMMAND, WEB_RESTART_SLOW_MS, WEB_STEP_LABEL, webBusy, webNewerPublished } from "./web-update.ts";

/** The command that registers a working server with the code `code`, run on it. */
export const pairCommand = (code: string): string =>
  `curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh -s -- --server ${hubOrigin()} --code ${code}`;

/** How long the Gasho server's new version is on trial (it does not say; HUB_STEP_LABEL.trial tells of a minute). */
const HUB_TRIAL_MS = 60_000;

/** Where a part stands with its updates, as the sentence at the top and its card's mark tell of it. */
export interface Part {
  /** HUB_ITEM, WEB_ITEM, or a working server's id: as 「すべて更新」's items. */
  id: string;
  kind: "hub" | "web" | "machine";
  /** As the sentence at the top names it: 「Gasho サーバー」, 「Web」, or the working server's. */
  name: string;
  /** The version 「すべて更新」 updates it to (as the sidebar's badge counts it). */
  to?: string;
  /** An update under way, before its trial: its step as the screen says it, and how far it is (0 to 1). */
  updating?: { version: string; label: string; done: number };
  /** It does not answer: after its update's restart for too long ("restart"), or else ("down": gasho-web only). */
  lost?: "restart" | "down";
  /** Its new version, on trial since `at` for `ms` (when told); one that stops goes back to `previous` by itself. */
  trial?: { version: string; at: number; ms?: number; previous?: string };
  /** The version it could not be updated to and still does not run: its update failed, it went back by itself, or 「すべて更新」 gave up on it. */
  notUpdated?: { version?: string; how: "failed" | "rolledBack" | "run" };
  /** A newer version is published, which a command on its machine installs, not Gasho. */
  manual?: string;
  /** The version this tab updated it to, which it runs now. */
  updated?: string;
}

/** How far an update is at `step`, of the steps in their order (STEP_LABEL's and the others' keys are in it). */
const doneAt = (labels: Record<string, string>, step: string): number => {
  const steps = Object.keys(labels);
  return Math.max(0, steps.indexOf(step)) / steps.length;
};

/** Whether `version` is newer than the one running: the update to it is still to be done. */
const stillNewer = (version: string, running: string | undefined) => running === undefined || compareVersions(version, running) > 0;

/**
 * Whether a part 「すべて更新」 gave up on is still left behind: not once it runs the version this tab updated it to,
 * with none newer to update it to (the run stops waiting after a while, and the update may be done later).
 */
const behind = (o: { to?: string; started?: string }, running: string | undefined): boolean => o.to !== undefined || o.started !== running;

/** A working server's gasho-daemon. `to`: what 「すべて更新」 updates it to; `started`: what this tab updated it to; `failure`: why 「すべて更新」 gave up on it. */
export function machinePart(m: MachineInfo, o: { latest: LatestVersions | undefined; now: number; to?: string; started?: string; failure?: string }): Part {
  const u = m.update;
  const part: Part = { id: m.id, kind: "machine", name: m.name, to: o.to };
  const progress = u?.progress;
  if (progress && progress.step === "trial" && m.connected) {
    part.trial = { version: progress.version, at: progress.at, ms: u?.trialMs, previous: u?.previous };
  } else if (progress && (m.connected || progress.step === "restart")) {
    part.updating = { version: progress.version, label: STEP_LABEL[progress.step], done: doneAt(STEP_LABEL, progress.step) };
    if (!m.connected && o.now - progress.at > RESTART_SLOW_MS) part.lost = "restart";
  }
  if (m.connected && !part.updating) {
    const failed = u?.failed;
    if (o.failure && behind(o, m.daemonVersion)) part.notUpdated = { version: o.to, how: "run" };
    else if (failed && stillNewer(failed.version, m.daemonVersion)) part.notUpdated = { version: failed.version, how: "failed" };
    else if (u?.rolledBack && stillNewer(u.rolledBack.from, m.daemonVersion)) part.notUpdated = { version: u.rolledBack.from, how: "rolledBack" };
    if ((!u || needsReinstall(m, o.latest) || !u.canUpdate) && newerPublished(m, o.latest)) part.manual = o.latest?.daemon;
  }
  if (o.started !== undefined && o.started === m.daemonVersion && !part.updating) part.updated = o.started;
  return part;
}

/** The Gasho server, as machinePart. */
export function hubPart(
  server: ServerInfo | undefined,
  o: { connected: boolean; latest: LatestVersions | undefined; now: number; to?: string; started?: string; failure?: string },
): Part {
  const part: Part = { id: "gasho-hub", kind: "hub", name: "Gasho サーバー", to: o.to };
  const u = server?.update;
  const progress = u?.progress;
  if (progress && progress.step === "trial" && o.connected) {
    part.trial = { version: progress.version, at: progress.at, ms: HUB_TRIAL_MS, previous: u?.previous };
  } else if (progress && (o.connected || progress.step === "restart")) {
    part.updating = { version: progress.version, label: HUB_STEP_LABEL[progress.step], done: doneAt(HUB_STEP_LABEL, progress.step) };
    if (!o.connected && o.now - progress.at > HUB_RESTART_SLOW_MS) part.lost = "restart";
  }
  if (o.connected && server && u && !part.updating) {
    if (o.failure && behind(o, server.version)) part.notUpdated = { version: o.to, how: "run" };
    else if (u.failed && stillNewer(u.failed.version, server.version)) part.notUpdated = { version: u.failed.version, how: "failed" };
    else if (u.rolledBack && stillNewer(u.rolledBack.from, server.version)) part.notUpdated = { version: u.rolledBack.from, how: "rolledBack" };
    if (!u.canUpdate && hubNewerPublished(server, o.latest)) part.manual = o.latest?.hub;
  }
  if (o.started !== undefined && o.started === server?.version && !part.updating) part.updated = o.started;
  return part;
}

/** gasho-web, as machinePart. `unreachableSince`: since when it does not answer (useWebUpdate). */
export function webPart(
  info: WebUpdateInfo,
  o: { unreachableSince?: number; now: number; to?: string; started?: string; failure?: string },
): Part {
  const part: Part = { id: "gasho-web", kind: "web", name: "Web", to: o.to };
  const reachable = o.unreachableSince === undefined;
  const progress = info.progress;
  if (progress && progress.step === "trial" && reachable) {
    part.trial = { version: progress.version, at: progress.at, ms: info.trialMs, previous: info.previous };
  } else if (progress && (reachable || progress.step === "restart")) {
    part.updating = { version: progress.version, label: WEB_STEP_LABEL[progress.step], done: doneAt(WEB_STEP_LABEL, progress.step) };
    if (!reachable && o.now - Math.max(progress.at, o.unreachableSince ?? 0) > WEB_RESTART_SLOW_MS) part.lost = "restart";
  } else if (!reachable) {
    part.lost = "down";
  }
  if (reachable && !part.updating) {
    if (o.failure && behind(o, info.version)) part.notUpdated = { version: o.to, how: "run" };
    else if (info.failed && stillNewer(info.failed.version, info.version)) part.notUpdated = { version: info.failed.version, how: "failed" };
    else if (info.rolledBack && stillNewer(info.rolledBack.from, info.version)) part.notUpdated = { version: info.rolledBack.from, how: "rolledBack" };
    if (!info.canUpdate && webNewerPublished(info)) part.manual = info.latest?.version;
  }
  if (o.started !== undefined && o.started === info.version && !webBusy(info)) part.updated = o.started;
  return part;
}

/** The mark at the right of a card. */
export type Mark =
  | { kind: "busy"; label: string }
  | { kind: "waiting" }
  | { kind: "to"; version: string }
  | { kind: "done" }
  | { kind: "warn" }
  | { kind: "failed" };

/** A card's mark. `waiting`: 「すべて更新」 updates it after the one it updates now. */
export function markOf(part: Part, waiting: boolean): Mark | undefined {
  if (part.updating || part.lost === "restart") return { kind: "busy", label: "更新しています" };
  if (waiting) return { kind: "waiting" };
  if (part.trial) return { kind: "busy", label: "確かめています" };
  if (part.notUpdated) return part.notUpdated.how === "rolledBack" ? { kind: "warn" } : { kind: "failed" };
  if (part.to) return { kind: "to", version: part.to };
  if (part.updated) return { kind: "done" };
  return undefined;
}

/** The sentence at the top of the screen: what it says, its mark, and what it offers. */
export interface Summary {
  mark: "latest" | "done" | "up" | "busy" | "warn" | "off";
  title: string;
  sub?: string;
  /** How far the updates under way are (0 to 1): a bar under the sentence. */
  bar?: number;
  /** It offers 「すべて更新」, and the changes. */
  update: boolean;
  /** It offers 「今すぐ調べる」. */
  check: boolean;
}

/** 「すべて更新」's run: the one it updates now (its place, from 1, of `total`). */
export interface RunState {
  id: string;
  name: string;
  index: number;
  total: number;
}

/** An agent not logged in on a working server. */
export interface LoginProblem {
  agent: AgentKind;
  machine: string;
}

/** `name` and the words after it, with a space between when the name ends in Latin letters or digits (「Web を」). */
const then = (name: string, words: string): string => (/[A-Za-z0-9.)]$/.test(name) ? `${name} ${words}` : `${name}${words}`);

const highest = (versions: (string | undefined)[]): string | undefined =>
  versions.filter((v): v is string => v !== undefined).sort((a, b) => compareVersions(b, a))[0];

/** The parts as the sentence names them together: 「Gasho サーバー・Web・working server 2 台」. */
export function namesOf(parts: Part[]): string {
  const machines = parts.filter((p) => p.kind === "machine").length;
  return [
    ...parts.filter((p) => p.kind === "hub").map((p) => p.name),
    ...parts.filter((p) => p.kind === "web").map((p) => p.name),
    ...(machines > 0 ? [`working server ${machines} 台`] : []),
  ].join("・");
}

/**
 * The sentence at the top, of everything at once, the first of these that holds: 「すべて更新」 runs; a part does not
 * answer after its restart; an update runs; the Gasho server cannot be reached; a new version is on trial; a part could
 * not be updated; an agent is not logged in; the Gasho server cannot write its database; the latest versions are being
 * looked up; there are updates; ones to install by a command; this tab updated some; and else whether all are the
 * latest. The explanations the rows of the screen before said on each line (the trial, going back by itself) are said
 * here once.
 */
export function summarize(o: {
  parts: Part[];
  run?: RunState;
  connected: boolean;
  latest: LatestVersions | undefined;
  logins: LoginProblem[];
  dbFailing: boolean;
  /** On Stable, a part runs a newer version than Stable's. */
  ahead: boolean;
  /** The Gasho server's version. */
  version?: string;
  now: number;
}): Summary {
  const { parts, run, latest, now } = o;
  const idle = { update: false, check: false };
  if (run) {
    const part = parts.find((p) => p.id === run.id);
    const done = part?.updating ? part.updating.done : part?.trial ? 0.9 : 0;
    const label = part?.updating?.label ?? (part?.trial ? "新しいバージョンを確かめています" : undefined);
    return { ...idle, mark: "busy", title: `更新しています（${run.index}/${run.total}）`, sub: label ? `${run.name}：${label}` : run.name, bar: (run.index - 1 + done) / run.total };
  }
  const lost = parts.find((p) => p.lost);
  if (lost) {
    const restarted = lost.kind === "machine" ? "動かし直してから2分以上たちました" : "起動し直してから2分以上たちました";
    return { ...idle, mark: "warn", title: then(lost.name, "につながりません"), sub: lost.lost === "restart" ? restarted : undefined };
  }
  const updating = parts.find((p) => p.updating);
  if (updating?.updating) {
    const u = updating.updating;
    return { ...idle, mark: "busy", title: `${u.version} に更新しています`, sub: `${updating.name}：${u.label}`, bar: u.done };
  }
  if (!o.connected) return { ...idle, mark: "off", title: "Gasho サーバーにつながっていません", sub: "つながり直すと、今の状態を出します" };
  const trials = parts.flatMap((p) => (p.trial ? [p.trial] : []));
  if (trials.length > 0) {
    const [first] = trials;
    const ms = Math.max(...trials.map((t) => t.ms ?? 0));
    const previous = new Set(trials.map((t) => t.previous)).size === 1 ? first.previous : undefined;
    const length = ms > 0 ? `${trialLength(ms)}ほどで終わります。` : "";
    return {
      ...idle,
      mark: "busy",
      title: `${first.version} を確かめています`,
      sub: `${length}起動できないものは、自動で${previous ? ` ${previous} ` : "前のバージョン"}に戻ります。`,
      bar: first.ms ? Math.min(1, Math.max(0, (now - first.at) / first.ms)) : undefined,
    };
  }
  const count = parts.filter((p) => p.to).length;
  const notUpdated = parts.filter((p) => p.notUpdated);
  if (notUpdated.length > 0) {
    const version = highest(notUpdated.map((p) => p.notUpdated?.version));
    return {
      mark: "warn",
      title: version ? `${version} にできなかったものがあります` : "更新できなかったものがあります",
      sub: `${notUpdated.length} つは前のバージョンのままです`,
      update: count > 0,
      check: true,
    };
  }
  if (o.logins.length > 0) {
    const [first] = o.logins;
    const name = AGENT_NAME[first.agent];
    return { mark: "warn", title: `${name} にログインしていません`, sub: `${first.machine} で ${name} を使えません`, update: count > 0, check: true };
  }
  if (o.dbFailing) {
    return { mark: "warn", title: "Gasho サーバーがデータベースに書き込めていません", sub: "そのあいだのイベント・通知・操作の記録は残りません", update: count > 0, check: true };
  }
  if (latest?.checking) return { mark: "busy", title: "最新のバージョンを調べています", update: false, check: true };
  const manual = parts.filter((p) => p.manual);
  const manualSub = manual.length > 0 ? then(namesOf(manual), "は、そのマシンでコマンドを実行して更新します") : undefined;
  if (count > 0) {
    const updatable = parts.filter((p) => p.to);
    return { mark: "up", title: `${highest(updatable.map((p) => p.to))} が出ています`, sub: manualSub ?? then(namesOf(updatable), "を更新できます"), update: true, check: true };
  }
  if (manual.length > 0) return { mark: "up", title: `${highest(manual.map((p) => p.manual))} が出ています`, sub: manualSub, update: false, check: true };
  const updated = parts.filter((p) => p.updated);
  if (updated.length > 0) return { mark: "done", title: `${highest(updated.map((p) => p.updated))} に更新しました`, sub: namesOf(updated), update: false, check: true };
  if (!latest) return { mark: "latest", title: "この Gasho サーバーは、最新のバージョンを調べていません", update: false, check: false };
  if (latest.error) return { mark: "warn", title: "最新のバージョンを調べられませんでした", sub: latest.error, update: false, check: true };
  if (!latest.daemon && !latest.hub) return { mark: "latest", title: "最新のバージョンは、まだわかりません", sub: latest.hubError, update: false, check: true };
  const checked = `${relativeTime(latest.checkedAt, now)}に調べました`;
  if (o.ahead) return { mark: "latest", title: "更新はありません", sub: `${AHEAD_TEXT}${checked}`, update: false, check: true };
  return {
    mark: "latest",
    title: "すべて最新です",
    sub: latest.hubError ?? [o.version, checked].filter(Boolean).join("・"),
    update: false,
    check: true,
  };
}

/** A note on a card: what went wrong or is to be done, its details (an error), and the command to run. */
export interface CardNote {
  tone: "muted" | "warn" | "error";
  text: string;
  detail?: string;
  command?: string;
}

const failedNote = (f: { version: string; error: string; at: number }, now: number): CardNote => ({
  tone: "error",
  text: `${f.version} への更新に失敗しました（${relativeTime(f.at, now)}）。何も変えていません。`,
  detail: f.error || undefined,
});

const rolledBackNote = (r: { from: string; to: string; error?: string; at: number }, now: number): CardNote => ({
  tone: "warn",
  text: `${r.from} が起動しなかったので、${r.to} に自動で戻しました（${relativeTime(r.at, now)}）。`,
  detail: r.error || undefined,
});

/** What a working server's card says: only when it does not answer, cannot be updated from Gasho, failed or went back by itself. */
export function machineNotes(m: MachineInfo, o: { latest: LatestVersions | undefined; now: number; lost: boolean; failure?: string }): CardNote[] {
  const u = m.update;
  const notes: CardNote[] = [];
  if (o.lost) {
    notes.push({
      tone: "warn",
      text: "動かし直してから2分以上たっても、つながりません。working server のログを見てください。",
      detail: "Ubuntu：journalctl --user -u gasho-daemon、Mac：~/Library/Logs/gasho-daemon.log",
    });
  }
  const busy = u?.progress && u.progress.step !== "trial";
  if (m.connected && !busy) {
    if (!u) {
      notes.push({ tone: "muted", text: "このバージョンは Gasho から更新できません。一度このコマンドで更新すると、次から Gasho で更新できます。", command: INSTALL_COMMAND });
    } else if (needsReinstall(m, o.latest)) {
      notes.push({
        tone: "muted",
        text: `このバージョンは Gasho から ${o.latest?.daemon} に更新できません。一度このコマンドで更新すると、次から Gasho で更新できます。`,
        command: INSTALL_COMMAND,
      });
    } else if (!u.canUpdate) {
      notes.push({ tone: "muted", text: u.reason ?? "Gasho からは更新できません。", command: u.command });
    }
  }
  if (m.connected && u?.rolledBack) notes.push(rolledBackNote(u.rolledBack, o.now));
  if (m.connected && u?.failed && !busy) notes.push(failedNote(u.failed, o.now));
  if (o.failure) notes.push({ tone: "error", text: o.failure });
  return notes;
}

/** What the Gasho server's card says, as machineNotes; and when it cannot write its database. */
export function hubNotes(server: ServerInfo | undefined, o: { connected: boolean; now: number; lost: boolean; failure?: string }): CardNote[] {
  const u = server?.update;
  const notes: CardNote[] = [];
  if (o.lost) {
    notes.push({
      tone: "warn",
      text: "起動し直してから2分以上たっても、つながりません。Gasho サーバーのマシンでログを見てください。",
      detail: "Ubuntu：journalctl --user -u gasho-hub、Mac：~/Library/Logs/gasho-hub.log",
    });
  }
  if (!o.connected) return notes;
  const busy = u?.progress && u.progress.step !== "trial";
  if (!server) {
    notes.push({ tone: "muted", text: "このバージョンは Gasho から更新できません。一度このコマンドを実行すると、次から Gasho で更新できます。", command: HUB_INSTALL_COMMAND });
  } else if (!u?.canUpdate && !busy) {
    notes.push({ tone: "muted", text: u?.reason ?? "Gasho からは更新できません。", command: u?.command });
  }
  if (u?.rolledBack) notes.push(rolledBackNote(u.rolledBack, o.now));
  if (u?.failed && !busy) notes.push(failedNote(u.failed, o.now));
  if (server?.dbWriteFailed) {
    const f = server.dbWriteFailed;
    notes.push({
      tone: "error",
      text: `データベース（hub.db）に書き込めていません（${elapsedTime(f.since, o.now)}前から。最後の失敗は${relativeTime(f.at, o.now)}）。画面の更新と操作は続きますが、そのあいだのイベント・通知・操作の記録は残りません。Gasho サーバーのマシンのディスクの空きと、hub.db に書き込めるかを確かめてください。`,
      detail: f.error || undefined,
    });
  }
  if (o.failure) notes.push({ tone: "error", text: o.failure });
  return notes;
}

/** What gasho-web's card says, as machineNotes; and when its latest needs a newer Gasho server, or could not be looked up. */
export function webNotes(info: WebUpdateInfo, o: { unreachableSince?: number; now: number; lost: boolean; failure?: string }): CardNote[] {
  const notes: CardNote[] = [];
  const reachable = o.unreachableSince === undefined;
  if (o.lost) {
    notes.push({
      tone: "warn",
      text: "起動し直してから2分以上たっても、答えがありません。gasho-web のマシンでログを見てください。",
      detail: "Ubuntu：journalctl --user -u gasho-web、Mac：~/Library/Logs/gasho-web.log",
    });
  } else if (!reachable && !info.progress) {
    notes.push({ tone: "warn", text: "Web（gasho-web）につながりません。" });
  }
  if (!reachable) return notes;
  const busy = webBusy(info);
  if (!info.canUpdate && !busy) notes.push({ tone: "muted", text: info.reason ?? "Gasho からは更新できません。", command: info.command ?? WEB_INSTALL_COMMAND });
  // The latest needs a newer gasho-hub: the Gasho server first.
  if (info.canUpdate && info.blocked && webNewerPublished(info)) notes.push({ tone: "warn", text: `${info.latest?.version} が公開されています。${info.blocked}` });
  if (info.latestError) notes.push({ tone: "muted", text: info.latestError });
  if (info.rolledBack) notes.push(rolledBackNote(info.rolledBack, o.now));
  if (info.failed && !busy) notes.push(failedNote(info.failed, o.now));
  if (o.failure) notes.push({ tone: "error", text: o.failure });
  return notes;
}

/** A line of a working server's card for an agent: its version, and a short note and a command only when it has a problem. */
export interface AgentLine {
  agent: AgentKind;
  name: string;
  version?: string;
  /** "ok": it can be used; "problem": it cannot be, or is older than Gasho was checked with; "absent": it is not there. */
  state: "ok" | "problem" | "absent";
  note?: string;
  command?: string;
}

/** The agents of a connected working server, a line each, as the screen before said them (daemon-updates.tsx's AgentState). */
export function agentLines(m: MachineInfo, server: Pick<ServerInfo, "version"> | undefined): AgentLine[] {
  if (!m.connected) return [];
  const lines: AgentLine[] = [];
  for (const agent of ["claude", "codex", "antigravity"] as const) {
    const info = m.agents?.[agent];
    if (!info) continue;
    const line: AgentLine = { agent, name: AGENT_NAME[agent], version: info.version, state: "ok" };
    if (info.status !== "available") {
      line.state = "problem";
      line.note = AGENT_STATUS_LABEL[info.status];
      if (info.status === "loginRequired") line.command = AGENT_LOGIN_COMMAND[agent];
    } else if (agent === "codex" && codexOutdated(info)) {
      line.state = "problem";
      line.note = `Gasho で確かめた ${CODEX_CHECKED_VERSION} より古い版`;
    }
    lines.push(line);
  }
  const absent = antigravityAbsence(m, server);
  if (absent) {
    lines.push({
      agent: "antigravity",
      name: AGENT_NAME.antigravity,
      state: "absent",
      note: absent === "agy" ? "agy が見つかりません（PATH に置くか、GASHO_AGY_BIN で指します）" : `Gasho サーバーを ${ANTIGRAVITY_HUB_VERSION} 以降に更新すると使えます`,
    });
  }
  return lines;
}

/** The agents not logged in on the connected working servers, as the sentence at the top tells of the first. */
export function loginProblems(machines: readonly MachineInfo[]): LoginProblem[] {
  return machines.flatMap((m) =>
    m.connected ? (["claude", "codex", "antigravity"] as const).filter((a) => m.agents?.[a]?.status === "loginRequired").map((agent) => ({ agent, machine: m.name })) : [],
  );
}
