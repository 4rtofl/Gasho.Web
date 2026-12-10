// The 端末 screen's row for gasho-web, which serves the screen: its version and its update (/web/update), as the
// Gasho server's row (daemon-updates.tsx's ServerRow) shows hub.update: the latest release, the steps while it runs,
// the trial, going back by itself, a failure, and 「前の版に戻す」. gasho-web answers /web/update itself (no WebSocket),
// so the row reads it again every few seconds while the 端末 screen is open. A page that gasho-hub serves has no
// /web/update, and no row.
import { ExternalLink, LoaderCircle, RotateCcw } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useEffect, useState } from "react";
import type { WebUpdateInfo } from "@gasho/protocol";
import { CommandLine } from "@/components/command-line";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { AHEAD_TEXT, webAhead } from "@/lib/channel";
import { compareVersions } from "@/lib/daemon-update";
import { useFocusBack } from "@/lib/focus-back";
import { relativeTime } from "@/lib/format";
import { takeWebVersion } from "@/lib/store";
import {
  readWebUpdate,
  startWebUpdate,
  WEB_INSTALL_COMMAND,
  WEB_POLL_BUSY_MS,
  WEB_POLL_MS,
  WEB_RESTART_SLOW_MS,
  WEB_STEP_LABEL,
  type WebUpdateRead,
  webBusy,
  webChangesUrl,
  webGoBackTo,
  webNewerPublished,
  webUpdateTo,
} from "@/lib/web-update";
import { cn } from "@/lib/utils";

/**
 * The version this tab updated gasho-web to, kept per tab: the page reloads to the new version (store.ts,
 * takeWebVersion), and the row still says "updated" then.
 */
const STARTED_KEY = "gasho.webUpdateStarted";

