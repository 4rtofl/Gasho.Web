// How release.ts chooses the version of gasho-web and what its release says: node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import { bumpOf, compareVersions, latestTag, nextVersion, releaseNotes, TAG_PREFIX } from "./release.ts";

const fix = { number: 3, title: "直す", labels: ["bug"] };
const feature = { number: 4, title: "足す", labels: ["enhancement"] };

test("y goes up for a feature, z for a fix, and x when the source says a newer one", () => {
  assert.equal(bumpOf([fix]), "patch");
  assert.equal(bumpOf([fix, feature]), "minor");
  assert.equal(bumpOf([]), "patch");
  assert.equal(nextVersion("0.1.0", "patch"), "0.1.1");
  assert.equal(nextVersion("0.1.3", "minor"), "0.2.0");
  assert.equal(nextVersion("0.1.3", "minor", "0.1.0"), "0.2.0");
  assert.equal(nextVersion("0.4.2", "patch", "1.0.0"), "1.0.0");
  assert.throws(() => nextVersion("x", "patch"), /x\.y\.z/);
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
  assert.equal(releaseNotes("0.1.0", undefined, []), "gasho-web 0.1.0（最初の公開）\n");
  assert.match(releaseNotes("0.2.0", "0.1.0", [fix, feature]), /^gasho-web 0\.1\.0 → 0\.2\.0（機能の追加。enhancement: #4）\n\n## マージした PR\n\n- #3 直す\n- #4 足す\n$/);
  assert.match(releaseNotes("0.1.1", "0.1.0", []), /（修正）[\s\S]*なし/);
  assert.match(releaseNotes("1.0.0", "0.4.0", [fix]), /（x の繰り上げ）/);
});
