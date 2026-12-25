// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts that are typed in: form and field.
import { LoaderCircle } from "lucide-react";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { PluginField2, PluginFieldValue, PluginSubmit } from "@gasho/protocol";
import { composing, typingIn } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { TreeIcon } from "./icons";
import { Labelled, Under, useUnder } from "./labelled";
import { BUTTON_BASE, BUTTON_STYLE, FIELD, touchTyped } from "./looks";
import { Nodes, type Parts } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { Question } from "./press";
import { Failure, notSent, useBack, useInput, useProblem, useScope, useSend, Within } from "./scope";
import type { ViewState } from "./state";
import { useTyped } from "./typed";

// ---- form ----

/** The buttons a form puts beside the frame of its only field, of one line: `field` is the id of that field. */
const Beside = createContext<{ field: string; buttons: ReactNode } | undefined>(undefined);

/** The only thing in a form, when it is a field of one line. */
function onlyField(node: TreeNode<"form">): TreeNode<"field"> | undefined {
  const [first, ...others] = node.val.children;
  return first?.is("field") && first.val.kind !== "multiline" && others.length === 0 ? first : undefined;
}

type Control = TreeNode<"field"> | TreeNode<"select"> | TreeNode<"checkbox">;

/** The controls of a form, in the order they show: not those of a form or a dialog in it, which has its own buttons. */
function controlsOf(node: TreeNode): Control[] {
  return node.held.flatMap((n): Control[] => {
    if (n.is("field") || n.is("select") || n.is("checkbox")) return [n];
    return n.is("form") || n.is("dialog") ? [] : controlsOf(n);
  });
}

/** Why a number may not be sent: it is outside what the field takes. */
function rangeProblem({ kind, min, max }: PluginField2, text: string): string | undefined {
  if (kind !== "number" || text.trim() === "") return undefined;
  const n = Number(text);
  if (!((min !== undefined && n < min) || (max !== undefined && n > max))) return undefined;
  if (min !== undefined && max !== undefined) return `${min} から ${max} までの数にしてください。`;
  return min !== undefined ? `${min} 以上の数にしてください。` : `${max} 以下の数にしてください。`;
}

/** Marks the fields of numbers outside their range; whether there are any. */
function findProblems(state: ViewState, controls: readonly Control[]): boolean {
  let found = false;
  for (const c of controls) {
    if (!c.is("field")) continue;
    const why = rangeProblem(c.val, state.input<string>(c));
    if (why === undefined) continue;
    state.setProblem(c.id, why);
    found = true;
  }
  return found;
}

const valueOf = (value: string | boolean): PluginFieldValue => (typeof value === "string" ? { tag: "text", val: value } : { tag: "flag", val: value });

/** Whether Enter, as it was pressed, sends the form. */
function sends(e: KeyboardEvent, on: TreeNode<"form">["val"]["submitOn"], revision: number): boolean {
  const lines = e.target instanceof HTMLTextAreaElement;
  if (on === "mod-enter") return e.metaKey || e.ctrlKey;
  if (on === "button") return false;
  // Revision 1: Enter in a field of one line, and no other.
  return !lines || (revision >= 2 && !e.shiftKey && !touchTyped());
}

