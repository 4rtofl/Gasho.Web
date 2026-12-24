// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The plugin APIs this screen works with, and the files a viewer of a plugin shows.
import { PLUGIN_API } from "@gasho/plugin-sdk/exports";

/** The newest plugin API of components whose parts and places this screen has all of: raised with them (tree/schema.ts). */
export const WASM_API = "2.2";

/** Whether `api` is of the same major as `most`, and its minor is up to that of `most`. */
function upTo(most: string, api: string): boolean {
  const [major, minor] = most.split(".").map(Number);
  const m = /^(\d+)\.(\d+)$/.exec(api);
  return Boolean(m && Number(m[1]) === major && Number(m[2]) <= (minor ?? 0));
}

/** Whether `api` is a plugin API 1 this screen knows: a theme is written for one. */
const themeApiSupported = (api: string): boolean => upTo(PLUGIN_API, api);

/** Whether a plugin written for `api` may be added, or updated to: that of a theme, or of components. */
export const apiSupported = (api: string): boolean => themeApiSupported(api) || upTo(WASM_API, api);

/**
 * Whether this screen draws the views of components of `api`: any 2.x, whose views are trees of the parts of revision 1
 * and later. In those of a later one than WASM_API, a part this screen does not know shows as such.
 */
export const wasmApiSupported = (api: string | undefined): boolean => /^2\.\d+$/.test(api ?? "");

/** An extension of a file viewer (P20) or an attachment viewer (P23) as files are matched against it: without the dot, in lower case. */
const bare = (extension: string) => extension.replace(/^\./, "").toLowerCase();

/** Whether a file viewer (P20) or an attachment viewer (P23) shows the file at `path`. */
export function viewerShows(viewer: { extensions: string[] }, path: string): boolean {
  const p = path.toLowerCase();
  return viewer.extensions.some((e) => p.endsWith(`.${bare(e)}`));
}
