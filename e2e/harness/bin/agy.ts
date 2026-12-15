#!/usr/bin/env -S node --disable-warning=ExperimentalWarning

// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The fake agy (Antigravity CLI), which gasho-daemon runs as GASHO_AGY_BIN (fakes.ts). It answers `agy --version` and
// `agy models` (0 when logged in, 1 when not: how gasho-daemon tells), and runs as `agy acp`: the Agent Client Protocol
// (v1, one JSON-RPC message a line on stdin and stdout) in the shapes agy 1.5.26 gave (4rtofl/Gasho.Daemon#130,
// #147, and the FakeAgy of its daemon/src/acp_rpc/tests.rs). The real agy is never run by the tests.
//
// What a prompt does depends on its text: "権限" asks to run a command (allow or deny only), "質問" asks a question
// (an elicitation with choices and a field to write in), "長く" writes until it is cancelled or another prompt comes.
// Any other is answered with "応答：<text>". The conversations are kept in $HOME/.gasho-e2e/agy-conversations.json,
// so that the agy that lists them (session/list) and the one that opens one again (session/load) find them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { type AgyTable, callsFile, FAKES_DIR, readTable } from "../fakes.ts";

const VERSION = "1.5.26";

/** The models agy offers (configOptions' model), its default first. */
const MODELS: [string, string][] = [
  ["gemini-4-neon", "Gemini 4 Neon"],
  ["gemini-4-carbon", "Gemini 4 Carbon"],
  ["gemini-pro-orchestrator", "Gemini Pro Orchestrator"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5"],
];
const ORDER = ["low", "medium", "high", "xhigh"];

/** A model's thinking levels: Carbon and Claude have no "xhigh", the Orchestrator models none at all. */
function levelsOf(model: string): string[] {
  if (model.startsWith("gemini-pro-orchestrator")) return [];
  if (model === "gemini-4-carbon" || model.startsWith("claude-")) return ["low", "medium", "high"];
  return ORDER;
}

/** The level kept switching from `level` to `model`: the same, else the nearest below, else its default. */
function levelAfter(level: string, model: string): string {
  const levels = levelsOf(model);
  if (levels.length === 0) return "";
  if (!level) return model === "gemini-4-neon" ? "high" : "medium";
  const wanted = Math.max(0, ORDER.indexOf(level));
  return [...ORDER.slice(0, wanted + 1)].reverse().find((l) => levels.includes(l)) ?? levels[0]!;
}

interface Conversation {
  cwd: string;
  title?: string;
  said: ["user" | "agent", string][];
  model: string;
  level: string;
  closed?: boolean;
}

const home = os.homedir();
const store = path.join(home, FAKES_DIR, "agy-conversations.json");
const acpLog = path.join(home, FAKES_DIR, "agy.acp.jsonl");

function load(): Record<string, Conversation> {
  try {
    return JSON.parse(fs.readFileSync(store, "utf8")) as Record<string, Conversation>;
  } catch {
    return {};
  }
}

/** Changes a conversation, written aside and moved in (another agy may read it meanwhile). */
function change(id: string, f: (c: Conversation) => void): Conversation | undefined {
  const all = load();
  const c = all[id];
  if (!c) return undefined;
  f(c);
  fs.mkdirSync(path.dirname(store), { recursive: true });
  const tmp = `${store}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all));
  fs.renameSync(tmp, store);
  return c;
}

function add(id: string, c: Conversation): void {
  const all = load();
  all[id] = c;
  fs.mkdirSync(path.dirname(store), { recursive: true });
  const tmp = `${store}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all));
  fs.renameSync(tmp, store);
}

const args = process.argv.slice(2);
fs.appendFileSync(callsFile(home, "agy"), `${JSON.stringify({ args, cwd: process.cwd(), at: Date.now() })}\n`, { flag: "a" });
const table = await readTable<AgyTable>(home, "agy");
const loggedIn = table.loggedIn !== false;

