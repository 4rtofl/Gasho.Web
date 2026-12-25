// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Whether an image did not load, for what shows in its place. One the Gasho server serves from a working server (a
// plugin's gasho-asset:, plugins/tree/images.ts) is loaded again once both are connected again: its address stays the same.
import { useState } from "react";
import { hubUrl } from "./hub-url";
import { useAppSelector } from "./store";

/** The working server whose image is at `url`; undefined for any other image. */
function servedFrom(url: string | undefined): string | undefined {
  const base = hubUrl("/plugin-assets/");
  if (!url?.startsWith(base)) return undefined;
  try {
    return decodeURIComponent(url.slice(base.length).split("/")[0]!);
  } catch {
    return undefined;
  }
}

/** Whether the image at `url` failed to load, and what its element calls when it does. */
export function useFailedImage(url: string | undefined): [failed: boolean, onError: () => void] {
  const machine = servedFrom(url);
  const there = useAppSelector((s) => machine === undefined || (s.connected && s.machines.find((m) => m.id === machine)?.connected === true));
  const [failed, setFailed] = useState<string>();
  const [was, setWas] = useState(there);
  if (was !== there) {
    setWas(there);
    if (there) setFailed(undefined);
  }
  return [url !== undefined && failed === url, () => setFailed(url)];
}
