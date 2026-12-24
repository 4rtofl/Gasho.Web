// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// How release.ts chooses the version of gasho-web and what its release says: node --test scripts/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { GITLINK_URL, parseGitlink } from "./gitlink.ts";
import { ROOT } from "./native.ts";
import { compareVersions, latestTag, nextVersion, parseSeries, type Plan, readSeries, releaseNotes, SOURCES, TAG_PREFIX } from "./release.ts";

const fix = { number: 3, title: "直す", labels: ["bug"] };
const feature = { number: 4, title: "足す", labels: ["enhancement"] };

test("what goes into a release is in the repository, and the workflow releases gasho-web alone", () => {
  for (const source of SOURCES) assert.ok(fs.existsSync(path.join(ROOT, source)), source);
  assert.ok(!fs.existsSync(path.join(ROOT, "packages/plugin-sdk/package.json")));
  const workflow = fs.readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8");
  const jobs = [...workflow.slice(workflow.indexOf("\njobs:\n")).matchAll(/^ {2}([a-z-]+):$/gm)].map((m) => m[1]);
  assert.deepEqual(jobs, ["plan", "macos", "macos-record", "native", "release"]);
});

test("a newer series makes <series>.0, even with nothing changed", () => {
  assert.deepEqual(nextVersion("1.0.0", "1.3", true), { version: "1.3.0", bump: "series" });
  assert.deepEqual(nextVersion("1.0.0", "1.3", false), { version: "1.3.0", bump: "series" });
  assert.deepEqual(nextVersion("1.3.7", "1.4", false), { version: "1.4.0", bump: "series" });
});

test("x goes up with the series as y does", () => {
  assert.deepEqual(nextVersion("0.1.3", "1.3", false), { version: "1.3.0", bump: "series" });
  assert.deepEqual(nextVersion("1.9.2", "2.0", false), { version: "2.0.0", bump: "series" });
  assert.deepEqual(nextVersion("0.12.0", "1.0", true), { version: "1.0.0", bump: "series" });
});

test("the same series makes z go up when something changed, and nothing when not", () => {
  assert.deepEqual(nextVersion("1.3.0", "1.3", true), { version: "1.3.1", bump: "patch" });
  assert.deepEqual(nextVersion("1.3.9", "1.3", true), { version: "1.3.10", bump: "patch" });
  assert.equal(nextVersion("1.3.0", "1.3", false), undefined);
});

test("an older series, or one that is not x.y, stops the release", () => {
  assert.throws(() => nextVersion("1.3.0", "1.2", true), /older/);
  assert.throws(() => nextVersion("2.0.0", "1.9", false), /older/);
  assert.throws(() => nextVersion("1.3.0", "1.3.0", true), /x\.y/);
  assert.throws(() => nextVersion("x", "1.3", true), /x\.y\.z/);
});

