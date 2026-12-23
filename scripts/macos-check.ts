// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The result of the macOS check (.github/workflows/macos.yml: a push to main, or a branch by hand), which pull requests
// do not run (4rtofl/Gasho.Epic#1549):
//
//   node scripts/macos-check.ts commit <ref>   the result of a commit, for the release: macos=<Result> to $GITHUB_OUTPUT
//   node scripts/macos-check.ts record <ref>   writes what this run (a release) found on the commit, as a status
//
// A result is read from the macOS job, not from its run: when no runner takes the job, GitHub ends the run as a failure
// and the job as cancelled, and nothing was checked. A run cancelled for a newer push has no macOS job at all. A commit
// without a result is checked by the release itself, which writes what it found on the commit (record), so that the next
// release, 15 minutes later, does not check it again.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

/** The macOS job of macos-check.yml. A workflow that calls it puts the name of its own job before. */
export const JOB = "update (darwin-arm64)";
export const WORKFLOW = "macos.yml";
/** The commit status a release writes its own check in. */
export const STATUS_CONTEXT = "macOS (release)";

export interface Run {
  id: number;
  status: string;
}

export interface Job {
  name: string;
  status: string;
  conclusion: string | null;
}

/** waiting: a run is on its way (queued or running); none: nothing checked the commit, and nothing is going to. */
export type Result = "passed" | "failed" | "waiting" | "none";

function macosJob(jobs: Job[]): Job | undefined {
  return jobs.find((j) => j.name === JOB || j.name.endsWith(` / ${JOB}`));
}

export function resultOf(run: Pick<Run, "status">, jobs: Job[]): Result {
  const job = macosJob(jobs);
  if (job?.status === "completed") {
    if (job.conclusion === "success") return "passed";
    return job.conclusion === "failure" || job.conclusion === "timed_out" ? "failed" : "none";
  }
  return run.status === "completed" ? "none" : "waiting";
}

/** The result of a commit from those of its runs: one that passed is enough, and one on its way may still pass. */
export function commitResult(results: Result[]): Result {
  return (["passed", "waiting", "failed"] as const).find((r) => results.includes(r)) ?? "none";
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Calls the API of this repository with gh. */
function api(path: string, ...args: string[]): string {
  return execFileSync("gh", ["api", `repos/${env("GITHUB_REPOSITORY")}/${path}`, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 });
}

const runsOf = (query: string) => (JSON.parse(api(`actions/workflows/${WORKFLOW}/runs?${query}&per_page=100`)) as { workflow_runs: Run[] }).workflow_runs;
const jobsOf = (run: number | string) => (JSON.parse(api(`actions/runs/${run}/jobs?per_page=100`)) as { jobs: Job[] }).jobs;

/** The commit of a ref: a sha as it is, a tag from the checkout. */
function shaOf(ref: string): string {
  return /^[0-9a-f]{40}$/.test(ref) ? ref : execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" }).trim();
}

function commit(sha: string): Result {
  const { statuses } = JSON.parse(api(`commits/${sha}/status?per_page=100`)) as { statuses: { context: string; state: string }[] };
  const recorded = statuses.find((s) => s.context === STATUS_CONTEXT)?.state;
  const results = runsOf(`head_sha=${sha}`).map((run) => resultOf(run, jobsOf(run.id)));
  if (recorded === "success") results.push("passed");
  if (recorded === "failure") results.push("failed");
  return commitResult(results);
}

function record(sha: string): void {
  const run = env("GITHUB_RUN_ID");
  const result = resultOf({ status: "in_progress" }, jobsOf(run));
  if (result !== "passed" && result !== "failed") {
    console.log(`the macOS check of ${sha.slice(0, 7)} did not run to its end; nothing is written`);
    return;
  }
  const url = `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${env("GITHUB_REPOSITORY")}/actions/runs/${run}`;
  api(`statuses/${sha}`, "--method", "POST", "-f", `state=${result === "passed" ? "success" : "failure"}`, "-f", `context=${STATUS_CONTEXT}`, "-f", `target_url=${url}`);
  console.log(`the macOS check of ${sha.slice(0, 7)}: ${result}`);
}

const SAID: Record<Result, string> = {
  passed: "::notice::the macOS check of the commit passed",
  failed: "::warning::the macOS check of the commit failed: it is not released",
  waiting: "::notice::the macOS check of the commit has not ended: nothing is released now, and the next run looks again",
  none: "::notice::the commit has no macOS check: this run checks it before it publishes",
};

if (import.meta.main) {
  const [step, ref] = process.argv.slice(2);
  if (step === "commit" && ref) {
    const result = commit(shaOf(ref));
    console.log(SAID[result]);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `macos=${result}\n`);
  } else if (step === "record" && ref) {
    record(shaOf(ref));
  } else {
    console.error("usage: node scripts/macos-check.ts commit <ref> | record <ref>");
    process.exit(2);
  }
}
