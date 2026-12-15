// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The commit releases are made from: the gitlink of this repository (the submodule Gasho.Web) on the main of
// 4rtofl/Gasho.Epic (4rtofl/Gasho.Epic#232). A pull request merged into main here is not released until a pull request
// of Gasho.Epic moves the gitlink to it. release.ts (gasho-web) and release-sdk.ts (the plugin SDK) both read it here.
//
// It is read from GITLINK_URL, or from $GASHO_GITLINK_URL (the same name in every repository of Gasho): an http(s) URL
// answering as the contents API of GitHub does (its .sha), or a file: URL (or a path) holding a 40-digit sha or
// {"sha": "..."}. Reading an http(s) URL sends $GH_TOKEN (or $GITHUB_TOKEN) when there is one.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

export const EPIC_REPO = "4rtofl/Gasho.Epic";
/** The submodule of this repository in Gasho.Epic. */
export const SUBMODULE = "Gasho.Web";
export const GITLINK_URL = `https://api.github.com/repos/${EPIC_REPO}/contents/${SUBMODULE}`;
/**
 * A file only a commit that releases from the gitlink has (this one). The jobs after the plan run the release scripts of
 * the commit they build, so a gitlink from before would commit the version to main as the older scripts did: nothing is
 * released from it.
 */
export const FLOW_FILE = "scripts/gitlink.ts";

/** The sha in what the gitlink's place says: a 40-digit sha, or JSON with one in .sha. */
export function parseGitlink(text: string): string {
  const trimmed = text.trim();
  let sha: unknown = trimmed;
  if (trimmed.startsWith("{")) {
    try {
      sha = (JSON.parse(trimmed) as { sha?: unknown }).sha;
    } catch {
      throw new Error(`the gitlink is not JSON: ${trimmed.slice(0, 200)}`);
    }
  }
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`the gitlink is not a sha of 40 digits: ${String(JSON.stringify(sha)).slice(0, 200)}`);
  return sha;
}

/** Reads the gitlink from `from` (GITLINK_URL, or $GASHO_GITLINK_URL). */
export async function readGitlink(from = process.env.GASHO_GITLINK_URL || GITLINK_URL): Promise<string> {
  let text: string;
  if (/^https?:/.test(from)) {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    const headers: Record<string, string> = { accept: "application/vnd.github+json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(from, { headers, signal: AbortSignal.timeout(30_000) }).catch((e: unknown) => {
      throw new Error(`could not read the gitlink from ${from}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!res.ok) throw new Error(`could not read the gitlink from ${from}: HTTP ${res.status}`);
    text = await res.text();
  } else {
    text = fs.readFileSync(from.startsWith("file:") ? new URL(from) : from, "utf8");
  }
  return parseGitlink(text);
}

/** The pull request of Gasho.Epic that moved the gitlink, and the issues it closes. */
export interface EpicPull {
  number: number;
  title: string;
  issues: number[];
}

/**
 * The pull request of Gasho.Epic whose merge set the gitlink as it is on main (the last commit there that touched it),
 * when GitHub says it; undefined otherwise (a release says it only when it is known). Asked with gh, in `cwd`.
 */
export function epicPull(cwd: string): EpicPull | undefined {
  const gh = (...args: string[]) => {
    const r = spawnSync("gh", args, { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`gh ${args.join(" ")}: ${r.stderr || r.error?.message}`);
    return r.stdout.trim();
  };
  try {
    const commit = gh("api", `repos/${EPIC_REPO}/commits?path=${SUBMODULE}&sha=main&per_page=1`, "--jq", ".[0].sha");
    if (!/^[0-9a-f]{40}$/.test(commit)) return undefined;
    const number = Number(gh("api", `repos/${EPIC_REPO}/commits/${commit}/pulls`, "--jq", "[.[] | select(.merged_at != null) | .number][0] // empty"));
    if (!Number.isInteger(number) || number <= 0) return undefined;
    const pr = JSON.parse(gh("pr", "view", String(number), "-R", EPIC_REPO, "--json", "number,title,closingIssuesReferences")) as {
      number: number;
      title: string;
      closingIssuesReferences?: { number: number; repository?: { nameWithOwner?: string } }[];
    };
    const issues = (pr.closingIssuesReferences ?? [])
      .filter((i) => !i.repository?.nameWithOwner || i.repository.nameWithOwner === EPIC_REPO)
      .map((i) => i.number);
    return { number: pr.number, title: pr.title, issues };
  } catch (e) {
    console.log(`::warning::the pull request of ${EPIC_REPO} that moved the gitlink is not known: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}

/** What a release says of the pull request of Gasho.Epic it was made from. */
export function epicLine(epic: EpicPull): string {
  const issues = epic.issues.length ? `（${epic.issues.map((n) => `${EPIC_REPO}#${n}`).join("、")}）` : "";
  return `${EPIC_REPO}#${epic.number} ${epic.title}${issues}`;
}

/** A git in some folder: the arguments in, the trimmed output out. */
export type Git = (...args: string[]) => string;

/**
 * Makes sure the gitlink's commit is here: a clone of main has it, a commit of another branch is fetched by its sha.
 * Throws when it cannot be had.
 */
export function haveCommit(git: Git, sha: string): void {
  try {
    git("cat-file", "-e", `${sha}^{commit}`);
    return;
  } catch {
    // Not here: fetched below.
  }
  try {
    git("fetch", "--quiet", "origin", sha);
    git("cat-file", "-e", `${sha}^{commit}`);
  } catch (e) {
    throw new Error(`the gitlink's commit ${sha} is not in this repository: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function isAncestor(git: Git, ancestor: string, of: string): boolean {
  try {
    git("merge-base", "--is-ancestor", ancestor, of);
    return true;
  } catch {
    return false;
  }
}

/** Whether `sha` releases from the gitlink (it has FLOW_FILE). */
export function hasFlow(git: Git, sha: string): boolean {
  return git("ls-tree", "--name-only", sha, "--", FLOW_FILE) !== "";
}
