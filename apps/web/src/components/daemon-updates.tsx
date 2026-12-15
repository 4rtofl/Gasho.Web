// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen's section for updates: the Gasho server's own version (hub.update, its row first), gasho-web's
// (/web/update, web-update-row.tsx) and each working server's gasho-daemon (daemon.update), the latest ones published,
// and each update with what it will do, its steps while it runs, and why one cannot be updated from here; and
// 「すべて更新」, which updates them all, the gasho-daemons first, then the Gasho server, then gasho-web.
import { ExternalLink } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useEffect, useState } from "react";
import type { MachineInfo, ServerInfo, WebUpdateInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { useUpdateAll } from "@/components/update-all";
import {
  changesUrl,
  compareVersions,
  pendingWork,
  trialLength,
  UPDATE_ALL_WAIT_MS,
  updateOutcome,
  updateTo,
  updateToTell,
} from "@/lib/daemon-update";
import { useFocusBack } from "@/lib/focus-back";
import { hubChangesUrl, hubUpdateOutcome, hubUpdateTo, hubUpdateToTell } from "@/lib/server-update";
import { getAppState, sendCommand, subscribeAppState, updateServer, useAppState } from "@/lib/store";
import { useWebUpdate, type WebUpdateState } from "@/components/web-update-row";
import { readWebUpdate, startWebUpdate, webNewerPublished, webUpdateAllTo, webUpdateTo } from "@/lib/web-update";

/**
 * Where the 端末 screen keeps the updates this tab started, so that a page reloaded meanwhile (to the updated Gasho
 * server's build of the screen) still says "updated". Per tab, as the reload itself (store.ts).
 */
const STARTED_KEY = "gasho.updatesStarted";

function startedInTab(): Record<string, string> {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(STARTED_KEY) ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

function keepInTab(started: Record<string, string>): void {
  try {
    if (Object.keys(started).length > 0) sessionStorage.setItem(STARTED_KEY, JSON.stringify(started));
    else sessionStorage.removeItem(STARTED_KEY);
  } catch {
    // kept for this page only: a reload does not say "updated"
  }
}

/** The ids of the Gasho server and of gasho-web among 「すべて更新」's items; a working server's is its own (a UUID). */
export const HUB_ITEM = "gasho-hub";
export const WEB_ITEM = "gasho-web";

/**
 * Waits for an update started by 「すべて更新」 to be done or to fail, as `outcome` says it from the page's state each
 * time it changes ("running" until then): "timeout" after UPDATE_ALL_WAIT_MS, and "left" when the screen goes.
 */
function waitForUpdate(outcome: () => string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    const check = () => {
      const result = outcome();
      if (result !== "running") finish(result);
    };
    const finish = (result: string) => {
      unsubscribe();
      clearTimeout(timer);
      signal.removeEventListener("abort", left);
      resolve(result);
    };
    const left = () => finish("left");
    const unsubscribe = subscribeAppState(check);
    const timer = setTimeout(() => finish("timeout"), UPDATE_ALL_WAIT_MS);
    signal.addEventListener("abort", left);
    check();
  });
}

/**
 * The 端末 screen's updates: gasho-web's state (useWebUpdate), the versions this tab updated each one to (the Gasho
 * server's under ""), what 「すべて更新」 can update now, and its run. Kept by DevicesView above the screen, so that the
 * run goes on while the screen is drawn again (the Gasho server restarts in a run).
 */
export interface DeviceUpdates {
  web: WebUpdateState;
  started: Record<string, string>;
  /** Says that this tab updated `id` (HUB_ITEM, or a working server's) to `version`. */
  markStarted: (id: string, version: string) => void;
  all: ReturnType<typeof useUpdateAll>;
  /** The working servers 「すべて更新」 updates. */
  updatable: MachineInfo[];
  hubTo?: string;
  /** gasho-web's state while it answers. */
  webInfo?: WebUpdateInfo;
  webTo?: string;
  count: number;
  /** The ids the run of 「すべて更新」 updates, in its order; none while there is no run. */
  queue: string[];
  runAll: () => void;
}

