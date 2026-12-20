// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The files sent with a message (session.input's `files`), from the session screen's chat box and from a plugin's
// (plugins/conversation.tsx).
import type { InputFile } from "@gasho/protocol";

/** Files sent with one input, in all (the Gasho server checks it too). */
const MAX_FILES_BYTES = 10 * 1024 * 1024;

/** Why these files cannot go with one input, for people; undefined when they can. */
export function filesProblem(files: readonly File[]): string | undefined {
  return files.reduce((n, f) => n + f.size, 0) > MAX_FILES_BYTES ? "添付できるのは、合わせて 10MB までです。" : undefined;
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("読み込めませんでした。"));
    reader.readAsDataURL(file);
  });
}

/** The files as an input carries them. */
export const encodeFiles = (files: readonly File[]): Promise<InputFile[]> =>
  Promise.all(files.map(async (f) => ({ name: f.name, data: await toBase64(f) })));
