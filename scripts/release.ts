// Publishes gasho-web to the GitHub Releases of this repository from main, as Gasho.Hub's scripts/release.ts does for
// gasho-hub: the workflow .github/workflows/release.yml runs it. gasho-web is released at the version after its last tag
// (web-v<version>), as the series says (below); without any tag yet, it is released at the version in its source (its
// first release, 0.1.0: a version with a release already, or older than the newest release, stops the plan). The
// release is named "gasho-web <version>".
//
// Versions are x.y.z. The apps of Gasho share x.y, the series: 4rtofl/Gasho.Epic keeps it in versions.json
// ({"series": "1.3", "issue": 6}: issue is the Gasho.Epic issue that made it the series), and the plan reads it from
// SERIES_URL ($GASHO_SERIES_URL changes it: a URL or a file) (nextVersion decides the version):
// - the series is newer than the last tag's x.y: <series>.0, even when nothing here changed (also when x goes up)
// - it is the last tag's x.y: z goes up, when what goes into gasho-web (SOURCES) changed since the tag
// - it is older, or it cannot be read: the release stops
// Labels of pull requests do not change the version. Pull requests do not touch the version either: the release writes
// it into the source (version.ts: the line `var Version` of go/internal/version/version.go, which gasho-web says to
// `version` and an update checks), commits that to main and tags the commit. The SDK (plugin-sdk-v<version>) has
// versions of its own, not the series.
//
// A release is made as a draft, given all its files, and then published: a version counts as released when its release
// is published (not a draft). A tag pushed without a published release (a run that failed after the push) is published
// by the next run, alone; a draft left by a failed run is deleted and made again.
//
//   node scripts/release.ts plan          what to release, or the tag still to publish (also fine to run by hand)
//   node scripts/release.ts apply         writes the new version into the source
//   node scripts/release.ts web           builds the screen as web-<version> (npm run web:build)
//   node scripts/release.ts pack          builds the files of the release (pack.ts) and checks their version
//   node scripts/release.ts commit        commits the version, tags the commit and pushes both to main at once
//   node scripts/release.ts publish       makes the release of $TAG with the files in dist/release and publishes it
//   node scripts/release.ts notes <tag>   prints what the release of <tag> says (to look at it by hand)
//
// The steps after plan read the plan from $PLAN. In GitHub Actions, plan and commit write their results to
// $GITHUB_OUTPUT. The program for each machine is built before pack (scripts/native.ts), from the commit the plan chose
// (ref), with the version apply wrote. With WEB_PRERELEASE=true (the Actions variable), the release is a pre-release.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OUT, pack, readManifest, releaseFiles } from "./pack.ts";
import { VERSION_FILE, webVersion, writeVersion as writeVersionIn } from "./version.ts";
import { ROOT } from "./native.ts";

/** Where the series (the x.y the apps of Gasho share) is read from, unless $GASHO_SERIES_URL says another place. */
export const SERIES_URL = "https://raw.githubusercontent.com/4rtofl/Gasho.Epic/main/versions.json";
export const EPIC_REPO = "4rtofl/Gasho.Epic";
export const TAG_PREFIX = "web-v";
/** What goes into a release: a change under these paths releases it. */
export const SOURCES = [
  "go/go.mod",
  "go/go.sum",
  "go/cmd",
  "go/internal",
  "apps/web",
  "packages/protocol",
  "packages/plugin-sdk",
  "package-lock.json",
  "scripts/pack.ts",
  "scripts/native.ts",
  "scripts/install.sh",
];

/** series: x.y set to the series (z is 0); patch: z goes up; first: the version in the source, as it is. */
export type Bump = "series" | "patch" | "first";

/** versions.json of 4rtofl/Gasho.Epic: the series, and the issue of Gasho.Epic that made it the series. */
export interface Series {
  series: string;
  issue: number;
}

