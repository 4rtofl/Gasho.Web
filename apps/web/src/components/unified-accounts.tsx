// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The accounts as one list for each working server (the Beta feature unified-accounts, 4rtofl/Gasho.Epic#777), in the
// sidebar's アカウント popover (a computer) and on #/accounts (a phone). A row for each account of Claude Code, Codex
// and Antigravity and each API connection, by kind and the default first, with its kind's mark, plan and usage; "home"
// is one of them, by its address, and is not listed while it is not logged in. What can be done to a row is in its
// 「…」: made its kind's default, logged out (an API connection: removed). The + by the working server's name adds one:
// the kind picked opens a dialog of its steps (the page to open, then the code typed back here or Codex's device code
// waited for), or the form of an API connection. A gasho-daemon that does not add a kind says so in the menu. With the
// Beta feature cvp-model-label (4rtofl/Gasho.Epic#1069), the 「…」 of an account of Claude Code also switches whether
// CVP is on for it (account.cvp.set), where its gasho-daemon keeps that (canSetAccountCvp), and its row says 「CVP」.
import { Check, Copy, Ellipsis, ExternalLink, Eye, EyeOff, LoaderCircle, LogIn, LogOut, Plug, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AccountLogin, AgentAccount, MachineInfo } from "@gasho/protocol";
import { AccountUsage, AgentStateOnly, PRIMARY_BUTTON, SMALL_BUTTON } from "@/components/accounts";
import { AgentMark } from "@/components/agent-mark";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL, MENU, MENU_ITEM } from "@/components/dialog-styles";
import { ProgressRing, Stepper, type StepperStep } from "@/components/ui/stepper";
import {
  ACCOUNT_AGENTS,
  ACCOUNT_PROVIDERS,
  ACCOUNT_WAIT_MS,
  type AccountAgent,
  type AccountProvider,
  accountAgents,
  accountName,
  addsProvider,
  agentAccounts,
  codexTurnsToStop,
  DEFAULT_SET_WAIT_MS,
  LOGIN_CODE_WAIT_MS,
  LOGIN_START_WAIT_MS,
  managesAccounts,
  planLabel,
  PROVIDER_HOW,
  PROVIDER_NAME,
  providerAgent,
  safeUrl,
  type UnifiedAccount,
  unifiedAccounts,
} from "@/lib/accounts";
import { readsAccountUsage, readsAntigravityUsage, useAccountUsageReads, usageTargets } from "@/lib/account-usage";
import { AGENT_STATUS_LABEL } from "@/lib/agents";
import { ANTIGRAVITY_USAGE, CVP_MODEL_LABEL } from "@/lib/beta";
import { sessionLabel } from "@/lib/format";
import { sendCommand, useAppSelector, useBetaFeature } from "@/lib/store";
import { cn, copyToClipboard } from "@/lib/utils";

const INPUT = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-border-hover disabled:opacity-60";

/** Every working server's accounts, those connected first. */
export function UnifiedAccountsPanel() {
  const machines = useAppSelector((s) => s.machines, Object.is);
  const agyUsage = useBetaFeature(ANTIGRAVITY_USAGE);
  useAccountUsageReads(machines.flatMap((m) => [...ACCOUNT_AGENTS, "antigravity" as const].flatMap((agent) => usageTargets(m, agent, agyUsage))));
  if (machines.length === 0) return <p className="px-1 py-2 text-sm text-muted-foreground">working server がまだありません。</p>;
  const shown = [...machines].sort((a, b) => Number(b.connected) - Number(a.connected));
  return (
    <div className="space-y-3">
      {shown.map((m) => (
        <MachineAccounts key={m.id} machine={m} agyUsage={agyUsage} />
      ))}
    </div>
  );
}

/** A kind's mark: its agent's, or a plug for an API connection. */
function ProviderMark({ provider, className }: { provider: AccountProvider; className?: string }) {
  if (provider === "api")
    return (
      <span role="img" aria-label={PROVIDER_NAME.api} className={cn("grid size-4 shrink-0 place-items-center text-muted-foreground", className)}>
        <Plug className="size-3.5" />
      </span>
    );
  return <AgentMark agent={provider} className={cn("size-4", className)} />;
}

