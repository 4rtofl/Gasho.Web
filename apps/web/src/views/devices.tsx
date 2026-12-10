import { Copy, KeyRound, Laptop, Monitor, RefreshCw } from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { DeviceInfo, PairingCode } from "@gasho/protocol";
import { DaemonUpdates } from "@/components/daemon-updates";
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  createPairingCode,
  errorText,
  listDevices,
  renameDevice,
  revokeDevice,
  unregisterThisBrowser,
} from "@/lib/api";
import { useFocusBack } from "@/lib/focus-back";
import { relativeTime } from "@/lib/format";
import { hubOrigin } from "@/lib/hub-url";
import { becomeUnregistered, useAppState } from "@/lib/store";
import { keepOpenWhileComposing } from "@/lib/text-input";
import { useNow } from "@/lib/use-now";
import { cn, copyToClipboard } from "@/lib/utils";

const KIND_LABEL: Record<DeviceInfo["kind"], string> = { browser: "ブラウザ", machine: "working server" };

/** A device, as it was when its button was pressed, and what to do with it. */
interface DeviceAction {
  action: "rename" | "revoke";
  device: DeviceInfo;
}

/** Renaming a device. The Gasho server keeps the name: every browser shows the same. */
function RenameDialog({ device, onRenamed, onClose }: { device: DeviceInfo; onRenamed: () => Promise<void>; onClose: () => void }) {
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
function RevokeDialog({ device, onRevoked, onClose }: { device: DeviceInfo; onRevoked: () => Promise<void>; onClose: () => void }) {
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

/** Counts down every second; kept separate so the device table is not re-rendered every second. */
function CodePanel({ code }: { code: PairingCode }) {
  const now = useNow(1000);
  const left = Math.max(0, Math.round((code.expiresAt - now) / 1000));
  const command = `curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh -s -- --server ${hubOrigin()} --code ${code.code}`;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-background p-4">
      {/* On a phone the time left goes under the code, rather than either breaking in two. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-mono text-3xl tracking-[0.2em] whitespace-nowrap">{code.code}</span>
        <span className={cn("text-xs whitespace-nowrap", left > 0 ? "text-muted-foreground" : "text-red-400")}>
          {left > 0 ? `あと ${Math.floor(left / 60)} 分 ${left % 60} 秒` : "期限切れ"}
        </span>
      </div>
      <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
        <li>ブラウザ：新しい端末で Gasho を開き、このコードを入力する</li>
        <li>
          working server：そのマシンで次を実行する
          <button
            type="button"
            onClick={() => void copyToClipboard(command)}
            className="mt-1 flex w-full items-start gap-2 rounded-md border border-border bg-surface px-2 py-1.5 text-left font-mono text-[11px] text-foreground/80 hover:border-border-hover"
            title="コピー"
          >
            <span className="min-w-0 flex-1 break-all">{command}</span>
            <Copy className="mt-0.5 size-3.5 shrink-0" />
          </button>
        </li>
      </ul>
    </div>
  );
}

export function DevicesView() {
  const { machines, connected } = useAppState();
  const now = useNow();
  // Undefined until first read: the list is not "none" before then, nor when reading it failed.
  const [devices, setDevices] = useState<DeviceInfo[]>();
  const [code, setCode] = useState<PairingCode>();
  const [error, setError] = useState<string>();
  const [picked, setPicked] = useState<DeviceAction | null>(null);

  const reload = useCallback(async () => {
    try {
      setDevices(await listDevices());
      setError(undefined);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  // Read again as working servers come and go, and as the page connects to the Gasho server again.
  useEffect(() => {
    void reload();
  }, [reload, machines.length, connected]);

  const online = useMemo(() => new Set(machines.filter((m) => m.connected).map((m) => m.id)), [machines]);

  const columns = useMemo<DataTableColumn<DeviceInfo>[]>(
    () => [
      {
        key: "name",
        header: "名前",
        primary: true,
        width: "minmax(0, 2fr)",
        cell: (d) => (
          <div className="flex min-w-0 items-center gap-2">
            {d.kind === "machine" ? <Monitor className="size-4 shrink-0 text-neutral-500" /> : <Laptop className="size-4 shrink-0 text-neutral-500" />}
            <span className="truncate font-medium">{d.name}</span>
            {d.current && <Badge tone="success">この端末</Badge>}
          </div>
        ),
      },
      {
        key: "kind",
        header: "種類",
        width: "140px",
        accessor: (d) => KIND_LABEL[d.kind],
        cell: (d) =>
          d.kind === "machine" ? (
            <Badge tone={online.has(d.id) ? "success" : "neutral"} dot>
              {online.has(d.id) ? "接続中" : "未接続"}
            </Badge>
          ) : (
            <span className="text-xs text-neutral-400">ブラウザ</span>
          ),
      },
      { key: "createdAt", header: "登録", width: "110px", align: "right", cell: (d) => relativeTime(d.createdAt, now) },
      {
        key: "lastSeenAt",
        header: "最後の接続",
        width: "110px",
        align: "right",
        accessor: (d) => d.lastSeenAt ?? 0,
        cell: (d) => relativeTime(d.lastSeenAt, now),
      },
      {
        key: "actions",
        header: "",
        width: "210px",
        align: "right",
        sortable: false,
        cell: (d) => (
          <div className="flex justify-end gap-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rounded-md border border-border px-2 py-1 text-xs hover:border-border-hover"
              onClick={() => setPicked({ action: "rename", device: d })}
            >
              名前を変更
            </button>
            <button
              type="button"
              className="rounded-md border border-red-500/40 px-2 py-1 text-xs text-red-400 hover:border-red-500"
              onClick={() => setPicked({ action: "revoke", device: d })}
            >
              取り消す
            </button>
          </div>
        ),
      },
    ],
    [now, online],
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">端末</h1>
          <p className="text-sm text-muted-foreground">Gasho サーバーに登録したブラウザと working server です。</p>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs hover:border-border-hover"
        >
          <RefreshCw className="size-3.5" />
          更新
        </button>
      </div>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4" />
              登録コード
            </h2>
            <p className="text-xs text-muted-foreground">新しいブラウザや working server を登録するときに使います。10分間有効で、1回だけ使えます。</p>
          </div>
          <button
            type="button"
            onClick={() => void createPairingCode().then(setCode, (e) => setError(errorText(e)))}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
          >
            {code ? "新しいコードを発行" : "コードを発行"}
          </button>
        </div>
        {code && <CodePanel code={code} />}
      </section>

      <DaemonUpdates />

      {error && <p className="text-sm text-red-400">{error}</p>}

      {devices ? (
        <DataTable
          rows={devices}
          columns={columns}
          defaultSort={{ key: "createdAt", dir: "asc" }}
          selectable={false}
          cardBreakpoint={640}
          pageSize={Infinity}
          ariaLabel="登録済みの端末"
          emptyState={<p className="text-sm text-neutral-500">登録済みの端末はありません。</p>}
        />
      ) : (
        !error && <p className="text-sm text-neutral-500">読み込み中…</p>
      )}

      {picked?.action === "rename" && (
        <RenameDialog key={`rename/${picked.device.id}`} device={picked.device} onRenamed={reload} onClose={() => setPicked(null)} />
      )}
      {picked?.action === "revoke" && (
        <RevokeDialog key={`revoke/${picked.device.id}`} device={picked.device} onRevoked={reload} onClose={() => setPicked(null)} />
      )}
    </div>
  );
}
