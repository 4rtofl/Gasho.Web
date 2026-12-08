import type { MachineInfo } from "@gasho/protocol";
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountAgents, accountName, codexTurnsToStop, needsLogin, planLabel, safeUrl, sortedAccounts } from "../src/lib/accounts.ts";

const m = (extra: Partial<MachineInfo>): MachineInfo => ({ id: "m", name: "m", connected: true, lastSeen: 0, sessions: [], ...extra });
const s = (sessionId: string, extra: object) => ({ sessionId, cwd: "/", status: "idle" as const, rcMode: "none" as const, prLinks: [], ...extra });

test("an account is called by its address, or by where it is", () => {
  assert.equal(accountName({ id: "x", status: "available", email: "a@b.c", default: false }), "a@b.c");
  assert.equal(accountName({ id: "home", status: "loginRequired", default: true }), "この機械の既存のログイン");
  assert.equal(accountName({ id: "x", status: "unknown", default: false }), "アドレスの分からないアカウント");
  assert.equal(planLabel("max"), "Max");
  assert.equal(planLabel("something"), "something");
  assert.equal(planLabel(undefined), undefined);
});

test("the default account comes first", () => {
  const list = sortedAccounts([
    { id: "a", status: "available", default: false },
    { id: "b", status: "available", default: true },
  ]);
  assert.deepEqual(list.map((a) => a.id), ["b", "a"]);
});

test("switching Codex stops its sessions' turns that work or wait for an answer, not Claude Code's", () => {
  const sessions = [s("1", { agent: "codex", status: "busy" }), s("2", { agent: "codex", status: "waiting" }), s("3", { agent: "codex" }), s("4", { status: "busy" })];
  assert.equal(codexTurnsToStop(m({ sessions })), 2);
});

test("a login is needed when the default account, or an older gasho-daemon's agent, of a connected server is not logged in", () => {
  const out = { claude: { accounts: [{ id: "home", status: "loginRequired" as const, default: true }] } };
  assert.equal(needsLogin([m({ agents: { claude: { status: "available" } }, accounts: out })]), true);
  assert.equal(needsLogin([m({ connected: false, agents: { claude: { status: "available" } }, accounts: out })]), false);
  assert.equal(needsLogin([m({ agents: { codex: { status: "loginRequired" } } })]), true);
  assert.equal(needsLogin([m({ agents: { codex: { status: "available" } } })]), false);
});

test("the agents shown are those installed or with accounts", () => {
  assert.deepEqual(accountAgents(m({ agents: { codex: { status: "available" } } })), ["codex"]);
  assert.deepEqual(accountAgents(m({ accounts: { claude: { accounts: [] } } })), ["claude"]);
  assert.deepEqual(accountAgents(m({})), []);
});

test("only a web page's URL is opened as a link", () => {
  assert.equal(safeUrl("https://claude.ai/oauth"), true);
  assert.equal(safeUrl("javascript:alert(1)"), false);
  assert.equal(safeUrl("not a url"), false);
});
