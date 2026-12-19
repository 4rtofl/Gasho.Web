// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts of Claude Code and Codex on each working server (4rtofl/Gasho.Epic#161): who is logged in, logging in
// (the page to open, then Claude Code's code typed here, or Codex's device code waited for), logging out, and which
// saved account new sessions use. An account that sessions run with is logged out only once the person has seen which
// (gasho-daemon names them, CommandResult.inUse). One part, AccountsPanel, for the sidebar's アカウント popover (a
// computer) and the #/accounts screen (a phone). A gasho-daemon that does not keep accounts says only whether its agents
// are logged in, and what to run there to log in. Where gasho-daemon reads them, each logged-in
// account shows its plan's usage, read when the accounts open (4rtofl/Gasho.Epic#500). Claude Code's API connections
// (4rtofl/Gasho.Epic#715) show apart, by their names and models: they are added and removed on the
// working server, and are neither logged out, made the default, nor read the usage of here (4rtofl/Gasho.Epic#715).
// With the Beta feature unified-accounts (4rtofl/Gasho.Epic#777), AccountsPanel is UnifiedAccountsPanel
// (unified-accounts.tsx): one list for each working server, with Antigravity's accounts and the API connections.
import { Check, CircleUserRound, Copy, ExternalLink, LoaderCircle, LogIn, LogOut, Plug, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountLogin, AgentAccount, MachineInfo, UsageAgent } from "@gasho/protocol";
import { useSidebar } from "@/components/ui/sidebar";
import { CommandLine } from "@/components/command-line";
import { UnifiedAccountsPanel } from "@/components/unified-accounts";
import {
  ACCOUNT_WAIT_MS,
  type AccountAgent,
  accountAgents,
  accountName,
  agentAccounts,
  codexTurnsToStop,
  DEFAULT_SET_WAIT_MS,
  LOGIN_CODE_WAIT_MS,
  LOGIN_START_WAIT_MS,
  ACCOUNT_AGENTS,
  managesAccounts,
  needsLogin,
  needsLoginUnified,
  planLabel,
  safeUrl,
  sortedAccounts,
} from "@/lib/accounts";
import { accountUsageLine, accountUsageOf, antigravityUsageLines, readsAccountUsage, useAccountUsageReads, usageTargets } from "@/lib/account-usage";
import { AGENT_LOGIN_COMMAND, AGENT_NAME, AGENT_STATUS_LABEL } from "@/lib/agents";
import { UNIFIED_ACCOUNTS } from "@/lib/beta";
import { sessionLabel } from "@/lib/format";
import { sendCommand, useAppSelector, useBetaFeature } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, copyToClipboard } from "@/lib/utils";

export const SMALL_BUTTON =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-xs outline-none hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";
export const PRIMARY_BUTTON =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

/** Every working server's accounts, those connected first. */
export function AccountsPanel() {
  return useBetaFeature(UNIFIED_ACCOUNTS) ? <UnifiedAccountsPanel /> : <AgentAccountsPanel />;
}

/** AccountsPanel without unified-accounts: each working server's accounts, a part for each agent. */
function AgentAccountsPanel() {
  const machines = useAppSelector((s) => s.machines, Object.is);
  useAccountUsageReads(machines.flatMap((m) => ACCOUNT_AGENTS.flatMap((agent) => usageTargets(m, agent))));
  if (machines.length === 0) return <p className="px-1 py-2 text-sm text-muted-foreground">working server がまだありません。</p>;
  const shown = [...machines].sort((a, b) => Number(b.connected) - Number(a.connected));
  return (
    <div className="space-y-3">
      {shown.map((m) => (
        <MachineAccounts key={m.id} machine={m} />
      ))}
    </div>
  );
}

function MachineAccounts({ machine: m }: { machine: MachineInfo }) {
  const agents = accountAgents(m);
  return (
    <section aria-label={m.name} className="rounded-xl border border-border bg-background p-3">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <span className="min-w-0 truncate">{m.name}</span>
        {!m.connected && <span className="shrink-0 rounded-full bg-surface-raised px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">オフライン</span>}
      </h3>
      {agents.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {m.agents ? "Claude Code も Codex も見つかりませんでした。" : "この gasho-daemon は、エージェントの状態を伝えません。"}
        </p>
      ) : (
        <div className="mt-2 space-y-3">
          {agents.map((agent) =>
            managesAccounts(m) ? <AgentAccountsPart key={agent} machine={m} agent={agent} /> : <AgentStateOnly key={agent} machine={m} agent={agent} />,
          )}
          {!managesAccounts(m) && (
            <p className="text-[11px] text-muted-foreground">この gasho-daemon は、画面からのログインと切替に対応していません。更新すると使えます。</p>
          )}
        </div>
      )}
    </section>
  );
}

