// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// How release-sdk.ts chooses the version of the plugin SDK: node --test scripts/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { after, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { latestTag, NAME, namedAs, newest, nextVersion, parseVersion, type Plan, pluginApi } from "./release-sdk.ts";

test("a feature raises y and puts z back to 0; a fix raises z", () => {
  assert.equal(nextVersion("1.33.0", "minor", 1), "1.34.0");
  assert.equal(nextVersion("1.32.1", "minor", 1), "1.33.0");
  assert.equal(nextVersion("1.33.0", "patch", 1), "1.33.1");
  assert.equal(nextVersion("1.9.9", "patch", 1), "1.9.10");
});

test("x stays fixed", () => {
  assert.throws(() => nextVersion("2.2.0", "minor", 1), /fixed x 1/);
});

test("versions are x.y.z", () => {
  assert.deepEqual(parseVersion("1.34.0"), [1, 34, 0]);
  assert.throws(() => parseVersion("1.34"));
  assert.throws(() => parseVersion("1.34.0-beta.1"));
});

test("the last tag and the newest version are the highest, not the last in the list", () => {
  const tags = ["plugin-sdk-v1.9.0", "plugin-sdk-v1.10.2", "plugin-sdk-v1.10.10", "web-v1.5.0", "plugin-sdk-vx", "plugin-sdk-v1.11.0-rc.1"];
  assert.equal(latestTag(tags, "plugin-sdk-v"), "plugin-sdk-v1.10.10");
  assert.equal(latestTag(tags, "web-v"), "web-v1.5.0");
  assert.equal(latestTag(tags, "none-v"), undefined);
  assert.equal(newest(["1.9.0", "1.33.0", "1.32.1", "1.34.0-rc.1"]), "1.33.0");
  assert.equal(newest([]), undefined);
});

test("the plugin API's version is read from the source", () => {
  assert.equal(pluginApi('export const PLUGIN_API = "1.22";'), "1.22");
  assert.equal(pluginApi("nothing here"), undefined);
});

test("the package's name is in pack.ts, and a tag from before a rename is told apart", () => {
  const pack = fs.readFileSync(path.join(import.meta.dirname, "../packages/plugin-sdk/scripts/pack.ts"), "utf8");
  assert.ok(namedAs(pack, NAME));
  assert.ok(!namedAs('const name = "@old-owner/gasho-plugin-sdk";', NAME));
  assert.ok(!namedAs("", NAME));
});

