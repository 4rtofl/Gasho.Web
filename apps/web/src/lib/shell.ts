// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Claude Code's shell mode: an input that starts with "!" is run as a shell command in the session's folder, not sent
// to Claude. Claude Code records the command and what it printed as two user messages, once the command has ended:
// "<bash-input>ls</bash-input>", then "<bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>" (a command that
// fails has all of its output in the stderr part). gasho-daemon sends them as they are, cut short when long.

const INPUT_RE = /^\s*<bash-input>([\s\S]*?)(?:<\/bash-input>\s*)?$/;
const STDOUT_OPEN = "<bash-stdout>";
const STDOUT_CLOSE = "</bash-stdout>";
// The stdout part ends at the last "</bash-stdout>" that only the stderr part follows: what was printed may have the
// tag in it (cat of a file that names it), and Claude Code records it as it is.
const OUTPUT_RE = /^([\s\S]*)<\/bash-stdout>\s*(?:<bash-stderr>([\s\S]*?)(?:<\/bash-stderr>)?)?$/;

/** Whether an input is a shell command for Claude Code's shell mode. */
export function isShellInput(text: string): boolean {
  return text.startsWith("!");
}

/** A shell command with nothing after the "!", which Claude Code would not run. */
export function emptyShellInput(text: string): boolean {
  return isShellInput(text) && !text.slice(1).trim();
}

/** The command of a recorded shell-mode input, or undefined for any other text. */
export function shellCommand(text: string): string | undefined {
  return INPUT_RE.exec(text)?.[1];
}

/** What a shell-mode command printed, as recorded, or undefined for any other text. A part cut short is kept as it is. */
export function shellOutput(text: string): { stdout: string; stderr: string } | undefined {
  const t = text.trim();
  if (!t.startsWith(STDOUT_OPEN)) return undefined;
  const rest = t.slice(STDOUT_OPEN.length);
  const m = OUTPUT_RE.exec(rest);
  if (m) return { stdout: m[1]!, stderr: m[2] ?? "" };
  // Cut short past the stdout part ("</bash-stdout><bash-std… (+20 chars)"), or within it.
  const end = rest.indexOf(STDOUT_CLOSE);
  return { stdout: end < 0 ? rest : rest.slice(0, end), stderr: "" };
}