if (args[0] === "--version") {
  process.stdout.write(`Antigravity CLI ${VERSION}\n`);
  process.exit(0);
}
if (args[0] === "models") {
  if (!loggedIn) {
    process.stderr.write("Error: not logged into Antigravity. Run `agy acp --login`.\n");
    process.exit(1);
  }
  process.stdout.write(`${MODELS.map(([id]) => id).join("\n")}\n`);
  process.exit(0);
}
if (args[0] !== "acp") {
  process.stderr.write(`fake agy: no answer for: ${args.join(" ")}\n`);
  process.exit(1);
}

type Id = number | string;
interface Message {
  id?: Id;
  method?: string;
  params?: Record<string, unknown> & { sessionId?: string };
  result?: Record<string, unknown>;
}

const send = (m: object): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
};
const result = (id: Id | undefined, value: object) => send({ id, result: value });
const error = (id: Id | undefined, code: number, message: string) => send({ id, error: { code, message } });
const update = (sessionId: string, u: object) => send({ method: "session/update", params: { sessionId, update: u } });
const chunk = (sessionId: string, kind: string, text: string) => update(sessionId, { sessionUpdate: kind, content: { type: "text", text } });

/** What this agy asked the client (permission, elicitation), by its id, until the answer comes. */
const asks = new Map<string, (answer: Record<string, unknown>) => void>();
let askCount = 0;
function ask(method: string, params: object): Promise<Record<string, unknown>> {
  const id = `ask-${++askCount}`;
  send({ id, method, params });
  return new Promise((resolve) => asks.set(id, resolve));
}

/**
 * The prompt being answered, and what may end it early: a cancel, or another prompt sent meanwhile, which a turn that
 * writes long ("長く") takes in, and any other answers once it has ended.
 */
let active: { id: Id; long: boolean; cancel: () => void; steer: (id: Id, text: string) => void } | undefined;
const queued: { id: Id; sessionId: string; text: string }[] = [];
let forms = false;

function config(c: Conversation) {
  const levels = levelsOf(c.model);
  return [
    { id: "model", name: "Model", category: "model", type: "select", currentValue: c.model, options: MODELS.map(([value, name]) => ({ value, name })) },
    ...(levels.length > 0
      ? [{ id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: c.level, options: levels.map((l) => ({ value: l, name: l === "xhigh" ? "Extra" : l[0]!.toUpperCase() + l.slice(1) })) }]
      : []),
  ];
}

function afterStart(sessionId: string): void {
  update(sessionId, {
    sessionUpdate: "available_commands_update",
    availableCommands: [
      { name: "goal", description: "Run until the specified goal is completely finished." },
      { name: "compact", description: "Compact the conversation now." },
    ],
  });
  update(sessionId, { sessionUpdate: "usage_update", used: 0, size: 1048576 });
}

const text = (prompt: unknown): string =>
  Array.isArray(prompt) ? prompt.map((b: { text?: unknown }) => (typeof b.text === "string" ? b.text : "")).join("") : "";