test("the package says it comes from this repository", () => {
  const pack = fs.readFileSync(path.join(import.meta.dirname, "../packages/plugin-sdk/scripts/pack.ts"), "utf8");
  assert.match(pack, /url: "git\+https:\/\/github\.com\/4rtofl\/Gasho\.Web\.git"/);
  assert.match(pack, /homepage: "https:\/\/github\.com\/4rtofl\/Gasho\.Web\//);
});

// plan and apply, run in a repository of their own: the files the release reads, release-sdk.ts itself, and stand-ins
// for gh (the pull requests of a commit, written in its subject as "pr:<what gh prints>") and npm (the versions
// published, in a file).

const FAKE_GH = `#!/bin/sh
sha=$(echo "$2" | sed 's#.*/commits/\\([0-9a-f]*\\)/pulls#\\1#')
subject=$(git log -1 --format=%s "$sha")
case "$subject" in
  *pr:*) echo "\${subject#*pr:}" ;;
  *) echo "gh: No commit found for SHA: $sha (HTTP 422)" >&2; exit 1 ;;
esac
`;

const FAKE_NPM = `#!/bin/sh
f="$(dirname "$0")/published/$(echo "$2" | tr / _)"
[ -f "$f" ] && exec cat "$f"
echo "npm error code E404" >&2
exit 1
`;

/** The folders made by the helpers below, removed once this file's tests are done. */
const temps: string[] = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

const WEB_TOOLS = { dependencies: { react: "^19.0.0" }, devDependencies: { vite: "^8.0.0", "@vitejs/plugin-react": "^6.0.0", "@tailwindcss/vite": "^4.0.0", tailwindcss: "^4.0.0" } };

function releaseRepo(opts: { tag?: string; published?: string[] } = {}) {
  const tag = opts.tag ?? "plugin-sdk-v1.4.0";
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gasho-release-sdk-")));
  temps.push(dir);
  const bin = path.join(dir, ".bin");
  const repo = path.join(dir, "repo");
  const files: Record<string, string> = {
    "scripts/release-sdk.ts": fs.readFileSync(path.join(import.meta.dirname, "release-sdk.ts"), "utf8"),
    "scripts/gitlink.ts": fs.readFileSync(path.join(import.meta.dirname, "gitlink.ts"), "utf8"),
    "packages/plugin-sdk/scripts/tools.ts": fs.readFileSync(path.join(import.meta.dirname, "../packages/plugin-sdk/scripts/tools.ts"), "utf8"),
    "packages/plugin-sdk/scripts/pack.ts": `const name = "${NAME}";\n`,
    "packages/plugin-sdk/package.json": `${JSON.stringify({ name: "@gasho/plugin-sdk", version: "1.4.0" }, null, 2)}\n`,
    "packages/plugin-sdk/src/exports.js": 'export const PLUGIN_API = "1.4";\n',
    "go/internal/version/version.go": 'var Version = "1.5.0"\n',
    "apps/web/package.json": JSON.stringify(WEB_TOOLS),
    "package-lock.json": `${JSON.stringify({ packages: { "packages/plugin-sdk": { version: "1.4.0" }, "node_modules/react": { version: "19.0.0" } } }, null, 2)}\n`,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  }
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "npm"), FAKE_NPM, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo, env, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  for (const t of ["web-v1.5.0", tag]) git("tag", t);
  const change = (file: string, text: string, subject: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
    git("add", "-A");
    git("commit", "-q", "-m", subject);
  };
  const publish = (versions: string[]) => {
    fs.mkdirSync(path.join(bin, "published"), { recursive: true });
    fs.writeFileSync(path.join(bin, "published", NAME.replace(/\//g, "_")), JSON.stringify(versions));
  };
  publish(opts.published ?? ["1.3.0", "1.4.0"]);
  // The gitlink of Gasho.Epic, as a file: HEAD unless pointed elsewhere.
  const gitlinkFile = path.join(dir, "gitlink");
  let gitlink: string | undefined;
  const point = (sha: string | undefined) => {
    gitlink = sha;
  };
  const step = (name: string, extra: Record<string, string> = {}) => {
    const output = path.join(dir, `output-${name}`);
    fs.rmSync(output, { force: true });
    fs.writeFileSync(gitlinkFile, `${JSON.stringify({ type: "submodule", sha: gitlink ?? git("rev-parse", "HEAD").trim() })}\n`);
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(repo, "scripts/release-sdk.ts"), name], {
      cwd: repo,
      env: { ...env, GITHUB_OUTPUT: output, GASHO_GITLINK_URL: pathToFileURL(gitlinkFile).href, ...extra },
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
  return { repo, git, change, publish, point, step, ok, read: (file: string) => fs.readFileSync(path.join(repo, file), "utf8") };
}

const planOf = (output: Record<string, string>) => JSON.parse(output.plan ?? "{}") as Plan;

test("plan releases the SDK when it changed since its tag: a feature (enhancement or a new plugin API) raises y, a fix z", () => {
  const r = releaseRepo();
  r.change("packages/protocol/src/index.ts", "export {};\n", 'pr:[{"number":13,"labels":["bug"]},{"number":14,"labels":[]}]');
  r.change("README.md", "Gasho.Web\n", "pr:[]");
  const { output } = r.ok("plan");
  const plan = planOf(output);
  assert.deepEqual([plan.release?.from, plan.release?.version, plan.release?.bump, plan.release?.pulls], ["1.4.0", "1.4.1", "patch", [13, 14]]);
  assert.equal(plan.release?.why, "修正");
  assert.deepEqual(plan.pending, []);
  assert.deepEqual([output.release, output.todo], ["true", "true"]);

  r.change("packages/plugin-sdk/src/index.ts", "export {};\n", 'pr:[{"number":15,"labels":["enhancement"]}]');
  assert.deepEqual([planOf(r.ok("plan").output).release?.version, planOf(r.ok("plan").output).release?.why], ["1.5.0", "機能の追加。enhancement: #15"]);

  // A new plugin API is a feature of the SDK.
  r.change("packages/plugin-sdk/src/exports.js", 'export const PLUGIN_API = "1.5";\n', "pr:[]");
  const again = planOf(r.ok("plan").output);
  assert.deepEqual([again.release?.version, again.release?.why], ["1.5.0", "機能の追加。PLUGIN_API 1.4 → 1.5、enhancement: #15"]);

  // apply writes the version into the SDK's package.json and the lockfile, and nothing else.
  r.ok("apply", { PLAN: JSON.stringify(again) });
  assert.equal((JSON.parse(r.read("packages/plugin-sdk/package.json")) as { version: string }).version, "1.5.0");
  assert.equal((JSON.parse(r.read("package-lock.json")) as { packages: Record<string, { version: string }> }).packages["packages/plugin-sdk"]?.version, "1.5.0");
  assert.equal(r.read("go/internal/version/version.go"), 'var Version = "1.5.0"\n');
});

test("plan releases the SDK when the build tools it takes from the screen change, and not for the rest of the screen", () => {
  const r = releaseRepo();
  r.change("apps/web/src/main.tsx", "export {};\n", 'pr:[{"number":16,"labels":["enhancement"]}]');
  r.change("go/internal/version/version.go", 'var Version = "1.5.1"\n', "pr:[]");
  assert.equal(planOf(r.ok("plan").output).release, undefined);

  r.change("apps/web/package.json", JSON.stringify({ ...WEB_TOOLS, devDependencies: { ...WEB_TOOLS.devDependencies, vite: "^8.1.0" } }), 'pr:[{"number":17,"labels":[]}]');
  const plan = planOf(r.ok("plan").output);
  assert.deepEqual([plan.release?.version, plan.release?.pulls], ["1.4.1", [17]]);
});

test("plan counts from a version on GitHub Packages newer than the last tag (published from 4rtofl/Gasho.Legacy), as 1.33.0 → 1.34.0", () => {
  const r = releaseRepo({ tag: "plugin-sdk-v1.32.1", published: ["1.32.0", "1.32.1", "1.33.0"] });
  // Nothing changed since the tag: nothing to release, even though GitHub Packages has a newer version.
  const none = r.ok("plan");
  assert.equal(planOf(none.output).release, undefined);
  assert.deepEqual([none.output.release, none.output.todo], ["false", "false"]);

  r.change("packages/plugin-sdk/src/exports.js", 'export const PLUGIN_API = "1.22";\n', 'pr:[{"number":64,"labels":["bump:minor"]}]');
  const { stdout, output } = r.ok("plan");
  const plan = planOf(output);
  assert.deepEqual([plan.release?.from, plan.release?.version, plan.release?.tag, plan.release?.bump], ["1.33.0", "1.34.0", "plugin-sdk-v1.34.0", "minor"]);
  assert.equal(plan.release?.why, "機能の追加。PLUGIN_API 1.4 → 1.22");
  assert.match(stdout, /1\.33\.0 on GitHub Packages is newer than plugin-sdk-v1\.32\.1/);
  assert.deepEqual(plan.pending, []);

  // A fix only raises z, from the published version.
  const r2 = releaseRepo({ tag: "plugin-sdk-v1.32.1", published: ["1.32.1", "1.33.0"] });
  r2.change("packages/plugin-sdk/src/index.ts", "export {};\n", "pr:[]");
  assert.equal(planOf(r2.ok("plan").output).release?.version, "1.33.1");
});

test("plan stops rather than publish a version GitHub Packages has", () => {
  const r = releaseRepo({ published: ["1.4.0", "1.4.1"] });
  r.change("packages/plugin-sdk/src/index.ts", "export {};\n", "pr:[]");
  // 1.4.1 is the newest published, so the next is 1.4.2.
  assert.equal(planOf(r.ok("plan").output).release?.version, "1.4.2");

  // A first release (no tag) at a version that is published, or older than the newest published, stops.
  const first = releaseRepo({ tag: "web-v1.4.9", published: ["1.4.0"] });
  const stopped = first.step("plan");
  assert.notEqual(stopped.status, 0);
  assert.match(stopped.stderr, /@4rtofl\/gasho-plugin-sdk@1\.4\.0 is published but has no tag plugin-sdk-v1\.4\.0/);
  first.publish(["1.5.0"]);
  const older = first.step("plan");
  assert.notEqual(older.status, 0);
  assert.match(older.stderr, /1\.4\.0 is older than @4rtofl\/gasho-plugin-sdk@1\.5\.0/);
  first.publish([]);
  const fresh = planOf(first.ok("plan").output);
  assert.deepEqual([fresh.release?.version, fresh.release?.bump], ["1.4.0", "first"]);
});

test("plan releases nothing without a change, counts a commit not on GitHub as a fix, and publishes a tag that is not yet", () => {
  const r = releaseRepo();
  const none = r.ok("plan");
  assert.equal(planOf(none.output).release, undefined);
  assert.deepEqual([none.output.release, none.output.todo], ["false", "false"]);

  r.change("packages/protocol/src/index.ts", "export {};\n", "pushed by hand");
  const { stdout, output } = r.ok("plan");
  assert.deepEqual([planOf(output).release?.version, planOf(output).release?.bump], ["1.4.1", "patch"]);
  assert.match(stdout, /::warning::[0-9a-f]{7} is not on GitHub; it counts as a fix/);

  // A tag whose version is not on GitHub Packages yet is published again.
  r.publish(["1.3.0"]);
  const failed = r.ok("plan");
  assert.deepEqual(planOf(failed.output).pending, ["plugin-sdk-v1.4.0"]);
  assert.equal(failed.output.todo, "true");
});

test("plan releases from the gitlink of Gasho.Epic, not from the head of main", () => {
  const r = releaseRepo();
  const head = (r.git("rev-parse", "HEAD") as string).trim();
  r.change("packages/plugin-sdk/src/index.ts", "export {};\n", 'pr:[{"number":20,"labels":["enhancement"]}]');
  // main moved on, the gitlink did not: nothing is released.
  r.point(head);
  const none = r.ok("plan");
  assert.equal(planOf(none.output).base, head);
  assert.equal(planOf(none.output).release, undefined);
  assert.deepEqual([none.output.base, none.output.todo], [head, "false"]);

  // The gitlink moved: released from it, and what came after it on main is not in it.
  const moved = (r.git("rev-parse", "HEAD") as string).trim();
  r.change("packages/protocol/src/index.ts", "export {};\n", 'pr:[{"number":21,"labels":[]}]');
  r.point(moved);
  const plan = planOf(r.ok("plan").output);
  assert.deepEqual([plan.base, plan.release?.version, plan.release?.pulls], [moved, "1.5.0", [20]]);
});

test("plan stops when the gitlink cannot be read, and ends well when the last tag is not its ancestor or it is from before", () => {
  const r = releaseRepo();
  r.change("packages/plugin-sdk/src/index.ts", "export {};\n", "pr:[]");
  const unreadable = r.step("plan", { GASHO_GITLINK_URL: "http://127.0.0.1:1/gitlink" });
  assert.notEqual(unreadable.status, 0);
  assert.match(unreadable.stderr, /the gitlink cannot be read/);
  const missing = r.step("plan", { GASHO_GITLINK_URL: pathToFileURL(path.join(r.repo, "no-such-file")).href });
  assert.notEqual(missing.status, 0);
  const notInRepo = r.step("plan", { GASHO_GITLINK_URL: pathToFileURL(path.join(r.repo, "scripts/release-sdk.ts")).href });
  assert.match(notInRepo.stderr, /not a sha of 40 digits/);
  r.point("0".repeat(40));
  const unknown = r.step("plan");
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /is not in this repository/);

  // A tag newer than the gitlink (made from main before the releases moved to the gitlink): nothing, and fine.
  const old = (r.git("rev-parse", "HEAD~1") as string).trim();
  r.git("tag", "plugin-sdk-v1.4.1");
  r.publish(["1.4.0", "1.4.1"]);
  r.point(old);
  const behind = r.ok("plan");
  assert.equal(planOf(behind.output).release, undefined);
  assert.equal(behind.output.todo, "false");
  assert.match(behind.stdout, /plugin-sdk-v1\.4\.1 is not an ancestor of the gitlink/);
  // The unpublished tag is still published, even then.
  r.publish(["1.4.0"]);
  assert.deepEqual(planOf(r.ok("plan").output).pending, ["plugin-sdk-v1.4.1"]);

  // A gitlink from before releases came from it (no scripts/gitlink.ts) releases nothing.
  r.publish(["1.4.0", "1.4.1"]);
  r.point(undefined);
  r.git("rm", "-q", "scripts/gitlink.ts");
  r.git("commit", "-q", "-m", "pr:[]");
  r.change("packages/plugin-sdk/src/more.ts", "export {};\n", "pr:[]");
  r.git("checkout", "-q", "HEAD~2", "--", "scripts/gitlink.ts");
  const before = (r.git("rev-parse", "HEAD") as string).trim();
  r.git("commit", "-q", "-m", "pr:[]");
  r.point(before);
  const early = r.ok("plan");
  assert.equal(planOf(early.output).release, undefined);
  assert.match(early.stdout, /from before releases came from it/);
});

test("commit tags the gitlink's commit and pushes only the tag, and commits nothing", () => {
  const r = releaseRepo();
  r.change("packages/plugin-sdk/src/index.ts", "export {};\n", "pr:[]");
  const origin = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-release-sdk-origin-"));
  temps.push(origin);
  r.git("init", "-q", "--bare", origin);
  r.git("remote", "add", "origin", origin);
  r.git("push", "-q", "origin", "main");
  const main = (r.git("rev-parse", "HEAD") as string).trim();

  const plan = planOf(r.ok("plan").output);
  assert.equal(plan.release?.version, "1.4.1");
  r.ok("apply", { PLAN: JSON.stringify(plan) });
  const { output } = r.ok("commit", { PLAN: JSON.stringify(plan) });
  assert.deepEqual(JSON.parse(output.tags ?? "[]"), ["plugin-sdk-v1.4.1"]);
  const remote = (ref: string) => (r.git("--git-dir", origin, "rev-parse", ref) as string).trim();
  assert.equal(remote("refs/heads/main"), main);
  assert.equal(remote("plugin-sdk-v1.4.1^{commit}"), main);
  // Nothing was committed: the source on main still says the old version.
  assert.equal((r.git("rev-parse", "HEAD") as string).trim(), main);
  assert.equal((JSON.parse(r.git("show", "HEAD:packages/plugin-sdk/package.json") as string) as { version: string }).version, "1.4.0");
});
