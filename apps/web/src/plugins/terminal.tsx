// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The SDK's Terminal (plugin API 1.22): the terminal of a session's folder, a login shell that gasho-daemon keeps
// running, drawn with xterm.js (terminal-view.ts, loaded when a terminal is first drawn). Keys go to the shell as they
// are typed; the screen's own shortcuts and the panel's Esc leave them alone. On a phone, a row of keys above it sends
// those its keyboard lacks (terminal-keys.ts).
import { useContext, useEffect, useRef, useState } from "react";
import type { TerminalProps } from "@gasho/plugin-sdk";
import type { MachineInfo } from "@gasho/protocol";
import { importAgain } from "@/lib/import-again";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { useAppState } from "@/lib/store";
import { TERMINAL_KEYS, withCtrl, type TerminalKey } from "@/lib/terminal-keys";
import { endTerminal, TerminalConnection, type TerminalStatus } from "@/lib/terminals";
import { cn } from "@/lib/utils";
import { PluginScopeContext, usePluginInfo } from "./scope";
import type { TerminalView } from "./terminal-view";

/** Marks the element whose keys are the terminal's (shortcuts.ts leaves them alone). */
export const TERMINAL_ATTRIBUTE = "data-gasho-terminal";

export const OLD_DAEMON = "この working server の gasho-daemon は古いため、ターミナルを開けません。gasho-daemon を更新してください。";

/** Why a terminal cannot be opened on this working server now, for people; undefined when it can. */
export function terminalProblem(machine: MachineInfo | undefined, sessionId: string): string | undefined {
  if (!machine) return "この working server のことが分かりません。";
  if (!machine.connected) return "working server がオフラインです。";
  if (!machine.canTerminal) return OLD_DAEMON;
  if (!machine.sessions.some((s) => s.sessionId === sessionId)) return "このセッションは working server にありません。";
  return undefined;
}

/** What the terminal tells under it when it does not show the shell. */
export function statusText(s: TerminalStatus): string | undefined {
  switch (s.kind) {
    case "opening":
    case "open":
      return undefined;
    case "failed":
      return s.error;
    case "exited":
      if (s.error) return `ターミナルが終了しました：${s.error}`;
      return s.code !== undefined ? `シェルが終了しました（終了コード ${s.code}）。` : "シェルが終了しました。";
  }
}

let loading: Promise<typeof import("./terminal-view")> | undefined;
/** How many times loading it failed. */
let failures = 0;
const importView = () => import("./terminal-view");
const loadView = () =>
  (loading ??= (failures === 0 ? importView() : importAgain("terminal-view", failures, importView)).catch((e: unknown) => {
    // Loaded again for the next terminal, instead of failing from now on.
    loading = undefined;
    failures++;
    throw e;
  }));

