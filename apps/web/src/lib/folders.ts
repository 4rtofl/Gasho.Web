// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The folders of the launcher: the names a new folder or a clone may have and the folder a clone goes into, as
// gasho-daemon decides them (folders.ts of gasho-daemon), and the folders offered to start a session in.

/** How long to wait for a clone's answer, a little longer than the Gasho server does: gasho-daemon stops a clone after 10 minutes. */
export const CLONE_WAIT_MS = 660_000;

const SEGMENT = "[A-Za-z0-9_.-]+";
/** What `gh repo clone` is given: "name", "owner/name" or "host/owner/name", an https URL, or an SSH address. */
const REPO_FORMS = [
  new RegExp(`^${SEGMENT}(?:/${SEGMENT}){0,2}$`),
  new RegExp(`^https://[A-Za-z0-9.-]+(?::[0-9]+)?/${SEGMENT}/${SEGMENT}/?$`),
  new RegExp(`^(?:ssh://)?git@[A-Za-z0-9.-]+[:/]${SEGMENT}/${SEGMENT}$`),
];

/** Why `name` cannot be the name of a new folder, or undefined. A name, not a path: one folder at a time. */
export function folderNameProblem(name: string): string | undefined {
  if (!name) return "フォルダーの名前を入れてください。";
  if (name !== name.trim()) return "フォルダーの名前の前後に空白は使えません。";
  if (name === "." || name === "..") return "この名前は使えません。";
  if (name.includes("/")) return "フォルダーの名前に / は使えません。";
  if (/\p{Cc}/u.test(name)) return "フォルダーの名前に改行や制御文字は使えません。";
  if (name.startsWith("-")) return "「-」で始まる名前は使えません。";
  if (new TextEncoder().encode(name).length > 255) return "フォルダーの名前が長すぎます。";
  return undefined;
}

/** Why `repo` cannot be cloned with `gh repo clone`, or undefined. */
export function repoProblem(repo: string): string | undefined {
  if (!repo.trim()) return "clone するリポジトリを入れてください。";
  if (repo.length > 300) return "リポジトリの指定が長すぎます。";
  if (repo.startsWith("-") || !REPO_FORMS.some((re) => re.test(repo)) || repo.split(/[/:]/).some((p) => p === "." || p === "..")) {
    return "リポジトリは「owner/name」か、GitHub のリポジトリの URL で指定してください。";
  }
  return undefined;
}

/** The folder a clone of `repo` goes into unless another name is given: the repository's name, without ".git". */
export function repoFolderName(repo: string): string | undefined {
  const last = repo.replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  const name = last.replace(/\.git$/i, "");
  return name && !folderNameProblem(name) ? name : undefined;
}

/** A repository to clone: what `gh repo clone` is given, how the dialog names it, and the folder it goes into by default. */
export interface PickedRepo {
  spec: string;
  label: string;
  folder?: string;
}

/**
 * The repository typed into the clone dialog, as it is cloned: "owner/name" or a URL (not a bare name, which is typed
 * while the list is narrowed), named "owner/name" when it is a GitHub one; undefined when gh would not take it.
 */
