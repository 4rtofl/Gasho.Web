// Publishes the plugin SDK (@4rtofl/gasho-plugin-sdk) to GitHub Packages from main, as 4rtofl/Gasho's scripts/release.ts
// did until it moved here (4rtofl/Gasho.Epic#98): the SDK jobs of .github/workflows/release.yml run it, only while the
// Actions variable SDK_RELEASE is true. The SDK is released when what goes into it (SOURCES) changed since its last tag
// (plugin-sdk-v<version>); without any tag yet, it is released at the version in its source.
//
// Versions are x.y.z, counted apart from the series of gasho-web (versions.json). x is fixed: the plugin API's major (1).
// y goes up for a new feature and z for a fix; z goes back to 0 when y goes up. A release is a feature when a pull
// request merged since the last tag has the label "enhancement", or when the plugin API's version (PLUGIN_API) changed.
// Pull requests do not touch the version: the release writes it into the source, commits that to main and tags the
// commit.
//
// The version counts up from the newest of the last tag here and the versions on GitHub Packages: 1.33.0 was published
// from 4rtofl/Gasho after its history came here, so it has no tag here (the last one is plugin-sdk-v1.32.1). What changed
// is still told from the last tag. A version already on GitHub Packages is never published again: the plan stops.
//
//   node scripts/release-sdk.ts plan      what to release, and the tag not published yet (also fine to run by hand)
//   node scripts/release-sdk.ts apply     writes the new version into the source
//   node scripts/release-sdk.ts pack      builds the package, to check it before anything is pushed
//   node scripts/release-sdk.ts commit    commits the version, tags the commit and pushes both to main at once
//   node scripts/release-sdk.ts publish   builds each tag still to publish and publishes it to GitHub Packages
//
// The steps after plan read the plan from $PLAN, and publish the new tag from $TAGS. In GitHub Actions, plan and commit
// write their results to $GITHUB_OUTPUT; plan also gives the commit it was made on (base), for the other steps to run on.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sdkDependencies } from "../packages/plugin-sdk/scripts/tools.ts";

const root = path.resolve(import.meta.dirname, "..");

/** The label that makes a merged pull request a new feature (y goes up) instead of a fix (z goes up). */
export const FEATURE_LABEL = "enhancement";
/** The name on GitHub Packages. */
export const NAME = "@4rtofl/gasho-plugin-sdk";
export const TAG_PREFIX = "plugin-sdk-v";
/** x of x.y.z: the plugin API's major. plan checks that they still agree. */
export const MAJOR = 1;
/** What goes into the package: a change under these paths releases it. The protocol's types go in as lib/protocol.d.ts. */
export const SOURCES = ["packages/plugin-sdk", "packages/protocol/src", "tsconfig.base.json"];
/** The SDK's package.json takes the build tools' versions from the screen's. */
const TOOLS_FILE = "apps/web/package.json";
/** The file that holds the name (pack.ts writes it into the package). */
const NAME_FILE = "packages/plugin-sdk/scripts/pack.ts";
const API_FILE = "packages/plugin-sdk/src/exports.js";
const SDK_JSON = "packages/plugin-sdk/package.json";
const LOCK = "package-lock.json";
const VERSION_FILES = [SDK_JSON, LOCK];
const PACK_SCRIPT = "packages/plugin-sdk/scripts/pack.ts";
const OUT = "packages/plugin-sdk/dist/package";

export type Bump = "minor" | "patch" | "first";

// ---- Versions ----

