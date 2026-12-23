// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Where the macOS check runs, and what its result lets a release do: node --test scripts/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { commitResult, type Job, resultOf, type Run, STATUS_CONTEXT } from "./macos-check.ts";

const WORKFLOWS = path.join(import.meta.dirname, "../.github/workflows");
/** A workflow without its comments. */
const workflow = (file: string) => fs.readFileSync(path.join(WORKFLOWS, file), "utf8").replace(/(^|\s)#.*$/gm, "");

const NAME = "macOS / update (darwin-arm64)";
const job = (status: string, conclusion: string | null = null, name = NAME): Job => ({ name, status, conclusion });
const other = job("completed", "success", "native (darwin-arm64, macos-15)");
const run = (id: number, status = "in_progress"): Run => ({ id, status });

test("no workflow of a pull request takes a macOS runner", () => {
  const ofPulls = fs.readdirSync(WORKFLOWS).filter((f) => /^\s*pull_request(_target)?:/m.test(workflow(f)));
  assert.ok(ofPulls.includes("ci.yml"));
  for (const file of ofPulls) assert.doesNotMatch(workflow(file), /macos-|darwin/i, file);
});

test("the macOS check runs on a push to main and by hand, and checks install.sh and the update", () => {
  const on = /^on:\n([\s\S]*?)^\S/m.exec(workflow("macos.yml"))?.[1] ?? "";
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ["push", "workflow_dispatch"]);
  assert.match(on, /branches: \[main\]/);
  assert.match(workflow("macos.yml"), /uses: \.\/\.github\/workflows\/macos-check\.yml/);
  const check = workflow("macos-check.yml");
  assert.match(check, /name: update \(darwin-arm64\)\n\s+runs-on: macos-/);
  for (const script of ["check-release.ts", "check-install.sh", "ci-darwin-reset.sh", "check-update.sh"]) assert.ok(check.includes(script), script);
});

test("on main one run waits behind the one before it, which is not stopped, and other branches do not take its place", () => {
  // GitHub cancels the pending run of a group for a newer one, and with cancel-in-progress: false leaves the first alone.
  assert.match(workflow("macos.yml"), /^concurrency:\n {2}group: macos-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false$/m);
  assert.doesNotMatch(workflow("macos-check.yml"), /concurrency:/);
});

test("the macOS check of a release is given no secret, and only reads", () => {
  const call = /^ {2}macos:\n([\s\S]*?)^ {2}\S/m.exec(workflow("release.yml"))?.[1] ?? "";
  assert.match(call, /uses: \.\/\.github\/workflows\/macos-check\.yml/);
  assert.match(call, /permissions:\n\s+contents: read\n(?!\s+[\w-]+: (read|write))/);
  assert.doesNotMatch(call, /secrets/);
  assert.doesNotMatch(workflow("macos-check.yml"), /secrets|: write/);
});

// The jobs of release.yml as GitHub goes through them: each runs when its `if` says so (their expressions read as
// JavaScript), and one whose `if` calls no status function only when every job before it succeeded, not just those it
// needs: a skipped macos job would skip the jobs after native too.
type Ended = "success" | "failure" | "cancelled" | "skipped";

/**
 * How the jobs of a release end, when release.ts has something to release and macos-check.ts says `macos`: `ends` for
 * the jobs that do not succeed once they run.
 */
