// The 「自動処理」 screen (4rtofl/Gasho.Epic#251), opened from the sidebar while the Beta feature github-automations is
// enabled: the automations of each working server (made in a conversation with `gasho-daemon automation`), a switch to
// pause or resume each, and what they started or let pass. gasho-daemon keeps them and runs them (docs/automations.md of
// 4rtofl/Gasho.Hub); this screen only shows them and pauses them.
import { Bot, Globe } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Automation, AutomationRun, MachineInfo } from "@gasho/protocol";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { conditionTexts, eventText, folderText, skipText, triggerText } from "@/lib/automations";
import { betaEnabled, GITHUB_AUTOMATIONS, REVIEW_REQUEST_AUTOMATIONS } from "@/lib/beta";
import { relativeTime } from "@/lib/format";
import { go } from "@/lib/route";
import { sendCommand, useAppSelector } from "@/lib/store";

const CARD = "space-y-2 rounded-2xl border border-border bg-surface/40 p-4 break-words";
const NOTE = "rounded-2xl border border-border bg-surface/40 p-4 text-sm text-muted-foreground";
const LINK = "underline underline-offset-2 hover:text-foreground";
/** The runs read from each working server. */
const RUNS = 100;

/** A working server whose gasho-daemon told its automations. */
const withAutomations = (machines: MachineInfo[]) => machines.filter((m): m is MachineInfo & { automations: Automation[] } => m.automations !== undefined);

export function AutomationsView() {
  const { enabled, requests, synced, all } = useAppSelector((s) => ({
    enabled: betaEnabled(s.beta, GITHUB_AUTOMATIONS),
    requests: betaEnabled(s.beta, REVIEW_REQUEST_AUTOMATIONS),
    synced: s.synced,
    all: s.machines,
  }));
  const machines = useMemo(() => withAutomations(all), [all]);
  const many = machines.length > 1;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <h1 className="text-xl font-semibold tracking-tight">自動処理</h1>
      {!synced ? (
        <p className={NOTE}>読み込み中…</p>
      ) : !enabled ? (
        <p className={NOTE}>Beta 機能「GitHub の出来事で起動する自動処理」が有効なときに使えます。</p>
      ) : (
        <>
          <section aria-labelledby="automations-list" className="space-y-3">
            <h2 id="automations-list" className="text-sm font-medium">
              一覧
            </h2>
            {machines.every((m) => m.automations.length === 0) ? (
              <p className={NOTE}>自動処理はありません。セッションで「PR にレビューが付いたら /auto-review-triage を流して」のように頼むと作られます。</p>
            ) : (
              <ul className="space-y-3">
                {machines.flatMap((m) => m.automations.map((a) => <AutomationCard key={`${m.id}/${a.id}`} machine={m} automation={a} showServer={many} requests={requests} />))}
              </ul>
            )}
          </section>
          <Runs machines={machines} />
        </>
      )}
    </div>
  );
}