/** A gasho-daemon that does not keep accounts: whether the agent is logged in, and what to run to log in. */
export function AgentStateOnly({ machine: m, agent }: { machine: MachineInfo; agent: AccountAgent }) {
  const info = m.agents?.[agent];
  const plan = agent === "claude" ? planLabel(m.claudeSubscriptionType) : undefined;
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{AGENT_NAME[agent]}</p>
      <p className="mt-0.5 text-sm">
        {info ? AGENT_STATUS_LABEL[info.status] : "状態が分かりません"}
        {plan && <span className="ml-1.5 text-xs text-muted-foreground">{plan}</span>}
      </p>
      {info?.status === "loginRequired" && (
        <>
          <p className="mt-1 text-xs text-muted-foreground">working server でこのコマンドを実行して、ログインしてください。</p>
          <CommandLine command={AGENT_LOGIN_COMMAND[agent]} />
        </>
      )}
    </div>
  );
}

/** What the person is asked before it is done. `inUse`: the logout gasho-daemon refused, for the sessions it named. */
type Asking =
  | { kind: "logout"; account: AgentAccount }
  | { kind: "inUse"; account: AgentAccount; sessions: string[] }
  | { kind: "default"; account: AgentAccount; turns: number };

function AgentAccountsPart({ machine: m, agent }: { machine: MachineInfo; agent: "claude" | "codex" }) {
  const { accounts: all, login: told } = agentAccounts(m, agent);
  // The API connections are not logged in or out: what is done with the accounts is done with the others.
  const accounts = all.filter((a) => !a.api);
  const apis = all.filter((a) => a.api);
  // The login this screen started, until gasho-daemon's capabilities tell it, or it ends here, or the accounts listed
  // change without it (Codex's login is done once one more is listed).
  const [started, setStarted] = useState<{ login: AccountLogin; listed: string }>();
  const listed = JSON.stringify(accounts);
  useEffect(() => {
    if (started && (told?.loginId === started.login.loginId || (!told && listed !== started.listed))) setStarted(undefined);
  }, [started, told, listed]);
  const login = told ?? started?.login;
  // What is being done (one thing at a time), what went wrong, and what was done.
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  // Why the last code did not work: shown in the login's own part, once (gasho-daemon may tell it too, login.error).
  const [codeError, setCodeError] = useState<string>();
  const [asking, setAskingState] = useState<Asking>();
  const setAsking = (a: Asking | undefined) => {
    setAskingState(a);
    if (a) setDone(undefined);
  };
  const offline = !m.connected;
  const usage = readsAccountUsage(m);
  // A login shown here that is gone with one more account listed is done (Codex's, which no command answers).
  const shownLogin = useRef<{ id: string; count: number }>(undefined);
  useEffect(() => {
    if (login) {
      if (shownLogin.current?.id !== login.loginId) shownLogin.current = { id: login.loginId, count: accounts.length };
      return;
    }
    const was = shownLogin.current;
    shownLogin.current = undefined;
    if (was && accounts.length > was.count) setDone("ログインしました。");
  }, [login, accounts.length]);

  const run = async <R extends { ok: boolean; error?: string }>(what: string, act: () => Promise<R>, after?: (r: R) => string | undefined) => {
    setBusy(what);
    setError(undefined);
    setCodeError(undefined);
    setDone(undefined);
    const r = await act();
    setBusy(undefined);
    if (!r.ok) (what === "code" ? setCodeError : setError)(r.error ?? "できませんでした。");
    else if (after) setDone(after(r));
    return r.ok;
  };

  const startLogin = () =>
    run("login", async () => {
      const r = await sendCommand(m.id, { type: "account.login.start", agent }, LOGIN_START_WAIT_MS);
      if (r.ok && r.login) setStarted({ login: r.login, listed });
      return r;
    });
  const cancelLogin = (l: AccountLogin) =>
    run("cancel", async () => {
      const r = await sendCommand(m.id, { type: "account.login.cancel", loginId: l.loginId }, ACCOUNT_WAIT_MS);
      if (r.ok) setStarted(undefined);
      return r;
    });
  const sendCode = (l: AccountLogin, code: string) =>
    run(
      "code",
      async () => {
        const r = await sendCommand(m.id, { type: "account.login.code", loginId: l.loginId, code }, LOGIN_CODE_WAIT_MS);
        if (r.ok) setStarted(undefined);
        return r;
      },
      () => "ログインしました。",
    );
  // Not logged out while sessions run with it: asked again, naming them, and then sent with `force`.
  const logout = (a: AgentAccount, force = false) =>
    run(
      "logout",
      async () => {
        const r = await sendCommand(m.id, { type: "account.logout", agent, account: a.id, ...(force ? { force } : {}) }, ACCOUNT_WAIT_MS);
        if (!r.inUse?.length) return r;
        setAsking({ kind: "inUse", account: a, sessions: r.inUse });
        return { ...r, ok: true };
      },
      (r) => (r.inUse?.length ? undefined : `${accountName(a)} をログアウトしました。`),
    );
  const setDefault = (a: AgentAccount) =>
    run(
      "default",
      () => sendCommand(m.id, { type: "account.default.set", agent, account: a.id }, DEFAULT_SET_WAIT_MS),
      (r) =>
        r.stoppedTurns
          ? `${accountName(a)} に切り替えました。Codex のターンが ${r.stoppedTurns} 個止まりました。`
          : `${accountName(a)} に切り替えました。新しく始めるセッションから使います。`,
    );
  // Switching Codex stops its turns under way: asked first when there are some.
  const askDefault = (a: AgentAccount) => {
    const turns = agent === "codex" ? codexTurnsToStop(m) : 0;
    if (turns > 0) setAsking({ kind: "default", account: a, turns });
    else void setDefault(a);
  };

  const confirm = async () => {
    if (!asking) return;
    const a = asking;
    setAsking(undefined);
    if (a.kind === "default") await setDefault(a.account);
    else await logout(a.account, a.kind === "inUse");
  };

  return (
    <div aria-label={AGENT_NAME[agent]} role="group">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">{AGENT_NAME[agent]}</p>
        {!login && (
          <button type="button" className={SMALL_BUTTON} disabled={offline || busy !== undefined} onClick={() => void startLogin()}>
            {busy === "login" ? <LoaderCircle className="size-3 animate-spin" /> : <LogIn className="size-3" />}
            {accounts.some((a) => a.status === "available") ? "アカウントを追加" : "ログイン"}
          </button>
        )}
      </div>
      {accounts.length === 0 && !login && <p className="mt-1 text-xs text-muted-foreground">アカウントがありません。</p>}
      <ul className="mt-1 space-y-1">
        {sortedAccounts(accounts).map((a) => (
          <AccountRow
            key={a.id}
            account={a}
            usage={usage && a.status === "available" ? <AccountUsage machine={m} agent={agent} account={a.id} /> : undefined}
            disabled={offline || busy !== undefined}
            switching={busy === "default"}
            onDefault={() => askDefault(a)}
            onLogout={() => setAsking({ kind: "logout", account: a })}
          />
        ))}
      </ul>
      {apis.length > 0 && (
        <div role="group" aria-label="API 接続" className="mt-2">
          <p className="text-[11px] text-muted-foreground">API 接続</p>
          <ul className="mt-1 space-y-1">
            {apis.map((a) => (
              <ApiRow key={a.id} account={a} />
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted-foreground">
            API 接続の登録と削除は、working server で <code className="font-mono">gasho-daemon account</code> のコマンドで行います。
          </p>
        </div>
      )}
      {login && (
        <LoginSteps
          agent={agent}
          login={login}
          disabled={offline}
          sending={busy === "code"}
          cancelling={busy === "cancel"}
          codeError={codeError}
          onCode={(code) => sendCode(login, code)}
          onCancel={() => void cancelLogin(login)}
        />
      )}
      {asking && (
        <div role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          <p>
            {asking.kind === "logout"
              ? `${accountName(asking.account)} をログアウトしますか？${asking.account.default ? "既定のアカウントなので、既定はこの機械の既存のログインに戻ります。" : ""}`
              : asking.kind === "inUse"
                ? `${accountName(asking.account)} は、次のセッションが使っています。ログアウトすると、これらのセッションはこのアカウントで続けられなくなります。それでもログアウトしますか？`
                : `いま動いている Codex のターンが ${asking.turns} 個あります。切り替えると、Codex を起動し直すので、そのターンは止まります。切り替えますか？`}
          </p>
          {asking.kind === "inUse" && (
            <ul aria-label="このアカウントを使っているセッション" className="mt-1 list-disc pl-4">
              {asking.sessions.map((id) => {
                const s = m.sessions.find((x) => x.sessionId === id);
                return <li key={id}>{s ? sessionLabel(s) : id}</li>;
              })}
            </ul>
          )}
          <div className="mt-2 flex justify-end gap-1.5">
            <button type="button" className={SMALL_BUTTON} onClick={() => setAsking(undefined)}>
              やめる
            </button>
            <button type="button" className={PRIMARY_BUTTON} onClick={() => void confirm()}>
              {asking.kind === "default" ? "止めて切り替える" : "ログアウトする"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs break-words text-red-400">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-1.5 text-xs text-emerald-500">
          {done}
        </p>
      )}
    </div>
  );
}

function AccountRow({
  account: a,
  usage,
  disabled,
  switching,
  onDefault,
  onLogout,
}: {
  account: AgentAccount;
  /** Its plan's usage, where it is read. */
  usage?: ReactNode;
  disabled: boolean;
  switching: boolean;
  onDefault: () => void;
  onLogout: () => void;
}) {
  const plan = planLabel(a.plan);
  const name = accountName(a);
  return (
    <li aria-label={name} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-raised">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={cn("truncate text-sm", !a.email && "text-muted-foreground")}>{name}</span>
          {a.default && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              <Check className="size-2.5" />
              既定
            </span>
          )}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {/* A logged-in account shows its plan alone: "使えます" tells nothing here. */}
          {[plan, a.status !== "available" && AGENT_STATUS_LABEL[a.status]].filter(Boolean).join(" · ")}
        </span>
        {usage}
      </span>
      {!a.default && a.status === "available" && (
        <button type="button" className={SMALL_BUTTON} disabled={disabled} onClick={onDefault}>
          {switching && <LoaderCircle className="size-3 animate-spin" />}
          既定にする
        </button>
      )}
      {a.status !== "loginRequired" && (
        <button type="button" className={SMALL_BUTTON} disabled={disabled} onClick={onLogout} aria-label={`${name} をログアウト`}>
          <LogOut className="size-3" />
          ログアウト
        </button>
      )}
    </li>
  );
}

/** An API connection: its name and model. */
function ApiRow({ account: a }: { account: AgentAccount }) {
  const name = accountName(a);
  return (
    <li aria-label={name} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-raised">
      <Plug className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{name}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{a.api?.model}</span>
      </span>
    </li>
  );
}

/**
 * The usage of an account's plan, as last read: its share of each limit, or that it is being read, or why it was not.
 * Antigravity's: a line for each group of models, and nothing when agy told none (not logged in).
 */
export function AccountUsage({ machine: m, agent, account }: { machine: MachineInfo; agent: UsageAgent; account: string }) {
  const known = useAppSelector((s) => accountUsageOf(s.usage, s.accountUsage, m, agent, account), Object.is);
  const now = useNow(60_000);
  if (agent === "antigravity") {
    const lines = antigravityUsageLines(known, now);
    if (lines.length === 0) return known?.error ? <span title={known.error} className="block truncate text-[11px] text-amber-600 dark:text-amber-400">{known.error}</span> : null;
    return (
      <>
        {lines.map((line) => (
          <span key={line} title={line} className="block truncate text-[11px] tabular-nums text-muted-foreground">
            {line}
          </span>
        ))}
      </>
    );
  }
  const line = accountUsageLine(known, agent, now);
  const none = agent === "claude" && known?.usage?.available === false;
  const text = line ?? (none ? "Claude.ai のプランではないので、使用量の上限はありません" : known?.reading ? "使用量を読んでいます…" : known?.error);
  if (!text) return null;
  return (
    <span
      title={text}
      className={cn("block truncate text-[11px] tabular-nums", !line && !none && !known?.reading ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}
    >
      {text}
    </span>
  );
}

/** A login under way: the page to open, and Claude Code's code typed here or Codex's device code. */
function LoginSteps({
  agent,
  login,
  disabled,
  sending,
  cancelling,
  codeError,
  onCode,
  onCancel,
}: {
  agent: AccountAgent;
  login: AccountLogin;
  disabled: boolean;
  sending: boolean;
  cancelling: boolean;
  codeError?: string;
  onCode: (code: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const link = safeUrl(login.url);
  return (
    <div aria-label={`${AGENT_NAME[agent]} のログイン`} role="group" className="mt-2 space-y-2 rounded-lg border border-border bg-surface p-2.5 text-xs">
      <p className="text-muted-foreground">1. 認証のページを開いて、ログインしてください。</p>
      <div className="flex items-center gap-1.5">
        {link ? (
          <a href={login.url} target="_blank" rel="noreferrer" className={cn(PRIMARY_BUTTON, "min-w-0")}>
            <ExternalLink className="size-3" />
            認証のページを開く
          </a>
        ) : (
          <span className="min-w-0 flex-1 truncate font-mono">{login.url}</span>
        )}
        <button type="button" className={SMALL_BUTTON} onClick={() => void copyToClipboard(login.url)} title={login.url}>
          <Copy className="size-3" />
          URL をコピー
        </button>
      </div>
      {login.userCode && (
        <div>
          <p className="text-muted-foreground">2. ページで次のコードを入れてください。</p>
          <button
            type="button"
            onClick={() => void copyToClipboard(login.userCode ?? "")}
            title="コピー"
            className="mt-1 flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1 font-mono text-base tracking-[0.15em] hover:border-border-hover"
          >
            {login.userCode}
            <Copy className="size-3.5 text-muted-foreground" />
          </button>
        </div>
      )}
      {login.needsCode ? (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            const c = code.trim();
            if (c) void onCode(c).then((ok) => ok && setCode(""));
          }}
        >
          <label className="block text-muted-foreground" htmlFor={`code-${login.loginId}`}>
            2. ログインのあとにページに出るコードを貼り付けてください。
          </label>
          <div className="flex gap-1.5">
            <input
              id={`code-${login.loginId}`}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="コード"
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
            <button type="submit" className={PRIMARY_BUTTON} disabled={disabled || sending || code.trim() === ""}>
              {sending && <LoaderCircle className="size-3 animate-spin" />}
              送る
            </button>
          </div>
        </form>
      ) : (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <LoaderCircle className="size-3 animate-spin" />
          ログインが終わるのを待っています…
        </p>
      )}
      {(login.error ?? codeError) && (
        <p role="alert" className="break-words text-red-400">
          {login.error ?? codeError}
        </p>
      )}
      <div className="flex justify-end">
        <button type="button" className={SMALL_BUTTON} disabled={disabled || cancelling} onClick={onCancel}>
          {cancelling ? <LoaderCircle className="size-3 animate-spin" /> : <X className="size-3" />}
          取り消す
        </button>
      </div>
    </div>
  );
}

/**
 * The sidebar's アカウント button, at its foot (a computer): opens AccountsPanel beside it. Collapsed, the icon alone,
 * named by a tooltip as the other items are. A dot: an agent of a connected working server needs a login.
 */
export function AccountsButton() {
  const { collapsed, tip } = useSidebar();
  const unified = useBetaFeature(UNIFIED_ACCOUNTS);
  // Only whether a dot is shown: the sidebar is not drawn again for other changes.
  const dot = useAppSelector((s) => (unified ? needsLoginUnified : needsLogin)(s.machines), Object.is);
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onMouseEnter={(e) => collapsed && !open && tip?.("アカウント", e.currentTarget)}
          onMouseLeave={() => tip?.(null)}
          onClick={() => tip?.(null)}
          aria-label={dot ? "アカウント（ログインが要ります）" : "アカウント"}
          className="relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-neutral-500 outline-none transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-neutral-100 data-[state=open]:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-white dark:data-[state=open]:bg-neutral-900 dark:data-[state=open]:text-white"
        >
          <span className="relative grid size-5 shrink-0 place-items-center">
            <CircleUserRound className="size-[18px]" />
            {dot && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-neutral-950" />}
          </span>
          {!collapsed && <span className="flex-1 whitespace-nowrap text-left">アカウント</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label="アカウント"
          // A height of its own, kept while what is in it grows or shrinks (a login, a question): the buttons stay where
          // they are, and the list scrolls in it.
          className="z-50 flex h-[min(36rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-24px)] flex-col rounded-xl border border-border bg-surface text-sm shadow-xl"
        >
          <div className="flex items-baseline justify-between gap-2 px-3.5 pt-3 pb-2">
            <h2 className="font-semibold">アカウント</h2>
          </div>
          <div className="min-h-0 overflow-y-auto px-3 pb-3">
            <AccountsPanel />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
