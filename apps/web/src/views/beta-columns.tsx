// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 「Beta 機能」 screen (4rtofl/Gasho.Epic#262, #659), opened from the sidebar on the Beta channel: the features in a
// list, a row each with its name and a switch, to be searched by name or id, beside the detail of the one picked
// (#/beta/<id>; on a computer the first while none is). A row is marked only when the feature needs a part that is not there, or is being
// improved (改善中). On a phone the list is the first screen, and a row opens its detail, which goes back to it with
// 「Beta 機能」. The Gasho server keeps the list and the On/Off, and decides whether each is enabled
// (docs/beta-features.md of 4rtofl/Gasho.Hub); the features whose trial is over (concluded) are not shown. The screen
// says so when the Gasho server has no Beta features, is on Stable, or lists none.
import { motion } from "framer-motion";
import { ChevronLeft, FlaskConical, RotateCcw, TriangleAlert } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { BetaFeature } from "@gasho/protocol";
import { Badge } from "@/components/ui/badge";
import { IOSSearchBar } from "@/components/ui/ios-search-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { StretchSwitch } from "@/components/ui/stretch-switch";
import { findFeatures, issueUrl, missingText, requiresText } from "@/lib/beta";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { motionTransitions } from "@/lib/motion-tokens";
import { go, useRoute } from "@/lib/route";
import { setBetaFeature, useAppSelector } from "@/lib/store";
import { cn } from "@/lib/utils";

const LINK = "text-[#d4d4d4] underline underline-offset-2 hover:text-foreground";
const NOTE = "rounded-[10px] border border-white/10 bg-[#111111] p-4 text-sm text-muted-foreground";

/** What the detail says of a feature's state, under its name. */
function stateText(f: BetaFeature): string {
  if (f.enabled) return "有効";
  if (!f.on) return "Off";
  return f.missing.length > 0 ? "部品が足りないので、有効になっていません" : "有効になっていません";
}

/** A switch that could not change, and what the Gasho server said. */
type Failure = { id: string; text: string };

export function BetaColumnsView() {
  const { beta, synced, connected } = useAppSelector((s) => ({ beta: s.beta, synced: s.synced, connected: s.connected }));
  const route = useRoute();
  const desktop = useMediaQuery(DESKTOP);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<Failure>();

  const features = beta?.channel === "beta" ? beta.features : [];
  const asked = route.name === "beta" ? route.feature : undefined;
  const picked = features.find((f) => f.id === asked) ?? (desktop ? features[0] : undefined);
  const found = findFeatures(features, query);
  // A feature searched out of the list takes its detail with it.
  const shown = picked && found.includes(picked) ? picked : undefined;
  const phoneDetail = !desktop && picked !== undefined;

  // The list and a detail are one page (pageOf), so a row picked on a computer leaves the list where it was scrolled. On
  // a phone they are two screens, each starting at its top.
  const root = useRef<HTMLDivElement>(null);
  const phoneScreen = desktop ? undefined : phoneDetail ? picked.id : "";
  useLayoutEffect(() => {
    const main = root.current?.closest("main");
    if (main && phoneScreen !== undefined) main.scrollTop = 0;
  }, [phoneScreen]);

  const set = async (id: string, on: boolean | null) => {
    setBusy((b) => new Set(b).add(id));
    setFailure(undefined);
    const r = await setBetaFeature(id, on);
    setBusy((b) => {
      const rest = new Set(b);
      rest.delete(id);
      return rest;
    });
    if (!r.ok) setFailure({ id, text: r.error ?? "変えられませんでした。" });
  };
  const controls = (f: BetaFeature) => ({
    disabled: !connected || busy.has(f.id),
    error: failure?.id === f.id ? failure.text : undefined,
    toggle: (on: boolean) => {
      // On a computer the detail follows the switch pressed, to show what it says if it could not change.
      if (desktop && f.id !== picked?.id) go({ name: "beta", feature: f.id }, { replace: true });
      void set(f.id, on);
    },
    reset: () => void set(f.id, null),
  });

  let body;
  if (!synced) body = <Loading />;
  else if (!beta) body = <p className={NOTE}>この Gasho サーバーは、Beta 機能に対応していません。Gasho サーバーを更新してください。</p>;
  else if (beta.channel !== "beta") body = <p className={NOTE}>Stable チャネルでは、Beta 機能はすべて Off です。</p>;
  else if (features.length === 0) body = <p className={NOTE}>今は、機能はありません。</p>;
  else if (phoneDetail) body = <Detail feature={picked} phone {...controls(picked)} />;
  else {
    const list = (
      <div className={cn("flex min-w-0 flex-col", desktop && "border-r border-white/[0.08]")}>
        <div className={desktop ? "p-2.5" : "pb-1.5"}>
          <IOSSearchBar value={query} onChange={setQuery} placeholder="名前や ID で探す" className={cn("rounded-lg px-2.5", desktop ? "h-[30px]" : "h-9")} />
        </div>
        <ul aria-label="機能" className={cn("flex flex-col", desktop && "px-1.5 pb-2")}>
          {found.map((f) => (
            <Row key={f.id} feature={f} lit={desktop && f.id === picked?.id} desktop={desktop} {...controls(f)} />
          ))}
        </ul>
        {found.length === 0 && <p className="px-2 py-4 text-[12.5px] text-muted-foreground">当てはまる機能はありません。</p>}
      </div>
    );
    body = desktop ? (
      <div className="grid grid-cols-[minmax(240px,340px)_minmax(0,1fr)] rounded-[10px] border border-white/10 bg-[#111111]">
        {list}
        <div className="sticky top-0 min-w-0 self-start px-8 pt-7 pb-8">{shown && <Detail feature={shown} {...controls(shown)} />}</div>
      </div>
    ) : (
      list
    );
  }

  return (
    <div ref={root} className={cn("mx-auto flex max-w-[1120px] flex-col gap-3.5 px-4 pb-6 md:px-6 md:pt-7 md:pb-10", phoneDetail ? "pt-1" : "pt-4")}>
      {!phoneDetail && (
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Beta 機能</h1>
          {synced && features.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {features.length} 件のうち {features.filter((f) => f.enabled).length} 件が有効
            </span>
          )}
        </div>
      )}
      {body}
    </div>
  );
}

