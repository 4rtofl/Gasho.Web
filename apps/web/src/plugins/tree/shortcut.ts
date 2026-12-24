// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The keys that press buttons of the plugins' views (WIT parts-2.shortcut): one listener for the page, and the buttons
// that show. A key does nothing while the person types or converts a word, with ⌘, Ctrl or Alt, while a dialog the
// button is not in is open, and when two buttons on the screen have it.
import { useEffect, useRef, useState, type RefObject } from "react";
import { composing, typingIn } from "@/lib/text-input";

interface Key {
  key: string;
  holdMs: number;
  /** Its button. */
  at: RefObject<HTMLElement | null>;
  /** Whether the button can be pressed now. */
  ready: () => boolean;
  press: () => void;
  /** Whether the key is held down for it now. */
  held: (on: boolean) => void;
}

const keys = new Set<Key>();
let holding: { of: Key; timer: ReturnType<typeof setTimeout> } | undefined;

const letters = (key: string) => (key.length === 1 ? key.toLowerCase() : key);

function letGo(): void {
  if (!holding) return;
  clearTimeout(holding.timer);
  holding.of.held(false);
  holding = undefined;
}

/** Whether a dialog that `el` is not in is open: it hides the rest from a screen reader, or says it is a dialog. */
function behindDialog(el: Element): boolean {
  if (el.closest('[aria-hidden="true"], [inert]')) return true;
  return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]')].some((d) => !d.contains(el) && !d.hasAttribute("data-tree-window"));
}

function onKeyDown(e: KeyboardEvent): void {
  if (holding && letters(e.key) === letters(holding.of.key) && e.repeat) return void e.preventDefault();
  letGo();
  if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (composing({ nativeEvent: e, keyCode: e.keyCode })) return;
  const target = e.target instanceof Element ? e.target : null;
  if (typingIn(target) || target?.closest("select, [data-gasho-terminal]")) return;
  // The keys of a button that has the focus are its own.
  if ((e.key === "Enter" || e.key === " ") && target?.closest("a, button, input, summary, [role]")) return;
  const found = [...keys].filter((k) => letters(k.key) === letters(e.key) && k.at.current?.isConnected);
  const only = found.length === 1 ? found[0]! : undefined;
  if (!only || !only.ready() || behindDialog(only.at.current!)) return;
  e.preventDefault();
  if (only.holdMs <= 0) return only.press();
  only.held(true);
  holding = {
    of: only,
    timer: setTimeout(() => {
      letGo();
      if (only.ready() && !behindDialog(only.at.current!)) only.press();
    }, only.holdMs),
  };
}

const onKeyUp = (e: KeyboardEvent) => {
  if (holding && letters(e.key) === letters(holding.of.key)) letGo();
};
const onFocusIn = (e: FocusEvent) => {
  if (typingIn(e.target) || (e.target instanceof Element && e.target.closest("select"))) letGo();
};
const onHidden = () => {
  if (document.visibilityState !== "visible") letGo();
};

function listen(on: boolean): void {
  const act = on ? "addEventListener" : "removeEventListener";
  document[act]("keydown", onKeyDown as EventListener, true);
  document[act]("keyup", onKeyUp as EventListener, true);
  document[act]("focusin", onFocusIn as EventListener);
  document[act]("visibilitychange", onHidden);
  window[act]("blur", letGo);
}

/**
 * Presses the button at `at` with its key while it shows. `same` is what the button is: holding ends when it changes.
 * Whether its key is held now.
 */
export function useShortcut(at: RefObject<HTMLElement | null>, shortcut: { key: string; holdMs: number } | undefined, same: string, ready: boolean, press: () => void): boolean {
  const [held, setHeld] = useState(false);
  const latest = useRef({ ready, press });
  latest.current = { ready, press };
  const key = shortcut?.key;
  const holdMs = shortcut?.holdMs ?? 0;
  useEffect(() => {
    if (key === undefined) return;
    const mine: Key = { key, holdMs, at, ready: () => latest.current.ready, press: () => latest.current.press(), held: setHeld };
    if (keys.size === 0) listen(true);
    keys.add(mine);
    return () => {
      if (holding?.of === mine) letGo();
      keys.delete(mine);
      if (keys.size === 0) listen(false);
    };
  }, [at, key, holdMs, same]);
  useEffect(() => {
    if (held && !ready) letGo();
  }, [held, ready]);
  return held;
}
