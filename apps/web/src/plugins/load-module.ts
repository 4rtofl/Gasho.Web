// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Loads a plugin's web.js (an ES module) with gasho-hub's cookie when gasho-hub is on another origin than the page
// (gasho-web serves the page, lib/hub-url.ts). gasho-hub gives the plugins' files only to registered browsers, but
// import() fetches a module of another origin without cookies (its credentials mode is "same-origin"). So the module is
// first loaded by a <script type="module" crossorigin="use-credentials">, which sends the cookie (gasho-hub allows
// gasho-web's origin by CORS, with credentials), and then import() of the same URL takes the module that script put in
// the page's module map, without fetching it again: the map is keyed by the URL alone. The modules web.js imports in
// turn are fetched with the cookie too (they inherit the script's credentials mode). Unlike reading it with fetch() and
// importing a blob: URL, the module keeps its URL, so its relative imports and import.meta.url stay gasho-hub's.

export interface ModuleLoader {
  /** import(), which the bundler must leave as it is. */
  importer: (url: string) => Promise<unknown>;
  doc: Document;
  /** The page's URL. */
  pageHref: string;
}

/** Puts the module of `url` in the page's module map with credentials; rejects when it could not be fetched. */
function preload(url: string, doc: Document): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = doc.createElement("script");
    script.type = "module";
    script.crossOrigin = "use-credentials";
    script.src = url;
    const done = () => {
      script.remove();
    };
    script.addEventListener("load", () => {
      done();
      resolve();
    });
    script.addEventListener("error", () => {
      done();
      reject(new Error("web.js を読み込めませんでした。"));
    });
    doc.head.append(script);
  });
}

/**
 * Imports the module of `url` (relative to the page) and resolves with its exports. A module of the page's own origin
 * is imported as it is: its cookie goes with it already.
 */
export async function importModule(url: string, loader: Partial<ModuleLoader> = {}): Promise<unknown> {
  const pageHref = loader.pageHref ?? location.href;
  const importer = loader.importer ?? ((u: string) => import(/* @vite-ignore */ u));
  const href = new URL(url, pageHref);
  if (href.origin === new URL(pageHref).origin) return importer(url);
  await preload(href.href, loader.doc ?? document);
  return importer(href.href);
}
