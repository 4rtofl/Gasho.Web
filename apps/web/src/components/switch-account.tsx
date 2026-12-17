// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「アカウントを切り替え」 in a session's "＋" menu (4rtofl/Gasho.Epic#994, the Beta feature session-account-switch):
// gasho-daemon hibernates the session and wakes it with the account picked, on the same conversation
// (session.switchAccount). The item says why it cannot be chosen in the words gasho-daemon refuses with; what the
// screen cannot see (work scheduled in the session, say) gasho-daemon refuses, and the dialog shows its answer.
// Gasho.GPUI has the same item and dialog, with the same words.
import { ArrowLeftRight } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState, type FormEvent, type ReactNode } from "react";
import type { AgentAccount, MachineInfo, SessionInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import type { PromptMenuItem } from "@/components/ui/prompt-input";
import { accountChoiceName, agentAccounts, planLabel, sortedAccounts } from "@/lib/accounts";
import { sessionAgent } from "@/lib/agents";
import { SESSION_ACCOUNT_SWITCH, UNIFIED_ACCOUNTS } from "@/lib/beta";
import { useFocusBack } from "@/lib/focus-back";
import { sendCommand, useBetaFeature } from "@/lib/store";

/** A little longer than the Gasho server waits: the session hibernates, then starts again with the account. */
export const SWITCH_WAIT_MS = 120_000;

/** A choice of the dialog, as those of the dialog that lets a session use a Senju's screens (screen-grants.tsx). */
const OPTION =
  "flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-primary/70 has-[:checked]:bg-primary/[0.06] has-[:disabled]:cursor-default has-[:disabled]:opacity-50";

export const SWITCH_NOT_CLAUDE = "アカウントを切り替えられるのは、Claude Code のセッションだけです。";
export const SWITCH_API_STAYS = "API 接続で動いている会話は、ほかのアカウントへ切り替えられません（会話の中身を、別の接続先へ送らないため）。";
export const SWITCH_IN_TURN = "ターンの最中は、アカウントを切り替えられません。待ち状態になってから切り替えてください。";
export const SWITCH_INPUT_WAITS = "送る順番を待っている指示があります。送り終わって待ち状態になってから切り替えてください。";
export const SWITCH_BACKGROUND = "バックグラウンドの作業が動いています。終わるか止めてから切り替えてください。";
export const SWITCH_NO_TARGET = "切り替えられるアカウントがありません。アカウントの画面でログインしてください。";

/** The Claude Code account the session runs with: its own, else the default one. */
function currentAccount(m: MachineInfo, s: SessionInfo): AgentAccount | undefined {
  const accounts = agentAccounts(m, "claude").accounts;
  return accounts.find((a) => a.id === s.account) ?? (s.account ? undefined : accounts.find((a) => a.default));
}

/** The accounts the session can be switched to: those logged in but its own, the default first. */
export function switchTargets(m: MachineInfo, s: SessionInfo): AgentAccount[] {
  const own = s.account ?? currentAccount(m, s)?.id;
  return sortedAccounts(agentAccounts(m, "claude").accounts).filter((a) => a.status === "available" && a.id !== own);
}

/** Why the session cannot be switched to another account now, as the item and the dialog say it; none while it can. */
export function switchBlocked(m: MachineInfo, s: SessionInfo): string | undefined {
  if (sessionAgent(s) !== "claude") return SWITCH_NOT_CLAUDE;
  if (currentAccount(m, s)?.api) return SWITCH_API_STAYS;
  if (s.hibernation === "resuming") return SWITCH_IN_TURN;
  if (s.hibernation !== "hibernated") {
    if (s.status !== "idle") return SWITCH_IN_TURN;
    if (s.pendingInputs) return SWITCH_INPUT_WAITS;
    if (s.background?.length) return SWITCH_BACKGROUND;
  }
  if (switchTargets(m, s).length === 0) return SWITCH_NO_TARGET;
  return undefined;
}

/**
 * The item of the "＋" menu while the Beta feature is enabled and gasho-daemon switches, and its dialog while it is open: the Composer puts the
 * item among its menuItems and the dialog beside the box.
 */
export function useSwitchAccount(m: MachineInfo, s: SessionInfo): { item?: PromptMenuItem; dialog: ReactNode } {
  const enabled = useBetaFeature(SESSION_ACCOUNT_SWITCH);
  const [open, setOpen] = useState(false);
  // Not offered at all by a gasho-daemon that does not switch (an older one, or one with the Beta feature off).
  if (!enabled || !s.managed || m.canSwitchAccount !== true) return { dialog: null };
  return {
    item: {
      id: "switch-account",
      label: "アカウントを切り替え",
      icon: <ArrowLeftRight className="h-[18px] w-[18px]" />,
      disabledReason: switchBlocked(m, s),
      onSelect: () => setOpen(true),
    },
    dialog: open ? <SwitchAccountDialog machine={m} session={s} onClose={() => setOpen(false)} /> : null,
  };
}

/** The dialog that picks the account and switches to it; it stays open while gasho-daemon switches. */
export function SwitchAccountDialog({ machine, session, onClose }: { machine: MachineInfo; session: SessionInfo; onClose: () => void }) {
  const unified = useBetaFeature(UNIFIED_ACCOUNTS);
  const back = useFocusBack();
  const targets = switchTargets(machine, session);
  const [picked, setPicked] = useState(() => targets[0]?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const own = currentAccount(machine, session);
  // The session may start working while the dialog is open.
  const blocked = busy ? undefined : switchBlocked(machine, session);
  const account = targets.find((a) => a.id === picked) ?? targets[0];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || blocked || !account) return;
    setBusy(true);
    setError(undefined);
    const r = await sendCommand(machine.id, { type: "session.switchAccount", sessionId: session.sessionId, account: account.id }, SWITCH_WAIT_MS);
    setBusy(false);
    if (r.ok) onClose();
    else setError(r.error ?? "アカウントを切り替えられませんでした。");
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content className={DIALOG_PANEL} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          <Dialog.Title className="text-base font-semibold tracking-tight">アカウントを切り替え</Dialog.Title>
          <form onSubmit={submit}>
            <Dialog.Description asChild>
              <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                <p>
                  {session.hibernation === "hibernated"
                    ? "休止中のセッションは、次に再開するときに、選んだアカウントで動きます。"
                    : "このセッションを休止し、選んだアカウントで同じ会話を再開します。プロンプトのキャッシュが切れるため、次の返答は時間がかかり、使用量も多めになります。"}
                </p>
                {own && <p>今のアカウント：{accountChoiceName(own, unified)}</p>}
              </div>
            </Dialog.Description>
            <fieldset className="mt-4 space-y-1.5" disabled={busy}>
              <legend className="sr-only">切り替え先のアカウント</legend>
              {targets.map((a) => (
                <label key={a.id} className={OPTION}>
                  <input type="radio" name="account" value={a.id} checked={account?.id === a.id} onChange={() => setPicked(a.id)} className="mt-1 accent-primary" />
                  <span className="min-w-0 flex-1 truncate">{accountChoiceName(a, unified)}</span>
                  {planLabel(a.plan) && <span className="shrink-0 text-xs text-muted-foreground">{planLabel(a.plan)}</span>}
                </label>
              ))}
            </fieldset>
            {(error ?? blocked) && <p className="mt-3 text-sm text-red-400">{error ?? blocked}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                  キャンセル
                </button>
              </Dialog.Close>
              <button type="submit" disabled={busy || !!blocked || !account} className={BUTTON_PRIMARY}>
                {busy ? "切り替え中…" : "切り替える"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
