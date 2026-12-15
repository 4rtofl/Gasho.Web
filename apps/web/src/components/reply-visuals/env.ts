// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a figure of a reply (4rtofl/Gasho.Epic#647) is drawn with: the colours of its
// series, and whether the Markdown it is in draws figures at all, and how.
import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * The colours of the series, in this order, none twice (check.ts stops a ninth series): chosen for the light and the
 * dark, and checked for their lightness, their contrast with the surface and for colour blindness. Agents do not pick
 * colours. EasyUI's own order (#6d7cff…) failed the lightness and contrast checks.
 */
export const SERIES = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
} as const;

function subscribe(changed: () => void): () => void {
  const mo = new MutationObserver(changed);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}

/** Whether the screen is dark (.dark on <html>). */
export function useDark(): boolean {
  return useSyncExternalStore(subscribe, () => document.documentElement.classList.contains("dark"), () => false);
}

/** The colours of the series, for the screen as it is. */
export function useSeries(): readonly string[] {
  return useDark() ? SERIES.dark : SERIES.light;
}

/** How the Markdown a code block is in draws it. */
export interface VisualEnvValue {
  /** Whether a gasho-ui block is a figure: in an agent's reply. Else it is a code block. */
  enabled: boolean;
  /** Whether a figure comes in with motion: not in the turns that were done before the conversation was opened. */
  animate: boolean;
  /** Whether the reply is still being written: a block that cannot be read yet shows as one being made. */
  streaming: boolean;
  /**
   * Whether data-table is a part (the Beta feature reply-data-table, 4rtofl/Gasho.Epic#851). Off, a data-table block
   * is one that cannot be read.
   */
  dataTable?: boolean;
}

/** Off by default: the Markdown of files, plans and the user's messages shows gasho-ui blocks as code. */
export const VisualEnv = createContext<VisualEnvValue>({ enabled: false, animate: false, streaming: false });

export const useVisualEnv = (): VisualEnvValue => useContext(VisualEnv);

/** The state of the turn a reply is in, which the conversation knows: see VisualEnvValue. */
export interface VisualTurnValue {
  animate: boolean;
  streaming: boolean;
}

/** A turn that was done before the conversation was opened: the default. */
export const PAST_TURN: VisualTurnValue = { animate: false, streaming: false };

export const VisualTurn = createContext<VisualTurnValue>(PAST_TURN);
