// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The footer of a session's screen (4rtofl/Gasho.Legacy#298): one line at the bottom of the session's column with the
// connection to the Gasho server and this browser's name, the memory of the session's working server, the plugins'
// parts (P21), the session's context window, and the Claude.ai plan's usage limits. Pressing the context window or a
// limit opens the details, as the usage plugin's popover did. On a phone the line is short (numbers only), each item
// opens the details (with the memory), and what does not fit the width is left out. The footer keeps the iPhone's home
// indicator clear (its safe area), right under the chat box.
//
// A session shows the values of its own agent only (4rtofl/Gasho.Epic#55): the context window as Claude Code's status
// line or Codex's app-server reported it, the Claude.ai plan's limits in a session of Claude Code, and in a session of
// Codex the limits of the plan Codex uses (SessionInfo.codexLimits, 4rtofl/Gasho.Epic#56).
//
// The limits come from the status line of the working server's sessions (SessionInfo.limits) and from Claude Code's
// get_usage, which gasho-daemon reads when a browser asks (usage.get): every 5 minutes while the footer is on screen,
// every minute while the details are open. The newer of the two is shown; the models' weekly limits come only from
// get_usage. Where gasho-daemon reads each account's (4rtofl/Gasho.Epic#500), both
// are those of the session's own account: get_usage's read with it, and the status line of the sessions with it.
//
// A session of Antigravity shows the limits of its account's group of models that has the session's model, as agy
// usage tells them (the Beta feature antigravity-usage, 4rtofl/Gasho.Epic#1053), read as Claude Code's are.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Popover } from "radix-ui";
import type { ContextWindow, MachineInfo, MachineMemory, MachineUsage, PlanLimits, SessionInfo } from "@gasho/protocol";
import { MEMORY_LEVELS, memoryAmount, memoryLevel, memoryPercent } from "@/components/memory-meters";
import { accountStatusLineLimits, accountUsageOf, namedAccount, readsAccountUsage, readsAntigravityUsage, sessionAccount } from "@/lib/account-usage";
import { otherAccount } from "@/lib/accounts";
import { sessionAgent } from "@/lib/agents";
import { relativeTime } from "@/lib/format";
import { DESKTOP, useMediaQuery, usePageVisible } from "@/lib/media";
import { ANTIGRAVITY_USAGE } from "@/lib/beta";
import {
  antigravityRows,
  clampPercent,
  codexLimitRows,
  codexPlanName,
  footerRows,
  latestStatusLineLimits,
  limitsView,
  resetLabel,
  shortLabel,
  shortReset,
  shortTokens,
  shownPercent,
  tokens,
  toneOf,
  type LimitRow,
  type LimitsView,
  type Tone,
} from "@/lib/plan-usage";
import { sendToHub, useAppSelector, useBetaFeature } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { PluginSessionFooter } from "@/plugins/parts";

/** How old the limits read with get_usage may be while the footer is on screen, and while the details are open. */
export const FOOTER_MAX_AGE_MS = 5 * 60_000;
export const DETAILS_MAX_AGE_MS = 60_000;
/** How often the footer asks again (the Gasho server reads only what is older than the above). */
const ASK_EVERY_MS = 60_000;

const TONE_TEXT: Record<Tone, string> = {
  normal: "text-foreground",
  warn: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
};
const TONE_BAR: Record<Tone, string> = {
  normal: "bg-foreground/60",
  warn: "bg-amber-500",
  danger: "bg-red-500",
};

/** Whose usage usage.get reads: an account of Antigravity, or of Claude Code (none for its default). */
type Asked = { agent: "antigravity"; account: string | undefined } | { agent: "claude"; account: string | undefined };

/** usage.get's fields for the usage of `asked`: none for the default account of Claude Code. */
const askFor = (asked: Asked) =>
  asked.agent === "antigravity"
    ? { agent: asked.agent, ...(asked.account !== undefined ? { account: asked.account } : {}) }
    : asked.account !== undefined
      ? { agent: asked.agent, account: asked.account }
      : {};

/**
 * Asks the Gasho server to have the working server read its plan usage again when what is known is too old: while the
 * page is on screen, and sooner while the details are open. `asked`: the account to read it with, none when the
 * session's has none to read.
 */
