// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Which gasho-hub this build of the screen works with: the range of gasho-hub's protocol (the integer its /api/health
// tells) the screen speaks. gasho-hub and gasho-web are installed and updated each on its own, so the page compares
// them when it opens, and says which of the two to update when they do not go together. The 端末 screen and its
// updates (hub.update, /web/update) are kept the same across protocols, so that either can still be updated from it.
// How the numbers are given and shared is provisional until 4rtofl/Gasho.Hub#1 decides it again.

export interface ProtocolRange {
  min: number;
  max: number;
}

/** The protocols of gasho-hub this build works with. */
export const PROTOCOL_RANGE: ProtocolRange = { min: 1, max: 1 };

/** The protocol of a gasho-hub that does not tell one (gasho-hub 1.0.2 and before, the TypeScript one). */
export const PROTOCOL_UNTOLD = 1;

/** gasho-hub's protocol, from what its /api/health answered (parsed); one that tells none is PROTOCOL_UNTOLD. */
export function healthProtocol(data: unknown): number {
  const p = typeof data === "object" && data !== null ? (data as { protocol?: unknown }).protocol : undefined;
  return typeof p === "number" && Number.isInteger(p) && p > 0 ? p : PROTOCOL_UNTOLD;
}

/** Which side is too old: gasho-hub ("hub"), the screen ("web"), or neither (undefined). */
export type ProtocolMismatch = "hub" | "web";

export function protocolMismatch(protocol: number, range: ProtocolRange = PROTOCOL_RANGE): ProtocolMismatch | undefined {
  if (protocol < range.min) return "hub";
  if (protocol > range.max) return "web";
  return undefined;
}

/** What the page says when the two do not go together. */
export const MISMATCH_TEXT: Record<ProtocolMismatch, string> = {
  hub: "Gasho サーバー（gasho-hub）が、この画面より古いバージョンです。うまく動かないところがあります。「端末」の画面から Gasho サーバーを上げてください。",
  web: "Web（gasho-web）が、Gasho サーバーより古いバージョンです。うまく動かないところがあります。「端末」の画面から Web（gasho-web）を上げてください。",
};
