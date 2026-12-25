// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Answers https://gasho.4rtofl.org/web/ with the releases of gasho-web, which live in the GitHub Releases of
// 4rtofl/Gasho.Web (tag web-v<version>; release.yml, #8). gasho-web (its update and its check for the latest version) is
// only told the URLs here, so the files can move by changing this Worker alone:
//
//   /web/install.sh, /web/stable/install.sh         a script that installs nothing (retired.ts)
//   /web/latest.json                                manifest.json of the latest release (the Beta channel)
//   /web/stable/latest.json                         manifest.json of the release stable.json names (the Stable channel)
//   /web/<version>/install.sh, …/manifest.json      the files of the release web-v<version> (pre-releases too)
//   /web/<version>/gasho-web-<platform>.tar.gz      302 to the file on GitHub (the tarballs do not pass through here)
//
// gasho-web is retired (Gasho.Epic#1020), so it is not installed anew any more. The rest stays: the gasho-web installed
// updates to its last version with latest.json and that version's files, and so does an update of gasho-hub up to
// 1.128.0, which is given up when it cannot get them.
//
// A version's install.sh and the JSON are fetched from GitHub and answered with 200, kept for a few minutes in Cloudflare's cache.
// Anything else is 404, and so is what GitHub has not got: the latest release while there are only pre-releases (GitHub's
// releases/latest leaves them out), or a version not published. No token: the repository is public.
//
// When GitHub fails, cannot be reached, or has not sent the file within 5 seconds, they are a 302 to the same file on
// GitHub (not cached): the one asking may well reach GitHub when this Worker does not (Gasho.Epic#1526).
//
// stable.json is the main branch's of 4rtofl/Gasho.Epic (Gasho.Epic#261, #265), read without a token (the repository is
// public): {"epic": "<commit>", "daemon": "x.y.z", "hub": "x.y.z", "web": "x.y.z"}. People raise a set of versions to
// Stable by changing it; nothing is built again. While it is not there (404) /web/stable/* are 404, and when it cannot
// be read, or says no version of gasho-web, they are 502 (not cached). The same as /hub/stable/ of 4rtofl/Gasho.Hub's
// Worker, except for install.sh.
import { RETIRED_INSTALL_SH } from "./retired.ts";

/** The versions: x.y.z, the way scripts/release.ts makes them. */
export const VERSION_RE = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
/** The machines a release has a tarball for (gasho-web-<platform>.tar.gz of release.yml and
 * scripts/pack.ts: RELEASE_TARGETS of scripts/native.ts). */
export const PLATFORMS = ["darwin-arm64", "linux-x64"];

/** How long an answer from GitHub is kept, in seconds: a file, and the 404 of one that is not there (yet). */
export const FOUND_TTL = 300;
export const MISSING_TTL = 60;
/** How long GitHub is waited for, until the whole file is here, in milliseconds. */
const TIMEOUT_MS = 5_000;

export const TEXT = "text/plain; charset=utf-8";
export const JSON_TYPE = "application/json";

export interface Env {
	/** The Releases of the repository, e.g. https://github.com/4rtofl/Gasho.Web/releases (vars in wrangler.jsonc). */
	RELEASES: string;
	/** Gasho.Epic's stable.json, e.g. https://raw.githubusercontent.com/4rtofl/Gasho.Epic/main/stable.json. */
	STABLE: string;
}

/** What a path is answered with: a file fetched from GitHub, a redirect to one, the Stable release's manifest.json, or the
 * install.sh that installs nothing. */
export type Route =
	| { kind: "fetch"; url: string; type: string }
	| { kind: "redirect"; url: string }
	| { kind: "stable" }
	| { kind: "retired" };

/** The route of the path, or null for one this Worker does not answer (404). */
export function route(pathname: string, releases: string): Route | null {
	if (pathname === "/web/install.sh" || pathname === "/web/stable/install.sh") return { kind: "retired" };
	if (pathname === "/web/latest.json") return { kind: "fetch", url: `${releases}/latest/download/manifest.json`, type: JSON_TYPE };
	if (pathname === "/web/stable/latest.json") return { kind: "stable" };
	const m = /^\/web\/([^/]+)\/([^/]+)$/.exec(pathname);
	if (!m || !VERSION_RE.test(m[1]!)) return null;
	const [, version, file] = m as unknown as [string, string, string];
	const at = `${releases}/download/web-v${version}`;
	if (file === "install.sh") return { kind: "fetch", url: `${at}/install.sh`, type: TEXT };
	if (file === "manifest.json") return { kind: "fetch", url: `${at}/manifest.json`, type: JSON_TYPE };
	if (PLATFORMS.some((p) => file === `gasho-web-${p}.tar.gz`)) return { kind: "redirect", url: `${at}/${file}` };
	return null;
}