export interface Plan {
  /** The commit of main the plan was made on. */
  base: string;
  /** What this run builds and publishes from: `base` (with the new version written), or the tag still to publish. */
  ref: string;
  release?: { from: string; version: string; tag: string; bump: Bump; why: string; pulls: number[] };
  /** A tag without a published release (a run that failed after the tag was pushed): this run publishes only it. */
  pending?: string;
}

export function parseVersion(version: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`not a version of the form x.y.z: ${version}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** What versions.json says, checked: series is x.y and issue a number. */
export function parseSeries(text: string): Series {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`the series is not JSON: ${text.slice(0, 200)}`);
  }
  const { series, issue } = (json ?? {}) as Partial<Series>;
  if (typeof series !== "string" || !/^\d+\.\d+$/.test(series)) throw new Error(`the series is not of the form x.y: ${JSON.stringify(series)}`);
  if (typeof issue !== "number" || !Number.isInteger(issue) || issue <= 0) throw new Error(`the issue of the series is not a number: ${JSON.stringify(issue)}`);
  return { series, issue };
}

/** Reads the series from `from` (SERIES_URL, or $GASHO_SERIES_URL): an http(s) URL, or a file (a path or file: URL). */
export async function readSeries(from = process.env.GASHO_SERIES_URL || SERIES_URL): Promise<Series> {
  let text: string;
  if (/^https?:/.test(from)) {
    const res = await fetch(from, { signal: AbortSignal.timeout(30_000) }).catch((e: unknown) => {
      throw new Error(`could not read the series from ${from}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!res.ok) throw new Error(`could not read the series from ${from}: HTTP ${res.status}`);
    text = await res.text();
  } else {
    text = fs.readFileSync(from.startsWith("file:") ? new URL(from) : from, "utf8");
  }
  return parseSeries(text);
}

/**
 * The version after `last` for the series: <series>.0 when the series is newer than last's x.y (whether anything
 * changed or not), z up when it is the same and something changed, none when it is the same and nothing changed. A
 * series older than last's x.y throws.
 */
export function nextVersion(last: string, series: string, changed: boolean): { version: string; bump: Exclude<Bump, "first"> } | undefined {
  const [x, y, z] = parseVersion(last);
  const m = /^(\d+)\.(\d+)$/.exec(series);
  if (!m) throw new Error(`not a series of the form x.y: ${series}`);
  const [sx, sy] = [Number(m[1]), Number(m[2])];
  const order = sx - x || sy - y;
  if (order < 0) throw new Error(`the series ${series} is older than the last version ${last}`);
  if (order > 0) return { version: `${sx}.${sy}.0`, bump: "series" };
  return changed ? { version: `${x}.${y}.${z + 1}`, bump: "patch" } : undefined;
}

/** Why the version went up, as the release and its commit say it. */
export function whyOf(bump: Bump, version: string, series?: Series): string {
  if (bump === "first") return "最初の公開";
  if (bump === "patch") return "修正";
  const [x, y] = parseVersion(version);
  const issue = series && series.series === `${x}.${y}` ? `。${EPIC_REPO}#${series.issue}` : "";
  return `系列 ${x}.${y}${issue}`;
}

export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  return va[0] - vb[0] || va[1] - vb[1] || va[2] - vb[2];
}

/** The newest of the tags `<prefix><x.y.z>`, older than `below` when given; other tags with the prefix are ignored. */
export function latestTag(tags: string[], prefix: string, below?: string): string | undefined {
  const versions = tags
    .filter((t) => t.startsWith(prefix) && /^\d+\.\d+\.\d+$/.test(t.slice(prefix.length)))
    .map((t) => t.slice(prefix.length))
    .filter((v) => below === undefined || compareVersions(v, below) < 0);
  versions.sort(compareVersions);
  const last = versions.at(-1);
  return last === undefined ? undefined : prefix + last;
}

export interface Pull {
  number: number;
  title: string;
  labels: string[];
}

/**
 * What a release says: how the version went up (with the issue of Gasho.Epic that made the series, when `series` is the
 * version's x.y), and the pull requests merged since the tag before it.
 */
