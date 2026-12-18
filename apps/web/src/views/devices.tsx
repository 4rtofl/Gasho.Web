// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen (4rtofl/Gasho.Epic#337): the browsers and working servers registered with the Gasho server, the
// registration code, and the updates of the Gasho server, gasho-web and each working server's gasho-daemon. A sentence
// at the top says how everything stands (with 「すべて更新」 and 「今すぐ調べる」), and under it a card for each part:
// the Gasho server and gasho-web, each working server (with its agents), and the browsers. What can be done to one
// (update it, take it back to its previous version, rename it, revoke its registration) is in its card's 「…」; a card
// says something only when something is to be done about it (lib/devices-cards.ts). Registering is the 「＋」 by the
// sections' headings. The updates themselves, and their dialogs, are in daemon-updates.tsx and web-update-row.tsx.
// With the Beta feature senju, a card for each Senju (gasho-senju) too: how it stands, the session that operates it,
// and its policy, picked from four (SenjuCard).
import {
  ArrowUp,
  Check,
  CircleX,
  Copy,
  Ellipsis,
  ExternalLink,
  Globe,
  Laptop,
  LoaderCircle,
  Monitor,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Server,
  Smartphone,
  TriangleAlert,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { AlertDialog, Dialog, DropdownMenu, Tabs } from "radix-ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { DeviceInfo, MachineInfo, PairingCode, SenjuInfo, SenjuPolicy } from "@gasho/protocol";
import { CommandLine } from "@/components/command-line";
import { ConfirmServerUpdate, ConfirmUpdate, HUB_ITEM, WEB_ITEM, useDeviceUpdates, type DeviceUpdates } from "@/components/daemon-updates";
import { RenameDialog, RevokeDialog, type DeviceAction } from "@/components/device-dialogs";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL, MENU, MENU_ITEM } from "@/components/dialog-styles";
import { Badge } from "@/components/ui/badge";
import { ConfirmWebUpdate } from "@/components/web-update-row";
import { createPairingCode, errorText, listDevices } from "@/lib/api";
import { daemonAhead, hubAhead, webAhead } from "@/lib/channel";
import { changesUrl, updateTo, updateToTell } from "@/lib/daemon-update";
import {
  agentLines,
  hubNotes,
  hubPart,
  loginProblems,
  machineNotes,
  machinePart,
  markOf,
  pairCommand,
  summarize,
  webNotes,
  webPart,
  type CardNote,
  type Mark,
  type Summary,
} from "@/lib/devices-cards";
import { useFocusBack } from "@/lib/focus-back";
import { relativeTime } from "@/lib/format";
import { SENJU } from "@/lib/beta";
import { useRoute } from "@/lib/route";
import { PLATFORM_TEXT, policyOf, POLICIES, screenSessionName, senjuState, STATE_TEXT } from "@/lib/senju";
import { hubChangesUrl, hubUpdateTo } from "@/lib/server-update";
import { checkLatest, setSenjuPolicy, useAppState, useBetaFeature } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, copyToClipboard } from "@/lib/utils";
import { webChangesUrl, webGoBackTo, webUpdateTo } from "@/lib/web-update";

const SECTION_HEADING = "text-[13px] font-medium text-muted-foreground";
const CARD = "rounded-xl border border-border bg-surface/40";
const NOTE_BOX = "rounded-xl border border-border px-5 py-4 text-[13px] text-muted-foreground";
const ICON_BUTTON =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 data-[state=open]:bg-surface-raised";
const ADD_BUTTON =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-foreground/80 outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

/** An item of a card's 「…」. */
interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** What a dialog opened from a card asks about. */
type Asking =
  | { kind: "hub"; version: string }
  | { kind: "web"; version: string }
  | { kind: "machine"; machine: MachineInfo; version: string }
  | DeviceAction;

/** The devices registered with the Gasho server, as GET /api/devices lists them, read again by `reload`. */
interface DeviceList {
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
  const updates = useDeviceUpdates();
  const list = useDeviceList();
  const { machines, latest, connected, server, synced, senju } = useAppState();
  const senjuEnabled = useBetaFeature(SENJU);
  const now = useNow(5000);
  const { devices, error, reload } = list;
  const { web, started, all, hubTo, webInfo, webTo, count, queue, markStarted } = updates;
  const [asking, setAsking] = useState<Asking | null>(null);
  const [askingAll, setAskingAll] = useState(false);
  const [registering, setRegistering] = useState<"browser" | "machine">();
  const running = Boolean(all.progress);
  const waiting = (id: string) => running && queue.indexOf(id) >= (all.progress?.index ?? 0);