/** The part of Cloudflare's Cache (caches.default) used here. */
export interface CacheLike {
	match(key: Request): Promise<Response | undefined>;
	put(key: Request, response: Response): Promise<void>;
}

export interface Deps {
	fetcher?: typeof fetch;
	cache?: CacheLike;
	/** Lets the cache be written after the answer is sent (ctx.waitUntil). */
	waitUntil?: (p: Promise<unknown>) => void;
}

function cacheControl(seconds: number): string {
	return `public, max-age=${seconds}`;
}

function notFound(seconds = MISSING_TTL): Response {
	return new Response("Not Found\n", { status: 404, headers: { "Content-Type": TEXT, "Cache-Control": cacheControl(seconds) } });
}

function badGateway(): Response {
	return new Response("Bad Gateway\n", { status: 502, headers: { "Content-Type": TEXT, "Cache-Control": "no-store" } });
}

/** The version of gasho-web a stable.json says, or null when it says none. */
export function stableVersion(text: string): string | null {
	let v: unknown;
	try {
		v = JSON.parse(text);
	} catch {
		return null;
	}
	const web = v !== null && typeof v === "object" ? (v as Record<string, unknown>).web : undefined;
	return typeof web === "string" && VERSION_RE.test(web) ? web : null;
}

/** Answers /web/stable/latest.json: reads stable.json, then the manifest.json of the release it names. */
async function fromStable(env: Env, releases: string, fetcher: typeof fetch, log: (s: string) => void): Promise<Response> {
	let text: string;
	try {
		const res = await fetcher(env.STABLE, { headers: { "User-Agent": "gasho-web-install" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (res.status !== 200) {
			await res.body?.cancel();
			if (res.status === 404) return notFound();
			log(`GET ${env.STABLE}: HTTP ${res.status}`);
			return badGateway();
		}
		text = await res.text();
	} catch (e) {
		log(`GET ${env.STABLE} failed: ${e instanceof Error ? e.message : String(e)}`);
		return badGateway();
	}
	const version = stableVersion(text);
	if (version === null) {
		log(`${env.STABLE} says no version of gasho-web`);
		return badGateway();
	}
	return fromGitHub({ kind: "fetch", url: `${releases}/download/web-v${version}/manifest.json`, type: JSON_TYPE }, fetcher, log);
}

/** Fetches the file from GitHub (which redirects to its storage): 200 with it, 404 when GitHub has none, a 302 to it otherwise. */
async function fromGitHub(r: Extract<Route, { kind: "fetch" }>, fetcher: typeof fetch, log: (s: string) => void): Promise<Response> {
	try {
		const res = await fetcher(r.url, { headers: { "User-Agent": "gasho-web-install" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (res.status === 200) {
			const body = await res.arrayBuffer();
			return new Response(body, {
				status: 200,
				headers: { "Content-Type": r.type, "Cache-Control": cacheControl(FOUND_TTL), "X-Content-Type-Options": "nosniff" },
			});
		}
		await res.body?.cancel();
		if (res.status === 404) return notFound();
		log(`GET ${r.url}: HTTP ${res.status}`);
	} catch (e) {
		log(`GET ${r.url} failed: ${e instanceof Error ? e.message : String(e)}`);
	}
	return new Response(null, { status: 302, headers: { Location: r.url, "Cache-Control": "no-store" } });
}

/** Answers a request to the Worker. */
export async function handle(request: Request, env: Env, deps: Deps = {}, log: (s: string) => void = console.log): Promise<Response> {
	const { fetcher = fetch, cache, waitUntil = () => undefined } = deps;
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response("Method Not Allowed\n", { status: 405, headers: { Allow: "GET, HEAD", "Content-Type": TEXT } });
	}
	const url = new URL(request.url);
	const releases = env.RELEASES.replace(/\/+$/, "");
	const r = route(url.pathname, releases);
	let res: Response;
	if (r === null) {
		res = notFound(FOUND_TTL);
	} else if (r.kind === "redirect") {
		res = new Response(null, { status: 302, headers: { Location: r.url, "Cache-Control": cacheControl(FOUND_TTL) } });
	} else if (r.kind === "retired") {
		res = new Response(RETIRED_INSTALL_SH, {
			status: 200,
			headers: { "Content-Type": TEXT, "Cache-Control": cacheControl(FOUND_TTL), "X-Content-Type-Options": "nosniff" },
		});
	} else {
		// The query is left out of the key, so that it cannot make every request go to GitHub.
		const key = new Request(`${url.origin}${url.pathname}`);
		const hit = await cache?.match(key);
		if (hit) {
			res = hit;
		} else {
			res = r.kind === "stable" ? await fromStable(env, releases, fetcher, log) : await fromGitHub(r, fetcher, log);
			if (cache && (res.status === 200 || res.status === 404)) waitUntil(cache.put(key, res.clone()));
		}
	}
	if (request.method === "HEAD") return new Response(null, { status: res.status, headers: res.headers });
	return res;
}
