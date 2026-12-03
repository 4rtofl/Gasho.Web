import assert from "node:assert/strict";
import { test } from "node:test";
import { childPath, clonePath, cloneProblem, folderChoices, folderNameProblem, repoFolderName, repoProblem } from "../src/lib/folders.ts";

// What gasho-daemon answers (folderNameProblem, repoProblem and repoFolderName of folders.ts in 4rtofl/Gasho, as of
// gasho-daemon 0.41.0): the launcher must take what it takes, and name a clone's folder as it does.
const OWNER_NAME = "リポジトリは「owner/name」か、GitHub のリポジトリの URL で指定してください。";

test("the launcher takes the folder names and repositories gasho-daemon takes, and names a clone's folder as it does", () => {
  const names: [string, string | undefined][] = [
    ["ws", undefined],
    ["", "フォルダーの名前を入れてください。"],
    [" ws", "フォルダーの名前の前後に空白は使えません。"],
    [".", "この名前は使えません。"],
    ["..", "この名前は使えません。"],
    ["a/b", "フォルダーの名前に / は使えません。"],
    ["-x", "「-」で始まる名前は使えません。"],
    ["a\nb", "フォルダーの名前に改行や制御文字は使えません。"],
    ["日本語", undefined],
    [".config", undefined],
    ["x".repeat(255), undefined],
    ["x".repeat(256), "フォルダーの名前が長すぎます。"],
    ["あ".repeat(85), undefined],
    ["あ".repeat(86), "フォルダーの名前が長すぎます。"],
  ];
  for (const [name, problem] of names) assert.equal(folderNameProblem(name), problem, JSON.stringify(name));
  // The repository, what is wrong with it, and the folder a clone of it goes to.
  const repos: [string, string | undefined, string | undefined][] = [
    ["cli/cli", undefined, "cli"],
    ["cli", undefined, "cli"],
    ["github.com/cli/cli", undefined, "cli"],
    ["https://github.com/cli/cli.git", undefined, "cli"],
    ["https://github.com/cli/cli/", undefined, "cli"],
    ["git@github.com:cli/go-gh.git", undefined, "go-gh"],
    ["ssh://git@github.com/cli/go-gh.git", undefined, "go-gh"],
    ["", "clone するリポジトリを入れてください。", undefined],
    ["-c", OWNER_NAME, undefined],
    ["owner/repo extra", OWNER_NAME, "repo extra"],
    ["http://github.com/cli/cli", OWNER_NAME, "cli"],
    ["owner/..", OWNER_NAME, undefined],
    ["a/b/c/d", OWNER_NAME, "d"],
    ["owner/.git", undefined, undefined],
  ];
  for (const [repo, problem, folder] of repos) {
    assert.equal(repoProblem(repo), problem, repo);
    assert.equal(repoFolderName(repo), folder, repo);
  }
});

test("the folders offered: the trusted ones, the folders holding them (never a home folder), and those made here", () => {
  const trusted = ["/home/rg/repos/Gasho", "/home/rg/repos/zen", "/home/rg/notes"];
  assert.deepEqual(folderChoices(trusted, ["/home/rg/repos/zen/ws", "/home/rg/repos/Gasho"]), [
    "/home/rg/notes",
    "/home/rg/repos",
    "/home/rg/repos/Gasho",
    "/home/rg/repos/zen",
    "/home/rg/repos/zen/ws",
  ]);
  // A gasho-daemon that cannot answer Claude Code's question gets only the trusted folders (and none made).
  assert.deepEqual(folderChoices(trusted, [], false), ["/home/rg/notes", "/home/rg/repos/Gasho", "/home/rg/repos/zen"]);
  assert.deepEqual(folderChoices(["/srv/x", "/x"]), ["/srv/x", "/x"]);
  assert.equal(childPath("/home/rg/repos/", "ws"), "/home/rg/repos/ws");
  assert.equal(childPath("/", "ws"), "/ws");
});

test("a clone needs a repository, an absolute folder and a name that can be a folder", () => {
  assert.equal(cloneProblem("/srv", "cli/cli", ""), undefined);
  assert.equal(cloneProblem("/srv", "cli/cli", "gh"), undefined);
  assert.equal(cloneProblem("/srv", "", ""), repoProblem(""));
  assert.equal(cloneProblem("/srv", "not a repo", ""), repoProblem("not a repo"));
  assert.equal(cloneProblem("", "cli/cli", ""), "clone 先のフォルダーを入れてください。");
  assert.equal(cloneProblem("srv/code", "cli/cli", ""), "clone 先のフォルダーを絶対パスで入れてください。");
  assert.equal(cloneProblem("/srv", "cli/cli", "a/b"), folderNameProblem("a/b"));
  // ".git" alone leaves no name to take from the repository.
  assert.equal(cloneProblem("/srv", "owner/.git", ""), "フォルダーの名前を入れてください。");
  assert.equal(cloneProblem("/srv", "owner/.git", "named"), undefined);
});

test("where a clone goes: the name given, else the repository's", () => {
  assert.equal(clonePath("/srv/code", "cli/go-gh", ""), "/srv/code/go-gh");
  assert.equal(clonePath("/srv/code/", "https://github.com/cli/go-gh.git", ""), "/srv/code/go-gh");
  assert.equal(clonePath("/srv/code", "cli/go-gh", "gh"), "/srv/code/gh");
  assert.equal(clonePath("/", "cli/go-gh", ""), "/go-gh");
  assert.equal(clonePath("/srv/code", "", ""), "/srv/code/…");
  assert.equal(clonePath("srv/code", "cli/go-gh", ""), undefined);
  assert.equal(clonePath("", "cli/go-gh", ""), undefined);
});