function releaseJobs(macos: string, ends: Record<string, Ended> = {}): Record<string, Ended> {
  const text = workflow("release.yml");
  const section = (name: string) => new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}\\S|$(?![\\s\\S]))`, "m").exec(text)?.[1] ?? assert.fail(`no job ${name}`);
  const evaluate = (expr: string, scope: Record<string, unknown>): unknown =>
    new Function(...Object.keys(scope), `return ${expr.replace(/^\$\{\{|\}\}$/g, "")}`)(...Object.values(scope));
  const todo = /^ {6}todo: (.*)$/m.exec(section("plan"))?.[1] ?? assert.fail("the plan says no todo");
  const outputs = { macos, todo: String(evaluate(todo, { steps: { plan: { outputs: { todo: "true" } }, macos: { outputs: { macos } } } })) };
  const results: Record<string, Ended> = { plan: "success" };
  const before: Record<string, string[]> = { plan: [] };
  for (const name of ["macos", "native", "release", "sdk-plan"]) {
    const job = section(name);
    const needs = (/^ {4}needs: \[?(.*?)\]?$/m.exec(job)?.[1] ?? "").split(", ");
    const expr = /^ {4}if: (.*)$/m.exec(job)?.[1] ?? "true";
    const scope = { cancelled: () => false, vars: { SDK_RELEASE: "true" }, needs: Object.fromEntries(needs.map((n) => [n, { result: results[n] ?? assert.fail(`${name} needs ${n}`), outputs }])) };
    const all = (before[name] = [...new Set(needs.flatMap((n) => [n, ...(before[n] ?? [])]))]);
    const runs = Boolean(evaluate(expr, scope)) && (/cancelled\(\)/.test(expr) || all.every((n) => results[n] === "success"));
    results[name] = runs ? (ends[name] ?? "success") : "skipped";
  }
  return results;
}

test("a release of a commit that passed on main builds and publishes it, without checking it again", () => {
  assert.deepEqual(releaseJobs("passed"), { plan: "success", macos: "skipped", native: "success", release: "success", "sdk-plan": "success" });
  assert.equal(releaseJobs("passed", { native: "cancelled" }).release, "skipped");
});

test("a release of a commit that failed, or whose check has not ended, makes no job of gasho-web", () => {
  for (const macos of ["failed", "waiting"]) assert.deepEqual(releaseJobs(macos), { plan: "success", macos: "skipped", native: "skipped", release: "skipped", "sdk-plan": "success" });
});

test("a release of a commit without a result builds it only once its own check passed", () => {
  assert.deepEqual(releaseJobs("none"), { plan: "success", macos: "success", native: "success", release: "success", "sdk-plan": "success" });
  for (const macos of ["failure", "cancelled"] as const) assert.deepEqual(releaseJobs("none", { macos }), { plan: "success", macos, native: "skipped", release: "skipped", "sdk-plan": "success" });
});

test("the result of a run is its macOS job's, not the run's", () => {
  assert.equal(resultOf(run(1), [other, job("completed", "success")]), "passed");
  assert.equal(resultOf(run(1), [other, job("completed", "failure")]), "failed");
  assert.equal(resultOf(run(1), [other, job("completed", "timed_out")]), "failed");
  // No runner took it: GitHub ends the run as a failure and the job as cancelled.
  assert.equal(resultOf(run(1, "completed"), [other, job("completed", "cancelled")]), "none");
  assert.equal(resultOf(run(1, "completed"), [other, job("completed", "skipped")]), "none");
  for (const status of ["queued", "in_progress", "waiting", "pending"]) assert.equal(resultOf(run(1), [other, job(status)]), "waiting");
  // The macOS job is not made yet (the run waits for the one before it), or never was (cancelled for a newer push).
  assert.equal(resultOf(run(1, "queued"), []), "waiting");
  assert.equal(resultOf(run(1, "completed"), [other]), "none");
});

test("a commit passes with one passed run, and fails only when nothing is still to come", () => {
  assert.equal(commitResult([]), "none");
  assert.equal(commitResult(["none", "none"]), "none");
  assert.equal(commitResult(["failed", "none"]), "failed");
  assert.equal(commitResult(["failed", "waiting"]), "waiting");
  assert.equal(commitResult(["failed", "waiting", "passed"]), "passed");
});

// The steps as the workflows run them, with a stand-in for gh: it answers from answers.json, by the path of the API, and
// writes the calls that change something to calls.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path");
const args = process.argv.slice(2);
if (args.includes("POST")) { fs.appendFileSync(path.join(__dirname, "calls"), args.slice(1).join(" ") + "\\n"); process.exit(0); }
const answers = JSON.parse(fs.readFileSync(path.join(__dirname, "answers.json"), "utf8"));
const key = Object.keys(answers).find((k) => args[1].includes(k));
if (!key) { console.error("gh: Not Found (HTTP 404) " + args[1]); process.exit(1); }
console.log(JSON.stringify(answers[key]));
`;