test("versions.json is the series and the issue of Gasho.Epic; anything else cannot be read", async () => {
  assert.deepEqual(parseSeries('{"series": "1.3", "issue": 6}'), { series: "1.3", issue: 6 });
  assert.throws(() => parseSeries("not json"), /JSON/);
  assert.throws(() => parseSeries("null"), /x\.y/);
  assert.throws(() => parseSeries('{"series": "1.3.0", "issue": 6}'), /x\.y/);
  assert.throws(() => parseSeries('{"series": 1.3, "issue": 6}'), /x\.y/);
  assert.throws(() => parseSeries('{"series": "1.3"}'), /issue/);
  assert.throws(() => parseSeries('{"series": "1.3", "issue": "6"}'), /issue/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-web-series-"));
  const file = path.join(dir, "versions.json");
  fs.writeFileSync(file, '{"series": "1.3", "issue": 6}\n');
  assert.deepEqual(await readSeries(file), { series: "1.3", issue: 6 });
  assert.deepEqual(await readSeries(pathToFileURL(file).href), { series: "1.3", issue: 6 });
  await assert.rejects(readSeries(path.join(dir, "missing.json")), /ENOENT/);
  await assert.rejects(readSeries("http://127.0.0.1:1/versions.json"), /could not read the series/);
});

test("the last tag is the newest web-v<x.y.z>, below a version when given", () => {
  const tags = ["web-v0.1.0", "web-v0.10.0", "web-v0.2.0", "hub-v1.0.0", "web-vbad", "v9.9.9"];
  assert.equal(TAG_PREFIX, "web-v");
  assert.equal(latestTag(tags, TAG_PREFIX), "web-v0.10.0");
  assert.equal(latestTag(tags, TAG_PREFIX, "0.10.0"), "web-v0.2.0");
  assert.equal(latestTag(["hub-v1.0.0"], TAG_PREFIX), undefined);
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
});

test("a release says how the version went up and the pull requests merged", () => {
  const series = { series: "1.3", issue: 6 };
  assert.equal(releaseNotes("0.1.0", undefined, []), "gasho-web 0.1.0（最初の公開）\n");
  assert.match(releaseNotes("1.3.0", "1.0.0", [fix, feature], series), /^gasho-web 1\.0\.0 → 1\.3\.0（系列 1\.3。4rtofl\/Gasho\.Epic#6）\n\n## マージした PR\n\n- #3 直す\n- #4 足す\n$/);
  assert.match(releaseNotes("1.3.0", "1.0.0", [], series), /（系列 1\.3。4rtofl\/Gasho\.Epic#6）[\s\S]*なし/);
  assert.match(releaseNotes("2.0.0", "1.3.4", [fix], series), /（系列 2\.0）/);
  assert.match(releaseNotes("1.3.0", "1.0.0", [fix]), /（系列 1\.3）/);
  assert.match(releaseNotes("1.3.1", "1.3.0", [feature], series), /（修正）/);
  assert.match(releaseNotes("1.3.1", "1.3.0", []), /（修正）[\s\S]*なし/);
});

// plan, apply and commit, run in a repository of their own: the scripts release.ts runs with, the version's file, and
// stand-ins for gh (the releases, in a file; the pull requests of a commit, written in its subject as "pr:<what gh
// prints>"). The series and the gitlink of Gasho.Epic are files.

const FAKE_GH = `#!/bin/sh
case "$1" in
  release) exec cat "$(dirname "$0")/releases.json" ;;
esac
sha=$(echo "$2" | sed 's#.*/commits/\\([0-9a-f]*\\)/pulls#\\1#')
subject=$(git log -1 --format=%s "$sha")
case "$subject" in
  *pr:*) echo "\${subject#*pr:}" ;;
  *) echo "gh: No commit found for SHA: $sha (HTTP 422)" >&2; exit 1 ;;
esac
`;

const temps: string[] = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

function releaseRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gasho-release-web-")));
  temps.push(dir);
  const bin = path.join(dir, ".bin");
  const repo = path.join(dir, "repo");
  for (const file of ["release.ts", "pack.ts", "native.ts", "version.ts", "gitlink.ts"]) {
    fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
    fs.copyFileSync(path.join(import.meta.dirname, file), path.join(repo, "scripts", file));
  }
  fs.mkdirSync(path.join(repo, "go/internal/version"), { recursive: true });
  fs.writeFileSync(path.join(repo, "go/internal/version/version.go"), 'package version\n\nvar Version = "1.3.0"\n');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  git("tag", "web-v1.3.0");
  const released = (tags: string[]) => fs.writeFileSync(path.join(bin, "releases.json"), JSON.stringify(tags.map((tagName) => ({ tagName, isDraft: false }))));
  released(["web-v1.3.0"]);
  const seriesFile = path.join(dir, "versions.json");
  fs.writeFileSync(seriesFile, '{"series": "1.3", "issue": 6}\n');
  const gitlinkFile = path.join(dir, "gitlink");
  let gitlink: string | undefined;
  const change = (file: string, subject: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), `${subject}\n`);
    git("add", "-A");
    git("commit", "-q", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  const step = (name: string, extra: Record<string, string> = {}) => {
    const output = path.join(dir, `output-${name}`);
    fs.rmSync(output, { force: true });
    // The gitlink as a file holding the bare sha: HEAD unless pointed elsewhere.
    fs.writeFileSync(gitlinkFile, `${gitlink ?? git("rev-parse", "HEAD")}\n`);
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(repo, "scripts/release.ts"), name], {
      cwd: repo,
      env: { ...env, GITHUB_OUTPUT: output, GASHO_SERIES_URL: seriesFile, GASHO_GITLINK_URL: pathToFileURL(gitlinkFile).href, ...extra },
      encoding: "utf8",
    });
    const values = Object.fromEntries(
      (fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "")
        .split("\n")
        .filter(Boolean)
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, output: values };
  };
  const ok = (name: string, extra: Record<string, string> = {}) => {
    const r = step(name, extra);
    assert.equal(r.status, 0, r.stderr);
    return r;
  };
  const plan = (extra: Record<string, string> = {}) => JSON.parse(ok("plan", extra).output.plan ?? "{}") as Plan;
  return { repo, dir, git, change, released, point: (sha?: string) => (gitlink = sha), step, ok, plan };
}

