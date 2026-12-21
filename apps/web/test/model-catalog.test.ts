// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// How the models Claude Code offers an account (modelCatalog, 4rtofl/Gasho.Epic#1159) are arranged: those it does not
// list among the others first, with the newest of a family none of them is of (Mythos 5.2), and the rest under
// 「その他のモデル」 in Claude Code's order; and whose list a session or the settings use.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentAccount, CatalogModel, MachineInfo, SessionInfo } from "@gasho/protocol";
import { arrangeCatalog, catalogFor, catalogOfMachines, catalogModel } from "../src/lib/model-catalog.ts";
import { CATALOG } from "./model-catalog-fixture.ts";

const names = (models: readonly CatalogModel[]) => models.map((m) => m.displayName);

test("the models Claude Code does not list among the others come first, with Mythos 5.2, whose family none of them is of", () => {
  const { top, more } = arrangeCatalog(CATALOG);
  assert.deepEqual(names(top), ["Default (recommended)", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Mythos 5.2"]);
  assert.deepEqual(names(more), ["Fable 5.1", "Haiku 4.5", "Sonnet 5", "Opus 5", "Fable 5", "Opus 4.8", "Opus 4.7", "Opus 4.6", "Mythos 5.1"]);
});

test("a family Gasho does not know comes up by its newest version, compared number by number, and its IDs are kept as they are", () => {
  const catalog: CatalogModel[] = [
    { value: "opus", displayName: "Opus 5.5" },
    { value: "claude-zephyr-1-9", displayName: "Zephyr 1.9", overflow: true },
    { value: "claude-opus-4-8", displayName: "Opus 4.8", overflow: true },
    { value: "claude-zephyr-1-10", displayName: "Zephyr 1.10", overflow: true },
    { value: "claude-nimbus", displayName: "Nimbus", overflow: true },
  ];
  const { top, more } = arrangeCatalog(catalog);
  assert.deepEqual(
    top.map((m) => m.value),
    ["opus", "claude-zephyr-1-10", "claude-nimbus"],
  );
  assert.deepEqual(
    more.map((m) => m.value),
    ["claude-zephyr-1-9", "claude-opus-4-8"],
  );
});

test("without Mythos (an account the program does not let use it), nothing comes up and none is shown", () => {
  const without = CATALOG.filter((m) => !m.displayName.startsWith("Mythos"));
  const { top, more } = arrangeCatalog(without);
  assert.deepEqual(names(top), ["Default (recommended)", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
  assert.equal(
    [...top, ...more].some((m) => m.displayName.startsWith("Mythos")),
    false,
  );
});

test("a list with no others has nothing under 「その他のモデル」", () => {
  const { top, more } = arrangeCatalog(CATALOG.filter((m) => !m.overflow));
  assert.equal(top.length, 5);
  assert.deepEqual(more, []);
});

const work: AgentAccount = { id: "work", status: "available", default: false, modelCatalog: CATALOG.filter((m) => !m.displayName.startsWith("Mythos")) };
const home: AgentAccount = { id: "home", status: "available", default: true, modelCatalog: CATALOG };
const machineWith = (extra: Partial<MachineInfo> = {}): MachineInfo => ({
  id: "m",
  name: "m",
  connected: true,
  lastSeen: 0,
  sessions: [],
  modelCatalog: CATALOG,
  accounts: { claude: { accounts: [home, work] } },
  ...extra,
});
const sessionOf = (extra: Partial<SessionInfo> = {}): SessionInfo => ({ sessionId: "s", cwd: "/repo", status: "idle", rcMode: "server", prLinks: [], ...extra });

test("a session of another account uses that account's list; one of the default account, the working server's", () => {
  const m = machineWith();
  assert.equal(catalogFor(m, sessionOf({ account: "work" })), work.modelCatalog);
  assert.equal(catalogFor(m, sessionOf({ account: "home" })), CATALOG);
  assert.equal(catalogFor(m, sessionOf()), CATALOG);
  assert.equal(catalogFor(m, undefined), CATALOG);
});

test("a session of an account whose list was not read has none: not the default account's", () => {
  const m = machineWith({ accounts: { claude: { accounts: [home, { ...work, modelCatalog: undefined }] } } });
  assert.equal(catalogFor(m, sessionOf({ account: "work" })), undefined);
  assert.equal(catalogFor(machineWith({ modelCatalog: undefined }), sessionOf()), undefined);
  // An empty list is none.
  assert.equal(catalogFor(machineWith({ modelCatalog: [] }), sessionOf()), undefined);
});

test("the settings offer every model some working server lists, each once, in the order they come", () => {
  const a = machineWith({ id: "a", modelCatalog: work.modelCatalog });
  const b = machineWith({ id: "b", modelCatalog: CATALOG });
  const c = machineWith({ id: "c", modelCatalog: undefined });
  const all = catalogOfMachines([a, b, c]);
  assert.deepEqual(
    all?.map((m) => m.value),
    [...work.modelCatalog!.map((m) => m.value), "claude-mythos-5-2", "claude-mythos-5-1"],
  );
  assert.equal(catalogOfMachines([c]), undefined);
});

test("a model of the list is found by its value", () => {
  assert.equal(catalogModel(CATALOG, "claude-mythos-5-2")?.displayName, "Mythos 5.2");
  assert.equal(catalogModel(CATALOG, "claude-nothing"), undefined);
  assert.equal(catalogModel(undefined, "opus"), undefined);
});
