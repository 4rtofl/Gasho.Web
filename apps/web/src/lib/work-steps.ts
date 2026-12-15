// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The steps of an agent's work as it wrote them with Gasho's tool set_steps
// (4rtofl/Gasho.Epic#702), put together from the calls of a turn: gasho-daemon keeps nothing of them (it only checks a
// call's input), so the screen reads each call's input, the whole list each time, and puts every other call of the turn
// into the step that was in progress when it was made.
import type { TranscriptEntry } from "@gasho/protocol";
import { isWaitCall } from "./reply-turns.ts";
import type { ToolUse } from "./transcript-items.ts";

/** A step's state, as set_steps takes it. */
export type WorkStepStatus = "pending" | "in_progress" | "completed";

/** A step of a list set_steps took. */
export interface PlanStep {
  title: string;
  status: WorkStepStatus;
}

/** A step with the calls made while it was in progress, oldest first. */
export interface WorkStep extends PlanStep {
  calls: ToolUse[];
}

/**
 * The name the agents' records give set_steps: Claude Code's and Codex's mcp__gasho__set_steps; Antigravity's is not
 * known yet, so any name that ends in set_steps after a mark (or is set_steps itself), as gasho/set_steps would.
 */
const SET_STEPS = /(^|[^A-Za-z0-9])set_steps$/;

/**
 * Whether a call is one of set_steps: the activity neither shows nor counts it (as `gasho-daemon session wait`), whether
 * its input could be read or not.
 */
export const isSetStepsCall = (call: ToolUse): boolean => SET_STEPS.test(call.name);

const STATUSES: readonly string[] = ["pending", "in_progress", "completed"];

/**
 * The steps a call of set_steps sent, as gasho-daemon takes them; undefined for any other call, and for an input it
 * refuses or that cannot be read (cut short: the records keep 2,000 characters of a call's input), which change nothing.
 */
export function planOf(call: ToolUse): PlanStep[] | undefined {
  if (!isSetStepsCall(call)) return undefined;
  let input: unknown;
  try {
    input = JSON.parse(call.input);
  } catch {
    return undefined;
  }
  const steps = (input as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps) || steps.length === 0) return undefined;
  const plan: PlanStep[] = [];
  for (const s of steps as unknown[]) {
    const { title, status } = (s ?? {}) as { title?: unknown; status?: unknown };
    if (typeof title !== "string" || !title.trim() || typeof status !== "string" || !STATUSES.includes(status)) return undefined;
    plan.push({ title: title.trim(), status: status as WorkStepStatus });
  }
  return plan.filter((s) => s.status === "in_progress").length > 1 ? undefined : plan;
}

/** Where a call goes: the step in progress; with none, the first not done; all done, the last. */
function at(steps: readonly PlanStep[]): number {
  const now = steps.findIndex((s) => s.status === "in_progress");
  if (now >= 0) return now;
  const next = steps.findIndex((s) => s.status !== "completed");
  return next >= 0 ? next : steps.length - 1;
}

/**
 * A new list over the steps before: each keeps the calls of the step before of the same title (the first not taken),
 * else of the one at its place; the calls of a step before that went nowhere go to the new step nearest its place.
 */
function replan(before: readonly WorkStep[], plan: readonly PlanStep[], order: (c: ToolUse) => number): WorkStep[] {
  const taken = new Set<number>();
  const from = plan.map((p) => {
    const i = before.findIndex((b, j) => !taken.has(j) && b.title === p.title);
    if (i >= 0) taken.add(i);
    return i;
  });
  plan.forEach((_, k) => {
    if (from[k]! < 0 && k < before.length && !taken.has(k) && !plan.some((p) => p.title === before[k]!.title)) {
      from[k] = k;
      taken.add(k);
    }
  });
  const next: WorkStep[] = plan.map((p, k) => ({ ...p, calls: from[k]! >= 0 ? [...before[from[k]!]!.calls] : [] }));
  before.forEach((b, j) => {
    if (!taken.has(j) && b.calls.length > 0) next[Math.min(j, next.length - 1)]!.calls.push(...b.calls);
  });
  for (const s of next) s.calls.sort((a, b) => order(a) - order(b));
  return next;
}

