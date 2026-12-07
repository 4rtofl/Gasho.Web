// How release.ts chooses the version of gasho-web and what its release says: node --test scripts/
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { compareVersions, latestTag, nextVersion, parseSeries, readSeries, releaseNotes, TAG_PREFIX } from "./release.ts";

const fix = { number: 3, title: "直す", labels: ["bug"] };
const feature = { number: 4, title: "足す", labels: ["enhancement"] };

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
