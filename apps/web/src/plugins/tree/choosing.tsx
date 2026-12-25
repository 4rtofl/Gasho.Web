// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The parts that choose: picker, select, checkbox.
import { Popover } from "radix-ui";
import { Check, LoaderCircle, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { PluginPickerOption, PluginSelectOption2 } from "@gasho/protocol";
import { Switch } from "@/components/ui/switch";
import { composing, keepOpenWhileComposing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { TreeIcon } from "./icons";
import { Labelled, Under, useUnder } from "./labelled";
import { BUTTON_BASE, BUTTON_STYLE, FIELD, itemOf, touchTyped, WINDOW } from "./looks";
import type { Parts } from "./node";
import { keyOf, type TreeNode } from "./nodes";
import { Opener } from "./opened";
import { Failure, NONE, useBack, useInput, useScope, useSend } from "./scope";
import { onColor, SmallPicture } from "./shown";
import { useTyped } from "./typed";

/** How long the search box of a picker waits after the last key before it tells its text. */
const SEARCH_MS = 250;

/** The options that follow each other in a group, under its name. */
function grouped<O extends { group?: string }>(options: readonly O[]): { group: string | undefined; options: O[] }[] {
  const out: { group: string | undefined; options: O[] }[] = [];
  for (const o of options) {
    const last = out.at(-1);
    if (last && last.group === o.group) last.options.push(o);
    else out.push({ group: o.group, options: [o] });
  }
  return out;
}

/** A text as it is looked for: neither its case nor the width of its letters matters. */
const plain = (s: string) => s.normalize("NFKC").toLowerCase().trim();

// ---- picker ----

/** What the picker holds while it is open. */
interface Picking {
  /** The values as they were first given since it opened, and whether each was checked then. */
  first: ReadonlyMap<string, boolean>;
  /** Those the person checked or unchecked. */
  changed: ReadonlyMap<string, boolean>;
}

const checkedIn = ({ first, changed }: Picking): string[] => [...new Set([...first.keys(), ...changed.keys()])].filter((v) => changed.get(v) ?? first.get(v));
const initially = ({ first }: Picking): string[] => [...first].flatMap(([v, on]) => (on ? [v] : []));
const sameValues = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

function PickerPart({ node }: { node: TreeNode<"picker"> }) {
  const v = node.val;
  const { state, offline } = useScope();
  const chosen = useInput<string>(node);
  const picks = useSend();
  const opens = useSend({ tells: true });
  const [picking, setPicking] = useState<Picking>();

  // The options read since it opened count as they are given first.
  const fresh = picking ? v.options.filter((o) => !picking.first.has(o.value)) : [];
  if (picking && fresh.length > 0) setPicking({ ...picking, first: new Map([...picking.first, ...fresh.map((o) => [o.value, o.checked] as const)]) });

  const open = () => {
    const now = JSON.parse(chosen) as string[];
    setPicking({ first: new Map([...now.map((c) => [c, true] as const), ...v.options.filter((o) => !now.includes(o.value)).map((o) => [o.value, false] as const)]), changed: new Map() });
    if (v.onOpen !== undefined) void opens.send({ action: v.onOpen, ...keyOf(node), value: NONE });
  };
  /** Sends what was picked; false when it failed, and all is as it was. */
  const send = async (values: string[]) => {
    state.setInput(node, JSON.stringify(values));
    const done = await picks.send({ action: v.onPick, ...keyOf(node), value: v.multiple ? { tag: "texts", val: values } : { tag: "text", val: values[0]! } });
    if (done === false) state.setInput(node, undefined);
    return done === true;
  };
  /** Closes it; `apply`: with what was checked, when that is not what it was. */
  const close = async (apply: boolean): Promise<boolean> => {
    const was = picking;
    setPicking(undefined);
    if (!was || !apply || !v.multiple) return true;
    const values = checkedIn(was);
    return sameValues(values, initially(was)) || (await send(values));
  };
  const create = async (name: string) => {
    if (await close(true)) await picks.send({ action: v.onCreate!, ...keyOf(node), value: { tag: "text", val: name } });
  };
  const pick = (value: string) => {
    if (v.multiple) {
      setPicking((p) => p && { ...p, changed: new Map(p.changed).set(value, !(p.changed.get(value) ?? p.first.get(value) ?? false)) });
      return;
    }
    setPicking(undefined);
    void send([value]);
  };
  const shown = picking !== undefined && !v.disabled && !offline;
  return (
    <span data-part="picker" className="inline-flex flex-col items-start">
      <Popover.Root open={shown} onOpenChange={(next) => (next ? open() : void close(true))}>
        <Popover.Trigger asChild disabled={picks.busy || offline}>
          <Opener look={v} fallback="選ぶ" open={shown} slow={picks.slow} />
        </Popover.Trigger>
        {shown && <PickerWindow node={node} picking={picking} pick={pick} close={(apply) => void close(apply)} create={(name) => void create(name)} />}
      </Popover.Root>
      <Failure error={picks.error ?? opens.error} />
    </span>
  );
}

function PickerWindow({
  node,
  picking,
  pick,
  close,
  create,
}: {
  node: TreeNode<"picker">;
  picking: Picking;
  pick: (value: string) => void;
  close: (apply: boolean) => void;
  create: (name: string) => void;
}) {
  const v = node.val;
  const [query, setQuery] = useState("");
  // The text the plugin has given the options for.
  const [answered, setAnswered] = useState("");
  const [activeValue, setActiveValue] = useState<string>();
  const search = useSend({ tells: true });
  const typed = useTyped(SEARCH_MS, async (text) => {
    if ((await search.send({ action: v.onSearch!, ...keyOf(node), value: { tag: "text", val: text } })) === true) setAnswered(text);
  }, "drop");
  const converting = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const checked = checkedIn(picking);
  const name = query.trim();
  const settled = v.onSearch === undefined || (answered === query && !v.busy);
  const found = useMemo(() => {
    const q = plain(query);
    return v.onSearch !== undefined || q === "" ? v.options : v.options.filter((o) => [o.label, o.hint].some((s) => s !== undefined && plain(s).includes(q)));
  }, [v.options, v.onSearch, query]);
  const creates = v.onCreate !== undefined && name !== "" && settled && !v.options.some((o) => plain(o.label) === plain(name));

  // What Enter picks: an option by its value; the one that makes the name typed has none.
  const targets: (PluginPickerOption | "create")[] = [...found.filter((o) => !o.disabled), ...(creates ? (["create"] as const) : [])];
  const valueOf = (t: PluginPickerOption | "create") => (t === "create" ? undefined : t.value);
  const at = Math.max(0, targets.findIndex((t) => valueOf(t) === activeValue && (t === "create" || activeValue !== undefined)));
  const active = targets[at];
  const optionId = (value: string | undefined) => (value === undefined ? `${id} new` : `${id} ${v.options.findIndex((o) => o.value === value)}`).replaceAll(" ", "-");
  const activeId = active === undefined ? undefined : optionId(valueOf(active));
  const take = (t: PluginPickerOption | "create") => (t === "create" ? create(name) : pick(t.value));

  const change = (text: string) => {
    setQuery(text);
    setActiveValue(undefined);
    if (v.onSearch !== undefined && !converting.current) typed.type(text);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (composing(e)) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step !== undefined && targets.length > 0) {
      e.preventDefault();
      const next = targets[(at + step + targets.length) % targets.length]!;
      setActiveValue(valueOf(next));
      document.getElementById(optionId(valueOf(next)))?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "Enter") {
      // Never a form's that it is in.
      e.preventDefault();
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey) close(true);
      else if (active !== undefined && settled) take(active);
    }
  };
  const changed = v.multiple && !sameValues(checked, initially(picking));
  const itemClass = itemOf(found.length);

  const option = (o: PluginPickerOption) => {
    const on = checked.includes(o.value);
    const current = active !== undefined && active !== "create" && active.value === o.value;
    const dot = onColor(o.color);
    return (
      <div
        key={o.value}
        id={optionId(o.value)}
        role="option"
        aria-selected={on}
        aria-disabled={o.disabled || undefined}
        onClick={() => !o.disabled && pick(o.value)}
        onPointerMove={() => !o.disabled && !current && setActiveValue(o.value)}
        className={cn("flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 select-none", current && "bg-surface-raised", o.disabled && "opacity-40", itemClass)}
      >
        <span className="grid size-4 shrink-0 place-items-center">{on && <Check aria-hidden className="size-4" />}</span>
        {dot && <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: dot.backgroundColor }} />}
        <SmallPicture src={o.image} className="size-4" />
        <TreeIcon name={o.icon} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{o.label}</span>
          {o.hint !== undefined && <span className="truncate text-xs text-muted-foreground">{o.hint}</span>}
        </span>
      </div>
    );
  };

  return (
    <Popover.Portal>
      <Popover.Content
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label={v.label || v.tooltip || "選ぶ"}
        data-tree-window=""
        onOpenAutoFocus={(e) => {
          // On a phone, the list first: its keyboard would cover it.
          if (!touchTyped()) return;
          e.preventDefault();
          list.current?.focus();
        }}
        onEscapeKeyDown={keepOpenWhileComposing}
        className={cn(WINDOW, "flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-24px)] flex-col overflow-hidden")}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3">
          <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={box}
            role="combobox"
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label={v.placeholder || "絞り込む"}
            placeholder={v.placeholder ?? "絞り込む"}
            value={query}
            autoComplete="off"
            onChange={(e) => change(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            onCompositionStart={() => {
              converting.current = true;
            }}
            onCompositionEnd={(e) => {
              converting.current = false;
              change(e.currentTarget.value);
            }}
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {search.slow && !v.busy && <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
        </div>
        <div ref={list} id={`${id}-list`} role="listbox" tabIndex={-1} aria-label={v.label || v.tooltip || "選択肢"} aria-multiselectable={v.multiple || undefined} className="min-h-0 flex-1 overflow-y-auto p-1.5 outline-none">
          {grouped(found).map(({ group, options }, i) =>
            group === undefined ? (
              options.map(option)
            ) : (
              <div key={`${group} ${i}`} role="group" aria-label={group}>
                <div aria-hidden className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                  {group}
                </div>
                {options.map(option)}
              </div>
            ),
          )}
          {creates && (
            <div
              id={optionId(undefined)}
              role="option"
              aria-selected={false}
              onClick={() => create(name)}
              className={cn("flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 select-none hover:bg-surface-raised", active === "create" && "bg-surface-raised")}
            >
              <TreeIcon name="plus" className="size-4 shrink-0" />
              <span className="min-w-0 break-words">「{name}」を作る</span>
            </div>
          )}
        </div>
        {v.busy ? (
          <p role="status" className="flex shrink-0 items-center gap-1.5 px-3 pb-2 text-xs text-muted-foreground">
            <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
            読んでいます…
          </p>
        ) : (
          found.length === 0 && !creates && v.error === undefined && settled && <p className="shrink-0 px-3 pb-3 text-center text-xs text-muted-foreground">見つかりません。</p>
        )}
        {v.more && !v.busy && <p className="shrink-0 px-3 pb-2 text-xs text-muted-foreground">ほかにもあります。名前の続きを入力してください。</p>}
        {v.error !== undefined && <p className="shrink-0 px-3 pb-2 text-xs text-red-600 dark:text-red-400">{v.error}</p>}
        <Failure error={search.error} />
        {changed && (
          <div className="flex shrink-0 justify-end gap-1.5 border-t border-border p-2">
            <button type="button" onClick={() => close(false)} className={cn(BUTTON_BASE, BUTTON_STYLE.secondary)}>
              やめる
            </button>
            <button type="button" onClick={() => close(true)} className={cn(BUTTON_BASE, BUTTON_STYLE.primary)}>
              反映する
            </button>
          </div>
        )}
      </Popover.Content>
    </Popover.Portal>
  );
}

// ---- select ----

const optionText = (o: PluginSelectOption2) => (o.hint !== undefined ? `${o.label}（${o.hint}）` : o.label);

function SelectPart({ node }: { node: TreeNode<"select"> }) {
  const v = node.val;
  const { state, revision, offline } = useScope();
  const { send, going, busy, error } = useSend();
  const disabled = v.disabled || (offline && v.onChange !== undefined);
  const value = useInput<string>(node);
  const inputId = useId();
  const under = useUnder(v);
  const none = revision >= 2 && !v.options.some((o) => o.value === value);
  const change = async (next: string) => {
    if (v.onChange === undefined) return state.setInput(node, next);
    if (going()) return;
    state.setInput(node, next);
    if ((await send({ action: v.onChange, ...keyOf(node), value: { tag: "text", val: next } })) === false) state.setInput(node, undefined);
  };
  useBack(() => {
    if (v.onChange !== undefined && value !== v.value) void change(value);
  });
  return (
    <div data-part="select">
      <Labelled id={inputId} label={v.label}>
        <select
          id={inputId}
          name={v.name}
          value={value}
          disabled={disabled}
          aria-label={v.label === "" ? v.name : undefined}
          aria-busy={busy || undefined}
          {...under.props}
          onChange={(e) => void change(e.currentTarget.value)}
          className={cn(FIELD, disabled && "opacity-50")}
        >
          {none && (
            <option value={value} disabled hidden>
              選んでください
            </option>
          )}
          {grouped(v.options).map(({ group, options }, i) => {
            const items = options.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {optionText(o)}
              </option>
            ));
            return group === undefined ? (
              items
            ) : (
              <optgroup key={`${group} ${i}`} label={group}>
                {items}
              </optgroup>
            );
          })}
        </select>
        <Under under={under} />
      </Labelled>
      <Failure error={error} />
    </div>
  );
}

