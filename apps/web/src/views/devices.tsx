// The 端末 screen: the browsers and working servers registered with the Gasho server, the registration code, and the
// updates of the Gasho server, gasho-web and each working server's gasho-daemon. With the Beta feature devices-cards
// (4rtofl/Gasho.Epic#337) on, the screen is the one of views/devices-cards.tsx; else the one below.
import { Copy, KeyRound, Laptop, Monitor, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DeviceInfo, PairingCode } from "@gasho/protocol";
import { DaemonUpdatesSection, useDeviceUpdates, type DeviceUpdates } from "@/components/daemon-updates";
import { KIND_LABEL, RenameDialog, RevokeDialog, type DeviceAction } from "@/components/device-dialogs";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { DEVICES_CARDS } from "@/lib/beta";
import { pairCommand } from "@/lib/devices-cards";
import { createPairingCode, errorText, listDevices } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { useAppState, useBetaFeature } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, copyToClipboard } from "@/lib/utils";
import { DevicesCards } from "@/views/devices-cards";

/** The devices registered with the Gasho server, as GET /api/devices lists them, read again by `reload`. */
export interface DeviceList {
  /** Undefined until first read: the list is not "none" before then, nor when reading it failed. */
  devices: DeviceInfo[] | undefined;
  error: string | undefined;
  setError: (error: string | undefined) => void;
  reload: () => Promise<void>;
}

function useDeviceList(): DeviceList {
  const { machines, connected } = useAppState();
  const [devices, setDevices] = useState<DeviceInfo[]>();
  const [error, setError] = useState<string>();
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
  return { devices, error, setError, reload };
}

export function DevicesView() {
  // Above both forms: the Beta features are told again each time the page connects, and the form may change meanwhile.
  const updates = useDeviceUpdates();
  const list = useDeviceList();
  return useBetaFeature(DEVICES_CARDS) ? <DevicesCards list={list} updates={updates} /> : <DevicesList list={list} updates={updates} />;
}

/** Counts down every second; kept separate so the device table is not re-rendered every second. */
function CodePanel({ code }: { code: PairingCode }) {
  const now = useNow(1000);
  const left = Math.max(0, Math.round((code.expiresAt - now) / 1000));
  const command = pairCommand(code.code);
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

function DevicesList({ list, updates }: { list: DeviceList; updates: DeviceUpdates }) {
  const { machines } = useAppState();
  const now = useNow();
  const { devices, error, setError, reload } = list;
  const [code, setCode] = useState<PairingCode>();
  const [picked, setPicked] = useState<DeviceAction | null>(null);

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

      <DaemonUpdatesSection updates={updates} />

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
