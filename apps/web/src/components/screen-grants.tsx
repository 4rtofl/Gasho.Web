// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A session's grants of Senjus' screens (SessionInfo.screenGrants, the Beta feature senju, 4rtofl/Gasho.Epic#782), at
// the foot of its card on the home: each Senju with its level and 「やめさせる」 (screen.revoke), and 「画面を許す」,
// which opens a dialog to pick a Senju and a level (screen.grant). Shown only while the session has a grant: the first
// one comes from the question's 「このセッションのあいだ」, or is not needed with the Senju's policy.
import { MonitorSmartphone } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState, type FormEvent } from "react";
import type { MachineInfo, ScreenLevel, SessionInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { SENJU } from "@/lib/beta";
import { useFocusBack } from "@/lib/focus-back";
import { isSession, LEVEL_NOTE, LEVEL_TEXT, policyOf, POLICIES, screenSessionName, senjuState, STATE_TEXT } from "@/lib/senju";
import { sendCommand, useAppSelector, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";

const SMALL = "rounded-md px-1.5 py-0.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

/** The strip of a session's grants; nothing while it has none, or while the Beta feature senju is not enabled. */
export function ScreenGrants({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  const enabled = useBetaFeature(SENJU);
  const [granting, setGranting] = useState(false);
  const [revoking, setRevoking] = useState<string>();
  const [error, setError] = useState<string>();
  const grants = session.screenGrants ?? [];
  if (!enabled || grants.length === 0) return null;
  const revoke = async (device: string) => {
    setRevoking(device);
    setError(undefined);
    const res = await sendCommand(machine.id, { type: "screen.revoke", sessionId: session.sessionId, device });
    setRevoking(undefined);
    if (!res.ok) setError(res.error ?? "やめさせられませんでした。");
  };
  return (
    <div aria-label="画面の許可" role="group" className="flex flex-col gap-1.5 border-t border-white/[0.06] px-3 pt-2 pb-2.5 text-[11px] text-muted-foreground">
      <ul className="flex flex-col gap-1">
        {grants.map((g) => (
          <li key={g.device} className="flex min-w-0 items-center gap-1.5">
            <MonitorSmartphone aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-foreground/90">
              {g.deviceName}・{LEVEL_TEXT[g.level] ?? g.level}
            </span>
            <button
              type="button"
              disabled={!machine.connected || revoking !== undefined}
              onClick={() => void revoke(g.device)}
              aria-label={`${g.deviceName} をやめさせる`}
              className={cn(SMALL, "text-red-400 hover:bg-red-500/10")}
            >
              {revoking === g.device ? "送信中…" : "やめさせる"}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <button type="button" disabled={!machine.connected} onClick={() => setGranting(true)} className={cn(SMALL, "bg-white/[0.06] text-foreground hover:bg-white/[0.1]")}>
          画面を許す
        </button>
        {error && (
          <span role="alert" className="min-w-0 text-red-400">
            {error}
          </span>
        )}
      </div>
      {granting && <GrantDialog machine={machine} session={session} onClose={() => setGranting(false)} />}
    </div>
  );
}

const OPTION = "flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2 has-[:checked]:border-primary/70 has-[:checked]:bg-primary/[0.06] has-[:disabled]:cursor-default has-[:disabled]:opacity-50";

/** Picks a Senju and a level, and lets the session use it for the rest of the session (screen.grant). */
function GrantDialog({ machine, session, onClose }: { machine: MachineInfo; session: SessionInfo; onClose: () => void }) {
  const back = useFocusBack();
  const devices = useAppSelector((s) => s.senju) ?? [];
  const machines = useAppSelector((s) => s.machines);
  const [device, setDevice] = useState(() => devices.find((d) => policyOf(d) !== "off")?.id);
  const [level, setLevel] = useState<ScreenLevel>("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const picked = devices.find((d) => d.id === device);
  // Operating moves the grant from the session that has it.
  const from = level === "operate" && picked?.operator && !isSession(picked.operator, machine.id, session.sessionId) ? picked.operator : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !picked) return;
    setBusy(true);
    setError(undefined);
    const res = await sendCommand(machine.id, { type: "screen.grant", sessionId: session.sessionId, device: picked.id, level });
    setBusy(false);
    if (res.ok) onClose();
    else setError(res.error ?? "許せませんでした。");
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
          <Dialog.Title className="text-base font-semibold tracking-tight">画面を許す</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted-foreground">
            このセッションのあいだ、選んだ端末の画面を使わせます。セッションのカードから、いつでもやめさせられます。
          </Dialog.Description>
          <form onSubmit={submit}>
            {devices.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">Senju の端末がありません。</p>
            ) : (
              <fieldset className="mt-4 flex flex-col gap-1.5">
                <legend className="mb-1.5 text-xs text-muted-foreground">端末</legend>
                {devices.map((d) => {
                  const off = policyOf(d) === "off";
                  const state = senjuState(d);
                  return (
                    <label key={d.id} className={OPTION}>
                      <input type="radio" name="device" value={d.id} checked={device === d.id} disabled={off || busy} onChange={() => setDevice(d.id)} className="mt-1 accent-primary" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{d.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {off ? `端末の設定が「${POLICIES[0]!.label}」です` : STATE_TEXT[state]}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}
            <fieldset className="mt-4 flex flex-col gap-1.5">
              <legend className="mb-1.5 text-xs text-muted-foreground">できること</legend>
              {(["view", "operate"] as const).map((l) => (
                <label key={l} className={OPTION}>
                  <input type="radio" name="level" value={l} checked={level === l} disabled={busy} onChange={() => setLevel(l)} className="mt-1 accent-primary" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{LEVEL_TEXT[l]}</span>
                    <span className="block text-xs text-muted-foreground">{LEVEL_NOTE[l]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {from && <p className="mt-3 text-[13px] text-amber-400">今は「{screenSessionName(from, machines)}」が操作しています。許すと、このセッションに移ります。</p>}
            {error && (
              <p role="alert" className="mt-3 text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                  キャンセル
                </button>
              </Dialog.Close>
              <button type="submit" disabled={busy || !picked} className={BUTTON_PRIMARY}>
                {busy ? "送信中…" : from ? `${screenSessionName(from, machines)} から移す` : "許す"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
