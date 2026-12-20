// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What can be done to a session from its tab above the session, or from its row in the sidebar when a plugin's
// categories list the sessions there (docs/plugins.md, P17): rename it, fork it, or remove it. The menu opens with a
// right-click (a long press on a touch screen, the context menu key on a keyboard). Each item opens a dialog, which the
// app keeps at its top (SessionActionDialog): it stays open while the tabs redraw, and when a fork opens in their place.
// The tabs' menu also pins the tab and unpins it (the Beta feature session-tab-pin), at once, without a dialog.
import { GitFork, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { AlertDialog, ContextMenu, Dialog } from "radix-ui";
import { useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL, MENU, MENU_ITEM } from "@/components/dialog-styles";
import { accountChoiceName, accountField, pickableAccounts } from "@/lib/accounts";
import { AGENT_NAME, canDo, sessionAgent } from "@/lib/agents";
import { useFocusBack } from "@/lib/focus-back";
import { sessionLabel } from "@/lib/format";
import { showNotice } from "@/lib/notice";
import { go, parseHash } from "@/lib/route";
import { leaveRemovedSession } from "@/lib/session-launch";
import { forkName, MAX_SESSION_NAME, nameProblem } from "@/lib/session-names";
import { hidesSessionTabs } from "@/lib/session-list";
import { daemonAtLeast, tabAfterRemoval, workRemovalStops, worktreeId, worktreesByLastUse } from "@/lib/sessions";
import { UNIFIED_ACCOUNTS } from "@/lib/beta";
import { getAppState, sendCommand, subscribeAppState, useAppState, useBetaFeature } from "@/lib/store";
import { keepOpenWhileComposing } from "@/lib/text-input";
import { cn } from "@/lib/utils";
import { useSessionListMode } from "@/plugins/session-list";

export type SessionAction = "rename" | "fork" | "remove";

/**
 * Removes a session without asking: for a plugin (the SDK's useRemoveSession), and for the "×" of a tab whose session
 * has nothing to stop. When the screen shows it, the tab next to it opens in its place, or its worktree once there is
 * none. `via`: the plugin that asked, for the operations log.
 */
export async function removeSession(machine: string, sessionId: string, via?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  // As they are before it goes.
  const m = getAppState().machines.find((x) => x.id === machine);
  const session = m?.sessions.find((s) => s.sessionId === sessionId);
  const worktree = m && session && worktreesByLastUse([m]).find((w) => w.id === worktreeId(machine, session));
  const leave = () => {
    const route = parseHash(location.hash);
    if (route.name !== "session" || route.machine !== machine || route.sessionId !== sessionId) return;
    const tab = worktree && tabAfterRemoval(worktree, sessionId);
    const path = worktree?.path ?? session?.worktree?.path ?? session?.cwd;
    leaveRemovedSession(tab ? { name: "session", machine, sessionId: tab.sessionId } : path ? { name: "worktree", machine, path } : { name: "home" });
  };
  // gasho-daemon takes it off the list before it waits for Claude Code to end: its page goes then, not "not found" until
  // the answer comes.
  const stop = subscribeAppState(() => {
    const listed = getAppState().machines.find((x) => x.id === machine)?.sessions.some((s) => s.sessionId === sessionId);
    if (session && listed === false) leave();
  });
  try {
    const r = await sendCommand(machine, { type: "session.remove", sessionId, via }, REMOVE_WAIT_MS);
    if (!r.ok) return { ok: false, error: r.error ?? "削除できませんでした。" };
  } finally {
    stop();
  }
  leave();
  return { ok: true };
}

/** A session, as it was when an item of its menu was picked, and what to do with it. */
export interface SessionActionRequest {
  action: SessionAction;
  machine: MachineInfo;
  session: SessionInfo;
}

/**
 * How long to wait for each answer, a little longer than the Gasho server does: a fork starts Claude Code and then
 * names the copy; a removal waits for Claude Code to end.
 */
const RENAME_WAIT_MS = 50_000;
const FORK_WAIT_MS = 95_000;
const REMOVE_WAIT_MS = 50_000;

/** Why the menu's items (and the "×" of a session's tab, which removes it) cannot be used now, if they cannot. */
export function sessionActionsUnavailable(machine: MachineInfo): string | undefined {
  if (!machine.connected) return `${machine.name} はオフラインです。`;
  if (!daemonAtLeast(machine, 0, 9)) return `${machine.name} の gasho-daemon を 0.9.0 以上に更新すると使えます。`;
  return undefined;
}

/**
 * Pins a session's tab or unpins it, for every screen (session.pin): whether it was. Tells at the top of the screen why
 * it could not.
 */
export async function pinSession(machine: string, sessionId: string, pinned: boolean): Promise<boolean> {
  const r = await sendCommand(machine, { type: "session.pin", sessionId, pinned });
  if (!r.ok) showNotice(r.error ?? (pinned ? "タブを固定できませんでした。" : "タブの固定を解除できませんでした。"));
  return r.ok;
}

/**
 * The menu of a session's tab; `children` is the tab, which opens it. `onPin`: given by the tabs while the Beta feature
 * session-tab-pin is enabled, for 「タブを固定」 and 「固定を解除」.
 */
/** The session as the store has it now, and its working server. */
function latestSession(machineId: string, sessionId: string): { machine: MachineInfo; session: SessionInfo } | undefined {
  const machine = getAppState().machines.find((m) => m.id === machineId);
  const session = machine?.sessions.find((s) => s.sessionId === sessionId);
  return machine && session ? { machine, session } : undefined;
}

export function SessionContextMenu({
  machine,
  session,
  onPick,
  onPin,
  children,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  onPick: (request: SessionActionRequest) => void;
  onPin?: (pinned: boolean) => void;
  children: ReactElement;
}) {
  // What was picked opens once the menu has closed and given the focus back to the item: the dialog then gives it back
  // there too once it closes.
  const picked = useRef<SessionActionRequest | null>(null);
  // Read when it opens: the sidebar's row is not drawn again for each change of its session (its tokens, say), and
  // what it was drawn with may be older.
  const [latest, setLatest] = useState<{ machine: MachineInfo; session: SessionInfo }>();
  ({ machine, session } = latest ?? { machine, session });
  const unavailable = sessionActionsUnavailable(machine);
  const pick = (action: SessionAction) => {
    picked.current = { action, machine, session };
  };
  return (
    <ContextMenu.Root
      onOpenChange={(open) => {
        if (open) picked.current = null;
        setLatest(open ? latestSession(machine.id, session.sessionId) : undefined);
      }}
    >
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          collisionPadding={8}
          // It opens beside the point pressed, on its left or right, never moved along: no wider than the room on that
          // side (the middle of a phone's width has less than the menu's 18rem on either).
          className={cn(MENU, "max-w-[min(18rem,var(--radix-context-menu-content-available-width))] min-w-[min(13rem,var(--radix-context-menu-content-available-width))]")}
          onCloseAutoFocus={() => {
            const request = picked.current;
            picked.current = null;
            if (request) onPick(request);
          }}
        >
          <ContextMenu.Label className="truncate px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground">{sessionLabel(session)}</ContextMenu.Label>
          <ContextMenu.Item disabled={unavailable !== undefined} onSelect={() => pick("rename")} className={cn(MENU_ITEM, "[&>svg]:text-muted-foreground")}>
            <Pencil />
            名前を変更…
          </ContextMenu.Item>
          {canDo(machine, session, "fork") && (
            <ContextMenu.Item
              disabled={unavailable !== undefined || !machine.canLaunch}
              onSelect={() => pick("fork")}
              className={cn(MENU_ITEM, "[&>svg]:text-muted-foreground")}
            >
              <GitFork />
              フォーク…
            </ContextMenu.Item>
          )}
          {onPin && (
            <ContextMenu.Item
              disabled={!machine.connected || !machine.canPinSessions}
              onSelect={() => onPin(!session.pinned)}
              className={cn(MENU_ITEM, "[&>svg]:text-muted-foreground")}
            >
              {session.pinned ? <PinOff /> : <Pin />}
              {session.pinned ? "固定を解除" : "タブを固定"}
            </ContextMenu.Item>
          )}
          <ContextMenu.Separator className="mx-1 my-1 h-px bg-border" />
          <ContextMenu.Item
            disabled={unavailable !== undefined}
            onSelect={() => pick("remove")}
            className={cn(MENU_ITEM, "text-red-400 data-[highlighted]:bg-red-500/10")}
          >
            <Trash2 />
            削除…
          </ContextMenu.Item>
          {unavailable && <p className="max-w-60 px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">{unavailable}</p>}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** The session to open once the open one is removed, when the sidebar lists the sessions (its next row there). */
export type RowAfterRemoval = (machine: string, sessionId: string) => { machine: string; sessionId: string } | undefined;

/**
 * The dialog for a picked menu item. `rowAfter`: while a plugin's categories list the sessions in the sidebar, the row
 * that opens once the open session is removed (else the tab next to it).
 */
export function SessionActionDialog({ request, onClose, rowAfter }: { request: SessionActionRequest | null; onClose: () => void; rowAfter?: RowAfterRemoval }) {
  if (!request) return null;
  // A new pick starts a fresh dialog.
  const key = `${request.action}/${request.machine.id}/${request.session.sessionId}`;
  if (request.action === "remove") return <RemoveDialog key={key} request={request} onClose={onClose} rowAfter={rowAfter} />;
  return <NameDialog key={key} request={request} onClose={onClose} />;
}

interface DialogProps {
  request: SessionActionRequest;
  onClose: () => void;
}

/** Renaming a session, or forking it under a new name. */
function NameDialog({ request: { action, machine, session }, onClose }: DialogProps) {
  const unifiedAccounts = useBetaFeature(UNIFIED_ACCOUNTS);
  const back = useFocusBack();
  const fork = action === "fork";
  const namedIn = sessionAgent(session) === "codex" ? "Codex にも" : "公式アプリにも";
  const current = sessionLabel(session);
  const [name, setName] = useState(() => (fork ? forkName(current) : current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Done, with something to tell: shown in place of the form.
  const [notice, setNotice] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const problem = nameProblem(name);
  const unchanged = !fork && name.trim() === current;
  // A fork runs with the session's account unless another is picked (4rtofl/Gasho.Epic#498, #499).
  const accounts = fork ? pickableAccounts(machine, sessionAgent(session)) : [];
  const own = session.account ?? accounts.find((a) => a.default)?.id;
  const [account, setAccount] = useState(() => (accounts.some((a) => a.id === own) ? own : accounts[0]?.id));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || unchanged) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(undefined);
    const sessionId = session.sessionId;
    const r = fork
      ? await sendCommand(machine.id, { type: "session.fork", sessionId, name: name.trim(), ...accountField(account, own) }, FORK_WAIT_MS)
      : await sendCommand(machine.id, { type: "session.rename", sessionId, name: name.trim() }, RENAME_WAIT_MS);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? (fork ? "フォークできませんでした。" : "名前を変えられませんでした。"));
      return;
    }
    if (fork && r.sessionId) {
      go({ name: "session", machine: machine.id, sessionId: r.sessionId });
    }
    if (r.warning) setNotice(r.warning);
    else onClose();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        // While waiting, the answer is still to come: the dialog stays to show it.
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content
          className={DIALOG_PANEL}
          onEscapeKeyDown={keepOpenWhileComposing}
          onOpenAutoFocus={(e) => {
            back.opened();
            e.preventDefault();
            input.current?.focus();
            input.current?.select();
          }}
          onCloseAutoFocus={back.closed}
        >
          <Dialog.Title className="text-base font-semibold tracking-tight">{fork ? "フォーク" : "名前を変更"}</Dialog.Title>
          {notice ? (
            <>
              <Dialog.Description className="mt-2 text-sm text-muted-foreground">
                {fork ? "フォークしたセッションを開きました。" : "名前を変えました。"}
              </Dialog.Description>
              <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{notice}</p>
              <div className="mt-5 flex justify-end">
                <Dialog.Close asChild>
                  <button type="button" className={BUTTON_PRIMARY}>
                    閉じる
                  </button>
                </Dialog.Close>
              </div>
            </>
          ) : (
            <form onSubmit={submit}>
              <Dialog.Description asChild>
                <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {fork ? (
                    <>
                      <p>会話をここまで引き継いだ新しいセッションを、同じフォルダーで起動します。元のセッションは、そのまま続けられます。</p>
                      <p className="truncate font-mono text-xs" title={session.cwd}>
                        {machine.name} · {session.cwd}
                      </p>
                    </>
                  ) : (
                    <p>
                      {sessionAgent(session) === "codex"
                        ? "Gasho と Codex での名前を変えます。"
                        : sessionAgent(session) === "antigravity" || sessionAgent(session) === "qwen"
                          ? `Gasho での名前を変えます。${AGENT_NAME[sessionAgent(session)]} の会話の題名は、そのまま残ります。`
                          : "Gasho と公式アプリでの名前を変えます。Claude Code には /rename で伝えます（作業中なら、作業が終わってから）。"}
                    </p>
                  )}
                </div>
              </Dialog.Description>
              <label className="mt-4 block space-y-1.5">
                <span className="text-xs text-muted-foreground">{fork ? `新しいセッションの名前（${namedIn}この名前で出ます）` : "名前"}</span>
                <input
                  ref={input}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(undefined);
                  }}
                  maxLength={MAX_SESSION_NAME}
                  disabled={busy}
                  spellCheck={false}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover disabled:opacity-60"
                />
              </label>
              {accounts.length > 0 && (
                <label className="mt-3 block space-y-1.5">
                  <span className="text-xs text-muted-foreground">アカウント</span>
                  <select
                    value={account}
                    disabled={busy}
                    onChange={(e) => setAccount(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover disabled:opacity-60"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.id === own ? `${accountChoiceName(a, unifiedAccounts)}（元のセッションと同じ）` : accountChoiceName(a, unifiedAccounts)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
              <div className="mt-5 flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                    キャンセル
                  </button>
                </Dialog.Close>
                <button type="submit" disabled={busy || unchanged || !name.trim()} className={BUTTON_PRIMARY}>
                  {busy ? (fork ? "起動しています…" : "変更しています…") : fork ? "フォークする" : "変更する"}
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Removing a session: its Claude Code ends, and its conversation stays on the working server. */
function RemoveDialog({ request: { machine, session }, onClose, rowAfter }: DialogProps & { rowAfter?: RowAfterRemoval }) {
  const back = useFocusBack();
  const { machines } = useAppState();
  const tabsHidden = hidesSessionTabs(useSessionListMode());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // What the session is doing now (it may have started working since the menu was opened).
  const live = machines.find((m) => m.id === machine.id)?.sessions.find((s) => s.sessionId === session.sessionId) ?? session;
  const { working, pending } = workRemovalStops(live);

  const remove = async () => {
    setBusy(true);
    setError(undefined);
    // Its worktree's tabs, and its neighbours in the sidebar, as they are before it goes.
    const m = machines.find((x) => x.id === machine.id);
    const worktree = m && worktreesByLastUse([m]).find((w) => w.id === worktreeId(machine.id, live));
    const row = rowAfter?.(machine.id, session.sessionId);
    // The open session is gone: the row after it in the sidebar's category, or the tab next to it, opens in place of
    // its page, or the worktree once there is none.
    const leave = () => {
      const now = parseHash(location.hash);
      if (now.name !== "session" || now.machine !== machine.id || now.sessionId !== session.sessionId) return;
      const tab = worktree && tabAfterRemoval(worktree, session.sessionId);
      const next = rowAfter ? row : tab && { machine: machine.id, sessionId: tab.sessionId };
      leaveRemovedSession(
        next
          ? { name: "session", machine: next.machine, sessionId: next.sessionId }
          : { name: "worktree", machine: machine.id, path: worktree?.path ?? live.worktree?.path ?? live.cwd },
      );
    };
    // gasho-daemon takes it off the list before it waits for Claude Code to end (as with removeSession).
    const stop = subscribeAppState(() => {
      const listed = getAppState().machines.find((x) => x.id === machine.id)?.sessions.some((s) => s.sessionId === session.sessionId);
      if (listed === false) leave();
    });
    let r: Awaited<ReturnType<typeof sendCommand>>;
    try {
      r = await sendCommand(machine.id, { type: "session.remove", sessionId: session.sessionId }, REMOVE_WAIT_MS);
    } finally {
      stop();
    }
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "削除できませんでした。");
      return;
    }
    leave();
    onClose();
  };

  const lines: ReactNode[] = [
    <>
      {sessionAgent(session) !== "claude" ? `「${sessionLabel(session)}」を Gasho の一覧から外します。` : `「${sessionLabel(session)}」の Claude Code を終了し、Gasho の一覧から外します。`}
      {working && "作業の途中で止まります。"}
      {pending ? `送信待ちの ${pending} 件は送りません。` : ""}
    </>,
    sessionAgent(session) === "codex" ? (
      <>会話は Codex に残り、{machine.name} の codex resume で開けます。</>
    ) : sessionAgent(session) === "antigravity" || sessionAgent(session) === "qwen" ? (
      <>
        会話は {machine.name} の {AGENT_NAME[sessionAgent(session)]} に残ります。{tabsHidden ? "セッションの画面の上の行の、左の" : "タブの左の"}過去の会話から開き直せます（送った画像は戻りません）。
      </>
    ) : machine.canResume ? (
      <>会話の記録は {machine.name} に残ります。{tabsHidden ? "セッションの画面の上の行の、左の" : "タブの左の"}過去の会話から開き直せます。</>
    ) : (
      <>
        会話の記録は {machine.name} に残ります。端末で <code className="font-mono text-[0.92em]">claude --resume</code> を使うと開き直せます。
      </>
    ),
  ];

  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={DIALOG_OVERLAY} />
        <AlertDialog.Content className={DIALOG_PANEL} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          <AlertDialog.Title className="text-base font-semibold tracking-tight">セッションを削除しますか？</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </AlertDialog.Description>
          {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                キャンセル
              </button>
            </AlertDialog.Cancel>
            {/* Not AlertDialog.Action, which would close the dialog before the answer comes. */}
            <button type="button" onClick={() => void remove()} disabled={busy} className={BUTTON_DANGER}>
              {busy ? "削除しています…" : "削除する"}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
