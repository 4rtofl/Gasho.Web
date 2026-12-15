// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A worktree with no session open: a plugin's screen that one of its tabs opened (docs/plugins.md, P15), a worktree of a
// repository registered with its working server, or one whose sessions are all gone, kept in the sidebar by this
// browser. Its tabs row still starts a new session ("＋") and opens a past conversation again; while a plugin's categories
// list the sessions in the sidebar and leave the "＋" out of the row (P17), the button that starts one is here.
import { ArrowLeft, LoaderCircle, Plus } from "lucide-react";
import { useEffect } from "react";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/components/dialog-styles";
import { LaunchMenu } from "@/components/launch-menu";
import type { SessionActionRequest } from "@/components/session-menu";
import { SessionTabs, useWorktreeLaunch } from "@/components/session-tabs";
import { forgetWorktree } from "@/lib/remembered-worktrees";
import { go, type WorktreeView as PluginView } from "@/lib/route";
import { hidesSessionTabs } from "@/lib/session-list";
import { sessionToOpen, worktreeOrigin, worktreeTitle, type WorktreeSessions } from "@/lib/sessions";
import { useAppState } from "@/lib/store";
import { PluginWorktreeView } from "@/plugins/parts";
import { useSessionListMode } from "@/plugins/session-list";
import type { LaunchInitial } from "@/views/launch";

export function WorktreeView({
  worktree,
  view,
  onSessionAction,
  onAskTrust,
}: {
  worktree: WorktreeSessions | undefined;
  view?: PluginView;
  onSessionAction: (request: SessionActionRequest) => void;
  onAskTrust: (initial: LaunchInitial) => void;
}) {
  const { synced } = useAppState();
  // Without a plugin's screen, once it has a session (started here, or elsewhere), that session opens instead.
  const open = worktree && !view ? sessionToOpen(worktree) : undefined;
  useEffect(() => {
    if (worktree && open) go({ name: "session", machine: worktree.machine.id, sessionId: open.sessionId }, { replace: true });
  }, [worktree, open]);

  if (!worktree) {
    return (
      <div className="mx-auto max-w-3xl p-6 text-sm text-muted-foreground">
        <HomeLink />
        {/* Before the Gasho server's first snapshot, no worktree is known yet. */}
        <p className="mt-4">{synced ? "この worktree はサイドバーにありません。" : "読み込み中…"}</p>
      </div>
    );
  }
  if (view) {
    return (
      <div className="flex h-full flex-col">
        <SessionTabs worktree={worktree} view={view} onAction={onSessionAction} onAskTrust={onAskTrust} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PluginWorktreeView worktree={worktree} view={view} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <SessionTabs worktree={worktree} onAction={onSessionAction} onAskTrust={onAskTrust} />
      <div className="mx-auto w-full max-w-3xl space-y-4 p-6 text-sm text-muted-foreground">
        <HomeLink />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">{worktreeTitle(worktree)}</h1>
          <p className="truncate text-xs">
            {worktree.name && `${worktreeOrigin(worktree)} · `}
            {worktree.machine.name} · {worktree.path}
          </p>
        </div>
        <NoSession worktree={worktree} onAskTrust={onAskTrust} />
        {worktree.registered ? (
          <p>登録したリポジトリ{worktree.repo ? `（${worktree.repo}）` : ""}の worktree なので、git の一覧にあるあいだはサイドバーに出ます。</p>
        ) : (
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={() => {
              forgetWorktree(worktree.machine.id, worktree.path);
              go({ name: "home" }, { replace: true });
            }}
          >
            サイドバーから外す
          </button>
        )}
      </div>
    </div>
  );
}

/** What to do in a worktree without a session: start one ("＋" after the tabs, or here), or open a past conversation. */
function NoSession({ worktree, onAskTrust }: { worktree: WorktreeSessions; onAskTrust: (initial: LaunchInitial) => void }) {
  const hidden = hidesSessionTabs(useSessionListMode());
  const { canLaunch, launching, error, launch } = useWorktreeLaunch(worktree, onAskTrust);
  if (!hidden) return <p>この worktree にセッションはありません。タブの右の「＋」で新しいセッションを起動するか、左の履歴から過去の会話を開き直せます。</p>;
  return (
    <>
      <p>この worktree にセッションはありません。新しいセッションを起動するか、上の行の左の履歴から過去の会話を開き直せます。</p>
      <div className="flex flex-wrap items-center gap-3">
        <LaunchMenu machine={worktree.machine} onPick={(agent, account) => void launch(agent, account)}>
          <button
            type="button"
            onClick={() => void launch()}
            disabled={!canLaunch || launching}
            title={canLaunch ? undefined : "接続していて、セッションの端末を作れる working server でだけ起動できます"}
            className={BUTTON_PRIMARY}
          >
            {launching ? <LoaderCircle className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            この worktree で新しいセッションを起動
          </button>
        </LaunchMenu>
        {error && (
          <p role="alert" className="min-w-0 break-words text-red-400">
            {error}
          </p>
        )}
      </div>
    </>
  );
}

function HomeLink() {
  return (
    <button
      type="button"
      onClick={() => go({ name: "home" })}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      ホーム
    </button>
  );
}
