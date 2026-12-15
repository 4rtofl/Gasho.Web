// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { crossOrigin, hubFromConfig, hubHttpUrl, hubSocketUrl, stagingFromConfig } from "../src/lib/hub-url.ts";

test("gasho-web's /web/config.json names gasho-hub by its origin; anything else names none", () => {
  assert.equal(hubFromConfig({ hub: "http://host:7742", version: "0.1.0" }), "http://host:7742");
  // Only the origin: the paths asked for are gasho-hub's own.
  assert.equal(hubFromConfig({ hub: "https://gasho.example/some/path/" }), "https://gasho.example");
  assert.equal(hubFromConfig({ hub: "" }), undefined);
  assert.equal(hubFromConfig({ hub: "host:7742" }), undefined);
  assert.equal(hubFromConfig({ hub: "ftp://host" }), undefined);
  assert.equal(hubFromConfig({ hub: 7742 }), undefined);
  assert.equal(hubFromConfig({ error: "this is gasho-web" }), undefined);
  assert.equal(hubFromConfig(null), undefined);
  assert.equal(hubFromConfig("http://host:7742"), undefined);
});

test("gasho-hub's paths are on its origin when gasho-web named one, and where the page came from otherwise", () => {
  assert.equal(hubHttpUrl("http://host:7742", "/api/me"), "http://host:7742/api/me");
  assert.equal(hubHttpUrl("http://host:7742", "/media/m/s?path=%2Fa.png"), "http://host:7742/media/m/s?path=%2Fa.png");
  assert.equal(hubHttpUrl(undefined, "/api/me"), "/api/me");
  const page = { protocol: "http:", host: "host:7740" };
  assert.equal(hubSocketUrl("http://host:7742", "/ws/client", page), "ws://host:7742/ws/client");
  assert.equal(hubSocketUrl("https://gasho.example", "/ws/client", page), "wss://gasho.example/ws/client");
  assert.equal(hubSocketUrl(undefined, "/ws/client", page), "ws://host:7740/ws/client");
  assert.equal(hubSocketUrl(undefined, "/ws/client", { protocol: "https:", host: "gasho.example" }), "wss://gasho.example/ws/client");
});

test("another port is another origin", () => {
  assert.equal(crossOrigin("http://host:7742/plugins/a/h/web.js", "http://host:7740/#/"), true);
  assert.equal(crossOrigin("/plugins/a/h/web.js", "http://host:7740/#/"), false);
});

test("the staging of a pull request is there only when /web/config.json says so, with the number of its pull request", () => {
  assert.equal(stagingFromConfig({ hub: "http://host:7742", version: "0.1.0" }), undefined);
  assert.deepEqual(stagingFromConfig({ hub: "http://host:7742", staging: { pr: "204" } }), { pr: "204" });
  assert.deepEqual(stagingFromConfig({ staging: {} }), {});
  // Not a number: the staging without it.
  assert.deepEqual(stagingFromConfig({ staging: { pr: "<b>1</b>" } }), {});
  assert.deepEqual(stagingFromConfig({ staging: { pr: 204 } }), {});
  assert.equal(stagingFromConfig({ staging: true }), undefined);
  assert.equal(stagingFromConfig({ staging: null }), undefined);
  assert.equal(stagingFromConfig(null), undefined);
});