function FormPart({ node }: { node: TreeNode<"form"> }) {
  const v = node.val;
  const { state, revision, offline, away } = useScope();
  const within = useContext(Within);
  const { send, going, busy, slow, error, setError } = useSend();
  const [asking, setAsking] = useState<PluginSubmit>();
  const waits = v.busy || busy;

  const act = async (submit: PluginSubmit) => {
    const controls = controlsOf(node);
    // It went away while the question was open.
    if (offline) return setError(notSent(away));
    if (going() || findProblems(state, controls)) return;
    // What a field still waits to tell comes before the form it is in.
    for (const c of controls) state.flushes.get(c.id)?.();
    const sent = controls.map((c) => ({ node: c as TreeNode, value: state.input<string | boolean>(c) }));
    for (const c of controls) state.sending.add(c.id);
    try {
      const ok = await send({ action: submit.action, ...keyOf(node), value: { tag: "form", val: controls.map((c, i) => [c.val.name, valueOf(sent[i]!.value)]) } });
      if (!ok) return;
      state.formSent(sent, v.reset);
      within.done();
    } finally {
      for (const c of controls) state.sending.delete(c.id);
    }
  };
  const press = (submit: PluginSubmit | undefined) => {
    if (!submit || submit.disabled || v.disabled || v.busy || offline || going()) return;
    if (submit.confirm) {
      if (!findProblems(state, controlsOf(node))) setAsking(submit);
    } else void act(submit);
  };
  const gone = asking !== undefined && !v.submits.some((s) => JSON.stringify(s) === JSON.stringify(asking));
  useEffect(() => {
    if (gone) setAsking(undefined);
  }, [gone]);

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Enter" || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    // Of a window opened from the form (a picker's, a question's), or of a button, which the key presses.
    if (!e.currentTarget.contains(target) || !target.matches("input, textarea, select")) return;
    const oneLine = target instanceof HTMLInputElement;
    if (composing(e)) {
      // Safari's Enter that ended a conversion would send the form by itself.
      if (oneLine && !e.nativeEvent.isComposing) e.preventDefault();
      return;
    }
    const sending = sends(e, v.submitOn, revision) && (!target.matches("select") || v.submitOn === "mod-enter");
    // Of the browser's own: a form is sent by its keys and buttons only.
    if (sending || oneLine) e.preventDefault();
    if (sending) press(v.submits[0]);
  };

  const buttons = v.submits.map((s, i) => (
    <button
      key={i}
      type="submit"
      disabled={s.disabled || v.disabled || waits || offline}
      onClick={(e) => {
        e.preventDefault();
        press(s);
      }}
      className={cn(BUTTON_BASE, BUTTON_STYLE[s.style])}
    >
      {v.busy || slow ? <LoaderCircle data-icon="loader-circle" aria-hidden className="size-3.5 shrink-0 animate-spin" /> : <TreeIcon name={s.icon} />}
      {s.label}
    </button>
  ));
  const alone = v.submits.length === 1 && v.trailing.length === 0;
  const hasButtons = v.submits.length > 0 || v.trailing.length > 0;
  const field = revision >= 2 && hasButtons ? onlyField(node) : undefined;
  const all = (
    <>
      {buttons}
      <Nodes nodes={v.trailing} />
    </>
  );
  return (
    <form
      data-part="form"
      noValidate
      className="flex min-w-0 flex-col gap-2"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.target === e.currentTarget) press(v.submits[0]);
      }}
    >
      <Beside.Provider value={field && { field: field.id, buttons: all }}>
        <Nodes nodes={v.children} />
      </Beside.Provider>
      {field && <Failure error={error} />}
      {hasButtons && !field && (
        <div className="flex flex-col items-start">
          {alone ? buttons : <div className="flex flex-wrap items-center gap-1.5">{all}</div>}
          <Failure error={error} />
        </div>
      )}
      {asking && !gone && (
        <Question
          confirm={asking.confirm!}
          label={asking.label}
          danger={asking.style === "danger"}
          onAnswer={(yes) => {
            setAsking(undefined);
            if (yes) void act(asking);
          }}
        />
      )}
    </form>
  );
}

// ---- field ----

/** How long a field with on-change waits after the last key before it sends its text. */
const TYPING_MS = 500;

const INPUT_TYPE: Record<string, string> = { number: "number", search: "search", date: "date" };

/** `text` cut to the length the field takes, not in the middle of a letter. */
function cut(text: string, most: number | undefined): string {
  if (most === undefined || text.length <= most) return text;
  const kept = text.slice(0, most);
  return /[\uD800-\uDBFF]$/.test(kept) ? kept.slice(0, -1) : kept;
}

/** A field of one line beside its form's buttons: as high as they are, and over them when it would be narrower than 160px. */
const FRAME_BESIDE = "h-[2.125rem] min-w-0 grow basis-40";
/** The buttons beside it, each as high as the field. */
const BESIDE = "flex min-w-0 flex-wrap items-center gap-1.5 [&>button]:min-h-[2.125rem]! [&>[data-part]>:is(a,button)]:min-h-[2.125rem]!";

/** Whether the browser makes a text box as high as its text by itself (field-sizing); the others are measured. */
const sizesItself = () => typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content") === true;