async function turn(id: Id, sessionId: string, said: string): Promise<void> {
  let ended = false;
  let steered: { id: Id; text: string } | undefined;
  let wake: () => void = () => undefined;
  const woken = new Promise<"cancel" | "steer">((resolve) => {
    wake = () => resolve(steered ? "steer" : "cancel");
  });
  active = {
    id,
    long: said.includes("長く"),
    cancel: () => {
      ended = true;
      wake();
    },
    steer: (more, t) => {
      steered = { id: more, text: t };
      wake();
    },
  };
  const first = change(sessionId, (c) => {
    c.said.push(["user", said]);
    c.title ??= `題：${said.slice(0, 10)}`;
  });
  if (first?.said.filter(([r]) => r === "user").length === 1) update(sessionId, { sessionUpdate: "session_info_update", title: first.title });
  chunk(sessionId, "agent_thought_chunk", "Thinking about it.");
  const finish = (reply: string, stop: string, answering: Id = id) => {
    if (reply) {
      chunk(sessionId, "agent_message_chunk", reply);
      change(sessionId, (c) => c.said.push(["agent", reply]));
    }
    update(sessionId, { sessionUpdate: "usage_update", used: 9769, size: 1048576 });
    result(answering, { stopReason: stop, usage: { inputTokens: 19441, outputTokens: 20, totalTokens: 19461 } });
    active = undefined;
    const next = queued.shift();
    if (next) void turn(next.id, next.sessionId, next.text);
  };

  if (said.includes("権限")) {
    const callId = `call_${Date.now()}`;
    const call = { toolCallId: callId, name: "run_command", status: "pending", kind: "execute", title: "touch x.txt", rawInput: { CommandLine: "touch x.txt" } };
    update(sessionId, { sessionUpdate: "tool_call", ...call, status: "in_progress" });
    update(sessionId, { sessionUpdate: "tool_call_update", ...call });
    const answer = ask("session/request_permission", {
      sessionId,
      toolCall: { sessionUpdate: "tool_call", ...call },
      options: [
        { optionId: "allow", name: "Allow", kind: "allow_once" },
        { optionId: "deny", name: "Deny", kind: "reject_once" },
      ],
    });
    const got = await Promise.race([answer, woken.then(() => undefined)]);
    const outcome = (got?.outcome ?? {}) as { outcome?: string; optionId?: string };
    if (ended || outcome.outcome === "cancelled") return finish("", "cancelled");
    const allowed = outcome.optionId === "allow";
    update(sessionId, {
      sessionUpdate: "tool_call_update",
      ...call,
      status: allowed ? "completed" : "failed",
      content: [{ type: "content", content: { type: "text", text: allowed ? "Command exited with code 0." : "user denied permission to run command" } }],
    });
    return finish(allowed ? "許可を受けました" : "拒否を受けました", "end_turn");
  }

  if (said.includes("質問")) {
    const asked = { questions: [{ is_multi_select: false, options: ["A", "B"], question: "A と B のどちらで進めますか？" }] };
    const callId = `call_q${Date.now()}`;
    const call = { toolCallId: callId, name: "ask_question", status: "in_progress", kind: "other", title: "Run ask_question", rawInput: asked };
    update(sessionId, { sessionUpdate: "tool_call", ...call });
    if (!forms) return finish("質問\n- [1] A\n- [2] B", "end_turn");
    const answer = ask("elicitation/create", {
      sessionId,
      toolCallId: callId,
      mode: "form",
      message: "The agent has a question.",
      requestedSchema: {
        type: "object",
        properties: {
          q1: { type: "string", title: "A と B のどちらで進めますか？", oneOf: [{ const: "1", title: "A" }, { const: "2", title: "B" }] },
          q1_other: { type: "string", title: "Other", description: "Optional free-form answer to: A と B のどちらで進めますか？" },
        },
      },
    });
    const got = await Promise.race([answer, woken.then(() => undefined)]);
    update(sessionId, { sessionUpdate: "tool_call_update", ...call, status: "completed" });
    if (ended || !got) return finish("", "cancelled");
    const content = (got.content ?? {}) as { q1?: string; q1_other?: string };
    const picked = content.q1 === "1" ? "A" : content.q1 === "2" ? "B" : undefined;
    return finish(got.action === "accept" ? `答え：${[picked, content.q1_other].filter(Boolean).join("、")}` : "答えはありませんでした", "end_turn");
  }

  if (said.includes("長く")) {
    chunk(sessionId, "agent_message_chunk", "書きはじめ。");
    const why = await woken;
    if (why === "cancel" || !steered) return finish("", "cancelled");
    // The text being written is written to its end; then the prompt sent meanwhile is answered, and ends the turn.
    chunk(sessionId, "agent_message_chunk", "書きおわり。");
    change(sessionId, (c) => c.said.push(["agent", "書きはじめ。書きおわり。"], ["user", steered!.text]));
    return finish(`足された発言：${steered.text}`, "end_turn", steered.id);
  }

  finish(`応答：${said}`, "end_turn");
}