export function typedRepo(text: string): PickedRepo | undefined {
  const spec = text.trim();
  if (!/[/:]/.test(spec) || repoProblem(spec)) return undefined;
  const m = /^(?:(?:https:\/\/)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(spec);
  return { spec, label: m ? `${m[1]}/${m[2]}` : spec, folder: repoFolderName(spec) };
}

/** The folder `name` inside the folder `parent`. */
export function childPath(parent: string, name: string): string {
  return `${parent.replace(/\/+$/, "")}/${name}`;
}

/** Why `repo` cannot be cloned into the folder `name` (empty: the repository's name) inside `parent`, or undefined. */
export function cloneProblem(parent: string, repo: string, name: string): string | undefined {
  const repoWrong = repoProblem(repo);
  if (repoWrong) return repoWrong;
  if (!parent) return "clone 先のフォルダーを入れてください。";
  if (!parent.startsWith("/")) return "clone 先のフォルダーを絶対パスで入れてください。";
  if (name) return folderNameProblem(name);
  return repoFolderName(repo) ? undefined : "フォルダーの名前を入れてください。";
}

/** Where a clone of `repo` goes, as far as it is known yet; undefined until `parent` is an absolute path. */
export function clonePath(parent: string, repo: string, name: string): string | undefined {
  return parent.startsWith("/") ? childPath(parent, name || repoFolderName(repo) || "…") : undefined;
}

/** The folder that holds `dir`, or undefined for "/" and the folders right under it. */
function parentOf(dir: string): string | undefined {
  const parts = dir.split("/").filter(Boolean);
  return parts.length >= 2 ? `/${parts.slice(0, -1).join("/")}` : undefined;
}

/** A folder offered to clone into (placeChoices), and why: it holds `count` registered repositories or trusted folders, or is trusted. */
export interface PlaceChoice {
  path: string;
  why: "repos" | "holder" | "trusted";
  count: number;
}

/** A folder with a hidden one on its path (a cache, a tool's own folder): offered after the others. */
const hidden = (path: string) => path.split("/").some((p) => p.startsWith("."));

/**
 * The folders of a working server offered to clone into: first those that hold its registered repositories (the most
 * first), then the folders Claude Code trusts and those that hold them (as folderChoices), each once; a folder inside a
 * hidden one comes last, so that a temporary folder is not the first offered.
 */
export function placeChoices(trusted: readonly string[], repos: readonly { path: string }[]): PlaceChoice[] {
  const byName = (a: PlaceChoice, b: PlaceChoice) => Number(hidden(a.path)) - Number(hidden(b.path)) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const tally = (paths: string[]) => {
    const n = new Map<string, number>();
    for (const p of paths) n.set(p, (n.get(p) ?? 0) + 1);
    return n;
  };
  const holding = [...tally(repos.flatMap((r) => parentOf(r.path) ?? []))]
    .map(([path, count]): PlaceChoice => ({ path, why: "repos", count }))
    .sort((a, b) => b.count - a.count || byName(a, b));
  const taken = new Set(holding.map((c) => c.path));
  const holders = tally(trusted.flatMap((dir) => parentOf(dir) ?? []));
  const rest = folderChoices(trusted)
    .filter((path) => !taken.has(path))
    .map((path): PlaceChoice => (trusted.includes(path) ? { path, why: "trusted", count: 0 } : { path, why: "holder", count: holders.get(path) ?? 0 }))
    .sort(byName);
  return [...holding, ...rest];
}

/** The folders Gasho knows on a working server: those Claude Code trusts, and its registered repositories and their worktrees. */
export function knownFolders(m: { folders?: string[]; repos?: { path: string; worktrees: { path: string }[] }[]; folderRepos?: { path: string }[] }): Set<string> {
  return new Set([...(m.folders ?? []), ...(m.repos ?? []).flatMap((r) => [r.path, ...r.worktrees.map((w) => w.path)]), ...(m.folderRepos ?? []).map((r) => r.path)]);
}

/**
 * The folders offered to start a session in: those Claude Code trusts, the folders that hold them (where a new folder
 * or a clone can go; Claude Code asks before a session starts in one), and those made from the launcher. A folder
 * only two levels down, such as a home folder ("/home/rg", "/Users/rg"), is not offered as a holder: Claude Code never
 * keeps a home folder trusted, so it would ask at every start.
 */
export function folderChoices(trusted: readonly string[], made: readonly string[] = [], withHolders = true): string[] {
  const holders = withHolders
    ? trusted.flatMap((dir) => {
        const parent = parentOf(dir);
        return parent && parent.split("/").filter(Boolean).length >= 3 ? [parent] : [];
      })
    : [];
  return [...new Set([...trusted, ...holders, ...made])].sort();
}
