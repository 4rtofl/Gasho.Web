// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The files Claude sent to the person (a tool call's `sent`, Claude Code's SendUserFile): where the browser reads
// or downloads them, what each file is called, and which of them are shown as they are.
import type { SentFile } from "@gasho/protocol";
import { hubUrl } from "./hub-url.ts";

/**
 * Where the browser reads a file that Claude sent in a session: the Gasho server gets it from the working server.
 * `download`: to save it, not to show it. The Gasho server then gives it as an attachment (`?download=1`), as it gives
 * any file that is neither an image nor a video anyway. A link's own `download` is not enough: the screen is served
 * from another origin than the Gasho server's (gasho-web), and a browser does not follow it there.
 */
export function mediaUrl(machine: string, sessionId: string, file: string, { download = false }: { download?: boolean } = {}): string {
  const url = `/media/${encodeURIComponent(machine)}/${encodeURIComponent(sessionId)}?path=${encodeURIComponent(file)}`;
  return hubUrl(download ? `${url}&download=1` : url);
}

/** The name of a file, from its path. */
export function fileName(file: string): string {
  return file.replace(/\/+$/, "").split("/").pop() || file;
}

/**
 * How the files of one call are shown: `shown`, the images and videos to show as they are (none when Claude asked
 * for files, `attach`); `listed`, the others by their names; `viewable`, the images and videos that the viewer goes
 * through (those listed too), in the order Claude sent them.
 */
export function sentFilesLayout(files: readonly SentFile[], attach: boolean): { shown: SentFile[]; listed: SentFile[]; viewable: SentFile[] } {
  const viewable = files.filter((f) => f.kind !== "file");
  const shown = attach ? [] : viewable;
  return { shown, listed: files.filter((f) => !shown.includes(f)), viewable };
}
