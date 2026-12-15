// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen's row for gasho-web, which serves the screen: its version and its update (/web/update), as the
// Gasho server's row (daemon-updates.tsx's ServerRow) shows hub.update: the latest release, the steps while it runs,
// the trial, going back by itself, a failure, and 「前の版に戻す」. gasho-web answers /web/update itself (no WebSocket),
// so the row reads it again every few seconds while the 端末 screen is open. A page that gasho-hub serves has no
// /web/update, and no row.
import { ExternalLink } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useEffect, useState } from "react";
import type { WebUpdateInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { compareVersions } from "@/lib/daemon-update";
import { useFocusBack } from "@/lib/focus-back";
import { takeWebVersion } from "@/lib/store";
import {
  readWebUpdate,
  startWebUpdate,
  WEB_POLL_BUSY_MS,
  WEB_POLL_MS,
  type WebUpdateRead,
  webBusy,
  webChangesUrl,
} from "@/lib/web-update";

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
 * 端末 screen's updates (useDeviceUpdates), whose 「すべて更新」 counts and updates gasho-web too.
 */
export function useWebUpdate(): WebUpdateState {
  const [read, setRead] = useState<WebUpdateRead>();
  const [unreachableSince, setUnreachableSince] = useState<number>();
  // Until then, read it often: an update was just asked for, and its progress may not show yet.
  const [hurryUntil, setHurryUntil] = useState(0);
  const [started, setStarted] = useState<string | undefined>(startedInTab);
  // Forgotten once the 端末 screen is left, as the screen's own.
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
