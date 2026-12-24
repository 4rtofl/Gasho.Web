// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the page reaches gasho-hub: its REST calls (/api/), its WebSocket (/ws/client), the plugins' files (/plugins/)
// and pictures (/plugin-assets/), and the media (/media/). gasho-web serves the page and tells, in /web/config.json, the gasho-hub it goes with, which
// is another origin (another port at least): the page then reaches gasho-hub there directly, with its cookie
// (credentials: "include"; gasho-hub allows gasho-web's origin by CORS). Without /web/config.json (gasho-hub itself
// serves the page, or Vite's dev server proxies it), gasho-hub is where the page came from.

/** What /web/config.json holds (gasho-web serves it). */
export interface WebConfig {
  /** gasho-hub's URL, such as http://host:7742. */
  hub: string;
  /** gasho-web's version. */
  version?: string;
  /** Only on the staging of a pull request (gasho-web started with GASHO_STAGING=1). */
  staging?: Staging;
}

/** The staging of a pull request (4rtofl/Gasho.Epic#614) this page runs on. */
export interface Staging {
  /** The number of its pull request (GASHO_STAGING_PR), when gasho-web was told it. */
  pr?: string;
}

/** What /web/config.json (`data`, parsed) says of the staging: undefined when the page does not run on one. */
export function stagingFromConfig(data: unknown): Staging | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const staging = (data as { staging?: unknown }).staging;
  if (typeof staging !== "object" || staging === null) return undefined;
  const pr = (staging as { pr?: unknown }).pr;
  return typeof pr === "string" && /^\d+$/.test(pr) ? { pr } : {};
}

/**
 * The origin of the gasho-hub that /web/config.json names (`data`: what it held, parsed), or undefined when it names
 * none: it is not there (gasho-hub, or Vite's dev server, answers with the page or a 404), or its hub is not an http(s)
 * URL.
 */
export function hubFromConfig(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const hub = (data as { hub?: unknown }).hub;
  if (typeof hub !== "string" || !hub) return undefined;
  try {
    const url = new URL(hub);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    // The paths the page asks for are gasho-hub's own (/api/…), so only its origin is kept.
    return url.origin;
  } catch {
    return undefined;
  }
}

/** The URL of gasho-hub's `path` (/api/…, /plugins/…, /media/…): on `hub` when it is another origin, else `path` as it is. */
export function hubHttpUrl(hub: string | undefined, path: string): string {
  return hub ? new URL(path, hub).href : path;
}

/** The URL of gasho-hub's WebSocket `path` (/ws/client), on `hub`, or where the page (`page`) came from. */
export function hubSocketUrl(hub: string | undefined, path: string, page: { protocol: string; host: string }): string {
  const base = hub ? new URL(hub) : page;
  const proto = base.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${base.host}${path}`;
}

/** Whether `url` (relative to the page `pageHref`) is on another origin than the page. */
export function crossOrigin(url: string, pageHref: string): boolean {
  return new URL(url, pageHref).origin !== new URL(pageHref).origin;
}

/** The gasho-hub this page reaches (its origin), when gasho-web named one; set by loadHubConfig. */
let hub: string | undefined;
/** The version of gasho-web that served this page, as its /web/config.json said. */
let webVersion: string | undefined;
/** The staging this page runs on, as its /web/config.json said. */
let staging: Staging | undefined;
let loading: Promise<void> | undefined;

/**
 * Reads /web/config.json once per page (every later call waits for that one). When it could not be read (the network, or
 * a proxy before gasho-web that does not reach it), the next call reads it again: gasho-hub is not where the page came
 * from when gasho-web served it.
 */
export function loadHubConfig(): Promise<void> {
  loading ??= (async () => {
    let text: string;
    try {
      const res = await fetch("/web/config.json", { cache: "no-store", credentials: "same-origin" });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) return;
      text = await res.text();
    } catch {
      loading = undefined;
      return;
    }
    try {
      const data: unknown = JSON.parse(text);
      hub = hubFromConfig(data);
      const v = hub ? (data as { version?: unknown }).version : undefined;
      if (typeof v === "string" && v) webVersion = v;
      staging = stagingFromConfig(data);
    } catch {
      // not there (gasho-hub answers with the page): gasho-hub is where the page came from
    }
  })();
  return loading;
}

/** gasho-hub's URL for `path`: on gasho-hub's origin when gasho-web named one. */
export function hubUrl(path: string): string {
  return hubHttpUrl(hub, path);
}

/** gasho-hub's WebSocket URL for `path`. */
export function hubWebSocketUrl(path: string): string {
  return hubSocketUrl(hub, path, location);
}

/** gasho-hub's origin, as working servers register with it (gasho-daemon register --server). */
export function hubOrigin(): string {
  return hub ?? location.origin;
}

/** The version of gasho-web that served this page (undefined: gasho-hub served it, or it did not say). */
export function pageWebVersion(): string | undefined {
  return webVersion;
}

/**
 * The staging of a pull request this page runs on (undefined: it runs on none). There the page does not connect again by
 * itself once the connection drops: the staging was put to rest, and a page that connected again would wake it.
 */
export function pageStaging(): Staging | undefined {
  return staging;
}