/** `requests`: whether the Beta feature review-request-automations is enabled, without which one of a review requested starts nothing. */
function AutomationCard({ machine: m, automation: a, showServer, requests }: { machine: MachineInfo; automation: Automation; showServer: boolean; requests: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = async (enabled: boolean) => {
    setBusy(true);
    setError(undefined);
    const r = await sendCommand(m.id, { type: "automation.set", id: a.id, enabled });
    setBusy(false);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  const conditions = conditionTexts(a.trigger);
  return (
    <li className={CARD} aria-label={a.name}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <Bot className="size-4 text-muted-foreground" />
            {a.name}
            <Badge tone={a.enabled ? "success" : "neutral"} dot>
              {a.enabled ? "有効" : "停止中"}
            </Badge>
            {a.chrome && (
              <Badge tone="neutral" variant="outline" title="起動するセッションに Claude in Chrome が付きます">
                <Globe className="size-3" aria-hidden />
                Chrome つき
              </Badge>
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{triggerText(a.trigger)}</p>
          {conditions.length > 0 && <p className="text-xs text-muted-foreground">条件：{conditions.join("、")}</p>}
        </div>
        <Switch
          checked={a.enabled}
          disabled={busy || !m.connected}
          onCheckedChange={(on) => void set(on)}
          aria-label={`${a.name} を有効にする`}
          title={a.enabled ? "有効" : "停止中"}
        />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">フォルダー</dt>
        <dd className={a.folder.type === "path" ? "font-mono" : undefined}>{folderText(a)}</dd>
        <dt className="text-muted-foreground">送る文</dt>
        <dd>
          <pre className="font-mono whitespace-pre-wrap">{a.prompt}</pre>
        </dd>
        {showServer && (
          <>
            <dt className="text-muted-foreground">working server</dt>
            <dd>{m.name}</dd>
          </>
        )}
        <dt className="text-muted-foreground">最後に動いた</dt>
        <dd>{a.lastRunAt ? relativeTime(a.lastRunAt) : "まだありません"}</dd>
      </dl>
      {a.trigger.type === "reviewRequest" && !requests && (
        <p className="text-xs text-amber-400">Beta 機能「レビューの依頼で起動する自動処理」が有効でないので、起動しません。</p>
      )}
      {a.error && <p className="text-xs text-amber-400">{a.error}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </li>
  );
}

/** A run, its id made one of a kind among the working servers'. */
type RunRow = AutomationRun & { machine: MachineInfo };

/** What the automations started or let pass, the latest first, read again as one of them runs. */
function Runs({ machines }: { machines: (MachineInfo & { automations: Automation[] })[] }) {
  const [runs, setRuns] = useState<RunRow[]>();
  const [error, setError] = useState<string>();
  const asked = machines.filter((m) => m.connected && m.canAutomations);
  // A run changes an automation's lastRunAt: the runs are read again then.
  const changed = asked.map((m) => `${m.id}:${m.automations.map((a) => a.lastRunAt ?? 0).join(",")}`).join("|");
  useEffect(() => {
    let live = true;
    void Promise.all(asked.map(async (m) => ({ m, r: await sendCommand(m.id, { type: "automation.runs", limit: RUNS }) }))).then((answers) => {
      if (!live) return;
      setError(answers.find((x) => !x.r.ok)?.r.error);
      setRuns(answers.flatMap(({ m, r }) => (r.automationRuns ?? []).map((run) => ({ ...run, id: `${m.id}/${run.id}`, machine: m }))));
    });
    return () => {
      live = false;
    };
    // `changed` stands for `asked`.
  }, [changed]);
  const columns = useMemo<DataTableColumn<RunRow>[]>(
    () => [
      { key: "at", header: "時刻", width: "110px", accessor: (r) => r.at, cell: (r) => <span title={new Date(r.at).toLocaleString()}>{relativeTime(r.at)}</span> },
      { key: "name", header: "自動処理", primary: true, width: "minmax(0, 1fr)", accessor: (r) => r.name },
      {
        key: "event",
        header: "出来事",
        width: "minmax(0, 2fr)",
        sortable: false,
        cell: (r) =>
          r.event.url ? (
            <a href={r.event.url} target="_blank" rel="noreferrer" className={LINK}>
              {eventText(r.event)}
            </a>
          ) : (
            eventText(r.event)
          ),
      },
      { key: "result", header: "結果", width: "minmax(0, 2fr)", sortable: false, cell: (r) => <RunResult run={r} /> },
    ],
    [],
  );
  return (
    <section aria-labelledby="automations-runs" className="space-y-3">
      <h2 id="automations-runs" className="text-sm font-medium">
        記録
      </h2>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {runs ? (
        <DataTable
          rows={runs}
          columns={columns}
          defaultSort={{ key: "at", dir: "desc" }}
          selectable={false}
          searchPlaceholder="自動処理の名前や出来事で絞る"
          searchText={(r) => `${r.name} ${eventText(r.event)}`}
          cardBreakpoint={640}
          pageSize={20}
          ariaLabel="自動処理の記録"
          emptyState={<p className="text-sm text-muted-foreground">まだ記録はありません。</p>}
        />
      ) : (
        <p className="text-sm text-muted-foreground">読み込み中…</p>
      )}
    </section>
  );
}

/** The session a run started (a link while it is there), or why it started none. */
function RunResult({ run: r }: { run: RunRow }) {
  const skipped = skipText(r);
  const there = r.sessionId !== undefined && r.machine.sessions.some((s) => s.sessionId === r.sessionId);
  return (
    <div className="min-w-0 space-y-0.5 text-xs">
      {skipped ? (
        <p className="text-amber-400">{skipped}</p>
      ) : there && r.sessionId ? (
        <button type="button" className={LINK} onClick={() => go({ name: "session", machine: r.machine.id, sessionId: r.sessionId as string })}>
          セッションを開く
        </button>
      ) : (
        <p className="text-muted-foreground">終了したセッション</p>
      )}
      {r.error && <p className="text-muted-foreground">{r.error}</p>}
    </div>
  );
}