/**
 * The steps of a turn from its calls, oldest first (those of `gasho-daemon session wait` left out by the caller):
 * undefined while there is no list, none set in the turn nor `carried`. `carried`: the steps of the turn before, which
 * this one goes on with (carriedSteps). `refused`: whether gasho-daemon refused a call (its result is an error), whose
 * list changes nothing. The calls before the first list go to its first step (to the step in progress of `carried`).
 */
export function workSteps(calls: readonly ToolUse[], refused: (call: ToolUse) => boolean, carried?: readonly WorkStep[]): WorkStep[] | undefined {
  let steps: WorkStep[] | undefined = carried?.map((s) => ({ ...s, calls: [...s.calls] }));
  // The calls' order, for those of steps merged into one: the carried ones first.
  const seen = new Map<ToolUse, number>();
  const order = (c: ToolUse): number => seen.get(c) ?? -1;
  const before: ToolUse[] = [];
  calls.forEach((call, i) => {
    seen.set(call, i);
    if (isSetStepsCall(call)) {
      const plan = refused(call) ? undefined : planOf(call);
      if (!plan) return;
      if (steps) steps = replan(steps, plan, order);
      else {
        steps = plan.map((p) => ({ ...p, calls: [] }));
        steps[0]!.calls.push(...before);
      }
    } else if (steps) steps[at(steps)]!.calls.push(call);
    else before.push(call);
  });
  return steps;
}

/**
 * The steps a turn goes on with from the turn before (`before`: its steps, put together the same way), when it ended
 * waiting to go on (`waited`, a call of `gasho-daemon session wait`) with steps not done; undefined otherwise.
 */
export function carriedSteps(before: readonly WorkStep[] | undefined, waited: boolean): WorkStep[] | undefined {
  return waited && before?.some((s) => s.status !== "completed") ? [...before] : undefined;
}

/** Whether a call's result among `entries` is an error: gasho-daemon refused the list of a call of set_steps. */
export function refusedIn(entries: readonly TranscriptEntry[]): (call: ToolUse) => boolean {
  const refused = new Set<string>();
  for (const e of entries) for (const b of e.blocks) if (b.type === "tool_result" && b.isError && b.toolUseId) refused.add(b.toolUseId);
  return (call) => call.id !== undefined && refused.has(call.id);
}

/** A turn's own calls, oldest first, and which of them gasho-daemon refused. */
export interface TurnCalls {
  calls: readonly ToolUse[];
  refused: (call: ToolUse) => boolean;
}

/**
 * The steps the next turn goes on with, from the turns before it (`turns`, oldest first): each turn's steps go on from
 * those it was carried, and the last one's are carried when it waited with steps not done (carriedSteps).
 */
export function carriedInto(turns: readonly TurnCalls[]): WorkStep[] | undefined {
  let carry: WorkStep[] | undefined;
  for (const t of turns) {
    const own = t.calls.filter((c) => !isWaitCall(c));
    carry = carriedSteps(workSteps(own, t.refused, carry), own.length < t.calls.length);
  }
  return carry;
}

/**
 * The steps a turn's card shows beside it once the turn is over while the agent waits to go on (4rtofl/Gasho.Epic#734):
 * those of its own calls (`calls`, its calls of `gasho-daemon session wait` among them, left out here) over `carried`,
 * put together as workSteps does, when some are not done; undefined otherwise, and the turn shows as it did before.
 */
export function waitingSteps(calls: readonly ToolUse[], refused: (call: ToolUse) => boolean, carried?: readonly WorkStep[]): WorkStep[] | undefined {
  const steps = workSteps(
    calls.filter((c) => !isWaitCall(c)),
    refused,
    carried,
  );
  return steps?.some((s) => s.status !== "completed") ? steps : undefined;
}

/** How far the steps are, as their heading says it: the step now (else the first not done) of all, 「4 / 6」. */
export function stepsProgress(steps: readonly PlanStep[]): { at: number; of: number } {
  const now = steps.findIndex((s) => s.status === "in_progress");
  const next = steps.findIndex((s) => s.status !== "completed");
  const at = now >= 0 ? now : next >= 0 ? next : steps.length - 1;
  return { at: at + 1, of: steps.length };
}