/** What the person is asked before it is done. `inUse`: the logout gasho-daemon refused, for the sessions it named. */
type Asking =
  | { kind: "logout"; item: UnifiedAccount }
  | { kind: "inUse"; item: UnifiedAccount; sessions: string[] }
  | { kind: "default"; item: UnifiedAccount; turns: number };

const nameOf = (u: UnifiedAccount) => accountName(u.account, true);
const rowKey = (u: UnifiedAccount) => `${u.agent}/${u.account.id}`;

/** `agyUsage`: the Beta feature antigravity-usage is enabled. */
function MachineAccounts({ machine: m, agyUsage }: { machine: MachineInfo; agyUsage: boolean }) {
  const manages = managesAccounts(m);
  const list = unifiedAccounts(m);
  const offline = !m.connected;
  const usage = readsAccountUsage(m);
  // Whether CVP is on for an account of Claude Code (the Beta feature cvp-model-label), where gasho-daemon keeps it.
  const cvpShown = useBetaFeature(CVP_MODEL_LABEL);
  const setsCvp = cvpShown && m.canSetAccountCvp === true;
  const antigravity = readsAntigravityUsage(m, agyUsage);
  const showsUsage = (u: UnifiedAccount) =>
    u.provider !== "api" && u.account.status === "available" && (u.agent === "antigravity" ? antigravity : usage);
  const [adding, setAdding] = useState<AccountProvider>();
  // What is being done (one thing at a time, for the row of `busy`), what went wrong, and what was done.
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [asking, setAskingState] = useState<Asking>();
  const setAsking = (a: Asking | undefined) => {
    setAskingState(a);
    if (a) setDone(undefined);
  };

  const run = async (u: UnifiedAccount, act: () => Promise<{ ok: boolean; error?: string }>, after: () => string | undefined) => {
    setBusy(rowKey(u));
    setError(undefined);
    setDone(undefined);
    const r = await act();
    setBusy(undefined);
    if (!r.ok) setError(r.error ?? "できませんでした。");
    else setDone(after());
  };

  // Not logged out while sessions run with it: asked again, naming them, and then sent with `force`.
  const logout = (u: UnifiedAccount, force = false) => {
    let inUse: string[] | undefined;
    return run(
      u,
      async () => {
        const r = await sendCommand(m.id, { type: "account.logout", agent: u.agent, account: u.account.id, ...(force ? { force } : {}) }, ACCOUNT_WAIT_MS);
        inUse = r.inUse?.length ? r.inUse : undefined;
        return inUse ? { ok: true } : r;
      },
      () => {
        if (inUse) {
          setAsking({ kind: "inUse", item: u, sessions: inUse });
          return undefined;
        }
        return u.provider === "api" ? `${nameOf(u)} を消しました。` : `${nameOf(u)} をログアウトしました。`;
      },
    );
  };
  const setDefault = (u: UnifiedAccount) => {
    let stopped = 0;
    return run(
      u,
      async () => {
        const r = await sendCommand(m.id, { type: "account.default.set", agent: u.agent, account: u.account.id }, DEFAULT_SET_WAIT_MS);
        stopped = r.stoppedTurns ?? 0;
        return r;
      },
      () =>
        stopped
          ? `${nameOf(u)} を ${PROVIDER_NAME[u.provider]} の既定にしました。Codex のターンが ${stopped} 個止まりました。`
          : `${nameOf(u)} を ${PROVIDER_NAME[u.provider]} の既定にしました。新しく始めるセッションから使います。`,
    );
  };
  const setCvp = (u: UnifiedAccount, enabled: boolean) =>
    run(
      u,
      () => sendCommand(m.id, { type: "account.cvp.set", agent: "claude", account: u.account.id, enabled }, ACCOUNT_WAIT_MS),
      () =>
        enabled
          ? `${nameOf(u)} の CVP を有効にしました。このアカウントの Opus・Sonnet・Mythos のセッションで、モデル名に「CVP」と出します。`
          : `${nameOf(u)} の CVP を無効にしました。`,
    );
  // Switching Codex stops its turns under way: asked first when there are some.
  const askDefault = (u: UnifiedAccount) => {
    const turns = u.agent === "codex" ? codexTurnsToStop(m) : 0;
    if (turns > 0) setAsking({ kind: "default", item: u, turns });
    else void setDefault(u);
  };
  const confirm = async () => {
    if (!asking) return;
    const a = asking;
    setAsking(undefined);
    if (a.kind === "default") await setDefault(a.item);
    else await logout(a.item, a.kind === "inUse");
  };

  return (
    <section aria-label={m.name} className="rounded-xl border border-border bg-background p-3">
      <div className="flex items-center gap-2">
        <h3 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
          <span className="min-w-0 truncate">{m.name}</span>
          {offline && <span className="shrink-0 rounded-full bg-surface-raised px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">オフライン</span>}
        </h3>
        {manages && <AddMenu machine={m} disabled={offline} onPick={setAdding} />}
      </div>

      {!manages ? (
        <StateOnly machine={m} />
      ) : list.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">アカウントがありません。＋から追加してください。</p>
      ) : (
        <ul aria-label={`${m.name} のアカウント`} className="mt-2 space-y-1">
          {list.map((u) => (
            <AccountRow
              key={rowKey(u)}
              item={u}
              usage={showsUsage(u) ? <AccountUsage machine={m} agent={u.agent} account={u.account.id} /> : undefined}
              disabled={offline || busy !== undefined}
              busy={busy === rowKey(u)}
              onDefault={() => askDefault(u)}
              onLogout={() => setAsking({ kind: "logout", item: u })}
              onLogin={addsProvider(m, u.provider) ? () => setAdding(u.provider) : undefined}
              cvp={cvpShown && u.provider === "claude" && u.account.cvp === true}
              onCvp={setsCvp && u.provider === "claude" ? (on) => void setCvp(u, on) : undefined}
            />
          ))}
        </ul>
      )}

      {asking && (
        <div role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          <p>
            {asking.kind === "logout"
              ? asking.item.provider === "api"
                ? `API 接続「${nameOf(asking.item)}」を消しますか？キーもこの機械から消えます。`
                : `${PROVIDER_NAME[asking.item.provider]} の ${nameOf(asking.item)} をログアウトしますか？`
              : asking.kind === "inUse"
                ? asking.item.provider === "api"
                  ? `API 接続「${nameOf(asking.item)}」は、次のセッションが使っています。消すと、これらのセッションはこの API 接続で続けられなくなります。それでも消しますか？`
                  : `${nameOf(asking.item)} は、次のセッションが使っています。ログアウトすると、これらのセッションはこのアカウントで続けられなくなります。それでもログアウトしますか？`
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
              {asking.kind === "default" ? "止めて切り替える" : asking.item.provider === "api" ? "消す" : "ログアウトする"}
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

      {adding && (
        <AddDialog
          key={adding}
          machine={m}
          provider={adding}
          onClose={() => setAdding(undefined)}
          onAdded={(name) => {
            setError(undefined);
            setDone(`${name} を追加しました。`);
          }}
        />
      )}
    </section>
  );
}

/** A gasho-daemon that does not keep accounts: whether its agents are logged in, and what to run to log in. */
function StateOnly({ machine: m }: { machine: MachineInfo }) {
  const agents = accountAgents(m);
  if (agents.length === 0)
    return (
      <p className="mt-1 text-xs text-muted-foreground">
        {m.agents ? "Claude Code も Codex も見つかりませんでした。" : "この gasho-daemon は、エージェントの状態を伝えません。"}
      </p>
    );
  return (
    <div className="mt-2 space-y-3">
      {agents.map((agent) => (
        <AgentStateOnly key={agent} machine={m} agent={agent} />
      ))}
      <p className="text-[11px] text-muted-foreground">この gasho-daemon は、画面からのログインと切替に対応していません。更新すると使えます。</p>
    </div>
  );
}

/** The + by a working server's name: the kinds of account to add to it. One its gasho-daemon does not add says so. */
function AddMenu({ machine: m, disabled, onPick }: { machine: MachineInfo; disabled: boolean; onPick: (p: AccountProvider) => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`${m.name} にアカウントを追加`}
          title="アカウントを追加"
          disabled={disabled}
          className={cn(SMALL_BUTTON, "w-7 justify-center px-0 data-[state=open]:border-border-hover data-[state=open]:bg-surface-raised")}
        >
          <Plus className="size-3.5" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className={MENU}>
          <DropdownMenu.Label className="px-2.5 pt-1 pb-1.5 text-[11px] text-muted-foreground">{m.name} に追加</DropdownMenu.Label>
          {ACCOUNT_PROVIDERS.map((p) => {
            const can = addsProvider(m, p);
            return (
              <DropdownMenu.Item key={p} disabled={!can} className={cn(MENU_ITEM, "data-[disabled]:opacity-60")} onSelect={() => onPick(p)}>
                <ProviderMark provider={p} />
                <span className="min-w-0 flex-1">
                  <span className="block">{PROVIDER_NAME[p]}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{can ? PROVIDER_HOW[p] : "gasho-daemon を更新すると使えます"}</span>
                </span>
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function AccountRow({
  item: u,
  usage,
  disabled,
  busy,
  onDefault,
  onLogout,
  onLogin,
  cvp,
  onCvp,
}: {
  item: UnifiedAccount;
  /** Its plan's usage, where it is read. */
  usage?: ReactNode;
  disabled: boolean;
  busy: boolean;
  onDefault: () => void;
  onLogout: () => void;
  /** Logs in again (an account no longer logged in): the dialog of its kind. */
  onLogin?: () => void;
  /** Whether CVP is on for it, as its row says (cvp-model-label). */
  cvp: boolean;
  /** Switches it (account.cvp.set): an account of Claude Code, where gasho-daemon keeps it. */
  onCvp?: (on: boolean) => void;
}) {
  const a = u.account;
  const name = nameOf(u);
  const loggedOut = a.status === "loginRequired";
  // A logged-in account shows its plan alone: "使えます" tells nothing here.
  const sub = [PROVIDER_NAME[u.provider], u.provider === "api" ? a.api?.model : planLabel(a.plan), cvp && "CVP", a.status !== "available" && AGENT_STATUS_LABEL[a.status]]
    .filter(Boolean)
    .join(" · ");
  return (
    <li aria-label={`${PROVIDER_NAME[u.provider]} ${name}`} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-surface-raised">
      <ProviderMark provider={u.provider} className="mt-[3px] self-start" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm">{name}</span>
          {a.default && u.provider !== "api" && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              <Check className="size-2.5" />
              既定
            </span>
          )}
        </span>
        <span className={cn("block truncate text-[11px]", loggedOut ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{sub}</span>
        {usage}
      </span>
      {loggedOut && onLogin && (
        <button type="button" className={PRIMARY_BUTTON} disabled={disabled} onClick={onLogin}>
          <LogIn className="size-3" />
          ログイン
        </button>
      )}
      <RowMenu item={u} name={name} disabled={disabled} busy={busy} onDefault={onDefault} onLogout={onLogout} cvp={cvp} onCvp={onCvp} />
    </li>
  );
}

/** A row's 「…」: what can be done to the account (as the 端末 screen's cards do it). */
function RowMenu({
  item: u,
  name,
  disabled,
  busy,
  onDefault,
  onLogout,
  cvp,
  onCvp,
}: {
  item: UnifiedAccount;
  name: string;
  disabled: boolean;
  busy: boolean;
  onDefault: () => void;
  onLogout: () => void;
  cvp: boolean;
  onCvp?: (on: boolean) => void;
}) {
  const api = u.provider === "api";
  const canDefault = !u.account.default && !api && u.account.status === "available";
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`${PROVIDER_NAME[u.provider]} ${name} の操作`}
          disabled={disabled}
          className="inline-flex size-7 shrink-0 items-center justify-center self-start rounded-md text-muted-foreground outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-surface-hover data-[state=open]:text-foreground"
        >
          {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Ellipsis aria-hidden className="size-4" />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU}>
          {canDefault && (
            <>
              <DropdownMenu.Item onSelect={onDefault} className={cn(MENU_ITEM, "[&>svg]:text-muted-foreground")}>
                <Check />
                {PROVIDER_NAME[u.provider]} の既定にする
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="mx-1 my-1 h-px bg-border" />
            </>
          )}
          {onCvp && (
            <>
              <DropdownMenu.CheckboxItem checked={cvp} onCheckedChange={(on) => onCvp(on)} className={MENU_ITEM}>
                <ShieldCheck aria-hidden className={cvp ? "text-emerald-500" : "text-muted-foreground"} />
                <span className="min-w-0 flex-1">
                  <span className="block">CVP が有効</span>
                  <span className="block text-[11px] text-muted-foreground">Opus・Sonnet・Mythos のセッションのモデル名に「CVP」と出す</span>
                </span>
                <span aria-hidden className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", cvp ? "bg-emerald-500" : "bg-surface-hover")}>
                  <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-[left]", cvp ? "left-3.5" : "left-0.5")} />
                </span>
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Separator className="mx-1 my-1 h-px bg-border" />
            </>
          )}
          <DropdownMenu.Item onSelect={onLogout} className={cn(MENU_ITEM, "text-red-400 data-[highlighted]:bg-red-500/10")}>
            {api ? <Trash2 /> : <LogOut />}
            {api ? "消す…" : "ログアウト…"}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What was added, as the dialog says it at its end. */
interface Added {
  name: string;
  /** Its kind, and its plan or model. */
  detail: string;
}

/** The dialog that adds an account of a kind to a working server: the steps of its login, or an API connection's form. */
function AddDialog({
  machine: m,
  provider,
  onClose,
  onAdded,
}: {
  machine: MachineInfo;
  provider: AccountProvider;
  onClose: () => void;
  onAdded: (name: string) => void;
}) {
  const [added, setAdded] = useState<Added>();
  const add = (a: Added) => {
    setAdded(a);
    onAdded(a.name);
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content
          className={DIALOG_PANEL}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // The API form's name takes the focus; a login's first button otherwise, not the close button.
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector<HTMLElement>("input:not(:disabled), form button, a, [data-autofocus]")?.focus();
          }}
        >
          <div className="flex items-start gap-2.5">
            <ProviderMark provider={provider} className="mt-0.5 size-5" />
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-base font-semibold tracking-tight">
                {provider === "api" ? "API 接続を登録" : `${PROVIDER_NAME[provider]} のアカウントを追加`}
              </Dialog.Title>
              <p className="mt-0.5 text-xs text-muted-foreground">{m.name} に保存します</p>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="閉じる"
                className="-mt-1 -mr-1 grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="mt-5">
            {added ? (
              <AddedView added={added} onClose={onClose} />
            ) : provider === "api" ? (
              <ApiForm machine={m} onCancel={onClose} onAdded={add} />
            ) : (
              <LoginFlow machine={m} agent={providerAgent(provider)} onCancel={onClose} onAdded={add} />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AddedView({ added, onClose }: { added: Added; onClose: () => void }) {
  return (
    <div>
      <div role="status" className="flex items-center gap-3 rounded-xl border border-border bg-background p-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-foreground bg-foreground text-background">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{added.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{added.detail} を追加しました</span>
        </span>
      </div>
      <div className="mt-5 flex justify-end">
        <button type="button" className={BUTTON_PRIMARY} onClick={onClose} data-autofocus>
          閉じる
        </button>
      </div>
    </div>
  );
}

const addedOf = (provider: AccountProvider, a: AgentAccount | undefined): Added => ({
  name: a ? accountName(a, true) : PROVIDER_NAME[provider],
  detail: [PROVIDER_NAME[provider], provider === "api" ? a?.api?.model : planLabel(a?.plan)].filter(Boolean).join(" · "),
});

/**
 * The login of an agent's new account: started when the dialog opens (or the one under way taken up), and cancelled
 * when it closes before it is done. Claude Code and Antigravity: the page to open, then the code it shows pasted here.
 * Codex: the page, its device code, and the wait for the next capabilities to list one more account.
 */
function LoginFlow({ machine: m, agent, onCancel, onAdded }: { machine: MachineInfo; agent: AccountAgent; onCancel: () => void; onAdded: (a: Added) => void }) {
  const { accounts, login: told } = agentAccounts(m, agent);
  // The accounts there were: one more is the one logged in.
  const before = useRef(new Set(accounts.map((a) => a.id)));
  const [started, setStarted] = useState<AccountLogin>();
  const [startError, setStartError] = useState<string>();
  const [codeOk, setCodeOk] = useState(false);
  const [sending, setSending] = useState(false);
  const [codeError, setCodeError] = useState<string>();
  const [opened, setOpened] = useState(false);
  const [code, setCode] = useState("");
  const login = told ?? started;
  const fresh = accounts.find((a) => !before.current.has(a.id) && !a.api);
  // gasho-daemon told the login: once it no longer does, it has ended.
  const wasTold = useRef(false);
  if (told) wasTold.current = true;
  const finished = codeOk || (!told && (fresh !== undefined || wasTold.current));
  // The account logged in is named once the next capabilities list it: waited for a little, after a code that worked.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!finished || fresh) return;
    const t = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(t);
  }, [finished, fresh]);

  const start = async () => {
    setStartError(undefined);
    const r = await sendCommand(m.id, { type: "account.login.start", agent }, LOGIN_START_WAIT_MS);
    if (r.ok && r.login) setStarted(r.login);
    else setStartError(r.error ?? "ログインを始められませんでした。");
  };
  // Once, when it opens (not again as React mounts it twice in development): one under way is taken up.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    if (!told) void start();
  }, []);

  // Closed before it is done: the login is cancelled.
  const live = useRef({ login, finished });
  live.current = { login, finished };
  useEffect(
    () => () => {
      const { login: l, finished: f } = live.current;
      if (l && !f) void sendCommand(m.id, { type: "account.login.cancel", loginId: l.loginId }, ACCOUNT_WAIT_MS);
    },
    [m.id],
  );

  const reported = useRef(false);
  useEffect(() => {
    if (!finished || (!fresh && !waited) || reported.current) return;
    reported.current = true;
    onAdded(addedOf(agent, fresh));
  }, [finished, fresh, waited, agent, onAdded]);

  const sendCode = async (l: AccountLogin, c: string) => {
    setSending(true);
    setCodeError(undefined);
    const r = await sendCommand(m.id, { type: "account.login.code", loginId: l.loginId, code: c }, LOGIN_CODE_WAIT_MS);
    setSending(false);
    if (r.ok) setCodeOk(true);
    else setCodeError(r.error ?? "コードが通りませんでした。");
  };

  const link = login && safeUrl(login.url);
  const pageStep: StepperStep = {
    key: "page",
    state: opened ? "complete" : "current",
    title: agent === "antigravity" ? "Google アカウントでログインする" : "認証のページを開いて、ログインする",
    description: (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {startError ? (
          <>
            <span role="alert" className="w-full text-xs break-words text-red-400">
              {startError}
            </span>
            <button type="button" className={SMALL_BUTTON} disabled={!m.connected} onClick={() => void start()}>
              もう一度始める
            </button>
          </>
        ) : !login ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <LoaderCircle className="size-3 animate-spin" />
            ログインを始めています…
          </span>
        ) : (
          <>
            {link ? (
              <a href={login.url} target="_blank" rel="noreferrer" className={PRIMARY_BUTTON} onClick={() => setOpened(true)}>
                <ExternalLink className="size-3" />
                認証のページを開く
              </a>
            ) : (
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{login.url}</span>
            )}
            <button
              type="button"
              className={SMALL_BUTTON}
              title={login.url}
              onClick={() => {
                setOpened(true);
                void copyToClipboard(login.url);
              }}
            >
              <Copy className="size-3" />
              URL をコピー
            </button>
          </>
        )}
      </div>
    ),
  };

  const steps: StepperStep[] =
    login && !login.needsCode
      ? [
          pageStep,
          {
            key: "device",
            state: opened ? "current" : "upcoming",
            title: "ページで次のコードを入れる",
            description: login.userCode ? (
              <button
                type="button"
                title="コピー"
                onClick={() => void copyToClipboard(login.userCode ?? "")}
                className="mt-2 flex w-fit items-center gap-2 rounded-md border border-border bg-background px-2 py-1 font-mono text-base tracking-[0.15em] hover:border-border-hover"
              >
                {login.userCode}
                <Copy className="size-3.5 text-muted-foreground" />
              </button>
            ) : undefined,
          },
          {
            key: "wait",
            state: "upcoming",
            title: "ログインが終わるのを待つ",
            description: (
              <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <ProgressRing />
                ログインが終わるのを待っています…
              </span>
            ),
          },
        ]
      : [
          pageStep,
          {
            key: "code",
            state: opened ? "current" : "upcoming",
            title: agent === "antigravity" ? "ページに出た認可コードを貼り付ける" : "ログインのあとにページに出るコードを貼り付ける",
            description: (
              <form
                className="mt-2 flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const c = code.trim();
                  if (login && c && !sending) void sendCode(login, c);
                }}
              >
                <input
                  aria-label="コード"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setOpened(true);
                  }}
                  disabled={!login}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="コード"
                  className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                />
                <button type="submit" className={PRIMARY_BUTTON} disabled={!login || !m.connected || sending || code.trim() === ""}>
                  {sending && <LoaderCircle className="size-3 animate-spin" />}
                  送る
                </button>
              </form>
            ),
          },
        ];

  const problem = login?.error ?? codeError;
  return (
    <div>
      <Stepper steps={steps} label={`${PROVIDER_NAME[agent]} のログイン`} />
      {problem && (
        <p role="alert" className="mt-3 text-xs break-words text-red-400">
          {problem}
        </p>
      )}
      <div className="mt-6 flex justify-end">
        <button type="button" className={BUTTON_SECONDARY} onClick={onCancel}>
          取り消す
        </button>
      </div>
    </div>
  );
}

/** An API connection's form: its key is sent once, to the working server, and not kept here once it is added. */
function ApiForm({ machine: m, onCancel, onAdded }: { machine: MachineInfo; onCancel: () => void; onAdded: (a: Added) => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [tokens, setTokens] = useState("");
  const [key, setKey] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const accounts = agentAccounts(m, "claude").accounts;
  const ready = name.trim() !== "" && url.trim() !== "" && model.trim() !== "" && key.trim() !== "";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        setError(undefined);
        const contextTokens = tokens ? Number(tokens) : undefined;
        void sendCommand(
          m.id,
          { type: "account.api.add", name: name.trim(), url: url.trim(), model: model.trim(), ...(contextTokens ? { contextTokens } : {}), key: key.trim() },
          ACCOUNT_WAIT_MS,
        ).then((r) => {
          setBusy(false);
          if (!r.ok) return setError(r.error ?? "登録できませんでした。");
          setKey("");
          // Its name and model come with the next capabilities (accounts.claude); what was typed until then.
          const a = accounts.find((x) => x.id === r.account);
          onAdded(a?.api ? addedOf("api", a) : { name: name.trim(), detail: `${PROVIDER_NAME.api} · ${model.trim()}` });
        });
      }}
      className="space-y-3"
    >
      <Field label="名前">
        {(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="例：社内の推論サーバー" maxLength={64} className={INPUT} disabled={busy} />}
      </Field>
      <Field label="URL" hint="Anthropic 互換の API の URL">
        {(id) => (
          <input
            id={id}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://api.example.com/anthropic"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            className={cn(INPUT, "font-mono text-xs")}
            disabled={busy}
          />
        )}
      </Field>
      <div className="grid grid-cols-[1fr_8rem] gap-2">
        <Field label="モデル名">
          {(id) => (
            <input
              id={id}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="qwen3-coder-480b"
              maxLength={200}
              spellCheck={false}
              autoComplete="off"
              className={cn(INPUT, "font-mono text-xs")}
              disabled={busy}
            />
          )}
        </Field>
        <Field label="コンテキスト（任意）">
          {(id) => (
            <input
              id={id}
              value={tokens}
              onChange={(e) => setTokens(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="200000"
              className={cn(INPUT, "font-mono text-xs tabular-nums")}
              disabled={busy}
            />
          )}
        </Field>
      </div>
      <Field label="API キー" hint="この working server にだけ保存します。Gasho サーバーには残しません">
        {(id) => (
          <div className="relative">
            <input
              id={id}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              type={shown ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              className={cn(INPUT, "pr-9 font-mono text-xs")}
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => setShown(!shown)}
              aria-label={shown ? "キーを隠す" : "キーを見る"}
              className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
        )}
      </Field>
      {error && (
        <p role="alert" className="text-xs break-words text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className={BUTTON_SECONDARY} onClick={onCancel} disabled={busy}>
          キャンセル
        </button>
        <button type="submit" className={BUTTON_PRIMARY} disabled={!ready || busy || !m.connected}>
          {busy ? "登録しています…" : "登録する"}
        </button>
      </div>
    </form>
  );
}

/** A field of the form: its label for the input of the id it is given (not for a button beside the input). */
function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      {children(id)}
      {hint && <span className="block text-[11px] text-muted-foreground/80">{hint}</span>}
    </div>
  );
}