export function useDeviceUpdates(): DeviceUpdates {
  const { machines, latest, connected, server } = useAppState();
  const web = useWebUpdate();
  // The versions this browser updated working servers (and the Gasho server, "") to: "updated" is shown once they run them.
  const [started, setStarted] = useState<Record<string, string>>(startedInTab);
  // Forgotten once the 端末 screen is left; a reload does not run the cleanup, and the page loaded again reads them.
  useEffect(() => {
    keepInTab(started);
    return () => keepInTab({});
  }, [started]);
  // 「すべて更新」: what can be updated now (as the sidebar's badge counts them), one after another, each once its update
  // is done: the working servers' gasho-daemons, the Gasho server, and gasho-web last, as its update reloads the page.
  // The Gasho server's restart drops this page's connection, and the run goes on once the page connects again and the
  // Gasho server is past its trial. A Go gasho-hub's update installs gasho-web's latest too (its release says gashoWeb),
  // and the page reloads to it: gasho-web's own step then has nothing left to do, or is not reached.
  const updatable = machines.filter((m) => updateToTell(m, latest));
  const hubTo = connected ? hubUpdateToTell(server, latest) : undefined;
  const webInfo = web.read?.kind === "info" && web.unreachableSince === undefined ? web.read.info : undefined;
  const webTo = webUpdateAllTo(webInfo, hubTo !== undefined);
  const count = updatable.length + (hubTo ? 1 : 0) + (webTo ? 1 : 0);
  const [queue, setQueue] = useState<string[]>([]);
  const markStarted = (id: string, version: string) => setStarted((s) => ({ ...s, [id === HUB_ITEM ? "" : id]: version }));
  const updateDaemon = async (id: string, signal: AbortSignal) => {
    const { machines: now, latest: newest } = getAppState();
    const m = now.find((x) => x.id === id);
    const to = m && updateTo(m, newest);
    // Updated or gone meanwhile.
    if (!m || !to) return undefined;
    const failedBefore = m.update?.failed?.at;
    const r = await sendCommand(id, { type: "daemon.update", version: to }, 20_000);
    if (!r.ok) return `${to} への更新を始められませんでした。${r.error ?? ""}`;
    markStarted(id, to);
    // The answer to daemon.update may come before the working server's state says it started.
    let seen = false;
    const outcome = await waitForUpdate(() => {
      const it = getAppState().machines.find((x) => x.id === id);
      if (it?.update?.progress?.version === to && it.update.progress.step !== "trial") seen = true;
      return updateOutcome(it, to, failedBefore, seen);
    }, signal);
    // "failed": the row says why, as for an update of its own.
    return outcome === "timeout" ? `${to} への更新が10分たっても終わらないので、待たずに次に進みました。` : undefined;
  };
  const updateHub = async (signal: AbortSignal) => {
    const { server: s, latest: newest, connected: online } = getAppState();
    const to = online ? hubUpdateTo(s, newest) : undefined;
    if (!s || !to) return undefined;
    const before = { failed: s.update.failed?.at, rolledBack: s.update.rolledBack?.at };
    const r = await updateServer(to);
    if (!r.ok) return `${to} への更新を始められませんでした。${r.error ?? ""}`;
    markStarted(HUB_ITEM, to);
    const outcome = await waitForUpdate(() => {
      const { server: now, connected: online } = getAppState();
      return hubUpdateOutcome(now, online, to, before);
    }, signal);
    return outcome === "timeout" ? `${to} への更新が10分たっても終わらないので、待たずに次に進みました。` : undefined;
  };
  // Last: not waited for. Its row shows the steps, and the page reloads to it once it runs it.
  const updateWeb = async () => {
    // Read again: the Gasho server updated just before may have updated it already, or be the one its latest needed (blocked).
    const r = await readWebUpdate();
    if (r.kind === "none") return undefined;
    if (r.kind === "error") return r.error;
    const to = webUpdateTo(r.info);
    // Still blocked: the Gasho server did not get to the version its latest needs (its row says why).
    if (!to) return r.info.blocked && webNewerPublished(r.info) ? `Gasho サーバーが、${r.info.latest?.version} が必要とするバージョンになっていないので、更新しませんでした。` : undefined;
    const started = await startWebUpdate(to);
    if (!started.ok) return `${to} への更新を始められませんでした。${started.error ?? ""}`;
    web.markStarted(to);
    return undefined;
  };
  const all = useUpdateAll(({ id }, signal) => (id === HUB_ITEM ? updateHub(signal) : id === WEB_ITEM ? updateWeb() : updateDaemon(id, signal)));
  const runAll = () => {
    const items = [
      ...updatable.map((m) => ({ id: m.id, name: m.name })),
      ...(hubTo ? [{ id: HUB_ITEM, name: "Gasho サーバー" }] : []),
      ...(webTo ? [{ id: WEB_ITEM, name: "Web" }] : []),
    ];
    setQueue(items.map((i) => i.id));
    void all.run(items).then(() => setQueue([]));
  };
  return { web, started, markStarted, all, updatable, hubTo, webInfo, webTo, count, queue, runAll };
}