function FieldPart({ node }: { node: TreeNode<"field"> }) {
  const v = node.val;
  const { state, revision, send, offline } = useScope();
  const text = useInput<string>(node);
  const problem = useProblem(node);
  const [error, setError] = useState<string>();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const inputId = useId();
  const under = useUnder({ hint: v.hint, error: problem ?? v.error });
  const lines = v.kind === "multiline";
  const around = useContext(Beside);
  const beside = around?.field === node.id ? around.buttons : undefined;
  const grows = lines && revision >= 2;

  /** Tells the plugin; why it failed shows under the field, which keeps what was typed. */
  const tell = async (action: string, value: Parameters<typeof send>[0]["value"]) => {
    if (offline) return;
    try {
      await send({ action, ...keyOf(node), value });
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const typed = useTyped(TYPING_MS, async (said) => {
    if (v.onChange === undefined) return;
    state.sentText(node, said);
    await tell(v.onChange, { tag: "text", val: said });
  });
  useEffect(() => {
    state.flushes.set(node.id, typed.flush);
    return () => {
      if (state.flushes.get(node.id) === typed.flush) state.flushes.delete(node.id);
    };
  }, [state, node.id, typed]);
  // The view that comes once the working server is back knows nothing of what was typed in the one before.
  useBack(() => {
    if (text === v.value) return;
    if (v.onEdit !== undefined && state.editing.has(node.id)) void tell(v.onEdit, { tag: "flag", val: true });
    if (v.onChange !== undefined) typed.type(text);
  });
  useEffect(() => {
    if (!v.autofocus) return;
    const el = ref.current;
    // Not from another field the person types in, but for what a dialog has over it.
    if (el && (!typingIn(document.activeElement) || (el.closest('[role="dialog"]') && !el.closest('[role="dialog"]')!.contains(document.activeElement)))) el.focus();
    // Only when it appears.
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!grows || !el || sizesItself()) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [grows, text]);
  // The conversion ends with the field: what waits for it is not kept back for good.
  useEffect(() => () => state.composed(node.id), [state, node.id]);

  /** undefined: the plugin's value is back. */
  const change = (typedText: string | undefined) => {
    const next = typedText === undefined || state.composing.has(node.id) ? typedText : cut(typedText, v.maxLength);
    state.setInput(node, next);
    const writes = next !== undefined && next !== "";
    if (writes !== state.editing.has(node.id)) {
      if (writes) state.editing.add(node.id);
      else state.editing.delete(node.id);
      if (v.onEdit !== undefined) void tell(v.onEdit, { tag: "flag", val: writes });
    }
    if (v.onChange !== undefined) typed.type(next ?? v.value);
  };
  const common = {
    ref,
    id: inputId,
    name: v.name,
    value: text,
    placeholder: v.placeholder,
    disabled: v.disabled,
    maxLength: v.maxLength,
    "aria-label": v.label === "" ? (v.placeholder ?? v.name) : undefined,
    ...(v.autofocus ? { "data-autofocus": "" } : {}),
    ...under.props,
    onChange: (e: { currentTarget: { value: string } }) => change(e.currentTarget.value),
    onBlur: typed.flush,
    onCompositionStart: () => void state.composing.add(node.id),
    onCompositionEnd: (e: { currentTarget: { value: string } }) => {
      const said = e.currentTarget.value;
      // Without what its form sent meanwhile.
      const left = state.unsent(node.id, said);
      const next = left === undefined ? undefined : cut(left, v.maxLength);
      if (next !== said) change(next);
      state.composed(node.id);
    },
  };
  const className = cn(FIELD, beside !== undefined && FRAME_BESIDE, v.disabled && "opacity-50", under.error !== undefined && "border-red-500/60");
  const line = !lines && <input {...common} type={INPUT_TYPE[v.kind] ?? "text"} {...(v.kind === "number" ? { min: v.min, max: v.max, step: "any" } : {})} className={className} />;
  return (
    <div data-part="field">
      <Labelled id={inputId} label={v.label}>
        {lines ? (
          <textarea {...common} rows={3} {...(grows ? { "data-grows": sizesItself() ? "content" : "measured" } : {})} className={cn(className, "resize-y", grows && "field-sizing-content min-h-[calc(3lh+0.875rem)] max-h-[60dvh]")} />
        ) : revision >= 2 ? (
          // Around every field of one line, so that it stays the same box, and keeps the focus, when buttons come or go.
          <div className="flex min-w-0 flex-wrap items-start gap-1.5">
            {line}
            {beside !== undefined && <div className={BESIDE}>{beside}</div>}
          </div>
        ) : (
          line
        )}
        <Under under={under} />
      </Labelled>
      <Failure error={error} />
    </div>
  );
}

export const typingParts: Parts = { form: FormPart, field: FieldPart };