function startedInTab(): string | undefined {
  try {
    return sessionStorage.getItem(STARTED_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function keepInTab(version: string | undefined): void {
  try {
    if (version) sessionStorage.setItem(STARTED_KEY, version);
    else sessionStorage.removeItem(STARTED_KEY);
  } catch {
    // shown until the page reloads only
  }
}

const SMALL_BUTTON = "inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs hover:border-border-hover disabled:opacity-50";

/** gasho-web's state as the 端末 screen reads it (useWebUpdate), and the update this tab started. */
export interface WebUpdateState {
  read: WebUpdateRead | undefined;
  /** Since when gasho-web does not answer (it restarts), if it does not. */
  unreachableSince?: number;
  /** The version this tab updated gasho-web to: "updated" is shown once it runs it. */
  started?: string;
  /** Says that this tab started an update to `version`, and reads gasho-web often for a while to show its steps. */
  markStarted: (version: string) => void;
}

/**
 * gasho-web's state, read now and again every few seconds (more often while an update runs or was just asked for).
 * The last state read stays while gasho-web restarts and does not answer; `unreachable` says since when. Read by the
 * 端末 screen's section for updates (DaemonUpdates), whose 「すべて更新」 counts and updates gasho-web too.
 */
export function useWebUpdate(): WebUpdateState {
  const [read, setRead] = useState<WebUpdateRead>();
  const [unreachableSince, setUnreachableSince] = useState<number>();
  // Until then, read it often: an update was just asked for, and its progress may not show yet.
  const [hurryUntil, setHurryUntil] = useState(0);
  const [started, setStarted] = useState<string | undefined>(startedInTab);
  // Forgotten once the 端末 screen is left, as DaemonUpdates' own.
  useEffect(() => {
    keepInTab(started);
    return () => keepInTab(undefined);
  }, [started]);
  const busy = read?.kind === "info" && webBusy(read.info);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const once = async () => {
      const r = await readWebUpdate();
      if (!live) return;
      if (r.kind === "error") {
        // Restarting: what was read before stays.
        setUnreachableSince((t) => t ?? Date.now());
        setRead((before) => (before?.kind === "info" ? before : r));
      } else {
        setUnreachableSince(undefined);
        setRead(r);
        if (r.kind === "info" && !webBusy(r.info)) takeWebVersion(r.info.version);
      }
      if (r.kind === "none") return;
      const often = busy || r.kind === "error" || (r.kind === "info" && webBusy(r.info)) || Date.now() < hurryUntil;
      timer = setTimeout(() => void once(), often ? WEB_POLL_BUSY_MS : WEB_POLL_MS);
    };
    void once();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [busy, hurryUntil]);
  return {
    read,
    unreachableSince,
    started,
    markStarted: (version) => {
      setStarted(version);
      setHurryUntil(Date.now() + 30_000);
    },
  };
}

export function WebRow({
  web,
  now,
  updating,
  updatingAll,
  failure,
  onStarted,
}: {
  web: WebUpdateState;
  now: number;
  /** 「すべて更新」 is updating it now. */
  updating: boolean;
  /** 「すべて更新」 goes on: its own buttons wait. */
  updatingAll: boolean;
  /** Why 「すべて更新」 could not update it (not a failure gasho-web tells of: the row says that one). */
  failure?: string;
  /** Its own update was started. */
  onStarted: () => void;
}) {
  const { read, unreachableSince, started, markStarted } = web;
  const [asking, setAsking] = useState<string>();
  if (!read || read.kind === "none") return null;
  if (read.kind === "error") {
    return (
      <li className="p-3">
        <p className="text-sm font-medium">Web（gasho-web）</p>
        <p className="mt-0.5 text-xs text-red-400">{read.error}</p>
      </li>
    );
  }
  const info = read.info;
  const reachable = unreachableSince === undefined;
  const to = reachable ? webUpdateTo(info) : undefined;
  const back = reachable ? webGoBackTo(info) : undefined;
  return (
    <>
      <WebRowView
        info={info}
        now={now}
        unreachableSince={unreachableSince}
        updated={started !== undefined && started === info.version && !webBusy(info)}
        to={to}
        back={back}
        updating={updating}
        updatingAll={updatingAll}
        failure={failure}
        onUpdate={setAsking}
      />
      {asking && (
        <ConfirmWebUpdate
          info={info}
          version={asking}
          onClose={() => setAsking(undefined)}
          onStarted={() => {
            markStarted(asking);
            onStarted();
          }}
        />
      )}
    </>
  );
}

/** The row itself, drawn from gasho-web's state. */
export function WebRowView({
  info,
  now,
  unreachableSince,
  updated,
  to,
  back,
  updating = false,
  updatingAll = false,
  failure,
  onUpdate,
}: {
  info: WebUpdateInfo;
  now: number;
  /** Since when gasho-web does not answer (it restarts), if it does not. */
  unreachableSince?: number;
  updated: boolean;
  to: string | undefined;
  back: string | undefined;
  /** As WebRow's. */
  updating?: boolean;
  updatingAll?: boolean;
  failure?: string;
  onUpdate: (version: string) => void;
}) {
  const reachable = unreachableSince === undefined;
  let status: React.ReactNode;
  if (info.progress && info.progress.step === "trial" && reachable) {
    status = (
      <p className="flex items-center gap-1.5 text-xs text-foreground/80">
        <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
        {WEB_STEP_LABEL.trial}
      </p>
    );
  } else if (info.progress && (reachable || info.progress.step === "restart")) {
    const slow = !reachable && now - Math.max(info.progress.at, unreachableSince ?? 0) > WEB_RESTART_SLOW_MS;
    status = (
      <>
        <p className="flex items-center gap-1.5 text-xs text-foreground/80">
          <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
          {info.progress.version} に更新しています：{WEB_STEP_LABEL[info.progress.step]}
        </p>
        {slow && (
          <p className="mt-1 text-xs text-amber-500">
            起動し直してから2分以上たっても、答えがありません。gasho-web のマシンでログを見てください（Ubuntu：journalctl --user -u gasho-web、Mac：~/Library/Logs/gasho-web.log）。
          </p>
        )}
      </>
    );
  } else if (!reachable) {
    status = <p className="text-xs text-muted-foreground">Web（gasho-web）につながりません。</p>;
  } else if (!info.canUpdate) {
    status = (
      <>
        {webNewerPublished(info) && <p className="text-xs text-foreground/80">{info.latest?.version} が公開されています。</p>}
        <p className="text-xs text-muted-foreground">{info.reason ?? "Gasho からは更新できません。"}</p>
        <CommandLine command={info.command ?? WEB_INSTALL_COMMAND} />
      </>
    );
  } else {
    // One to update to says nothing: its button says it.
    const said = updated
      ? `${info.version} に更新しました。`
      : !to && info.latest && !info.blocked
        ? webAhead(info)
          ? AHEAD_TEXT
          : "最新のバージョンです。"
        : undefined;
    status = (
      <>
        {said && <p className={cn("text-xs", updated ? "text-emerald-500" : "text-muted-foreground")}>{said}</p>}
        {/* The latest needs a newer gasho-hub: the Gasho server first. */}
        {info.blocked && webNewerPublished(info) && (
          <p className="mt-1 text-xs text-amber-500">
            {info.latest?.version} が公開されています。{info.blocked}
          </p>
        )}
      </>
    );
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-3" aria-current={updating || undefined}>
      {/* At least 10rem wide, as the other rows. */}
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">Web</span>
          <span className="font-mono text-xs text-muted-foreground">gasho-web {info.version}</span>
        </p>
        <div className="mt-0.5">{status}</div>
        {reachable && info.latestError && <p className="mt-1 text-xs text-muted-foreground">{info.latestError}</p>}
        {reachable && info.rolledBack && (
          <p className="mt-1 text-xs text-amber-500">
            {info.rolledBack.from} がうまく起動しなかったので、{info.rolledBack.to} に自動で戻しました（{relativeTime(info.rolledBack.at, now)}）。{info.rolledBack.error}
          </p>
        )}
        {reachable && info.failed && (!info.progress || info.progress.step === "trial") && (
          <p className="mt-1 text-xs text-red-400">
            {info.failed.version} への更新に失敗しました（{relativeTime(info.failed.at, now)}）。何も変えていません。{info.failed.error}
          </p>
        )}
        {failure && <p className="mt-1 text-xs text-red-400">{failure}</p>}
      </div>
      {(to || back) && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {back && (
            <button type="button" className={SMALL_BUTTON} disabled={updatingAll} onClick={() => onUpdate(back)}>
              <RotateCcw className="size-3.5" />
              {back} に戻す
            </button>
          )}
          {to && (
            <button
              type="button"
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
              disabled={updatingAll}
              onClick={() => onUpdate(to)}
            >
              {to} に更新
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function ConfirmWebUpdate({ info, version, onClose, onStarted }: { info: WebUpdateInfo; version: string; onClose: () => void; onStarted: () => void }) {
  // As ConfirmServerUpdate (daemon-updates.tsx).
  const focusBack = useFocusBack();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const from = info.version;
  const back = compareVersions(version, from) < 0;
  const installed = info.installed?.includes(version) ?? false;
  const lines = [
    installed ? `入っている ${version} に切り替えて、gasho-web を起動し直します。` : `${version} を取り込み、起動できるかを確かめてから切り替えて、gasho-web を起動し直します。うまくいかなかったときは、何も変えません。`,
    "起動し直すあいだ（数秒）、画面を読み込めません。Gasho サーバーとセッションは動き続けます。",
    "新しいバージョンがうまく起動しなかったとき（1分のうちに止まったとき）は、自動で前のバージョンに戻します。",
    "開いているページは、新しいバージョンに読み込み直します。入力欄に書きかけがあるページは、読み込み直すかを聞きます。",
  ];

  const start = async () => {
    setBusy(true);
    setError(undefined);
    const r = await startWebUpdate(version);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "更新を始められませんでした。");
      return;
    }
    onStarted();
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
        <AlertDialog.Content className={DIALOG_PANEL} onOpenAutoFocus={focusBack.opened} onCloseAutoFocus={focusBack.closed}>
          <AlertDialog.Title className="text-base font-semibold tracking-tight">
            Web（gasho-web）を {version} に{back ? "戻しますか" : "更新しますか"}？
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              {!back && (
                <a href={webChangesUrl(from, version)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline">
                  {from} からの変更を GitHub で見る
                  <ExternalLink className="size-3.5" />
                </a>
              )}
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
            <button type="button" onClick={() => void start()} disabled={busy} className={BUTTON_PRIMARY}>
              {busy ? "始めています…" : back ? "戻す" : "更新する"}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