interface Controls {
  disabled: boolean;
  /** What the Gasho server said when its switch or 「既定に戻す」 could not change it. */
  error?: string;
  toggle: (on: boolean) => void;
  reset: () => void;
}

function Row({ feature: f, lit, desktop, disabled, error, toggle }: Controls & { feature: BetaFeature; lit: boolean; desktop: boolean }) {
  const missing = f.missing.length > 0;
  return (
    <li className={cn("relative flex items-center", desktop ? "min-h-[34px] rounded-md" : "min-h-[50px] border-b border-white/[0.07]")}>
      {lit && <motion.span layoutId="beta-row" transition={motionTransitions.springSmooth} className="absolute inset-0 rounded-md bg-[#2f6fde]" />}
      <button
        type="button"
        aria-current={lit ? "true" : undefined}
        // A phone goes back to the list from the detail; a computer only changes the detail.
        onClick={() => go({ name: "beta", feature: f.id }, { replace: desktop })}
        className={cn(
          "relative flex min-w-0 flex-1 cursor-default items-center gap-2 self-stretch rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          desktop ? "pl-2" : "py-2",
        )}
      >
        {missing ? (
          <TriangleAlert role="img" aria-label="部品が足りない" className="size-3.5 shrink-0 text-amber-400" />
        ) : (
          <FlaskConical aria-hidden className={cn("size-3.5 shrink-0", lit ? "text-white/85" : "text-muted-foreground")} />
        )}
        <span className="min-w-0">
          <span
            className={cn(
              "block leading-[1.4]",
              desktop ? "truncate text-[13px]" : "text-sm",
              lit ? "text-white" : f.on ? "text-foreground" : "text-[#8a8a8a]",
            )}
          >
            {f.name}
          </span>
          {!desktop && error && <span className="block text-xs text-red-400">{error}</span>}
        </span>
        {f.status === "iterate" && <Iterate lit={lit} />}
      </button>
      <StretchSwitch
        size="sm"
        checked={f.on}
        disabled={disabled}
        onCheckedChange={toggle}
        aria-label={`${f.name} を On にする`}
        className={cn("relative w-[52px] self-stretch", desktop ? "min-h-[34px]" : "min-h-[50px] justify-end")}
      />
    </li>
  );
}

/** 「改善中」: the only state a row shows in words, as all the others are on trial. */
function Iterate({ lit = false }: { lit?: boolean }) {
  return (
    <Badge
      variant="outline"
      className={cn("h-auto shrink-0 px-1.5 py-px text-[10.5px] font-normal", lit ? "dark:border-white/50 dark:text-white/85" : "dark:border-white/20 dark:text-muted-foreground")}
    >
      改善中
    </Badge>
  );
}