/** The link to the changes from the running version to the one an update takes it to, on GitHub. */
function ChangesLink({ from, href }: { from: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline">
      {from} からの変更を GitHub で見る
      <ExternalLink className="size-3.5" />
    </a>
  );
}

export function ConfirmUpdate({ machine, version, onClose, onStarted }: { machine: MachineInfo; version: string; onClose: () => void; onStarted: () => void }) {
  // Opened by its row's button, with no Dialog.Trigger: the focus goes back to it once closed.
  const focusBack = useFocusBack();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const from = machine.daemonVersion;
  const back = from !== undefined && compareVersions(version, from) < 0;
  const installed = machine.update?.installed?.includes(version) ?? false;
  const { inputs, requests } = pendingWork(machine);
  const trialMs = machine.update?.trialMs;
  const lines = [
    installed
      ? `入っている ${version} に切り替えて、gasho-daemon を動かし直します。`
      : `${version} を取り込み、起動できることを確かめてから切り替えて、gasho-daemon を動かし直します。うまくいかなかったときは、何も変えません。`,
    "セッションは止まりません。動かし直すあいだ（10秒ほど）は、この working server の様子が届きません。",
    // A version older than the running one may not go back by itself.
    trialMs !== undefined &&
      !back &&
      `新しいバージョンがうまく起動しなかったとき（${trialLength(trialMs)}のうちに止まったとき）は、自動で前のバージョンに戻します。`,
    inputs > 0 && `送るのを待っている入力が ${inputs} 件あります。送り終えてから切り替えます。5分たっても残っているときは、更新をやめます。`,
    requests > 0 &&
      `権限の確認を待っているものが ${requests} 件あります。動かし直したあとは Gasho から答えられなくなるので、端末か公式アプリで答えてください。`,
  ].filter((l): l is string => typeof l === "string");

  const start = async () => {
    setBusy(true);
    setError(undefined);
    const r = await sendCommand(machine.id, { type: "daemon.update", version }, 20_000);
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
            「{machine.name}」の gasho-daemon を {version} に{back ? "戻しますか" : "更新しますか"}？
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              {from && !back && <ChangesLink from={from} href={changesUrl(from, version)} />}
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

export function ConfirmServerUpdate({ server, version, onClose, onStarted }: { server: ServerInfo; version: string; onClose: () => void; onStarted: () => void }) {
  // As ConfirmUpdate.
  const focusBack = useFocusBack();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const from = server.version;
  const back = compareVersions(version, from) < 0;
  const installed = server.update.installed?.includes(version) ?? false;
  const lines = [
    installed
      ? `入っている ${version} に切り替えて、Gasho サーバーを起動し直します。`
      : `${version} を取り込み、起動できるかと、データベースを開けるか（写しで）を確かめてから切り替えて、Gasho サーバーを起動し直します。うまくいかなかったときは、何も変えません。`,
    "処理中の命令（セッションへの送信、起動、プラグインの追加など）が終わるのを待ってから起動し直します。そのあいだは新しい命令を受け付けず、2分たっても終わらなければ更新をやめます。",
    "起動し直すあいだ（数秒）、Gasho につながりません。セッションは working server で動き続けます。",
    "新しいバージョンがうまく起動しなかったとき（1分のうちに止まったとき）は、自動で前のバージョンに戻します。",
    "開いているページは、つながり直すと新しい画面に読み込み直します。入力欄に書きかけがあるページは、読み込み直すかを聞きます。",
  ];

  const start = async () => {
    setBusy(true);
    setError(undefined);
    const r = await updateServer(version);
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
            Gasho サーバーを {version} に{back ? "戻しますか" : "更新しますか"}？
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              {!back && <ChangesLink from={from} href={hubChangesUrl(from, version)} />}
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
