// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The addresses of the images a tree may show (WIT parts-2.image.src): an https URL, a data: URL of a picture every
// browser draws, or one the host gave (gasho-asset:<working server's id>/<SHA-256>), which the Gasho server serves to
// this plugin's screens only.
import { hubUrl } from "@/lib/hub-url";

const PICTURE = /^(https:\/\/|data:image\/(png|jpeg|gif|webp)[;,])/i;
const ASSET = /^gasho-asset:([^/\s]{1,200})\/([0-9a-f]{64})$/;

/** The address to load the image from; undefined when it is none to load. */
export function imageSrc(src: string | undefined, plugin: string): string | undefined {
  if (src === undefined) return undefined;
  if (PICTURE.test(src)) return src;
  const asset = ASSET.exec(src);
  if (!asset || asset[1] === "." || asset[1] === "..") return undefined;
  return hubUrl(`/plugin-assets/${encodeURIComponent(asset[1]!)}/${encodeURIComponent(plugin)}/${asset[2]!}`);
}
