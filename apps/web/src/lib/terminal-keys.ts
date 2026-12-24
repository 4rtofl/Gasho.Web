// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The row of keys above a terminal on a phone (plugins/terminal.tsx): those a phone's keyboard lacks or hides (Esc, Tab,
// Ctrl, the arrows) and symbols hard to type on it.

export type TerminalKey =
  | { kind: "send"; label: string; name: string; data: string }
  /** An arrow: its keys depend on the terminal's cursor mode (TerminalView.cursorPrefix). */
  | { kind: "arrow"; label: string; name: string; code: "A" | "B" | "C" | "D" }
  /** Ctrl: held for the next key typed (on the keyboard or in this row). */
  | { kind: "ctrl"; label: string; name: string };

export const TERMINAL_KEYS: TerminalKey[] = [
  { kind: "send", label: "Esc", name: "Esc", data: "\x1b" },
  { kind: "send", label: "Tab", name: "Tab", data: "\t" },
  { kind: "ctrl", label: "Ctrl", name: "Ctrl" },
  { kind: "arrow", label: "←", name: "左", code: "D" },
  { kind: "arrow", label: "↑", name: "上", code: "A" },
  { kind: "arrow", label: "↓", name: "下", code: "B" },
  { kind: "arrow", label: "→", name: "右", code: "C" },
  { kind: "send", label: "|", name: "|", data: "|" },
  { kind: "send", label: "~", name: "~", data: "~" },
  { kind: "send", label: "/", name: "/", data: "/" },
  { kind: "send", label: "-", name: "-", data: "-" },
  { kind: "send", label: "_", name: "_", data: "_" },
  { kind: "send", label: "&", name: "&", data: "&" },
  { kind: "send", label: ">", name: ">", data: ">" },
];

/**
 * What a key typed with Ctrl held sends: a letter becomes its control character (c → \x03), as do @ [ \ ] ^ _ and the
 * space; ? is DEL. Undefined for a key that has none (it is sent as it is, and Ctrl stays held).
 */
export function withCtrl(data: string): string | undefined {
  if ([...data].length !== 1) return undefined;
  if (data === "?") return "\x7f";
  if (data === " ") return "\x00";
  const c = data.toUpperCase().charCodeAt(0);
  if (c >= 0x40 && c <= 0x5f) return String.fromCharCode(c & 0x1f);
  return undefined;
}