export function Terminal({ machine, sessionId, className, keys = "auto", onExit }: TerminalProps) {
  const info = usePluginInfo();
  const plugin = useContext(PluginScopeContext) ?? info.id;
  const { machines, connected } = useAppState();
  const desktop = useMediaQuery(DESKTOP);
  const m = machines.find((x) => x.id === machine);
  const permitted = info.manifest.permissions?.includes("terminal") === true;
  const problem = permitted ? terminalProblem(m, sessionId) : `${info.manifest.name} には、ターミナルを開く権限がありません（gasho-plugin.json の permissions）。`;
  const showKeys = keys === "always" || (keys === "auto" && !desktop);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<TerminalView>(undefined);
  const conn = useRef<TerminalConnection>(undefined);
  const ctrlRef = useRef(false);
  const [ctrl, setCtrlState] = useState(false);
  const setCtrl = (on: boolean) => {
    ctrlRef.current = on;
    setCtrlState(on);
  };
  const [status, setStatus] = useState<TerminalStatus>({ kind: "opening" });
  const [loadError, setLoadError] = useState<string>();
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  // Opens the terminal while it can be: once xterm.js is loaded and fitted, so that the shell starts at its size.
  useEffect(() => {
    if (problem) return;
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void loadView().then(
      ({ createTerminalView }) => {
        if (disposed) return;
        const v = createTerminalView(element, { fontSize: desktop ? 13 : 12 });
        view.current = v;
        const c = new TerminalConnection({ plugin, machine, sessionId }, { cols: v.cols, rows: v.rows }, {
          output: (data, reset) => v.write(data, reset),
          status: (s) => {
            setStatus(s);
            if (s.kind === "exited") onExitRef.current?.({ ...(s.code !== undefined ? { code: s.code } : {}), ...(s.error !== undefined ? { error: s.error } : {}) });
          },
        });
        conn.current = c;
        v.onData((data) => {
          if (ctrlRef.current) {
            const sent = withCtrl(data);
            if (sent !== undefined) {
              setCtrl(false);
              c.input(sent);
              return;
            }
          }
          c.input(data);
        });
        observer = new ResizeObserver(() => {
          const size = v.fit();
          if (size) c.resize(size.cols, size.rows);
        });
        observer.observe(element);
        if (desktop) v.focus();
      },
      (e: unknown) => {
        if (!disposed) setLoadError(`ターミナルを読み込めませんでした：${e instanceof Error ? e.message : String(e)}`);
      },
    );
    return () => {
      disposed = true;
      observer?.disconnect();
      conn.current?.close();
      conn.current = undefined;
      view.current?.dispose();
      view.current = undefined;
      setStatus({ kind: "opening" });
      setLoadError(undefined);
    };
    // desktop: only the font size and the focus at the start; a change of the window's width does not open it again.
  }, [problem, plugin, machine, sessionId]);

  // Keys pressed in the terminal are its own: neither the panel's Esc nor the sidebar's Ctrl+B (they listen further
  // up). Those with ⌘ stay the screen's.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const stop = (e: KeyboardEvent) => {
      if (!e.metaKey) e.stopPropagation();
    };
    element.addEventListener("keydown", stop);
    return () => element.removeEventListener("keydown", stop);
  }, []);

  const press = (k: TerminalKey) => {
    const c = conn.current;
    const v = view.current;
    if (!c || !v) return;
    if (k.kind === "ctrl") {
      setCtrl(!ctrlRef.current);
      return;
    }
    const data = k.kind === "arrow" ? v.cursorPrefix + k.code : k.data;
    if (ctrlRef.current) {
      setCtrl(false);
      c.input(withCtrl(data) ?? data);
    } else c.input(data);
  };

  const message = problem ?? loadError ?? statusText(status);
  const ended = !problem && !loadError && (status.kind === "failed" || status.kind === "exited");
  return (
    <div className={cn("flex h-full min-h-48 flex-col overflow-hidden rounded-lg border border-border bg-[#16171b]", className)}>
      {showKeys && !problem && (
        <div role="toolbar" aria-label="ターミナルのキー" className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 p-1">
          {TERMINAL_KEYS.map((k) => (
            <button
              key={k.label}
              type="button"
              aria-label={k.name}
              aria-pressed={k.kind === "ctrl" ? ctrl : undefined}
              // The keyboard stays: the terminal keeps the focus.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => press(k)}
              className={cn(
                "h-8 min-w-9 shrink-0 rounded-md bg-white/10 px-2 font-mono text-sm text-neutral-100 active:bg-white/25",
                k.kind === "ctrl" && ctrl && "bg-sky-500/60",
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={host} {...{ [TERMINAL_ATTRIBUTE]: "" }} className={cn("absolute inset-0 p-1", problem && "hidden")} />
        {(message || (!problem && !connected)) && (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2 bg-black/75 px-3 py-2 text-xs text-neutral-100" role="status">
            <span>{message ?? "Gasho サーバーにつなぎ直しています…"}</span>
            {ended && (
              <button
                type="button"
                onClick={() => conn.current?.open()}
                className="rounded-md border border-white/30 px-2 py-0.5 hover:bg-white/10"
              >
                開き直す
              </button>
            )}
          </div>
        )}
        {!problem && !message && connected && status.kind === "opening" && (
          <div className="absolute inset-x-0 bottom-0 px-3 py-2 text-xs text-neutral-400" role="status">
            開いています…
          </div>
        )}
      </div>
    </div>
  );
}

/** useTerminalEnd of the SDK: ends the shell of a Terminal of this plugin open on this page. */
export function useTerminalEnd() {
  const plugin = useContext(PluginScopeContext) ?? "";
  return async ({ machine, sessionId }: { machine: string; sessionId: string }) => {
    const r = endTerminal({ plugin, machine, sessionId });
    return r.ok ? { ok: true as const, data: undefined } : r;
  };
}
