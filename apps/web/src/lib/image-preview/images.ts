// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The images Gasho shows zoomed (components/image-preview): which files and attachments are such images, and the
// images of a folder, which the arrows move between. From the Image Preview plugin 1.1.0 (4rtofl/Gasho.Epic#222).
import type { DirEntry } from "@gasho/protocol";

/** The images gasho-daemon sends as pictures. It sends an SVG as text, which Gasho shows and edits. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico"];

/**
 * The attached images the Gasho server gives as pictures (GET /media/…, by the types gasho-daemon tells): an ICO it
 * gives as bytes to save, which no <img> shows, and an SVG as a picture.
 */
export const ATTACHED_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"];

const IMAGE = new RegExp(`\\.(${IMAGE_EXTENSIONS.join("|")})$`, "i");
const ATTACHED_IMAGE = new RegExp(`\\.(${ATTACHED_IMAGE_EXTENSIONS.join("|")})$`, "i");

/** Whether the file panel shows the file at `path` zoomed. */
export const isPreviewedImage = (path: string): boolean => IMAGE.test(path);

/** Whether a file attached as `name` opens zoomed. */
export const isAttachedImage = (name: string): boolean => ATTACHED_IMAGE.test(name);

/** The images in the folder of `path`, in the order of the file list, and where `path` is among them (-1: not there). */
export function folderImages(path: string, entries: DirEntry[] | undefined): { paths: string[]; index: number } {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1);
  const paths = (entries ?? []).filter((e) => e.kind === "file" && !e.outside && IMAGE.test(e.name)).map((e) => dir + e.name);
  return { paths, index: paths.indexOf(path) };
}