export function parseVersion(version: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`not a version of the form x.y.z: ${version}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The version after `last`: y up and z back to 0 for a feature, z up for a fix. x stays `major`. */
export function nextVersion(last: string, bump: Exclude<Bump, "first">, major: number): string {
  const [x, y, z] = parseVersion(last);
  if (x !== major) throw new Error(`the last version ${last} does not have the fixed x ${major}`);
  return bump === "minor" ? `${x}.${y + 1}.0` : `${x}.${y}.${z + 1}`;
}

export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  return va[0] - vb[0] || va[1] - vb[1] || va[2] - vb[2];
}

/** The newest of the versions of the form x.y.z; others (pre-releases) are ignored. */
export function newest(versions: string[]): string | undefined {
  return versions.filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareVersions).at(-1);
}

/** The newest of the tags `<prefix><x.y.z>`; other tags with the prefix are ignored. */
export function latestTag(tags: string[], prefix: string): string | undefined {
  const last = newest(tags.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length)));
  return last === undefined ? undefined : prefix + last;
}

export function pluginApi(source: string): string | undefined {
  return /PLUGIN_API = "([^"]+)"/.exec(source)?.[1];
}

/**
 * Whether the source of the name file (at some commit) builds the package under `name`. A tag made before the package
 * was renamed (the scope follows the GitHub organization) builds it under its old name, which can no longer be published.
 */
export function namedAs(source: string, name: string): boolean {
  return source.includes(`"${name}"`);
}

// ---- The plan ----

export interface Release {
  from: string;
  version: string;
  tag: string;
  bump: Bump;
  /** Why the version goes up as it does, for the log and the commit. */
  why: string;
  pulls: number[];
}

export interface Plan {
  /** The commit of main the plan was made on. */
  base: string;
  release?: Release;
  /** Tags whose version is not on GitHub Packages yet (a publish that failed after the tag was pushed). */
  pending: string[];
}

interface Pull {
  number: number;
  labels: string[];
}

function makePlan(): Plan {
  const base = git("rev-parse", "HEAD");
  const tags = git("tag", "--list", "--merged", "HEAD").split("\n").filter(Boolean);
  const published = publishedVersions(NAME);
  const tag = latestTag(tags, TAG_PREFIX);
  if (!tag) {
    // Its first release: the version in its source, as it is (nothing to compare with).
    const version = readVersion();
    if (published.includes(version)) fail(`${NAME}@${version} is published but has no tag ${TAG_PREFIX}${version} on main: write a newer version in ${SDK_JSON}`);
    const latest = newest(published);
    if (latest && compareVersions(version, latest) < 0) fail(`${version} is older than ${NAME}@${latest} on GitHub Packages: write a newer version in ${SDK_JSON}`);
    console.log(`SDK: no tag yet; first release ${version}`);
    return { base, release: { from: "", version, tag: TAG_PREFIX + version, bump: "first", why: "最初の公開", pulls: [] }, pending: [] };
  }
  const tagged = tag.slice(TAG_PREFIX.length);
  const pending: string[] = [];
  if (!published.includes(tagged)) {
    // Built under the package's old name, it cannot be published: the next version carries what it had.
    if (namedAs(showIfThere(tag, NAME_FILE), NAME)) pending.push(tag);
    else console.log(`::warning::${tag} was made before ${NAME} took its name; it is not published`);
  }
  // A version published without a tag here (from 4rtofl/Gasho, before the SDK moved) counts as the last one.
  const latest = newest(published);
  const from = latest && compareVersions(latest, tagged) > 0 ? latest : tagged;
  if (from !== tagged) console.log(`SDK: ${NAME}@${from} on GitHub Packages is newer than ${tag}; counting from it`);
  const source = readVersion();
  if (source !== from) console.log(`::notice::SDK: the source says ${source}, the last version is ${from}; the release writes the next one`);

  const changed = [...git("diff", "--name-only", tag, "HEAD", "--", ...SOURCES).split("\n").filter(Boolean), ...toolsChanged(tag)];
  if (changed.length === 0) {
    console.log(`SDK: no change since ${tag}`);
    for (const t of pending) console.log(`${t}: tagged but not on GitHub Packages yet, publishing it`);
    return { base, pending };
  }

  const apiThen = pluginApi(showIfThere(tag, API_FILE));
  const apiNow = pluginApi(show("HEAD", API_FILE)) ?? fail(`PLUGIN_API not found in ${API_FILE}`);
  if (Number(apiNow.split(".")[0]) !== MAJOR) {
    fail(`the plugin API is now ${apiNow}; its major must be the SDK's (${MAJOR}): change MAJOR in scripts/release-sdk.ts`);
  }
  const pulls = pullRequests(tag, [...new Set([...SOURCES, ...changed])]);
  const features = pulls.filter((p) => p.labels.includes(FEATURE_LABEL)).map((p) => p.number);
  const reasons: string[] = [];
  if (apiThen !== apiNow) reasons.push(`PLUGIN_API ${apiThen ?? "-"} → ${apiNow}`);
  if (features.length) reasons.push(`${FEATURE_LABEL}: ${features.map((n) => `#${n}`).join(", ")}`);
  const bump = reasons.length ? "minor" : "patch";
  const version = nextVersion(from, bump, MAJOR);
  if (published.includes(version)) fail(`${NAME}@${version} is already on GitHub Packages: it is not published again`);
  console.log(`SDK: ${from} → ${version} (${bump}; ${changed.length} files changed since ${tag}; pull requests ${pulls.map((p) => `#${p.number}`).join(", ") || "none"})`);
  for (const t of pending) console.log(`${t}: tagged but not on GitHub Packages yet, publishing it`);
  return {
    base,
    release: {
      from,
      version,
      tag: TAG_PREFIX + version,
      bump,
      why: bump === "minor" ? `機能の追加。${reasons.join("、")}` : "修正",
      pulls: pulls.map((p) => p.number),
    },
    pending,
  };
}

/** The screen's package.json, when the build tools' versions the SDK takes from it changed since `tag`. */
function toolsChanged(tag: string): string[] {
  const tools = (ref: string) => {
    try {
      return JSON.stringify(sdkDependencies(JSON.parse(show(ref, TOOLS_FILE))));
    } catch {
      return undefined;
    }
  };
  return tools(tag) === tools("HEAD") ? [] : [TOOLS_FILE];
}

/** The merged pull requests of the commits after `tag` that touch `paths`. A commit pushed to main directly has none. */
function pullRequests(tag: string, paths: string[]): Pull[] {
  const shas = git("log", "--format=%H", `${tag}..HEAD`, "--", ...paths).split("\n").filter(Boolean);
  const pulls = new Map<number, Pull>();
  for (const sha of shas) {
    const args = ["api", `repos/{owner}/{repo}/commits/${sha}/pulls`, "--jq", "[.[] | select(.merged_at != null) | {number, labels: [.labels[].name]}]"];
    const gh = spawnSync("gh", args, { cwd: root, encoding: "utf8" });
    if (gh.status !== 0) {
      // A commit not pushed yet, when plan runs by hand on a local branch.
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

/** The versions of a package on GitHub Packages; none for a package not published yet (npm's E404). */
function publishedVersions(name: string): string[] {
  let out: string;
  try {
    out = execFileSync("npm", ["view", name, "versions", "--json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
  } catch (e) {
    const said = `${(e as { stdout?: unknown }).stdout ?? ""}\n${(e as { stderr?: unknown }).stderr ?? ""}`;
    if (/\bE404\b/.test(said)) return [];
    process.stderr.write(said);
    throw e;
  }
  const versions = JSON.parse(out) as string | string[];
  return Array.isArray(versions) ? versions : [versions];
}

// ---- The steps ----

function readVersion(): string {
  return (JSON.parse(read(SDK_JSON)) as { version: string }).version;
}

function writeVersion(version: string): void {
  const sdk = JSON.parse(read(SDK_JSON)) as { version: string };
  sdk.version = version;
  write(SDK_JSON, `${JSON.stringify(sdk, null, 2)}\n`);
  // npm ci refuses a lockfile whose workspace versions differ from the package.json files.
  const lock = JSON.parse(read(LOCK)) as { packages: Record<string, { version?: string }> };
  const entry = lock.packages["packages/plugin-sdk"] ?? fail(`packages/plugin-sdk not found in ${LOCK}`);
  entry.version = version;
  write(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
}

function commit(plan: Plan): string[] {
  const r = plan.release;
  if (!r) return [];
  if (git("rev-parse", "HEAD") !== plan.base) fail("HEAD is not the commit the plan was made on");
  const others = git("diff", "--name-only", "HEAD").split("\n").filter((f) => f && !VERSION_FILES.includes(f));
  if (others.length) fail(`files other than the version changed: ${others.join(", ")}`);

  const pulls = r.pulls.length ? `：${r.pulls.map((n) => `#${n}`).join(" ")}` : "";
  const line = r.bump === "first" ? `SDK ${r.version}（${r.why}）` : `SDK ${r.from} → ${r.version}（${r.why}）${pulls}`;
  // The source may say the version already (written by a pull request): then there is nothing to commit, and the tag
  // goes on the commit the plan was made on.
  if (git("diff", "--name-only", "HEAD", "--", ...VERSION_FILES)) {
    git("-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "commit", "-m", `SDK ${r.version} を公開する`, "-m", line, "--", ...VERSION_FILES);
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
    return [];
  }
  console.log(`pushed ${git("rev-parse", "--short", "HEAD")} to main with ${r.tag}`);
  return [r.tag];
}

function publish(tags: string[]): void {
  for (const tag of tags) {
    if (!tag.startsWith(TAG_PREFIX)) fail(`${tag} is not a tag of the SDK`);
    const version = tag.slice(TAG_PREFIX.length);
    if (publishedVersions(NAME).includes(version)) {
      console.log(`${NAME}@${version} is already published`);
      continue;
    }
    if (git("rev-parse", "HEAD") !== git("rev-parse", `${tag}^{commit}`)) {
      git("checkout", "--quiet", "--detach", tag);
      run("npm", ["ci"], "inherit");
    }
    if (readVersion() !== version) fail(`${tag} does not match the version in its source, ${readVersion()}`);
    build(version);
    run("npm", ["publish", path.join(root, OUT)], "inherit");
  }
}

function build(version: string): void {
  run(process.execPath, [path.join(root, PACK_SCRIPT)], "inherit");
  const built = JSON.parse(read(path.join(OUT, "package.json"))) as { name: string; version: string };
  if (built.name !== NAME || built.version !== version) fail(`built ${built.name}@${built.version}, not ${NAME}@${version}`);
}

// ---- Helpers ----

function read(file: string): string {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function write(file: string, text: string): void {
  fs.writeFileSync(path.join(root, file), text);
}

function show(ref: string, file: string): string {
  return git("show", `${ref}:${file}`);
}

/** The file at `ref`, or "" when it is not there (a tag from before the file existed). */
function showIfThere(ref: string, file: string): string {
  return git("ls-tree", "--name-only", ref, "--", file) ? show(ref, file) : "";
}

function git(...args: string[]): string {
  return run("git", args).trim();
}

function run(cmd: string, args: string[], stdio: "pipe" | "inherit" = "pipe"): string {
  return execFileSync(cmd, args, { cwd: root, encoding: "utf8", stdio: stdio === "inherit" ? "inherit" : ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 }) ?? "";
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
    const plan = makePlan();
    console.log(JSON.stringify(plan, null, 2));
    output({
      plan: JSON.stringify(plan),
      release: String(plan.release !== undefined),
      todo: String(plan.release !== undefined || plan.pending.length > 0),
      base: plan.base,
    });
  } else if (step === "apply") {
    const r = planFromEnv().release;
    if (r) {
      writeVersion(r.version);
      console.log(`SDK: wrote ${r.version}`);
    }
  } else if (step === "pack") {
    const r = planFromEnv().release;
    if (r) build(r.version);
  } else if (step === "commit") {
    output({ tags: JSON.stringify(commit(planFromEnv())) });
  } else if (step === "publish") {
    // The new tag first: it is HEAD, so it needs no checkout.
    publish([...(JSON.parse(process.env.TAGS || "[]") as string[]), ...planFromEnv().pending]);
  } else {
    console.error("usage: node scripts/release-sdk.ts plan | apply | pack | commit | publish");
    process.exit(2);
  }
}