function onMessage(m: Message): void {
  if (m.method === undefined) {
    // An answer to what this agy asked.
    const resolve = typeof m.id === "string" ? asks.get(m.id) : undefined;
    asks.delete(String(m.id));
    resolve?.(m.result ?? {});
    return;
  }
  const p = m.params ?? {};
  const sessionId = typeof p.sessionId === "string" ? p.sessionId : "";
  switch (m.method) {
    case "initialize": {
      const caps = p.clientCapabilities as { elicitation?: { form?: unknown }; auth?: { terminal?: unknown } } | undefined;
      forms = caps?.elicitation?.form !== undefined;
      return result(m.id, {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true, audio: false, embeddedContext: true },
          sessionCapabilities: { resume: {}, close: {}, load: {}, list: {} },
          _meta: { antigravity: { tier: true, systemPrompt: { append: true } } },
        },
        agentInfo: { name: "Antigravity ACP Server", version: VERSION },
        authMethods: [
          { id: "oauth-personal", name: "Log in with Google" },
          ...(caps?.auth?.terminal === true ? [{ id: "terminal-login", name: "Log in from the terminal", type: "terminal", args: ["--login"] }] : []),
        ],
      });
    }
    case "session/new": {
      if (!loggedIn) return error(m.id, -32000, "Authentication required");
      const id = crypto.randomUUID();
      const c: Conversation = { cwd: String(p.cwd ?? ""), said: [], model: "gemini-4-neon", level: "high" };
      add(id, c);
      result(m.id, { sessionId: id, configOptions: config(c), _meta: { antigravity: { tier: {} } } });
      return afterStart(id);
    }
    case "session/list": {
      const sessions = Object.entries(load())
        .reverse()
        .map(([id, c]) => ({ sessionId: id, cwd: c.cwd, title: c.title, updatedAt: new Date().toISOString() }));
      return result(m.id, { sessions });
    }
    case "session/load":
    case "session/resume": {
      // The model and its level go back to the defaults, after session/resume as after session/load.
      const c = change(sessionId, (x) => {
        x.closed = false;
        x.model = "gemini-4-neon";
        x.level = "high";
      });
      if (!c) return error(m.id, -32002, `Session not found: ${sessionId}`);
      if (m.method === "session/load") for (const [role, t] of c.said) chunk(sessionId, role === "user" ? "user_message_chunk" : "agent_message_chunk", t);
      result(m.id, { sessionId, configOptions: config(c), _meta: { antigravity: { tier: {} } } });
      afterStart(sessionId);
      if (c.title) update(sessionId, { sessionUpdate: "session_info_update", title: c.title });
      return;
    }
    case "session/close":
      change(sessionId, (c) => {
        c.closed = true;
      });
      return result(m.id, {});
    case "session/set_config_option": {
      const value = String(p.value ?? "");
      let ok = false;
      const c = change(sessionId, (x) => {
        if (p.configId === "model" && MODELS.some(([v]) => v === value)) {
          x.level = levelAfter(x.level, value);
          x.model = value;
          ok = true;
        } else if (p.configId === "thought_level" && levelsOf(x.model).includes(value)) {
          x.level = value;
          ok = true;
        }
      });
      if (!c) return error(m.id, -32002, `Session not found: ${sessionId}`);
      if (!ok) return error(m.id, -32602, "Invalid params");
      result(m.id, { configOptions: config(c) });
      return update(sessionId, { sessionUpdate: "config_option_update", configOptions: config(c) });
    }
    case "session/cancel":
      return active?.cancel();
    case "session/prompt": {
      if (load()[sessionId]?.closed) return error(m.id, -32002, `Session not found: ${sessionId}`);
      const said = text(p.prompt);
      if (active?.long && m.id !== undefined) {
        // Sent while a turn goes on: the first prompt ends at once, without its usage; the turn goes on.
        result(active.id, { stopReason: "end_turn" });
        active.steer(m.id, said);
        return;
      }
      if (active && m.id !== undefined) {
        queued.push({ id: m.id, sessionId, text: said });
        return;
      }
      if (m.id !== undefined) void turn(m.id, sessionId, said);
      return;
    }
    default:
      if (m.id !== undefined) error(m.id, -32601, `Method not found: ${m.method}`);
  }
}

for await (const line of readline.createInterface({ input: process.stdin })) {
  let m: Message;
  try {
    m = JSON.parse(line) as Message;
  } catch {
    continue;
  }
  fs.appendFileSync(acpLog, `${JSON.stringify({ pid: process.pid, m })}\n`);
  onMessage(m);
}
