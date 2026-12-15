// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The words the screen uses for Senjus (gasho-senju, the Beta feature senju, 4rtofl/Gasho.Epic#782): the levels of a
// session's screen tools, a Senju's policy, its desktop, and how it stands. Gasho.GPUI and Gasho.Mobile use the same
// words.
import type { MachineInfo, ScreenGrant, ScreenLevel, ScreenSession, SenjuInfo, SenjuPlatform, SenjuPolicy } from "@gasho/protocol";
import { sessionLabel } from "./format";

/** A level, as a question, a grant and the grant dialog say it. */
export const LEVEL_TEXT: Record<ScreenLevel, string> = { view: "見る", operate: "操作する" };

/** What a level lets a session do, for the grant dialog. */
export const LEVEL_NOTE: Record<ScreenLevel, string> = {
  view: "画面を撮り、拡大して見ます",
  operate: "押す・打つ・スクロールなど、画面を操作します（見るのも含む）",
};

/** A Senju's policy, in the order the 端末 screen offers them, with what each means. */
export const POLICIES: readonly { id: SenjuPolicy; label: string; note: string }[] = [
  { id: "off", label: "使わせない", note: "どのセッションにも使わせません。聞きもしません" },
  { id: "ask", label: "毎回聞く", note: "見るのも操作するのも、セッションごとに聞きます" },
  { id: "view", label: "見るのは聞かない", note: "見るのは聞かずに許し、操作するときは聞きます" },
  { id: "operate", label: "聞かずに操作させる", note: "見るのも操作するのも、聞かずに許します" },
];

/** A policy the Gasho server may name that this screen does not know yet is shown as "ask", the default. */
export const policyOf = (s: SenjuInfo): SenjuPolicy => (POLICIES.some((p) => p.id === s.policy) ? s.policy : "ask");

export const PLATFORM_TEXT: Record<SenjuPlatform, string> = { windows: "Windows", macos: "macOS", x11: "Linux（X11）", wayland: "Linux（Wayland）" };

/** A session that uses a Senju, by its name, else the start of its id; with its working server's, when known. */
export function screenSessionName(s: ScreenSession, machines: readonly MachineInfo[] = []): string {
  const m = machines.find((x) => x.id === s.machine);
  const known = m?.sessions.find((x) => x.sessionId === s.sessionId);
  const name = s.name || (known ? sessionLabel(known) : s.sessionId.slice(0, 8));
  return m ? `${name}（${m.name}）` : name;
}

/** Whether `s` is the session named. */
export const isSession = (s: ScreenSession | undefined, machine: string, sessionId: string): boolean =>
  s !== undefined && s.machine === machine && s.sessionId === sessionId;

/** How a Senju stands, in a word: what keeps it from being used first. */
export type SenjuState = "offline" | "stopped" | "needsHuman" | "ready";

export function senjuState(s: SenjuInfo): SenjuState {
  if (!s.connected) return "offline";
  if (s.stopped) return "stopped";
  if (s.needsHuman) return "needsHuman";
  return "ready";
}

export const STATE_TEXT: Record<SenjuState, string> = { offline: "オフライン", stopped: "止まっています", needsHuman: "人の操作が要ります", ready: "接続中" };

/** A grant, as the session's card says it: 「DELL-PC・操作する」. */
export const grantText = (g: ScreenGrant): string => `${g.deviceName}・${LEVEL_TEXT[g.level]}`;