  const webRead = web.read;
  const reachable = web.unreachableSince === undefined;
  const hub = hubPart(server, { connected, latest, now, to: hubTo, started: started[""], failure: all.failures[HUB_ITEM] });
  const webState =
    webRead?.kind === "info"
      ? webPart(webRead.info, { unreachableSince: web.unreachableSince, now, to: webTo, started: web.started, failure: all.failures[WEB_ITEM] })
      : undefined;
  const machineParts = new Map(
    machines.map((m) => [m.id, machinePart(m, { latest, now, to: updateToTell(m, latest), started: started[m.id], failure: all.failures[m.id] })]),
  );
  // While the Gasho server cannot be reached, what it last told of the working servers is not shown.
  const parts = [hub, ...(webState ? [webState] : []), ...(connected ? machineParts.values() : [])];
  const summary = summarize({
    parts,
    run: all.progress && { id: all.progress.item.id, name: all.progress.item.name, index: all.progress.index, total: all.progress.total },
    connected,
    latest,
    logins: loginProblems(machines),
    dbFailing: connected && Boolean(server?.dbWriteFailed),
    ahead: hubAhead(server, latest) || machines.some((m) => daemonAhead(m, latest)) || webAhead(webInfo),
    version: server?.version,
    now,
  });
  const firstMachine = updates.updatable.find((m) => m.daemonVersion);
  const changes =
    hubTo && server
      ? hubChangesUrl(server.version, hubTo)
      : webTo && webInfo
        ? webChangesUrl(webInfo.version, webTo)
        : firstMachine?.daemonVersion && updateTo(firstMachine, latest)
          ? changesUrl(firstMachine.daemonVersion, updateTo(firstMachine, latest) ?? "")
          : undefined;

