// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's page in a window of its own (4rtofl/Gasho.Epic#316): a popup without the sidebar, opened from the bar over
// the page. The window's name says which page it is for, so that it is found again (pressed twice, the page's window
// comes to the front rather than a second one opening), and so that the page knows, from its start and after a reload,
// that it is in such a window. A name, rather than a mark in the URL, is not carried over by the links opened from the
// window in a new tab. Moving elsewhere from that window (openSession, a link to a session) happens in Gasho's window.
import { showNotice } from "./notice.ts";
import type { Route } from "./route.ts";

/** A page of a plugin, as a window of its own shows it. */
export interface PopoutPage {
  plugin: string;
  page: string;
}

const PREFIX = "gasho-popout:";

/** The name of the window of `p`. */
export const popoutName = (p: PopoutPage): string => `${PREFIX}${encodeURIComponent(p.plugin)}/${encodeURIComponent(p.page)}`;

/** The page a window of this name is for; undefined for any other name. */
export function popoutOf(name: string): PopoutPage | undefined {
  if (!name.startsWith(PREFIX)) return undefined;
  const parts = name.slice(PREFIX.length).split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  try {
    return { plugin: decodeURIComponent(parts[0]), page: decodeURIComponent(parts[1]) };
  } catch {
    return undefined;
  }
}

/** The page this window is for, when it is a page's own window; undefined in Gasho's window. */
export const popout = (): PopoutPage | undefined => (typeof window === "undefined" ? undefined : popoutOf(window.name));

/**
 * Whether `r` shows in this window: in Gasho's window, anything; in a page's own window, that page only, with its
 * panels and other params. Anything else goes to Gasho's window (showInGasho).
 */
export function showsHere(r: Route, p: PopoutPage | undefined = popout()): boolean {
  return !p || (r.name === "plugin" && r.plugin === p.plugin && r.page === p.page);
}

/** The size a page's window opens at, within the screen. */
function features(): string {
  const width = Math.min(1200, screen.availWidth);
  const height = Math.min(900, screen.availHeight);
  return `popup,width=${width},height=${height}`;
}

/** Whether `w` is a window just opened, not yet at a page. */
function blank(w: Window): boolean {
  try {
    return w.location.href === "about:blank";
  } catch {
    return false;
  }
}

/**
 * Opens the window of page `p` at `href` (a hash route), or brings it to the front, as it is, when it is open.
 * False when the browser did not let it open.
 */
export function openPopout(p: PopoutPage, href: string): boolean {
  // An empty URL finds the window of the name without loading it again; when there is none, it opens a blank one.
  const w = window.open("", popoutName(p), features());
  if (!w) return false;
  if (blank(w)) w.location.replace(new URL(href, location.href).href);
  w.focus();
  return true;
}

/** Gasho's window this page's window opened, when the one it was opened from had gone. */
let opened: Window | null = null;

function sameOrigin(w: Window): boolean {
  try {
    return w.location.origin === location.origin;
  } catch {
    return false;
  }
}

/** The window this page's window was opened from, or the one it opened in its place, while it is open and Gasho's. */
function gashoWindow(): Window | undefined {
  for (const w of [window.opener as Window | null, opened]) {
    if (w && !w.closed && sameOrigin(w)) return w;
  }
  return undefined;
}

/**
 * Shows `href` (a hash route) in Gasho's window, from a page's own window: the one it was opened from, or, when that
 * one has gone, a new one.
 */
export function showInGasho(href: string): void {
  const url = new URL(href, location.href).href;
  const w = gashoWindow();
  if (w) {
    // Where only the hash differs, it moves there without loading again.
    w.location.href = url;
    w.focus();
    return;
  }
  opened = window.open(url, "_blank");
  if (!opened) showNotice("Gasho のウィンドウを開けませんでした。ブラウザーで、Gasho のポップアップを許可してください。");
}