export function releaseNotes(version: string, from: string | undefined, pulls: Pull[], series?: Series): string {
  if (from === undefined) return `gasho-web ${version}（${whyOf("first", version)}）\n`;
  const [vx, vy] = parseVersion(version);
  const [fx, fy] = parseVersion(from);
  const why = whyOf(vx !== fx || vy !== fy ? "series" : "patch", version, series);
  const list = pulls.length ? pulls.map((p) => `- #${p.number} ${p.title}`).join("\n") : "なし（main に直接入った変更）";
  return `gasho-web ${from} → ${version}（${why}）\n\n## マージした PR\n\n${list}\n`;
}

async function makePlan(): Promise<Plan> {
  const base = git("rev-parse", "HEAD");
  const tags = git("tag", "--list", "--merged", "HEAD").split("\n").filter(Boolean);
  const tag = latestTag(tags, TAG_PREFIX);
  const published = publishedVersions();
  if (!tag) {
    // Its first release: the version in its source, as it is (nothing to compare with).
    const version = webVersion(ROOT);
    parseVersion(version);
    if (published.includes(version)) fail(`${TAG_PREFIX}${version} has a release already (made by hand?): write a newer version in ${VERSION_FILE}`);
    const newest = [...published].sort(compareVersions).at(-1);
    if (newest && compareVersions(version, newest) < 0) fail(`${version} is older than the release ${TAG_PREFIX}${newest}: write a newer version in ${VERSION_FILE}`);
    console.log(`gasho-web: no tag yet; first release ${version}`);
    return { base, ref: base, release: { from: "", version, tag: TAG_PREFIX + version, bump: "first", why: whyOf("first", version), pulls: [] } };
  }
  const from = tag.slice(TAG_PREFIX.length);
  // The programs carry the version: one run builds them from one commit. A tag left unpublished goes first, alone.
  if (!published.includes(from)) {
    console.log(`${tag}: tagged but its release is not published yet; publishing it, and what is new in the next run`);
    return { base, ref: tag, pending: tag };
  }
  const source = webVersion(ROOT);
  if (source !== from) console.log(`::warning::gasho-web: the source says ${source}, the last tag ${tag}; the tag wins`);
  let series: Series;
  try {
    series = await readSeries();
  } catch (e) {
    fail(`the series cannot be read, so nothing is released: ${e instanceof Error ? e.message : String(e)}`);
  }
  const changed = git("diff", "--name-only", tag, "HEAD", "--", ...SOURCES).split("\n").filter(Boolean);
  let next: ReturnType<typeof nextVersion>;
  try {
    next = nextVersion(from, series.series, changed.length > 0);
  } catch (e) {
    fail(`${e instanceof Error ? e.message : String(e)} (${EPIC_REPO}#${series.issue}): nothing is released`);
  }
  if (!next) {
    console.log(`gasho-web: no change since ${tag} (series ${series.series})`);
    return { base, ref: base };
  }
  const { version, bump } = next;
  const pulls = pullRequests(`${tag}..HEAD`);
  console.log(`gasho-web: ${from} → ${version} (${bump}; series ${series.series}; ${changed.length} files changed; pull requests ${pulls.map((p) => `#${p.number}`).join(", ") || "none"})`);
  return {
    base,
    ref: base,
    release: { from, version, tag: TAG_PREFIX + version, bump, why: whyOf(bump, version, series), pulls: pulls.map((p) => p.number) },
  };
}

/** The merged pull requests of the commits in `range` that touch the sources. A commit pushed to main directly has none. */
function pullRequests(range: string): Pull[] {
  const shas = git("log", "--format=%H", range, "--", ...SOURCES).split("\n").filter(Boolean);
  const pulls = new Map<number, Pull>();
  for (const sha of shas) {
    const args = ["api", `repos/{owner}/{repo}/commits/${sha}/pulls`, "--jq", "[.[] | select(.merged_at != null) | {number, title, labels: [.labels[].name]}]"];
    const gh = spawnSync("gh", args, { cwd: ROOT, encoding: "utf8" });
    if (gh.status !== 0) {
      if (/No commit found/.test(gh.stderr)) {
        console.log(`::warning::${sha.slice(0, 7)} is not on GitHub; it counts as a fix`);
        continue;
      }
      fail(`gh ${args.join(" ")} failed: ${gh.stderr || gh.error?.message}`);
    }
    for (const p of JSON.parse(gh.stdout) as Pull[]) pulls.set(p.number, p);
  }
  return [...pulls.values()].sort((a, b) => a.number - b.number);
}

interface Release {
  tagName: string;
  isDraft: boolean;
}

function releases(): Release[] {
  const out = run("gh", ["release", "list", "--limit", "1000", "--json", "tagName,isDraft"]);
  return (JSON.parse(out) as Release[]).filter((r) => r.tagName.startsWith(TAG_PREFIX));
}

/** The versions with a published release (not a draft). */
function publishedVersions(): string[] {
  return releases()
    .filter((r) => !r.isDraft)
    .map((r) => r.tagName.slice(TAG_PREFIX.length))
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v));
}