test("plan releases from the gitlink of Gasho.Epic: what main has past it is not released", () => {
  const r = releaseRepo();
  const first = r.git("rev-parse", "HEAD");
  const fixed = r.change("go/cmd/gasho-web/main.go", 'pr:[{"number":7,"title":"直す","labels":[]}]');
  r.change("apps/web/src/main.tsx", 'pr:[{"number":8,"title":"次","labels":[]}]');

  // main moved on, the gitlink did not.
  r.point(first);
  const none = r.ok("plan");
  assert.deepEqual([none.output.base, none.output.ref, none.output.todo], [first, first, "false"]);
  assert.match(none.stdout, /no change from web-v1\.3\.0 to the gitlink/);

  // The gitlink moved to the fix: released from it, with what is up to it only.
  r.point(fixed);
  const plan = r.plan();
  assert.deepEqual([plan.base, plan.ref, plan.release?.version, plan.release?.bump, plan.release?.pulls], [fixed, fixed, "1.3.1", "patch", [7]]);
  assert.equal(plan.release?.epic, undefined);

  // A newer series is released from the gitlink, even with nothing changed.
  r.point(first);
  fs.writeFileSync(path.join(r.dir, "versions.json"), '{"series": "1.4", "issue": 9}\n');
  assert.deepEqual([r.plan().release?.version, r.plan().base], ["1.4.0", first]);
});

test("plan stops when the gitlink cannot be read, as when the series cannot", () => {
  const r = releaseRepo();
  for (const url of ["http://127.0.0.1:1/gitlink", pathToFileURL(path.join(r.dir, "missing")).href]) {
    const stopped = r.step("plan", { GASHO_GITLINK_URL: url });
    assert.notEqual(stopped.status, 0);
    assert.match(stopped.stderr, /the gitlink cannot be read, so nothing is released/);
  }
  r.point("f".repeat(40));
  assert.match(r.step("plan").stderr, /is not in this repository/);
});