// ---- checkbox ----

function CheckboxPart({ node }: { node: TreeNode<"checkbox"> }) {
  const v = node.val;
  const { state, offline } = useScope();
  const { send, going, busy, error } = useSend();
  const disabled = v.disabled || (offline && v.onChange !== undefined);
  const checked = useInput<boolean>(node);
  const inputId = useId();
  const hintId = useId();
  const box = useRef<HTMLInputElement>(null);
  const change = async (next: boolean) => {
    if (v.onChange === undefined) return state.setInput(node, next);
    if (going()) return;
    state.setInput(node, next);
    if ((await send({ action: v.onChange, ...keyOf(node), value: { tag: "flag", val: next } })) === false) state.setInput(node, undefined);
  };
  useBack(() => {
    if (v.onChange !== undefined && checked !== v.checked) void change(checked);
  });
  // The browser has turned the box already when a press of it was not taken.
  useEffect(() => {
    if (box.current && box.current.checked !== checked) box.current.checked = checked;
  });
  const common = { id: inputId, disabled, checked, "aria-describedby": v.hint !== undefined ? hintId : undefined, "aria-busy": busy || undefined };
  const label = (
    <label htmlFor={inputId} className={cn("text-sm", disabled && "opacity-50")}>
      {v.label}
    </label>
  );
  return (
    <div data-part="checkbox" className={cn("flex items-center gap-2", (v.hint !== undefined || error !== undefined) && "items-start")}>
      {v.switch ? (
        <Switch {...common} onCheckedChange={(on) => void change(on)} />
      ) : (
        <input {...common} ref={box} type="checkbox" name={v.name} onChange={(e) => void change(e.currentTarget.checked)} className={cn("size-4 accent-foreground", v.hint !== undefined && "mt-0.5 shrink-0")} />
      )}
      {v.hint === undefined && error === undefined ? (
        label
      ) : (
        <span className="flex min-w-0 flex-col">
          {label}
          {v.hint !== undefined && (
            <span id={hintId} className="text-xs text-muted-foreground">
              {v.hint}
            </span>
          )}
          <Failure error={error} />
        </span>
      )}
    </div>
  );
}

export const choosingParts: Parts = { picker: PickerPart, select: SelectPart, checkbox: CheckboxPart };
