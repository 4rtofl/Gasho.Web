// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Loads again a part of the screen that is files of its own in the build (its JS and its CSS) once loading them failed,
// as it does while the network is down. The same import() again is not enough: WebKit keeps the failure for the URL and
// does not fetch it again, and Vite takes the <link> it put in the page for the CSS as loaded, also when it failed, so
// that the part would be drawn without its CSS.

export interface ChunkLoader {
  /** import(), which the bundler must leave as it is. */
  importer: (url: string) => Promise<unknown>;
  doc: Document;
}

/** Fetches a stylesheet of the page again, by a <link> of its own in the place of the one there. */
function reloadCss(link: HTMLLinkElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const next = link.cloneNode() as HTMLLinkElement;
    next.addEventListener("load", () => resolve());
    next.addEventListener("error", () => reject(new Error("CSS を読み込めませんでした。")));
    link.replaceWith(next);
  });
}

/**
 * Loads the module `name` (its file's name without the extension, which its files in the build start with) after `load`,
 * its import(), failed. `nth`: how many times it has failed, for a URL not imported before.
 */
export async function importAgain<T>(name: string, nth: number, load: () => Promise<T>, loader: Partial<ChunkLoader> = {}): Promise<T> {
  const links = [...(loader.doc ?? document).querySelectorAll<HTMLLinkElement>(`link[href*="/assets/${name}-"]`)];
  const js = links.find((l) => l.rel === "modulepreload");
  // Vite's dev server puts none.
  if (!js) return load();
  await Promise.all(links.filter((l) => l.rel === "stylesheet").map(reloadCss));
  const importer = loader.importer ?? ((url: string) => import(/* @vite-ignore */ url));
  return (await importer(`${js.href}?again=${nth}`)) as T;
}