function writeVersion(version: string): void {
  try {
    writeVersionIn(ROOT, version);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
}

/** The screen, built as web-<version>: a page of another build reloads (lib/server-update.ts). */
function buildScreen(version: string): void {
  run("npm", ["run", "web:build"], "inherit", { GASHO_WEB_BUILD: `web-${version}` });
}

function build(version: string): void {
  const manifest = pack();
  if (manifest.version !== version) fail(`built gasho-web ${manifest.version}, not ${version}`);
}

function commit(plan: Plan): string {
  const r = plan.release;
  if (!r) return "";
  if (git("rev-parse", "HEAD") !== plan.base) fail("HEAD is not the commit the plan was made on");
  const others = git("diff", "--name-only", "HEAD").split("\n").filter((f) => f && f !== VERSION_FILE);
  if (others.length) fail(`files other than the version changed: ${others.join(", ")}`);
  const pulls = r.pulls.length ? `：${r.pulls.map((n) => `#${n}`).join(" ")}` : "";
  const line = r.bump === "first" ? `gasho-web ${r.version}（${r.why}）` : `gasho-web ${r.from} → ${r.version}（${r.why}）${pulls}`;
  // The version may be written already (by a pull request): then the tag goes on the commit the plan was made on.
  if (git("diff", "--name-only", "HEAD", "--", VERSION_FILE)) {
    git("-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "commit", "-m", `gasho-web ${r.version} を公開する`, "-m", line, "--", VERSION_FILE);
  } else {
    console.log(`::notice::the source already says ${r.version}; tagging ${plan.base.slice(0, 7)} without a commit`);
  }
  git("tag", r.tag);
  // At once, so that main never gets the version without the tag, nor the tag without main.
  try {
    run("git", ["push", "--atomic", "origin", "HEAD:refs/heads/main", `refs/tags/${r.tag}`], "inherit");
  } catch (e) {
    const remote = git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0] ?? "";
    if (remote === plan.base) throw e;
    git("tag", "-d", r.tag);
    console.log(`::notice::main moved on (${remote.slice(0, 7)}) while releasing; the next run releases it`);
    return "";
  }
  console.log(`pushed ${git("rev-parse", "--short", "HEAD")} to main with ${r.tag}`);
  return r.tag;
}

/**
 * What the release of `tag` says, from the tag before it (the newest older one in its history). The issue of the series
 * is said when the series still is the tag's x.y (a tag published by a later run may be of an older series).
 */
async function notesOf(tag: string): Promise<string> {
  const version = tag.slice(TAG_PREFIX.length);
  const tags = git("tag", "--list", "--merged", tag).split("\n").filter(Boolean);
  const previous = latestTag(tags, TAG_PREFIX, version);
  const series = await readSeries().catch((e: unknown) => {
    console.log(`::warning::the release does not say the issue of the series: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  });
  return releaseNotes(version, previous?.slice(TAG_PREFIX.length), previous ? pullRequests(`${previous}..${tag}`) : [], series);
}

/**
 * Makes the release of `tag` with the files pack.ts built in dist/release, from the tag's commit (the checkout: a tag
 * of an earlier run is published by a run of its own), as a draft, and publishes it once all its files are there.
 */
async function publish(tag: string): Promise<void> {
  const version = tag.slice(TAG_PREFIX.length);
  const existing = releases().find((r) => r.tagName === tag);
  if (existing && !existing.isDraft) {
    console.log(`${tag} is already published`);
    return;
  }
  if (git("rev-parse", "HEAD") !== git("rev-parse", `${tag}^{commit}`)) fail(`the files were built from ${git("rev-parse", "--short", "HEAD")}, not from ${tag}`);
  const manifest = readManifest();
  if (manifest.version !== version) fail(`dist/release is of ${manifest.version}, not ${version}`);
  if (existing) {
    console.log(`${tag}: deleting the draft a failed run left`);
    run("gh", ["release", "delete", tag, "--yes"], "inherit");
  }
  const notes = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gasho-web-notes-")), "notes.md");
  fs.writeFileSync(notes, await notesOf(tag));
  const prerelease = process.env.WEB_PRERELEASE === "true";
  const files = releaseFiles(manifest).map((f) => path.join(OUT, f));
  run("gh", ["release", "create", tag, "--draft", "--verify-tag", "--title", `gasho-web ${version}`, "--notes-file", notes, ...(prerelease ? ["--prerelease"] : []), ...files], "inherit");
  run("gh", ["release", "edit", tag, "--draft=false"], "inherit");
  console.log(`published ${tag}${prerelease ? " (pre-release)" : ""}: ${releaseFiles(manifest).join(", ")}`);
}

function git(...args: string[]): string {
  return run("git", args).trim();
}

function run(cmd: string, args: string[], stdio: "pipe" | "inherit" = "pipe", env?: Record<string, string>): string {
  return execFileSync(cmd, args, { cwd: ROOT, env: env && { ...process.env, ...env }, encoding: "utf8", stdio: stdio === "inherit" ? "inherit" : ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 }) ?? "";
}

function fail(message: string): never {
  throw new Error(message);
}

function output(values: Record<string, string>): void {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  fs.appendFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(""));
}

function planFromEnv(): Plan {
  const text = process.env.PLAN;
  if (!text) fail("PLAN is not set: give it what plan wrote");
  return JSON.parse(text) as Plan;
}

if (import.meta.main) {
  const step = process.argv[2];
  if (step === "plan") {
    const plan = await makePlan();
    console.log(JSON.stringify(plan, null, 2));
    output({
      plan: JSON.stringify(plan),
      release: String(plan.release !== undefined),
      todo: String(plan.release !== undefined || plan.pending !== undefined),
      pending: plan.pending ?? "",
      ref: plan.ref,
      base: plan.base,
    });
  } else if (step === "apply") {
    const r = planFromEnv().release;
    if (r) {
      writeVersion(r.version);
      console.log(`gasho-web: wrote ${r.version}`);
    }
  } else if (step === "web") {
    const plan = planFromEnv();
    const version = plan.release?.version ?? plan.pending?.slice(TAG_PREFIX.length);
    if (version) buildScreen(version);
  } else if (step === "pack") {
    const plan = planFromEnv();
    const version = plan.release?.version ?? plan.pending?.slice(TAG_PREFIX.length);
    if (version) build(version);
  } else if (step === "commit") {
    output({ tag: commit(planFromEnv()) });
  } else if (step === "publish") {
    const tag = process.env.TAG;
    if (!tag) fail("TAG is not set: give it the tag to publish");
    await publish(tag);
  } else if (step === "notes" && process.argv[3]) {
    process.stdout.write(await notesOf(process.argv[3]));
  } else {
    console.error("usage: node scripts/release.ts plan | apply | web | pack | commit | publish | notes <tag>");
    process.exit(2);
  }
}
