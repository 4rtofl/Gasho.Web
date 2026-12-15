// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// #/accounts: the accounts of Claude Code and Codex (with unified-accounts, also Antigravity's and the API connections) on each working server, on a phone's screen (the sidebar's
// アカウント under 設定). A computer shows the same part in the popover of the sidebar's アカウント button.
import { AccountsPanel } from "@/components/accounts";
import { UNIFIED_ACCOUNTS } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";

export function AccountsView() {
  const unified = useBetaFeature(UNIFIED_ACCOUNTS);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">アカウント</h1>
        <p className="text-sm text-muted-foreground">
          {unified ? "working server ごとの、Claude Code・Codex・Antigravity・API 接続のアカウントです。" : "working server ごとの Claude Code と Codex のアカウントです。"}
        </p>
      </div>
      <AccountsPanel />
    </div>
  );
}
