// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The images of Claude's Markdown in the conversation (`![説明](…)`, 4rtofl/Gasho.Epic#576):
// where a picture on the working server is read from. One inside the session's folder is read as the files panel
// reads its files (file.get, from the folder); another, by its absolute path, as the files Claude sent are read
// (GET /media/…), which gasho-daemon gives only for a file the session sent or was given.

/** The images gasho-daemon gives as pictures (file.get's `image`, an SVG as its text). */
const IMAGE_NAME = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

/** Where a picture of Claude's Markdown is on the working server: `abs`, its absolute path; `rel`, from the session's folder, when it is in it. */
export interface LocalImage {
  abs: string;
  rel?: string;
}

/** `p` without "." and "..", and doubled slashes; undefined when ".." goes above the root. */
function normalize(p: string): string | undefined {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return undefined;
      out.pop();
    } else out.push(part);
  }
  return `/${out.join("/")}`;
}

/**
 * Where the picture `src` of Claude's Markdown is on the working server: an absolute path, `file:///…`, or a path from
 * the session's folder `cwd`. Undefined for an address (http, data: and the like, or "//host/…"), for a file not named
 * as an image, and for a relative path with no folder to start from.
 */
export function localImage(src: string | undefined, cwd: string | undefined): LocalImage | undefined {
  let p = src?.trim();
  if (!p) return undefined;
  if (/^file:\/\//i.test(p)) {
    p = p.slice("file://".length);
    if (!p.startsWith("/")) return undefined;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith("//")) return undefined;
  // In Markdown a space is written %20; a name with a "%" of its own stays as it is.
  try {
    p = decodeURI(p);
  } catch {
    // Not percent-encoded.
  }
  p = p.replace(/[?#].*$/, "");
  if (!IMAGE_NAME.test(p)) return undefined;
  const root = cwd?.startsWith("/") ? normalize(cwd) : undefined;
  const abs = p.startsWith("/") ? normalize(p) : root && normalize(`${root}/${p}`);
  if (!abs) return undefined;
  if (!root) return { abs };
  const base = root === "/" ? "/" : `${root}/`;
  return abs.startsWith(base) ? { abs, rel: abs.slice(base.length) } : { abs };
}

/** Whether `rel` names an SVG, which file.get gives as its text. */
export const isSvgName = (rel: string): boolean => /\.svg$/i.test(rel);
