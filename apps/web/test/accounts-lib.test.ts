import type { MachineInfo } from "@gasho/protocol";
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountAgents, accountChoiceName, accountField, accountName, codexTurnsToStop, needsLogin, otherAccount, pickableAccounts, planLabel, safeUrl, sortedAccounts } from "../src/lib/accounts.ts";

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
  // An app-server per account: switching stops none.
  assert.equal(codexTurnsToStop(m({ sessions, canPickCodexAccount: true })), 0);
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

test("an account is picked for a session only with the Beta feature, gasho-daemon's capability, and two logged-in accounts", () => {
  const home = { id: "home", status: "available" as const, default: true };
  const work = { id: "a1", status: "available" as const, default: false };
  const out = { id: "a2", status: "loginRequired" as const, default: false };
  const two = m({ canPickAccount: true, accounts: { claude: { accounts: [work, home, out] }, codex: { accounts: [home, work] } } });
  assert.deepEqual(pickableAccounts(two, "claude", { claude: true }).map((a) => a.id), ["home", "a1"]);
  assert.deepEqual(pickableAccounts(two, "claude", {}), []);
  assert.deepEqual(pickableAccounts({ ...two, canPickAccount: undefined }, "claude", { claude: true }), []);
  assert.deepEqual(pickableAccounts(m({ canPickAccount: true, accounts: { claude: { accounts: [home, out] } } }), "claude", { claude: true }), []);
  // Codex's needs its own capability.
  assert.deepEqual(pickableAccounts(two, "codex", { claude: true, codex: true }), []);
  assert.deepEqual(pickableAccounts({ ...two, canPickCodexAccount: true }, "codex", { codex: true }).map((a) => a.id), ["home", "a1"]);
  assert.deepEqual(pickableAccounts(two, "antigravity", { claude: true, codex: true }), []);
});

test("an account is sent only when it is not the one the session would run with anyway", () => {
  assert.deepEqual(accountField("a1", "home"), { account: "a1" });
  assert.deepEqual(accountField("home", "home"), {});
  assert.deepEqual(accountField(undefined, "home"), {});
  assert.deepEqual(accountField("a1", undefined), { account: "a1" });
});

test("a session names its account when it is not its agent's default, and is listed", () => {
  const work = { id: "a1", status: "available" as const, email: "work@example.com", default: false };
  const machine = m({ accounts: { claude: { accounts: [{ id: "home", status: "available", default: true }, work] } } });
  assert.equal(otherAccount(machine, s("1", { account: "a1" }), { claude: true }), work);
  assert.equal(otherAccount(machine, s("1", { account: "home" }), { claude: true }), undefined);
  assert.equal(otherAccount(machine, s("1", { account: "gone" }), { claude: true }), undefined);
  assert.equal(otherAccount(machine, s("1", {}), { claude: true }), undefined);
  assert.equal(otherAccount(machine, s("1", { account: "a1" }), {}), undefined);
});

test("an API connection is picked, and named, only with api-accounts as well, by its name and its model", () => {
  const home = { id: "home", status: "available" as const, default: true };
  const api = { id: "p1", status: "available" as const, default: false, api: { name: "手元の Qwen", model: "qwen3-coder" } };
  assert.equal(accountName(api), "手元の Qwen");
  assert.equal(accountChoiceName(api), "手元の Qwen · qwen3-coder");
  assert.equal(accountChoiceName({ ...home, email: "me@example.com" }), "me@example.com");
  const machine = m({ canPickAccount: true, accounts: { claude: { accounts: [home, api] } } });
  // The home login and one API connection: two to pick from.
  assert.deepEqual(pickableAccounts(machine, "claude", { claude: true, api: true }).map((a) => a.id), ["home", "p1"]);
  assert.deepEqual(pickableAccounts(machine, "claude", { claude: true }), []);
  // Also as the only one usable, without a login.
  const alone = m({ canPickAccount: true, accounts: { claude: { accounts: [{ id: "home", status: "loginRequired", default: true }, api] } } });
  assert.deepEqual(pickableAccounts(alone, "claude", { claude: true, api: true }).map((a) => a.id), ["p1"]);
  assert.deepEqual(pickableAccounts(alone, "claude", { claude: true }), []);
  assert.equal(otherAccount(machine, s("1", { account: "p1" }), { claude: true, api: true }), api);
  assert.equal(otherAccount(machine, s("1", { account: "p1" }), { claude: true }), undefined);
});