test("plan ends well with nothing when the last tag is not an ancestor of the gitlink, and still publishes a pending tag", () => {
  const r = releaseRepo();
  const first = r.git("rev-parse", "HEAD");
  r.change("go/cmd/gasho-web/main.go", "pr:[]");
  // A tag made from main past the gitlink (before the releases moved to the gitlink).
  r.git("tag", "web-v1.3.1");
  r.released(["web-v1.3.0", "web-v1.3.1"]);
  r.point(first);
  const none = r.ok("plan");
  assert.equal(none.output.todo, "false");
  assert.match(none.stdout, /web-v1\.3\.1 is not an ancestor of the gitlink/);

  // The tag's release is not published yet: it goes first, alone, whatever the gitlink.
  r.released(["web-v1.3.0"]);
  const pending = r.plan();
  assert.deepEqual([pending.ref, pending.pending, pending.release], ["web-v1.3.1", "web-v1.3.1", undefined]);
  // apply writes the pending tag's version: its commit does not say it.
  r.git("checkout", "-q", "web-v1.3.1");
  r.ok("apply", { PLAN: JSON.stringify(pending) });
  assert.match(fs.readFileSync(path.join(r.repo, "go/internal/version/version.go"), "utf8"), /var Version = "1\.3\.1"/);
});

test("plan releases nothing from a gitlink from before releases came from it", () => {
  const r = releaseRepo();
  r.git("rm", "-q", "scripts/gitlink.ts");
  const old = r.change("go/cmd/gasho-web/main.go", "pr:[]");
  r.point(old);
  // release.ts itself still needs gitlink.ts: the scripts of main read the gitlink.
  r.git("checkout", "-q", "HEAD~1", "--", "scripts/gitlink.ts");
  r.git("commit", "-q", "-m", "back");
  const none = r.ok("plan");
  assert.equal(none.output.todo, "false");
  assert.match(none.stdout, /from before releases came from it/);
});

test("commit tags the gitlink's commit and pushes only the tag, and commits nothing", () => {
  const r = releaseRepo();
  const fixed = r.change("go/cmd/gasho-web/main.go", "pr:[]");
  const origin = path.join(r.dir, "origin.git");
  r.git("init", "-q", "--bare", origin);
  r.git("remote", "add", "origin", origin);
  r.git("push", "-q", "origin", "main");
  const plan = r.plan();
  assert.equal(plan.release?.tag, "web-v1.3.1");
  r.ok("apply", { PLAN: JSON.stringify(plan) });
  assert.equal(r.ok("commit", { PLAN: JSON.stringify(plan) }).output.tag, "web-v1.3.1");
  const remote = (ref: string) => r.git("--git-dir", origin, "rev-parse", ref);
  assert.equal(remote("refs/heads/main"), fixed);
  assert.equal(remote("web-v1.3.1^{commit}"), fixed);
  assert.equal(r.git("rev-parse", "HEAD"), fixed);
  assert.match(r.git("show", "HEAD:go/internal/version/version.go"), /var Version = "1\.3\.0"/);
});

test("the gitlink is a sha of 40 digits, alone or as the contents API's .sha", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  assert.equal(parseGitlink(`${sha}\n`), sha);
  assert.equal(parseGitlink(JSON.stringify({ type: "submodule", sha })), sha);
  assert.throws(() => parseGitlink("{bad"), /not JSON/);
  assert.throws(() => parseGitlink('{"message": "Not Found"}'), /40 digits/);
  assert.throws(() => parseGitlink(sha.slice(1)), /40 digits/);
  assert.match(GITLINK_URL, /^https:\/\/api\.github\.com\/repos\/4rtofl\/Gasho\.Epic\/contents\/Gasho\.Web$/);
});

test("a release says the pull request of Gasho.Epic it was made from, when known", () => {
  const epic = { number: 240, title: "まとめる", issues: [232] };
  assert.match(releaseNotes("1.3.1", "1.3.0", [fix], undefined, epic), /## 元にした 4rtofl\/Gasho\.Epic の PR\n\n4rtofl\/Gasho\.Epic#240 まとめる（4rtofl\/Gasho\.Epic#232）\n\n## マージした PR\n\n- #3 直す\n$/);
  assert.equal(releaseNotes("0.1.0", undefined, [], undefined, { ...epic, issues: [] }), "gasho-web 0.1.0（最初の公開）\n\n## 元にした 4rtofl/Gasho.Epic の PR\n\n4rtofl/Gasho.Epic#240 まとめる\n");
});
