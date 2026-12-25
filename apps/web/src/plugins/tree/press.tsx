// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A press of a part (WIT parts-2.press): what it does, the question it asks first, and the element it is drawn as: a
// link for what it opens, a button for the rest.
import { AlertDialog } from "radix-ui";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type AriaAttributes, type MouseEvent, type ReactNode, type Ref } from "react";
import type { PluginConfirmation, PluginPress } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { parseHash } from "@/lib/route";
import { cn, copyToClipboard } from "@/lib/utils";
import { useGuard } from "./guard";
import { keyOf, type TreeNode } from "./nodes";
import { NONE, notSent, useScope, useSend, Within, type Sending } from "./scope";
import { destinationOf, type Destination } from "./target";

/** A press as it was asked for: by what is called `label`. */
interface Asked {
  press: PluginPress;
  confirm?: PluginConfirmation | undefined;
  label: string;
  danger?: boolean;
}

export interface Presser extends Sending {
  /** Does what the press says, after the question when it has one. */
  run: (asked: Asked) => void;
  /** It was copied a moment ago. */
  copied: boolean;
  /** The question, when it is asked. */
  question: ReactNode;
}

const onHash = (l: () => void) => {
  window.addEventListener("hashchange", l);
  return () => window.removeEventListener("hashchange", l);
};

/** Where a press goes, when it opens something. */
export function useDestination(press: PluginPress | undefined): Destination | undefined {
  const { host } = useScope().state;
  const opens = press?.tag === "open" ? press.val : undefined;
  // Only what opens something is drawn again when the screen goes elsewhere.
  const hash = useSyncExternalStore(onHash, () => (opens ? location.hash : ""));
  return useMemo(() => opens && destinationOf(opens, host, parseHash(hash)), [opens, host, hash]);
}

/** How long "コピーしました" shows. */
const COPIED_MS = 1500;

/**
 * What the presses of a part do; one at a time. `has`: the presses it has now: a question of one that is no longer among
 * them closes without an answer.
 */
export function usePresser(node: TreeNode, has: readonly (PluginPress | undefined)[]): Presser {
  const { state, offline, away } = useScope();
  const within = useContext(Within);
  const sending = useSend();
  const [asking, setAsking] = useState<Asked>();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const act = async ({ press }: Asked) => {
    // It went away while the question was open.
    if (offline) return sending.setError(notSent(away));
    if (press.tag === "action") {
      if (await sending.send({ action: press.val, ...keyOf(node), value: NONE })) within.done();
    } else if (press.tag === "open") {
      destinationOf(press.val, state.host, parseHash(location.hash))?.open();
      within.done();
    } else if (press.tag === "copy") {
      sending.setError(undefined);
      if (await copyToClipboard(press.val)) {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
        within.done();
      } else sending.setError("コピーできませんでした。");
    }
  };
  const latest = useRef(act);
  useLayoutEffect(() => {
    latest.current = act;
  });
  const gone = asking !== undefined && !has.some((p) => JSON.stringify(p) === JSON.stringify(asking.press));
  useEffect(() => {
    if (gone) setAsking(undefined);
  }, [gone]);
  const { going } = sending;
  const run = useCallback(
    (asked: Asked) => {
      if (going() || offline) return;
      if (asked.confirm) setAsking(asked);
      else void latest.current(asked);
    },
    [going, offline],
  );
  return {
    ...sending,
    run,
    copied,
    question: asking && !gone && (
      <Question
        confirm={asking.confirm!}
        label={asking.label}
        danger={asking.danger === true}
        onAnswer={(yes) => {
          setAsking(undefined);
          if (yes) void act(asking);
        }}
      />
    ),
  };
}

/** Asks before a press does anything; it takes no answer in the first half second. */
export function Question({ confirm, label, danger, onAnswer }: { confirm: PluginConfirmation; label: string; danger: boolean; onAnswer: (yes: boolean) => void }) {
  const guard = useGuard("");
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && !guard.shut() && onAnswer(false)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={DIALOG_OVERLAY} />
        <AlertDialog.Content className={DIALOG_PANEL} {...guard.props} onEscapeKeyDown={(e) => guard.shut() && e.preventDefault()}>
          <AlertDialog.Title className="text-base font-semibold tracking-tight">{label || "確かめる"}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm whitespace-pre-wrap text-foreground">{confirm.text}</AlertDialog.Description>
          {confirm.detail !== undefined && <p className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">{confirm.detail}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel className={BUTTON_SECONDARY}>やめる</AlertDialog.Cancel>
            <AlertDialog.Action
              className={danger ? cn(BUTTON_PRIMARY, "bg-red-600 text-white") : BUTTON_PRIMARY}
              onClick={(e) => {
                e.preventDefault();
                onAnswer(true);
              }}
            >
              {confirm.button || label || "続ける"}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** Whether a click on a link is for the browser: with a key that opens it in another tab or window, or saves it. */
export const forBrowser = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/** What a link to `to` is drawn with; `run` opens it, unless the browser does. */
export function linkProps(to: Destination, run: () => void) {
  return {
    href: to.href,
    ...(to.external ? { target: "_blank", rel: "noopener noreferrer" } : {}),
    ...(to.current ? { "aria-current": "true" as const } : {}),
    onClick: (e: MouseEvent) => {
      if (forBrowser(e)) return;
      e.preventDefault();
      run();
    },
  };
}

export interface PressableProps extends AriaAttributes {
  presser: Pick<Presser, "run" | "busy">;
  press: PluginPress;
  confirm?: PluginConfirmation | undefined;
  /** What it is called in its question. */
  label: string;
  danger?: boolean;
  /** Not pressed now. With `title` it can still be pointed at and focused, to say why. */
  disabled?: boolean;
  /** The class while what it opens is open. */
  on?: string | undefined;
  className?: string | undefined;
  title?: string | undefined;
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
  "data-overlay"?: "";
  "data-part"?: string;
}

/** The element of a press: a link to what it opens (words alone when it opens nothing), else a button. */
export function Pressable({ presser, press, confirm, label, danger = false, disabled: off = false, on, className, title, children, ref, ...rest }: PressableProps) {
  const { offline } = useScope();
  const disabled = off || offline;
  const to = useDestination(press);
  const run = () => presser.run({ press, confirm, label, danger });
  // It says why it is disabled: it stays where the pointer and the keyboard reach it.
  const says = off && title !== undefined;
  if (press.tag === "open" && !disabled) {
    if (!to) {
      return (
        <span ref={ref as Ref<HTMLSpanElement>} title={title} className={className} {...rest}>
          {children}
        </span>
      );
    }
    return (
      <a ref={ref as Ref<HTMLAnchorElement>} title={title} className={cn(className, to.current && on)} {...rest} {...linkProps(to, run)}>
        {children}
      </a>
    );
  }
  return (
    <button
      ref={ref as Ref<HTMLButtonElement>}
      type="button"
      title={title}
      disabled={(disabled && !says) || presser.busy}
      {...(says ? { "aria-disabled": true } : {})}
      className={cn(className, says && "cursor-not-allowed opacity-50")}
      {...rest}
      onClick={() => !disabled && run()}
    >
      {children}
    </button>
  );
}

/** The one press of a part, or none. */
export const usePress = (node: TreeNode, press: PluginPress | undefined): Presser => usePresser(node, useMemo(() => [press], [press]));