function useUsageReads(machine: MachineInfo, asked: Asked | undefined, open: boolean): void {
  const visible = usePageVisible();
  const tick = useNow(ASK_EVERY_MS);
  const can = asked !== undefined && machine.connected && (asked.agent === "antigravity" || machine.canReadUsage === true);
  const fields = JSON.stringify(asked ? askFor(asked) : {});
  useEffect(() => {
    if (can && visible)
      sendToHub({ type: "usage.get", machine: machine.id, maxAgeMs: open ? DETAILS_MAX_AGE_MS : FOOTER_MAX_AGE_MS, ...(JSON.parse(fields) as ReturnType<typeof askFor>) });
  }, [can, visible, open, tick, machine.id, fields]);
}

/** The name of the model a session of Antigravity runs on, as agy names it (as its groups of models name it too). */
const agyModelName = (machine: MachineInfo, session: SessionInfo) =>
  session.model !== undefined ? (machine.agents?.antigravity?.models?.find((m) => m.id === session.model)?.name ?? session.model) : undefined;

/** The limits of the plan Codex uses, in a session of Codex. */
const codexLimitsOf = (session: SessionInfo) => (sessionAgent(session) === "codex" ? session.codexLimits : undefined);

/** The same limits, told again (each message of a session brings its limits anew). */
const sameLimits = (a: PlanLimits | undefined, b: PlanLimits | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export function SessionFooter({ machine, session }: { machine: MachineInfo; session: SessionInfo }) {
  // A session of an API connection (4rtofl/Gasho.Epic#715) has no Claude.ai plan to show the limits of.
  const api = otherAccount(machine, session)?.api !== undefined;
  const claude = sessionAgent(session) === "claude" && !api;
  const agyUsage = useBetaFeature(ANTIGRAVITY_USAGE);
  const agy = sessionAgent(session) === "antigravity" && readsAntigravityUsage(machine, agyUsage);
  // The limits of the session's own account, where they are read per account; else the working server's, as before.
  const perAccount = claude && readsAccountUsage(machine);
  const account = perAccount || agy ? sessionAccount(machine, session) : undefined;
  const named = namedAccount(machine, account);
  const { connected, me, memory, known } = useAppSelector((s) => ({
    connected: s.connected,
    me: s.me,
    memory: s.memory[machine.id],
    known: agy
      ? accountUsageOf(s.usage, s.accountUsage, machine, "antigravity", account)
      : perAccount
        ? accountUsageOf(s.usage, s.accountUsage, machine, "claude", account)
        : s.usage[machine.id],
  }));
  const phone = !useMediaQuery(DESKTOP);
  const now = useNow(30_000);
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const asked: Asked | undefined = agy ? { agent: "antigravity", account } : claude ? { agent: "claude", account: named } : undefined;
  useUsageReads(machine, asked, open);

  // From the working server as the store has it: the limits are the latest that any of its sessions reported, and the
  // session's screen keeps its working server while only the sessions of other worktrees change (views/session.tsx).
  const reported = useAppSelector(
    (st) => {
      const now = st.machines.find((x) => x.id === machine.id) ?? machine;
      return perAccount ? accountStatusLineLimits(now, account) : latestStatusLineLimits(now);
    },
    sameLimits,
  );
  const view = claude ? limitsView(known?.usage, reported) : undefined;
  const mem = machine.connected ? memory : undefined;
  const context = session.context;
  const agyRows = agy ? antigravityRows(known?.antigravity, agyModelName(machine, session)) : [];
  const rows = (claude ? footerRows(view) : agy ? agyRows : codexLimitRows(codexLimitsOf(session))).flatMap((row) => {
    const percent = shownPercent(row.window, now);
    return percent === undefined ? [] : [{ row, percent }];
  });
  const limitItems = rows.map(({ row, percent }, index) => (
    <span key={row.key} className={cn(
      "flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap",
      index > 0 && "border-l border-border/70 px-1.5 last:pr-0",
      index === 0 && rows.length > 1 && "pr-1.5",
    )}>
      <span>{shortLabel(row, phone)}</span>
      {!phone && <Bar percent={percent} />}
      <Percent value={percent} />
      {!phone && row.window.resetsAt !== undefined && (
        <span className="hidden @6xl:inline">{shortReset(row.kind, row.window.resetsAt, now)}</span>
      )}
    </span>
  ));
  const toggle = () => setOpen((o) => !o);
  const opener = { open, onToggle: toggle };

  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
      <Popover.Anchor asChild>
        <footer
          aria-label="セッションの状態"
          className="@container shrink-0 bg-transparent text-muted-foreground"
          // The iPhone's home indicator: the footer takes its room, right under the chat box.
          style={{ paddingBottom: "var(--safe-bottom)" }}
        >
          {/* One line: items that do not fit wrap onto a second line, which the height keeps out of sight. */}
          <div
            ref={bar}
            data-testid="session-footer"
            className={cn("flex flex-wrap items-center overflow-hidden px-2 tabular-nums", phone ? "h-9 text-[13px]" : "h-7 text-[11.5px]")}
          >
            {phone ? (
              <>
                <Item first>
                  <Opener {...opener} label={`${connected ? "接続中" : "再接続中"}。${memoryWords(machine, mem)}。詳細を開く`}>
                    <Dot connected={connected} />
                    <span>MEM</span>
                    {mem ? <MemoryPercent memory={mem} /> : <span>{machine.connected ? "–" : "オフライン"}</span>}
                  </Opener>
                </Item>
              </>
            ) : (
              <>
                <Item first>
                  <span className="flex items-center gap-1.5" title={connected ? "Gasho サーバーに接続中" : "Gasho サーバーに再接続しています"}>
                    <Dot connected={connected} />
                    <span className="max-w-48 truncate">
                      {connected ? "接続中" : "再接続中…"}
                      {me?.name && ` · ${me.name}`}
                    </span>
                  </span>
                </Item>
                <Item>
                  <MemoryItem machine={machine} memory={mem} />
                </Item>
              </>
            )}
            <PluginSessionFooter machine={machine} session={session} side="left" />
            {/* Keep the first flex line full-height even if only a plugin part fits on it. */}
            <div className={cn("flex h-full min-w-0 flex-1 flex-wrap content-start items-center whitespace-nowrap before:h-full [&>*]:shrink-0", !phone && "justify-end")}>
              <PluginSessionFooter machine={machine} session={session} side="right" />
              {context && (
                <Item>
                  <Opener {...opener} label={`コンテキスト ${clampPercent(context.percent)}% 使用。${phone ? "" : "使用量の"}詳細を開く`}>
                    <Ring percent={clampPercent(context.percent)} />
                    {!phone && <span>コンテキスト</span>}
                    <Percent value={clampPercent(context.percent)} />
                    {!phone && (
                      <span className="hidden @4xl:inline">
                        {shortTokens(context.used)} / {shortTokens(context.size)}
                      </span>
                    )}
                  </Opener>
                </Item>
              )}
              {rows.length > 0 && (
                <div className="flex h-full min-w-min max-w-max grow basis-0 items-center border-l border-border/70 px-1.5">
                  <Opener
                    {...opener}
                    label={`${rows.map(({ row, percent }) => `${row.label} ${percent}%`).join("、")}。${phone ? "" : "使用量の"}詳細を開く`}
                  >
                    {/* Later limits must not set the minimum width of the button. */}
                    <span className="grid h-full min-w-0 grid-cols-[max-content_minmax(0,max-content)]">
                      {limitItems[0]}
                      {limitItems.length > 1 && (
                        // The empty flex item makes even the first overflowing row wrap out of sight.
                        <span className="flex h-full min-w-0 flex-wrap content-start overflow-hidden before:h-full">
                          {limitItems.slice(1)}
                        </span>
                      )}
                    </span>
                  </Opener>
                </div>
              )}
            </div>
          </div>
        </footer>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align={phone ? "center" : "end"}
          sideOffset={6}
          collisionPadding={12}
          aria-label="使用量"
          className="z-50 outline-none"
          // A press on the footer's items toggles it: let their click close it, rather than close and open it again.
          onInteractOutside={(e) => {
            if (bar.current?.contains(e.target as Node)) e.preventDefault();
          }}
        >
          <div className="w-80 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-surface p-3 text-sm text-foreground shadow-xl">
            <UsageDetails
              machine={machine}
              session={session}
              view={view}
              known={known}
              named={named}
              api={api}
              {...(agy ? { antigravity: { rows: agyRows, account } } : {})}
              {...(phone ? { phone: { connected, deviceName: me?.name, memory: mem } } : {})}
            />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** An item of the line, after a divider unless it is the first. */
function Item({ first, children }: { first?: boolean; children: ReactNode }) {
  return <span className={cn("flex h-full shrink-0 items-center px-1.5", !first && "border-l border-border/70")}>{children}</span>;
}

/** An item that opens the details. */
function Opener({ open, onToggle, label, children }: { open: boolean; onToggle: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-expanded={open}
      aria-haspopup="dialog"
      className={cn(
        "-mx-1 inline-flex h-[calc(100%-6px)] min-w-0 cursor-pointer items-center gap-1.5 rounded px-1 outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        open && "text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Dot({ connected }: { connected: boolean }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", connected ? "bg-emerald-500" : "bg-red-500")} />;
}

/** A share in the tone of its level. */
function Percent({ value }: { value: number }) {
  return <span className={cn("font-medium", TONE_TEXT[toneOf(value)])}>{value}%</span>;
}

/** A small bar of a share, in the tone of its level. */
function Bar({ percent }: { percent: number }) {
  return (
    <span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-foreground/10">
      <span className={cn("block h-full rounded-full", TONE_BAR[toneOf(percent)])} style={{ width: `${percent}%` }} />
    </span>
  );
}

/** The share of the context window in use, as a ring (the usage plugin's). */
function Ring({ percent }: { percent: number }) {
  const size = 12;
  const stroke = 2;
  const r = (size - stroke) / 2;
  const round = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className={cn("shrink-0 -rotate-90", TONE_TEXT[toneOf(percent)])}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={stroke} />
      {percent > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={round}
          strokeDashoffset={round * (1 - percent / 100)}
        />
      )}
    </svg>
  );
}

/** "ubuntu のメモリ 62%（注意）、9.9 / 16.0 GB", for a screen reader. */
function memoryWords(machine: MachineInfo, memory: MachineMemory | undefined): string {
  if (!memory) return `${machine.name} のメモリ ${machine.connected ? "不明" : "オフライン"}`;
  const percent = memoryPercent(memory);
  const word = MEMORY_LEVELS[memoryLevel(percent)].word;
  return `${machine.name} のメモリ ${percent}%${word ? `（${word}）` : ""}、${memoryAmount(memory)}`;
}

/** The memory's share in the color of its level, as the home screen's tile shows it. */
function MemoryPercent({ memory }: { memory: MachineMemory }) {
  const percent = memoryPercent(memory);
  return <span className={cn("font-medium", MEMORY_LEVELS[memoryLevel(percent)].text)}>{percent}%</span>;
}

/**
 * The working server's memory as the home screen's tile shows it: the share and the amount, the level by color. An
 * offline server shows no old value, and one whose gasho-daemon does not tell its memory says so.
 */
function MemoryItem({ machine, memory }: { machine: MachineInfo; memory: MachineMemory | undefined }) {
  if (!memory) {
    return (
      <span className="flex items-center gap-1.5">
        <span className="max-w-40 truncate">{machine.name} メモリ</span>
        <span>{machine.connected ? "未対応" : "オフライン"}</span>
      </span>
    );
  }
  const percent = memoryPercent(memory);
  const level = MEMORY_LEVELS[memoryLevel(percent)];
  return (
    <span
      role="meter"
      aria-label={`${machine.name} のメモリ使用率`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%${level.word ? `（${level.word}）` : ""}、${memoryAmount(memory)}`}
      className="flex items-center gap-1.5"
    >
      <span className="max-w-40 truncate">{machine.name} メモリ</span>
      <span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-foreground/10">
        <span className="block h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: level.color }} />
      </span>
      <MemoryPercent memory={memory} />
      <span className="hidden @5xl:inline">{memoryAmount(memory)}</span>
    </span>
  );
}

/** A share as a bar, read out as its name and percent. */
function Meter({ label, percent, tone }: { label: string; percent: number; tone: Tone }) {
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
      <div className={cn("h-full rounded-full", TONE_BAR[tone])} style={{ width: `${percent}%` }} />
    </div>
  );
}

function Heading({ label, percent, className }: { label: string; percent?: number; className?: string }) {
  return (
    <p className="flex items-baseline justify-between gap-3 text-[13px] font-medium">
      <span className="min-w-0 truncate">{label}</span>
      {percent !== undefined && <span className={cn("shrink-0 tabular-nums", className)}>{percent}%</span>}
    </p>
  );
}

/** One limit: its share, and when it starts again. */
function Limit({ row, now }: { row: LimitRow; now: number }) {
  const percent = shownPercent(row.window, now);
  const resetsAt = row.window.resetsAt;
  return (
    <div className={cn("flex flex-col gap-1", percent === undefined && "opacity-60")}>
      <Heading label={row.label} percent={percent} />
      {percent !== undefined && <Meter label={row.label} percent={percent} tone={toneOf(percent)} />}
      {resetsAt !== undefined && <p className="text-xs text-muted-foreground">{resetLabel(resetsAt, now)}</p>}
    </div>
  );
}

/**
 * The details: the context window and the plan's usage limits (Claude.ai's in a session of Claude Code, those of the
 * plan Codex uses in a session of Codex), as the usage plugin's popover showed them (and the memory, on a phone, where
 * the footer shows only its share).
 */
export function UsageDetails({
  machine,
  session,
  view,
  known,
  named,
  api,
  antigravity,
  phone,
}: {
  machine: MachineInfo;
  session: SessionInfo;
  view: LimitsView | undefined;
  known: MachineUsage | undefined;
  /** The account of Claude Code the limits are read with, when it is not the default. */
  named?: string;
  /** The session runs with an API connection: no plan's limits. */
  api?: boolean;
  /** A session of Antigravity whose account's usage is read: its model's group's limits, and the account. */
  antigravity?: { rows: LimitRow[]; account: string | undefined };
  /** On a phone, what its footer shows only by a dot or a share: the connection, this browser's name and the memory. */
  phone?: { connected: boolean; deviceName?: string; memory?: MachineMemory };
}) {
  const memory = phone?.memory;
  const now = useNow(30_000);
  const data = known?.usage;
  const reading = known?.reading === true;
  const outdated = machine.connected && !machine.canReadUsage;
  const problem = outdated ? "この working server の gasho-daemon は古いため、モデルごとの週の上限を読めません。" : known?.error;
  // get_usage's rows older than the status line's come after them, with when they were read said once.
  const older = view && view.source !== "none" ? view.rows.filter((r) => r.at !== undefined) : [];
  const hasUsage = view !== undefined && view.source !== "none" && (view.source === "usage" || older.length > 0);
  const modelsNote =
    hasUsage || problem
      ? undefined
      : data && !data.available
        ? "この working server の Claude Code のログインでは、モデルごとの週の上限を読めません。"
        : reading
          ? "モデルごとの週の上限を読んでいます…"
          : undefined;
  const note =
    view === undefined
      ? problem
        ? undefined
        : reading
          ? "使用量の上限を読んでいます…"
          : "使用量の上限は、Claude.ai のプランで使っているとき、最初の返答のあとに出ます。"
      : view.source === "none"
        ? "この working server の Claude Code は Claude.ai のプランで使っていないので、使用量の上限はありません。"
        : modelsNote;
  const context = session.context;
  const offline = !machine.connected && <p className="text-xs text-muted-foreground">working server がオフラインです。最後に受け取った値を出しています。</p>;
  if (antigravity) {
    const read = known?.antigravity;
    return (
      <div className="flex flex-col gap-3">
        {phone && <Connection connected={phone.connected} deviceName={phone.deviceName} />}
        {memory && <Memory machine={machine} memory={memory} />}
        {context && <Context context={context} divided={Boolean(memory)} now={now} />}
        {read && antigravity.rows.length > 0 && (
          <section className={cn("flex flex-col gap-2", (context || memory) && "border-t border-border pt-3")}>
            {antigravity.rows.map((row) => (
              <Limit key={row.key} row={row} now={now} />
            ))}
            <p className="text-xs text-muted-foreground">agy usage から読んだ値（{relativeTime(read.at, now)}）</p>
          </section>
        )}
        {offline}
      </div>
    );
  }
  if (sessionAgent(session) !== "claude" || api) {
    const limits = codexLimitsOf(session);
    const rows = codexLimitRows(limits);
    const plan = codexPlanName(limits?.plan);
    return (
      <div className="flex flex-col gap-3">
        {phone && <Connection connected={phone.connected} deviceName={phone.deviceName} />}
        {memory && <Memory machine={machine} memory={memory} />}
        {context && <Context context={context} divided={Boolean(memory)} now={now} />}
        {limits && rows.length > 0 && (
          <section className={cn("flex flex-col gap-2", (context || memory) && "border-t border-border pt-3")}>
            {rows.map((row) => (
              <Limit key={row.key} row={row} now={now} />
            ))}
            <p className="text-xs text-muted-foreground">
              Codex{plan && `（${plan} プラン）`}から受け取った値（{relativeTime(limits.at, now)}）
            </p>
          </section>
        )}
        {offline}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {phone && <Connection connected={phone.connected} deviceName={phone.deviceName} />}
      {memory && <Memory machine={machine} memory={memory} />}
      {context && <Context context={context} divided={Boolean(memory)} now={now} />}
      <section className={cn("flex flex-col gap-2", (context || memory) && "border-t border-border pt-3")}>
        {view && view.source !== "none" && (
          <>
            {view.rows
              .filter((r) => r.at === undefined)
              .map((row) => (
                <Limit key={row.key} row={row} now={now} />
              ))}
            {(older.length === 0 || older.length < view.rows.length) && (
              <p className="text-xs text-muted-foreground">
                {view.source === "usage" ? `Claude.ai から読んだ値（${relativeTime(view.at, now)}）` : `最後の返答の時点（${relativeTime(view.at, now)}）`}
              </p>
            )}
            {older.map((row) => (
              <Limit key={row.key} row={row} now={now} />
            ))}
            {older[0]?.at !== undefined && <p className="text-xs text-muted-foreground">Claude.ai から読んだ値（{relativeTime(older[0].at, now)}）</p>}
          </>
        )}
        {/* What came of a read, which takes up to a minute, is read out by a screen reader. The region stays while empty,
            as only what comes into one already there is read out; -mt-2 then takes back the gap before it. */}
        <div aria-live="polite" className="flex flex-col gap-2 empty:-mt-2">
          {note && <p className="text-xs text-muted-foreground">{note}</p>}
          {problem && (
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {problem}
                {view && view.source !== "none" && !hasUsage && !outdated ? " モデルごとの週の上限は出せません。" : ""}
              </p>
              {known?.error && !outdated && machine.connected && (
                <button
                  type="button"
                  disabled={reading}
                  onClick={() => sendToHub({ type: "usage.get", machine: machine.id, maxAgeMs: 0, ...askFor({ agent: "claude", account: named }) })}
                  className="h-6 shrink-0 cursor-pointer rounded-md border border-border bg-surface px-2 text-xs font-medium text-foreground outline-none hover:border-border-hover hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                >
                  読み直す
                </button>
              )}
            </div>
          )}
        </div>
        {offline}
      </section>
    </div>
  );
}

/** On a phone: the connection to the Gasho server, and this browser's name. */
function Connection({ connected, deviceName }: { connected: boolean; deviceName?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Dot connected={connected} />
      {connected ? "接続中" : "再接続中…"}
      {deviceName && ` · ${deviceName}`}
    </p>
  );
}

function Memory({ machine, memory }: { machine: MachineInfo; memory: MachineMemory }) {
  return (
    <section className="flex flex-col gap-1.5">
      <Heading label={`${machine.name} のメモリ`} percent={memoryPercent(memory)} className={MEMORY_LEVELS[memoryLevel(memoryPercent(memory))].text} />
      <p className="text-xs text-muted-foreground tabular-nums">{memoryAmount(memory)}</p>
    </section>
  );
}

function Context({ context, divided, now }: { context: ContextWindow; divided: boolean; now: number }) {
  return (
    <section className={cn("flex flex-col gap-1.5", divided && "border-t border-border pt-3")}>
      <Heading label="コンテキスト" percent={clampPercent(context.percent)} />
      <Meter label="コンテキストの使用率" percent={clampPercent(context.percent)} tone={toneOf(context.percent)} />
      <p className="text-xs text-muted-foreground tabular-nums">
        {tokens(context.used)} / {tokens(context.size)} トークン
      </p>
      <p className="text-xs text-muted-foreground">最後の返答の時点（{relativeTime(context.at, now)}）</p>
    </section>
  );
}
