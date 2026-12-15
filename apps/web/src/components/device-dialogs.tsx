// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The dialogs of the 端末 screen that act on a registered device (a browser or a working server): renaming it, and
// revoking its registration. The screen's cards open them.
import { AlertDialog, Dialog } from "radix-ui";
import { useRef, useState, type FormEvent } from "react";
import type { DeviceInfo } from "@gasho/protocol";
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { errorText, renameDevice, revokeDevice, unregisterThisBrowser } from "@/lib/api";
import { useFocusBack } from "@/lib/focus-back";
import { becomeUnregistered } from "@/lib/store";
import { keepOpenWhileComposing } from "@/lib/text-input";

const KIND_LABEL: Record<DeviceInfo["kind"], string> = { browser: "ブラウザ", machine: "working server", senju: "Senju" };

/** A device, as it was when its button was pressed, and what to do with it. */
export interface DeviceAction {
  action: "rename" | "revoke";
  device: DeviceInfo;
}

/** Renaming a device. The Gasho server keeps the name: every browser shows the same. */
export function RenameDialog({ device, onRenamed, onClose }: { device: DeviceInfo; onRenamed: () => Promise<void>; onClose: () => void }) {
  const back = useFocusBack();
  const [name, setName] = useState(device.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const blank = !name.trim();
  const unchanged = name.trim() === device.name;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || blank || unchanged) return;
    setBusy(true);
    setError(undefined);
    try {
      await renameDevice(device.id, name.trim());
    } catch (err) {
      setBusy(false);
      setError(errorText(err));
      return;
    }
    await onRenamed();
    onClose();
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
          <Dialog.Title className="text-base font-semibold tracking-tight">名前を変更</Dialog.Title>
          <form onSubmit={submit}>
            <Dialog.Description className="mt-2 text-sm text-muted-foreground">
              {device.kind === "machine" ? "端末の一覧とサイドバーに出る名前を変えます。" : "端末の一覧に出る名前を変えます。"}
              どのブラウザにも同じ名前が出ます。
            </Dialog.Description>
            <label className="mt-4 block space-y-1.5">
              <span className="text-xs text-muted-foreground">名前</span>
              <input
                ref={input}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(undefined);
                }}
                maxLength={60}
                disabled={busy}
                spellCheck={false}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover disabled:opacity-60"
              />
            </label>
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                  キャンセル
                </button>
              </Dialog.Close>
              <button type="submit" disabled={busy || blank || unchanged} className={BUTTON_PRIMARY}>
                {busy ? "変更しています…" : "変更する"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Revoking a device's registration. This browser's own is taken away by signing it out, which shows the pairing screen. */
export function RevokeDialog({ device, onRevoked, onClose }: { device: DeviceInfo; onRevoked: () => Promise<void>; onClose: () => void }) {
  const back = useFocusBack();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const revoke = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (device.current) await unregisterThisBrowser();
      else await revokeDevice(device.id);
    } catch (e) {
      setBusy(false);
      setError(errorText(e));
      return;
    }
    if (device.current) becomeUnregistered();
    else await onRevoked();
    onClose();
  };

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
          <AlertDialog.Title className="text-base font-semibold tracking-tight">
            {device.current ? "このブラウザの登録を取り消しますか？" : `${KIND_LABEL[device.kind]}「${device.name}」の登録を取り消しますか？`}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
            {device.current
              ? `いま開いているこのブラウザ（「${device.name}」）です。取り消すと登録の画面に戻り、もう一度登録するまで使えません。`
              : "取り消すと、もう一度登録するまで使えません。"}
          </AlertDialog.Description>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-400">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <button type="button" disabled={busy} className={BUTTON_SECONDARY}>
                キャンセル
              </button>
            </AlertDialog.Cancel>
            {/* Not AlertDialog.Action, which would close the dialog before the answer comes. */}
            <button type="button" onClick={() => void revoke()} disabled={busy} className={BUTTON_DANGER}>
              {busy ? "取り消しています…" : "登録を取り消す"}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