function Detail({ feature: f, phone = false, disabled, error, toggle, reset }: Controls & { feature: BetaFeature; phone?: boolean }) {
  const requires = requiresText(f);
  const epic = issueUrl(f.epic);
  const judge = f.judge ? issueUrl(f.judge) : undefined;
  const cell = "border-t border-white/[0.08] py-2";
  return (
    <section aria-label={f.name} className="flex min-w-0 flex-col gap-5">
      {phone && (
        <button
          type="button"
          onClick={() => go({ name: "beta" })}
          className="-mb-2 flex h-11 items-center gap-0.5 self-start pr-2 text-sm text-[#d4d4d4] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronLeft aria-hidden className="size-[18px]" />
          Beta 機能
        </button>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-white/[0.08] bg-[#1c1c1c]">
            <FlaskConical className="size-[22px] text-[#c4c4c4]" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h2 className="text-[17px] leading-[1.4] font-semibold">{f.name}</h2>
            <p className={cn("mt-0.5 flex flex-wrap items-center gap-2 text-xs", f.on && !f.enabled && f.missing.length > 0 ? "text-amber-400" : "text-muted-foreground")}>
              <span>{stateText(f)}</span>
              {f.status === "iterate" && <Iterate />}
            </p>
            {error && (
              <p role="alert" className="mt-1 text-xs text-red-400">
                {error}
              </p>
            )}
          </div>
        </div>
        <StretchSwitch checked={f.on} disabled={disabled} onCheckedChange={toggle} aria-label={`${f.name} を On にする`} className="h-11 px-1">
          <span className="text-xs text-muted-foreground">{f.on ? "On" : "Off"}</span>
        </StretchSwitch>
      </div>

      <p className="max-w-[640px] text-[13.5px] leading-[1.75] text-[#c4c4c4]">{f.description}</p>

      {f.missing.length > 0 && (
        <ul aria-label="足りない部品" className="flex flex-col gap-1">
          {f.missing.map((m) => (
            <li key={`${m.part}\u0000${m.machine ?? ""}\u0000${m.reason}`} className="flex items-start gap-2 text-[12.5px] leading-[1.6] text-amber-400">
              <TriangleAlert aria-hidden className="mt-[3px] size-3.5 shrink-0" />
              {missingText(m)}
            </li>
          ))}
        </ul>
      )}

      <div className="max-w-[640px]">
        <h3 className="mb-1.5 text-[11px] font-medium text-[#8a8a8a]">情報</h3>
        <dl className={cn("grid text-[12.5px]", phone ? "grid-cols-[92px_minmax(0,1fr)]" : "grid-cols-[120px_minmax(0,1fr)]", "[&>*:nth-last-child(-n+2)]:border-b")}>
          <dt className={cn(cell, "text-muted-foreground")}>ID</dt>
          <dd className={cn(cell, "font-mono text-xs [overflow-wrap:anywhere]")}>{f.id}</dd>
          <dt className={cn(cell, "text-muted-foreground")}>要る部品</dt>
          <dd className={cell}>{requires.length > 0 ? requires.join("、") : "なし"}</dd>
          <dt className={cn(cell, "text-muted-foreground")}>既定</dt>
          <dd className={cell}>{f.default ? "On" : "Off"}</dd>
          <dt className={cn(cell, "text-muted-foreground")}>元の Issue</dt>
          <dd className={cell}>
            {epic ? (
              <a href={epic} target="_blank" rel="noreferrer" className={LINK}>
                {f.epic}
              </a>
            ) : (
              f.epic
            )}
          </dd>
          <dt className={cn(cell, "text-muted-foreground")}>判定の Issue</dt>
          <dd className={cn(cell, !f.judge && "text-muted-foreground")}>
            {!f.judge ? (
              "まだありません"
            ) : judge ? (
              <a href={judge} target="_blank" rel="noreferrer" className={LINK}>
                {f.judge}
              </a>
            ) : (
              f.judge
            )}
          </dd>
        </dl>
      </div>

      {f.chosen && (
        <button
          type="button"
          disabled={disabled}
          onClick={reset}
          className="inline-flex h-8 items-center gap-1.5 self-start rounded-[7px] border border-white/[0.12] px-3 text-xs text-foreground outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw aria-hidden className="size-[13px]" />
          既定（{f.default ? "On" : "Off"}）に戻す
        </button>
      )}
    </section>
  );
}

/** While the screen does not know the features yet: the shape of the list and of a detail. */
function Loading() {
  const widths = ["62%", "78%", "54%", "70%", "66%", "82%", "58%", "74%", "64%", "50%"];
  return (
    <div role="status" aria-label="読み込み中" className="flex flex-col rounded-[10px] border-white/10 md:grid md:bg-[#111111] md:grid-cols-[minmax(240px,340px)_minmax(0,1fr)] md:border">
      <div className="flex flex-col gap-1 p-2.5 md:border-r md:border-white/[0.08]">
        <Skeleton className="mb-1.5 h-[30px] rounded-[7px]" />
        {widths.map((w) => (
          <div key={w} className="flex h-[30px] items-center gap-2.5 px-2">
            <Skeleton className="size-3.5 shrink-0 rounded" />
            <Skeleton className="h-2.5 rounded-full" style={{ width: w }} />
          </div>
        ))}
      </div>
      <div className="hidden flex-col gap-3.5 px-8 py-7 md:flex">
        <div className="flex items-center gap-3.5">
          <Skeleton className="size-11 shrink-0 rounded-[10px]" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-[46%] rounded-full" />
            <Skeleton className="h-2.5 w-[14%] rounded-full" />
          </div>
        </div>
        <Skeleton className="mt-2.5 h-2.5 w-[88%] rounded-full" />
        <Skeleton className="h-2.5 w-[80%] rounded-full" />
        <Skeleton className="h-2.5 w-[56%] rounded-full" />
      </div>
    </div>
  );
}