const temps: string[] = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

function step(args: string[], answers: Record<string, unknown>, env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gasho-web-macos-"));
  temps.push(dir);
  fs.writeFileSync(path.join(dir, "gh"), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "answers.json"), JSON.stringify(answers));
  const output = path.join(dir, "output");
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(import.meta.dirname, "macos-check.ts"), ...args], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, GITHUB_REPOSITORY: "4rtofl/Gasho.Web", GITHUB_RUN_ID: "5", GITHUB_OUTPUT: output, ...env },
    encoding: "utf8",
  });
  const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  return { status: r.status, stderr: r.stderr, output: read(output), calls: read(path.join(dir, "calls")) };
}

const SHA = "a".repeat(40);
const RUNS = `runs?head_sha=${SHA}`;
const jobs = (...list: Job[]) => ({ jobs: list });

test("a release goes by the commit's result: passed, failed, still waiting, or none", () => {
  const of = (list: Job[] | undefined, statuses: unknown[] = []) =>
    step(["commit", SHA], { [RUNS]: { workflow_runs: list ? [run(1, list.every((j) => j.status === "completed") ? "completed" : "in_progress")] : [] }, "runs/1/jobs": jobs(...(list ?? [])), [`commits/${SHA}/status`]: { statuses } }).output;
  assert.equal(of([job("completed", "success")]), "macos=passed\n");
  assert.equal(of([job("completed", "failure")]), "macos=failed\n");
  assert.equal(of([job("queued")]), "macos=waiting\n");
  assert.equal(of([job("completed", "cancelled")]), "macos=none\n");
  assert.equal(of(undefined), "macos=none\n");
  // What an earlier release found when it checked the commit itself.
  assert.equal(of(undefined, [{ context: STATUS_CONTEXT, state: "failure" }]), "macos=failed\n");
  assert.equal(of([job("completed", "cancelled")], [{ context: STATUS_CONTEXT, state: "success" }]), "macos=passed\n");
  assert.equal(of(undefined, [{ context: "epic-approved", state: "success" }]), "macos=none\n");
});

test("a release stops when the result cannot be read", () => {
  const r = step(["commit", SHA], {});
  assert.notEqual(r.status, 0);
  assert.equal(r.output, "");
});

test("a release writes what it found on the commit, and nothing when no runner took the check", () => {
  const of = (conclusion: string) => step(["record", SHA], { "runs/5/jobs": jobs(job("completed", "success", "native (darwin-arm64, macos-15)"), job("completed", conclusion)) });
  for (const [conclusion, state] of [["success", "success"], ["failure", "failure"]] as const) {
    const r = of(conclusion);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.calls, new RegExp(`statuses/${SHA} .*state=${state}`));
  }
  const none = of("cancelled");
  assert.deepEqual([none.status, none.calls], [0, ""]);
});

test("once a release found the commit good, the next one only builds and publishes it", () => {
  const recorded = /state=(\w+) .*context=(.+?) -f/.exec(step(["record", SHA], { "runs/5/jobs": jobs(job("completed", "success")) }).calls);
  // The run of main was cancelled; the status is all there is.
  const next = step(["commit", SHA], {
    [RUNS]: { workflow_runs: [run(1, "completed")] },
    "runs/1/jobs": jobs(),
    [`commits/${SHA}/status`]: { statuses: [{ state: recorded?.[1], context: recorded?.[2] }] },
  });
  assert.equal(next.output, "macos=passed\n");
  assert.deepEqual([releaseJobs("passed").macos, releaseJobs("passed").native], ["skipped", "success"]);
});