  // Opened for it (the settings screen's versions): the sentence at the top is scrolled to.
  const route = useRoute();
  const opened = route.name === "devices" && route.section === "updates";
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (opened) top.current?.scrollIntoView({ block: "start" });
  }, [opened]);

  const deviceOf = (m: MachineInfo): DeviceInfo => devices?.find((d) => d.id === m.id) ?? { id: m.id, kind: "machine", name: m.name, createdAt: 0 };
  const deviceItems = (device: DeviceInfo): MenuItem[] => [
    { label: "名前を変更", onSelect: () => setAsking({ action: "rename", device }) },
    { label: "登録を取り消す", danger: true, onSelect: () => setAsking({ action: "revoke", device }) },
  ];

  // Hub's 「…」: its update and its previous version, as the row of the screen before offered them.
  const hubU = server?.update;
  const hubOne = connected ? hubUpdateTo(server, latest) : undefined;
  const hubBack = connected && hubU?.canUpdate && (!hubU.progress || hubU.progress.step === "trial") && hubU.previous !== hubOne ? hubU.previous : undefined;
  const hubItems: MenuItem[] = [
    ...(hubOne ? [{ label: `${hubOne} に更新`, disabled: running, onSelect: () => setAsking({ kind: "hub", version: hubOne }) }] : []),
    ...(hubBack ? [{ label: `${hubBack} に戻す`, disabled: running, onSelect: () => setAsking({ kind: "hub", version: hubBack }) }] : []),
  ];
  const webOne = webRead?.kind === "info" && reachable ? webUpdateTo(webRead.info) : undefined;
  const webBack = webRead?.kind === "info" && reachable ? webGoBackTo(webRead.info) : undefined;
  const webItems: MenuItem[] = [
    ...(webOne ? [{ label: `${webOne} に更新`, disabled: running, onSelect: () => setAsking({ kind: "web", version: webOne }) }] : []),
    ...(webBack ? [{ label: `${webBack} に戻す`, disabled: running, onSelect: () => setAsking({ kind: "web", version: webBack }) }] : []),
  ];

  // The working servers the Gasho server knows (each has connected once), then the ones registered that never did.
  const neverConnected = (devices ?? []).filter((d) => d.kind === "machine" && !machines.some((m) => m.id === d.id));
  const browsers = (devices ?? []).filter((d) => d.kind === "browser");

  return (
    <div className="mx-auto flex max-w-[920px] flex-col gap-6 p-4 md:px-7 md:py-8">
      <h1 className="text-xl font-semibold tracking-tight">端末</h1>

      <SummaryPanel
        ref={top}
        summary={summary}
        count={count}
        changes={changes}
        checking={Boolean(latest?.checking)}
        onUpdateAll={() => setAskingAll(true)}
      />

      <section className="flex flex-col gap-2.5">
        <SectionHeading title="Gasho サーバー" />
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <PartCard
            icon={Server}
            name="Gasho サーバー"
            sub={connected && server ? `gasho-hub ${server.version}` : "gasho-hub・バージョンは不明"}
            mark={markOf(hub, waiting(HUB_ITEM))}
            items={hubItems}
            notes={hubNotes(server, { connected, now, lost: hub.lost === "restart", failure: all.failures[HUB_ITEM] })}
          />
          {/* gasho-web, when it serves this page: it answers its own updates, so the card works without the Gasho server. */}
          {webRead?.kind === "info" && webState && (
            <PartCard
              icon={Globe}
              name="Web"
              sub={`gasho-web ${webRead.info.version}`}
              mark={markOf(webState, waiting(WEB_ITEM))}
              items={webItems}
              notes={webNotes(webRead.info, { unreachableSince: web.unreachableSince, now, lost: webState.lost === "restart", failure: all.failures[WEB_ITEM] })}
            />
          )}
          {webRead?.kind === "error" && <PartCard icon={Globe} name="Web" sub="gasho-web・バージョンは不明" items={[]} notes={[{ tone: "error", text: webRead.error }]} />}
        </div>
      </section>

      <section className="flex flex-col gap-2.5">
        <SectionHeading title="working server" add="working server を登録" disabled={!connected} onAdd={() => setRegistering("machine")} />
        {!connected ? (
          <p className={NOTE_BOX}>Gasho サーバーにつながると出します。</p>
        ) : !synced ? (
          // Before the Gasho server's first snapshot, no working server is known yet.
          <p className={NOTE_BOX}>読み込み中…</p>
        ) : machines.length + neverConnected.length === 0 ? (
          <p className={NOTE_BOX}>working server はまだありません</p>
        ) : (
          <div className="flex flex-col gap-3">
            {machines.map((m) => {
              const part = machineParts.get(m.id);
              const to = updateTo(m, latest);
              const u = m.update;
              // The version it came from; after going back from the latest, "update" offers it already.
              const previous = m.connected && u?.canUpdate && (!u.progress || u.progress.step === "trial") && u.previous !== to ? u.previous : undefined;
              return (
                <MachineCard
                  key={m.id}
                  machine={m}
                  now={now}
                  mark={part && markOf(part, waiting(m.id))}
                  notes={machineNotes(m, { latest, now, lost: part?.lost === "restart", failure: all.failures[m.id] })}
                  items={[
                    ...(to ? [{ label: `${to} に更新`, disabled: running, onSelect: () => setAsking({ kind: "machine", machine: m, version: to }) }] : []),
                    ...(previous ? [{ label: `${previous} に戻す`, disabled: running, onSelect: () => setAsking({ kind: "machine", machine: m, version: previous }) }] : []),
                    ...deviceItems(deviceOf(m)),
                  ]}
                />
              );
            })}
            {neverConnected.map((d) => (
              <article key={d.id} aria-label={d.name} className={CARD}>
                <CardHeader
                  icon={Monitor}
                  name={d.name}
                  sub={<StatusLine connected={false} text={d.lastSeenAt ? `オフライン・${relativeTime(d.lastSeenAt, now)}` : "まだつながっていません"} />}
                  items={deviceItems(d)}
                />
              </article>
            ))}
          </div>
        )}
      </section>

      {senjuEnabled && (
        <section className="flex flex-col gap-2.5">
          <SectionHeading title="Senju" />
          {!connected ? (
            <p className={NOTE_BOX}>Gasho サーバーにつながると出します。</p>
          ) : !senju || senju.length === 0 ? (
            <p className={NOTE_BOX}>Senju はまだありません</p>
          ) : (
            <div className="flex flex-col gap-3">
              {senju.map((s) => {
                const device = devices?.find((d) => d.id === s.id) ?? { id: s.id, kind: "senju" as const, name: s.name, createdAt: 0 };
                return <SenjuCard key={s.id} senju={s} now={now} machines={machines} items={deviceItems(device)} />;
              })}
            </div>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2.5">
        <SectionHeading title="ブラウザ" add="ブラウザを登録" disabled={!connected} onAdd={() => setRegistering("browser")} />
        {!connected ? (
          <p className={NOTE_BOX}>Gasho サーバーにつながると出します。</p>
        ) : error ? (
          <p className="text-sm text-red-400">{error}</p>
        ) : !devices ? (
          <p className={NOTE_BOX}>読み込み中…</p>
        ) : (
          <ul aria-label="ブラウザ" className={cn(CARD, "divide-y divide-border")}>
            {browsers.map((d) => {
              const Icon = /iPhone|Android/.test(d.name) ? Smartphone : Laptop;
              return (
                <li key={d.id} aria-label={d.name} className="flex min-w-0 items-center gap-3 py-1.5 pr-2.5 pl-4">
                  <Icon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate font-medium">{d.name}</span>
                  {d.current && <Badge tone="neutral">この端末</Badge>}
                  <span title="最後の接続" className="ml-auto shrink-0 text-[13px] text-muted-foreground">
                    {relativeTime(d.lastSeenAt, now)}
                  </span>
                  <CardMenu items={deviceItems(d)} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {asking && "action" in asking && asking.action === "rename" && (
        <RenameDialog key={`rename/${asking.device.id}`} device={asking.device} onRenamed={reload} onClose={() => setAsking(null)} />
      )}
      {asking && "action" in asking && asking.action === "revoke" && (
        <RevokeDialog key={`revoke/${asking.device.id}`} device={asking.device} onRevoked={reload} onClose={() => setAsking(null)} />
      )}
      {asking && "kind" in asking && asking.kind === "hub" && server && (
        <ConfirmServerUpdate
          server={server}
          version={asking.version}
          onClose={() => setAsking(null)}
          onStarted={() => {
            markStarted(HUB_ITEM, asking.version);
            all.forget(HUB_ITEM);
          }}
        />
      )}
      {asking && "kind" in asking && asking.kind === "web" && webRead?.kind === "info" && (
        <ConfirmWebUpdate
          info={webRead.info}
          version={asking.version}
          onClose={() => setAsking(null)}
          onStarted={() => {
            web.markStarted(asking.version);
            all.forget(WEB_ITEM);
          }}
        />
      )}
      {asking && "kind" in asking && asking.kind === "machine" && (
        <ConfirmUpdate
          machine={asking.machine}
          version={asking.version}
          onClose={() => setAsking(null)}
          onStarted={() => {
            markStarted(asking.machine.id, asking.version);
            all.forget(asking.machine.id);
          }}
        />
      )}
      {askingAll && <ConfirmAll updates={updates} onClose={() => setAskingAll(false)} />}
      {registering && <RegisterDialog initial={registering} onClose={() => setRegistering(undefined)} />}
    </div>
  );
}

const SUMMARY_MARK: Record<Summary["mark"], { icon: LucideIcon; className: string; spin?: boolean }> = {
  latest: { icon: Check, className: "bg-surface-raised text-muted-foreground" },
  done: { icon: Check, className: "bg-emerald-950 text-emerald-300" },
  up: { icon: ArrowUp, className: "bg-emerald-950 text-emerald-300" },
  busy: { icon: LoaderCircle, className: "bg-surface-raised text-foreground/80", spin: true },
  warn: { icon: TriangleAlert, className: "bg-amber-950/70 text-amber-400" },
  off: { icon: WifiOff, className: "bg-surface-raised text-muted-foreground" },
};

/** The sentence at the top: how everything stands, and 「すべて更新」, the changes, and 「今すぐ調べる」. */
function SummaryPanel({
  ref,
  summary,
  count,
  changes,
  checking,
  onUpdateAll,
}: {
  ref: React.Ref<HTMLElement>;
  summary: Summary;
  count: number;
  changes: string | undefined;
  checking: boolean;
  onUpdateAll: () => void;
}) {
  const mark = SUMMARY_MARK[summary.mark];
  const update = summary.update && count > 0;
  return (
    <section ref={ref} aria-label="全体の状態" className="@container scroll-mt-4 rounded-2xl border border-border bg-surface/40 px-5 py-4">
      {/* 「今すぐ調べる」 stays at the right end however narrow the card is (4rtofl/Gasho.Epic#970). 「すべて更新」 and the
          changes go under the sentence below 40rem (where the sentence would get under about 260px beside them), and
          beside it from there, 8px from 「今すぐ調べる」 as before (-mr-2 against the column gap). */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 @min-[40rem]:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
        <span aria-hidden className={cn("col-start-1 row-start-1 flex size-11 items-center justify-center rounded-xl", mark.className)}>
          <mark.icon className={cn("size-5", mark.spin && "animate-spin")} />
        </span>
        <div className="col-start-2 row-start-1 flex min-w-0 flex-col gap-1">
          <p className="text-[17px] font-semibold">{summary.title}</p>
          {summary.sub && <p className="text-[13px] text-muted-foreground">{summary.sub}</p>}
          {summary.bar !== undefined && (
            <div aria-hidden className="mt-1 h-1 rounded-full bg-surface-raised">
              <div className="h-1 rounded-full bg-foreground/80 transition-[width] duration-1000" style={{ width: `${Math.round(summary.bar * 100)}%` }} />
            </div>
          )}
        </div>
        {update && (
          <div className="col-span-2 col-start-2 row-start-2 flex flex-wrap items-center gap-2 @min-[40rem]:col-span-1 @min-[40rem]:col-start-3 @min-[40rem]:row-start-1 @min-[40rem]:-mr-2">
            {changes && (
              <a
                href={changes}
                target="_blank"
                rel="noreferrer"
                className="-ml-2 inline-flex h-9 items-center gap-1 px-2 text-[13px] text-foreground/80 hover:text-foreground @min-[40rem]:ml-0"
              >
                変更を見る
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            )}
            <button type="button" className={cn(BUTTON_PRIMARY, "h-9 px-4 text-[13px]")} onClick={onUpdateAll}>
              すべて更新（{count}）
            </button>
          </div>
        )}
        {summary.check && (
          <button
            type="button"
            aria-label="今すぐ調べる"
            title="今すぐ調べる"
            className={cn(ICON_BUTTON, "col-start-3 row-start-1 border border-border @min-[40rem]:col-start-4")}
            disabled={checking}
            onClick={checkLatest}
          >
            <RefreshCw aria-hidden className={cn("size-[15px]", checking && "animate-spin")} />
          </button>
        )}
      </div>
    </section>
  );
}

function SectionHeading({ title, add, disabled, onAdd }: { title: string; add?: string; disabled?: boolean; onAdd?: () => void }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h2 className={SECTION_HEADING}>{title}</h2>
      {add && (
        <button type="button" aria-label={add} title={add} disabled={disabled} className={ADD_BUTTON} onClick={onAdd}>
          <Plus aria-hidden className="size-[15px]" />
        </button>
      )}
    </div>
  );
}

/** A card's 「…」. Nothing when there is nothing to do to it. */
function CardMenu({ items }: { items: MenuItem[] }) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" aria-label="その他の操作" className={ICON_BUTTON}>
          <Ellipsis aria-hidden className="size-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU}>
          {items.map((item) => (
            <DropdownMenu.Item key={item.label} disabled={item.disabled} onSelect={item.onSelect} className={cn(MENU_ITEM, item.danger && "text-red-400")}>
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The mark at the right of a card. */
function MarkView({ mark }: { mark: Mark | undefined }) {
  if (!mark) return null;
  switch (mark.kind) {
    case "busy":
      return <LoaderCircle role="img" aria-label={mark.label} className="size-4 shrink-0 animate-spin text-muted-foreground" />;
    case "waiting":
      return <span className="shrink-0 text-xs text-muted-foreground">待っています</span>;
    case "to":
      return <span className="shrink-0 font-mono text-xs text-emerald-300">→ {mark.version}</span>;
    case "done":
      return <Check role="img" aria-label="更新しました" className="size-4 shrink-0 text-emerald-300" />;
    case "warn":
      return <TriangleAlert role="img" aria-label="自動で戻しました" className="size-4 shrink-0 text-amber-400" />;
    case "failed":
      return <CircleX role="img" aria-label="更新できませんでした" className="size-4 shrink-0 text-red-400" />;
  }
}

function CardHeader({ icon: Icon, name, sub, mark, items }: { icon: LucideIcon; name: string; sub: ReactNode; mark?: Mark; items: MenuItem[] }) {
  return (
    <div className="flex min-h-[60px] items-center gap-3 py-2.5 pr-2.5 pl-4">
      <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{name}</p>
        <div className="text-xs text-muted-foreground">{sub}</div>
      </div>
      <MarkView mark={mark} />
      <CardMenu items={items} />
    </div>
  );
}

const NOTE_TONE: Record<CardNote["tone"], string> = { muted: "text-muted-foreground", warn: "text-amber-400", error: "text-red-400" };

/** What a card says when something is to be done about it. */
function Notes({ notes }: { notes: CardNote[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 px-4 pb-3.5 break-words sm:pl-12">
      {notes.map((n, i) => (
        <div key={i}>
          <p className={cn("text-xs", NOTE_TONE[n.tone])}>{n.text}</p>
          {n.detail && <p className="mt-1 font-mono text-[11px] text-muted-foreground">{n.detail}</p>}
          {n.command && <CommandLine command={n.command} />}
        </div>
      ))}
    </div>
  );
}

/** The Gasho server's card, or gasho-web's. */
function PartCard({ icon, name, sub, mark, items, notes }: { icon: LucideIcon; name: string; sub: string; mark?: Mark; items: MenuItem[]; notes: CardNote[] }) {
  return (
    <article aria-label={name} className={CARD}>
      <CardHeader icon={icon} name={name} sub={<span className="font-mono">{sub}</span>} mark={mark} items={items} />
      <Notes notes={notes} />
    </article>
  );
}

function StatusLine({ connected, text }: { connected: boolean; text: ReactNode }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", connected ? "bg-emerald-400" : "bg-neutral-600")} />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

const AGENT_DOT = { ok: "bg-emerald-400", problem: "bg-amber-400", absent: "bg-neutral-600" } as const;

/** A working server's card: whether it is connected, its gasho-daemon, and its agents, a line each. */
function MachineCard({ machine: m, now, mark, notes, items }: { machine: MachineInfo; now: number; mark?: Mark; notes: CardNote[]; items: MenuItem[] }) {
  const { server } = useAppState();
  const lines = agentLines(m, server);
  const version = m.daemonVersion ? <span className="font-mono">gasho-daemon {m.daemonVersion}</span> : "バージョンは不明";
  return (
    <article aria-label={m.name} className={CARD}>
      <CardHeader
        icon={Monitor}
        name={m.name}
        sub={
          <StatusLine
            connected={m.connected}
            text={
              <>
                {m.connected ? "接続中" : `オフライン・${relativeTime(m.lastSeen, now)}`}・{version}
              </>
            }
          />
        }
        mark={mark}
        items={items}
      />
      <Notes notes={notes} />
      {lines.length > 0 && (
        <ul aria-label="エージェント">
          {lines.map((a) => (
            <li key={`${a.agent}/${a.state}`} className="border-t border-border/60 px-4 py-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px]">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", AGENT_DOT[a.state])} />
                <span className="text-foreground/90">{a.name}</span>
                {a.version && <span className="font-mono text-xs text-muted-foreground">{a.version}</span>}
                {a.note && <span className={cn("ml-auto min-w-0 text-right text-xs", a.state === "problem" ? "text-amber-400" : "text-muted-foreground")}>{a.note}</span>}
              </div>
              {a.command && (
                <div className="pl-4">
                  <CommandLine command={a.command} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

const SENJU_DOT = { ready: "bg-emerald-400", offline: "bg-neutral-600", stopped: "bg-red-400", needsHuman: "bg-amber-400" } as const;

/**
 * A Senju's card: whether it is connected, stopped or waits for the person (its words), the session that operates it,
 * and its policy, which the Gasho server keeps and tells every browser and gasho-daemon again once changed.
 */
function SenjuCard({ senju: s, now, machines, items }: { senju: SenjuInfo; now: number; machines: MachineInfo[]; items: MenuItem[] }) {
  const state = senjuState(s);
  const policy = policyOf(s);
  const [sending, setSending] = useState<SenjuPolicy>();
  const [error, setError] = useState<string>();
  const parts = [
    state === "offline" ? `オフライン・${relativeTime(s.lastSeen, now)}` : STATE_TEXT[state],
    ...(s.platform && PLATFORM_TEXT[s.platform] ? [PLATFORM_TEXT[s.platform]] : []),
  ];
  const choose = async (p: SenjuPolicy) => {
    if (p === policy || sending) return;
    setSending(p);
    setError(undefined);
    const res = await setSenjuPolicy(s.id, p);
    setSending(undefined);
    if (!res.ok) setError(res.error ?? "変えられませんでした。");
  };
  const notes: CardNote[] = [
    ...(state === "stopped" ? [{ tone: "warn" as const, text: "止めるスイッチが入っています。画面の道具の呼び出しはすべて断り、許可も消えました。" }] : []),
    ...(s.connected && s.needsHuman ? [{ tone: "warn" as const, text: s.needsHuman }] : []),
  ];
  return (
    <article aria-label={s.name} className={CARD}>
      <CardHeader
        icon={MonitorSmartphone}
        name={s.name}
        sub={
          <p className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", SENJU_DOT[state])} />
            <span className="min-w-0">
              {parts.join("・")}
              {s.version && (
                <>
                  ・<span className="font-mono">gasho-senju {s.version}</span>
                </>
              )}
            </span>
          </p>
        }
        items={items}
      />
      <Notes notes={notes} />
      {s.operator && (
        <p className="border-t border-border/60 px-4 py-2 text-[13px] text-muted-foreground">
          操作しているセッション：<span className="text-foreground/90">{screenSessionName(s.operator, machines)}</span>
        </p>
      )}
      <fieldset className="border-t border-border/60 px-4 pt-2.5 pb-3.5">
        <legend className="sr-only">セッションに許すこと</legend>
        <p aria-hidden className="mb-2 text-xs text-muted-foreground">
          セッションに許すこと
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {POLICIES.map((p) => (
            <label
              key={p.id}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2 has-[:checked]:border-primary/70 has-[:checked]:bg-primary/[0.06] has-[:disabled]:cursor-default has-[:disabled]:opacity-60"
            >
              <input
                type="radio"
                name={`policy-${s.id}`}
                value={p.id}
                checked={(sending ?? policy) === p.id}
                disabled={sending !== undefined}
                onChange={() => void choose(p.id)}
                className="mt-1 accent-primary"
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium">
                  {p.label}
                  {p.id === "ask" && <span className="ml-1.5 text-xs font-normal text-muted-foreground">既定</span>}
                </span>
                <span className="block text-xs text-muted-foreground">{p.note}</span>
              </span>
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-400">
            {error}
          </p>
        )}
      </fieldset>
    </article>
  );
}

/** 「すべて更新」's dialog: what it updates, in its order, each with its changes, and how the run goes, in a line. */
function ConfirmAll({ updates, onClose }: { updates: DeviceUpdates; onClose: () => void }) {
  const { latest, server } = useAppState();
  const back = useFocusBack();
  const { updatable, hubTo, webTo, webInfo } = updates;
  const rows: { id: string; icon: LucideIcon; name: string; from?: string; to: string; href?: string }[] = [
    ...updatable.map((m) => {
      const to = updateTo(m, latest) ?? "";
      return { id: m.id, icon: Monitor, name: m.name, from: m.daemonVersion, to, href: m.daemonVersion ? changesUrl(m.daemonVersion, to) : undefined };
    }),
    ...(hubTo && server ? [{ id: HUB_ITEM, icon: Server, name: "Gasho サーバー", from: server.version, to: hubTo, href: hubChangesUrl(server.version, hubTo) }] : []),
    ...(webTo && webInfo ? [{ id: WEB_ITEM, icon: Globe, name: "Web", from: webInfo.version, to: webTo, href: webChangesUrl(webInfo.version, webTo) }] : []),
  ];
  const targets = new Set(rows.map((r) => r.to));
  const title = targets.size === 1 ? `${rows.length} つを ${rows[0]?.to} に更新しますか？` : `${rows.length} つを更新しますか？`;
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={DIALOG_OVERLAY} />
        <AlertDialog.Content className={DIALOG_PANEL} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          <AlertDialog.Title className="text-base font-semibold tracking-tight">{title}</AlertDialog.Title>
          <ul aria-label="更新するもの" className="mt-3.5 divide-y divide-border rounded-xl border border-border bg-background">
            {rows.map((r) => {
              const versions = r.from ? `${r.from} → ${r.to}` : r.to;
              return (
                <li key={r.id} className="flex min-w-0 items-center gap-2.5 px-3.5 py-2.5">
                  <r.icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-[13px]">{r.name}</span>
                  {r.href ? (
                    <a href={r.href} target="_blank" rel="noreferrer" title="変更を GitHub で見る" className="shrink-0 font-mono text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                      {versions}
                    </a>
                  ) : (
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{versions}</span>
                  )}
                </li>
              );
            })}
          </ul>
          <AlertDialog.Description className="mt-3.5 text-[13px] text-muted-foreground">
            上から順に更新します。セッションは止まりません。この画面を離れると、残りは更新しません。
          </AlertDialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <button type="button" className={BUTTON_SECONDARY}>
                キャンセル
              </button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button type="button" className={BUTTON_PRIMARY} onClick={updates.runAll}>
                更新する
              </button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

const TAB = "flex-1 rounded-[9px] h-8 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:bg-surface-hover data-[state=active]:text-foreground";

/** The registration code, opened by a section's 「＋」, with what to do with it on a browser and on a working server. */
function RegisterDialog({ initial, onClose }: { initial: "browser" | "machine"; onClose: () => void }) {
  const back = useFocusBack();
  const [code, setCode] = useState<PairingCode>();
  const [error, setError] = useState<string>();
  const [tab, setTab] = useState(initial);
  const issue = () => {
    setError(undefined);
    createPairingCode().then(setCode, (e: unknown) => setError(errorText(e)));
  };
  // A code is issued as the dialog opens, once (not again when StrictMode runs the effect twice).
  const issued = useRef(false);
  useEffect(() => {
    if (issued.current) return;
    issued.current = true;
    issue();
  }, []);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content aria-describedby={undefined} className={DIALOG_PANEL} onOpenAutoFocus={back.opened} onCloseAutoFocus={back.closed}>
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="text-base font-semibold tracking-tight">
              端末を登録
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="閉じる" className={ICON_BUTTON}>
                <X aria-hidden className="size-[18px]" />
              </button>
            </Dialog.Close>
          </div>
          {error ? (
            <div className="mt-4 space-y-3">
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
              <button type="button" className={BUTTON_SECONDARY} onClick={issue}>
                コードを発行
              </button>
            </div>
          ) : !code ? (
            <p className="mt-4 text-sm text-muted-foreground">コードを発行しています…</p>
          ) : (
            <div className="mt-4 flex flex-col gap-4">
              <CodeLine code={code} onAgain={issue} />
              <Tabs.Root value={tab} onValueChange={(v) => setTab(v === "browser" ? "browser" : "machine")} className="flex flex-col gap-3">
                <Tabs.List aria-label="登録するもの" className="flex gap-0.5 rounded-xl border border-border bg-surface-raised/50 p-1">
                  <Tabs.Trigger value="browser" className={TAB}>
                    ブラウザ
                  </Tabs.Trigger>
                  <Tabs.Trigger value="machine" className={TAB}>
                    working server
                  </Tabs.Trigger>
                </Tabs.List>
                <Tabs.Content value="browser" className="text-[13px] text-muted-foreground outline-none">
                  新しい端末で Gasho を開き、このコードを入力します。
                </Tabs.Content>
                <Tabs.Content value="machine" className="outline-none">
                  <p className="text-[13px] text-muted-foreground">そのマシンで、このコマンドを実行します。</p>
                  <CommandLine command={pairCommand(code.code)} />
                </Tabs.Content>
              </Tabs.Root>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** How long the copy button shows its check after a copy. */
const COPIED_MS = 2000;

/** The code and the time it has left, counted down every second (apart, so that the dialog is not drawn every second). */
function CodeLine({ code, onAgain }: { code: PairingCode; onAgain: () => void }) {
  const now = useNow(1000);
  const left = Math.max(0, Math.round((code.expiresAt - now) / 1000));
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => void copyToClipboard(code.code).then((ok) => ok && setCopied(true));
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="flex items-center gap-1">
        <button
          type="button"
          title="コピー"
          onClick={copy}
          className="font-mono text-3xl tracking-[0.2em] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {code.code}
        </button>
        <button type="button" aria-label="登録コードをコピー" title="登録コードをコピー" className={ICON_BUTTON} onClick={copy}>
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        </button>
        <span role="status" className="sr-only">
          {copied ? "コピーしました" : ""}
        </span>
      </span>
      {left > 0 ? (
        <span className="text-xs whitespace-nowrap text-muted-foreground">
          あと {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </span>
      ) : (
        <span className="flex items-center gap-2 text-xs whitespace-nowrap">
          <span className="text-red-400">期限切れ</span>
          <button type="button" className="text-foreground underline-offset-2 hover:underline" onClick={onAgain}>
            新しいコードを発行
          </button>
        </span>
      )}
    </div>
  );
}
