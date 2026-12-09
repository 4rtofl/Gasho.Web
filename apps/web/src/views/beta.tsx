// The 「Beta 機能」 screen (4rtofl/Gasho.Epic#262), opened from the sidebar on the Beta channel: a card for each Beta
// feature on trial (what it is, its state, a switch to turn it On or Off for every device, the parts it needs and those
// that are not there, its Issues), and below them the features whose trial is over, with what became of them and why.
// The Gasho server keeps the list and the On/Off, and decides whether each is enabled (docs/beta-features.md of
// 4rtofl/Gasho.Hub).
import { FlaskConical, RotateCcw } from "lucide-react";
import { useState } from "react";
import type { BetaConcluded, BetaFeature } from "@gasho/protocol";
import { Switch } from "@/components/ui/switch";
import { issueUrl, missingText, RESULT_NAMES, requiresText, STATUS_NAMES } from "@/lib/beta";
import { hrefOf } from "@/lib/route";
import { setBetaFeature, useAppSelector, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";

const CARD = "space-y-2 rounded-2xl border border-border bg-surface/40 p-4 break-words";
const NOTE = "rounded-2xl border border-border bg-surface/40 p-4 text-sm text-muted-foreground";
const CHIP = "rounded-full border border-border px-1.5 py-px text-[11px] font-normal text-muted-foreground";
const BUTTON = "inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs hover:border-border-hover disabled:opacity-50";
const LINK = "underline underline-offset-2 hover:text-foreground";

export function BetaView() {
  const { beta, synced, connected } = useAppSelector((s) => ({ beta: s.beta, synced: s.synced, connected: s.connected }));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">Beta 機能</h1>
        <p className="text-sm text-muted-foreground">
          試している機能です。On/Off は、すべての端末で同じになります。使ってみてから、正規版にするか、プラグインにするか、廃止するかを決めます。
        </p>
      </div>
      <HelloBeta />
      {!synced ? (
        <p className={NOTE}>読み込み中…</p>
      ) : !beta ? (
        <p className={NOTE}>この Gasho サーバーは、Beta 機能に対応していません。Gasho サーバーを更新してください。</p>
      ) : beta.channel !== "beta" ? (
        <p className={NOTE}>Stable チャネルでは、Beta 機能はすべて Off です。</p>
      ) : (
        <>
          <section aria-labelledby="beta-features" className="space-y-3">
            <h2 id="beta-features" className="text-sm font-medium">
              試している機能
            </h2>
            {beta.features.length === 0 ? (
              <p className={NOTE}>今は、試している機能はありません。</p>
            ) : (
              <ul className="space-y-3">
                {beta.features.map((f) => (
                  <FeatureCard key={f.id} feature={f} connected={connected} />
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="beta-concluded" className="space-y-3">
            <h2 id="beta-concluded" className="text-sm font-medium">
              判定を終えた機能
            </h2>
            {beta.concluded.length === 0 ? (
              <p className={NOTE}>まだありません。</p>
            ) : (
              <ul className="space-y-3">
                {beta.concluded.map((c) => (
                  <ConcludedCard key={c.id} feature={c} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** The Beta feature to try them with (hello): a word at the top of this screen while it is enabled. */
function HelloBeta() {
  if (!useBetaFeature("hello")) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-3 text-sm text-sky-200">
      <FlaskConical className="size-4 shrink-0" />
      Beta 機能の試しが On です。この一言は、Beta 機能が届いているしるしです。
    </p>
  );
}

/** Links to the Issue it came from and the one where it is judged. */
function Issues({ epic, judge }: { epic: string; judge?: string }) {
  const link = (label: string, issue: string) => {
    const url = issueUrl(issue);
    return (
      <span>
        {label}：
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className={LINK}>
            {issue}
          </a>
        ) : (
          issue
        )}
      </span>
    );
  };
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {link("元の Issue", epic)}
      {judge ? link("判定の Issue", judge) : <span>判定の Issue：まだありません</span>}
    </p>
  );
}

function FeatureCard({ feature: f, connected }: { feature: BetaFeature; connected: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = async (on: boolean | null) => {
    setBusy(true);
    setError(undefined);
    const r = await setBetaFeature(f.id, on);
    setBusy(false);
    if (!r.ok) setError(r.error ?? "変えられませんでした。");
  };
  const requires = requiresText(f);
  const state = f.enabled ? "有効" : !f.on ? "Off" : f.missing.length > 0 ? "部品が足りないので、有効になっていません" : "有効になっていません";
  return (
    <li className={CARD} aria-label={f.name}>
      {/* The switch stays at the top right, below the text only on a phone. */}
      <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
        <div className="min-w-0 sm:flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <FlaskConical className="size-4 text-muted-foreground" />
            {f.name}
            <span className={CHIP}>{STATUS_NAMES[f.status]}</span>
            <span className={cn("text-xs font-normal", f.enabled ? "text-emerald-400" : f.on && f.missing.length > 0 ? "text-amber-400" : "text-muted-foreground")}>
              {state}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{f.description}</p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">{f.id}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {f.chosen && (
            <button type="button" className={BUTTON} disabled={busy || !connected} onClick={() => void set(null)} title={`既定は ${f.default ? "On" : "Off"}`}>
              <RotateCcw className="size-3.5" />
              既定に戻す
            </button>
          )}
          <Switch
            checked={f.on}
            disabled={busy || !connected}
            onCheckedChange={(on) => void set(on)}
            aria-label={`${f.name} を On にする`}
            title={f.on ? "On" : "Off"}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">要る部品：{requires.length > 0 ? requires.join("、") : "なし"}</p>
      {f.missing.length > 0 && (
        <ul aria-label="足りない部品" className="space-y-0.5 text-xs text-amber-400">
          {f.missing.map((m) => (
            <li key={`${m.part}\u0000${m.machine ?? ""}\u0000${m.reason}`}>{missingText(m)}</li>
          ))}
        </ul>
      )}
      <Issues epic={f.epic} judge={f.judge} />
      {error && <p className="text-xs text-red-400">{error}</p>}
    </li>
  );
}

function ConcludedCard({ feature: c }: { feature: BetaConcluded }) {
  return (
    <li className={CARD} aria-label={c.name}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
        {c.name}
        <span className={CHIP}>{RESULT_NAMES[c.result]}</span>
      </p>
      <p className="text-xs text-muted-foreground">{c.description}</p>
      <p className="text-xs">理由：{c.reason}</p>
      {c.result === "plugin" && c.plugin && (
        <p className="text-xs text-muted-foreground">
          プラグイン <span className="font-mono">{c.plugin}</span> として使えます。
          <a href={hrefOf({ name: "plugins" })} className={LINK}>
            プラグインの画面を開く
          </a>
        </p>
      )}
      <Issues epic={c.epic} judge={c.judge} />
    </li>
  );
}
