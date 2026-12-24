// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The drawing of a terminal (plugins/terminal.tsx): xterm.js, fitted to its element. Loaded only when a terminal is first
// drawn (import() in terminal.tsx), so that the screen does not carry xterm.js for those who never open one.
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

/** The colors of the terminal: dark, as terminals are, in the light theme too. */
const THEME = {
  background: "#16171b",
  foreground: "#e6e6e6",
  cursor: "#e6e6e6",
  cursorAccent: "#16171b",
  selectionBackground: "#4b5563",
  black: "#1f2229",
  red: "#f0716b",
  green: "#86d18b",
  yellow: "#e8c46a",
  blue: "#6aa8f0",
  magenta: "#c792ea",
  cyan: "#5fd1d8",
  white: "#d4d4d8",
  brightBlack: "#6b7280",
  brightRed: "#ff8d87",
  brightGreen: "#a3e4a7",
  brightYellow: "#f5d78c",
  brightBlue: "#8cbcf7",
  brightMagenta: "#dab2f2",
  brightCyan: "#86e1e6",
  brightWhite: "#ffffff",
};

export interface TerminalView {
  readonly cols: number;
  readonly rows: number;
  /** The keys of the cursor: "\x1bO" in the application mode (vim, less), else "\x1b[". */
  readonly cursorPrefix: string;
  /** Draws what the shell wrote; `reset`: clear the screen first. */
  write(data: string, reset: boolean): void;
  /** Fits the terminal to its element: the new size, or undefined when it did not change (or the element has no size). */
  fit(): { cols: number; rows: number } | undefined;
  focus(): void;
  /** Keys typed and pasted, as the shell is to get them. */
  onData(l: (data: string) => void): void;
  dispose(): void;
}

export function createTerminalView(element: HTMLElement, options: { fontSize: number }): TerminalView {
  const term = new Terminal({
    theme: THEME,
    fontSize: options.fontSize,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    cursorBlink: true,
    // The shell (gasho-terminal-host) keeps the lines above the screen; these are what this page drew.
    scrollback: 5000,
    allowProposedApi: false,
    macOptionIsMeta: true,
  });
  const fitter = new FitAddon();
  term.loadAddon(fitter);
  term.open(element);
  const fit = () => {
    const d = fitter.proposeDimensions();
    if (!d || !Number.isFinite(d.cols) || !Number.isFinite(d.rows) || d.cols < 1 || d.rows < 1) return undefined;
    if (d.cols === term.cols && d.rows === term.rows) return undefined;
    term.resize(d.cols, d.rows);
    return { cols: d.cols, rows: d.rows };
  };
  fit();
  return {
    get cols() {
      return term.cols;
    },
    get rows() {
      return term.rows;
    },
    get cursorPrefix() {
      return term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[";
    },
    write(data, reset) {
      if (reset) term.reset();
      term.write(data);
    },
    fit,
    focus: () => term.focus(),
    onData: (l) => void term.onData(l),
    dispose: () => term.dispose(),
  };
}
