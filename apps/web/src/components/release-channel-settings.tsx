// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings' 「Beta を有効にする」 (4rtofl/Gasho.Epic#261): the release channel of the Gasho server, the same for every
// browser. On is Beta (the default), Off is Stable. Turning it Off says first what changes; on Stable, the section says
// Stable's version of each program, and that one running a newer version stays as it is until Stable catches up.
// Not shown with an older Gasho server, which knows no channel (it is on Beta).
import { FlaskConical } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useEffect, useState } from "react";
import type { ReleaseChannel, WebUpdateInfo } from "@gasho/protocol";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, DIALOG_OVERLAY, DIALOG_PANEL } from "@/components/dialog-styles";
import { SettingsSection } from "@/components/settings-section";
import { Switch } from "@/components/ui/switch";
import { AHEAD_TEXT, STABLE_CONFIRM_LINES, channelOf, daemonAhead, hubAhead, latestOnStable, webAhead } from "@/lib/channel";
import { useFocusBack } from "@/lib/focus-back";
import { useSettingsSectionOpen } from "@/lib/settings-sections";
import { setReleaseChannel, useAppState } from "@/lib/store";
import { readWebUpdate } from "@/lib/web-update";

const TITLE = "Beta を有効にする";

export function ReleaseChannelSection() {
  const { server, connected } = useAppState();
  const [open, setOpen] = useSettingsSectionOpen("release-channel");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const channel = channelOf(server);
  if (!channel) return null;

  const change = async (to: ReleaseChannel): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    const r = await setReleaseChannel(to);
    setBusy(false);
    if (!r.ok) setError(r.error ?? "切り替えられませんでした。");
    return r.ok;
  };

  return (
    <>
      <SettingsSection
        icon={<FlaskConical className="size-4" />}
        title={TITLE}
        scope="server"
        description="On のあいだは、公開された新しいバージョンと Beta 機能を受け取ります（Beta）。Off にすると、Beta で試し終えたバージョンだけを受け取ります（Stable）。どのブラウザーでも同じです。"
        open={open}
        onOpenChange={setOpen}
        actions={
          <Switch
            checked={channel === "beta"}
            disabled={!connected || busy}
            aria-label={TITLE}
            title={TITLE}
            // Off (Stable) is asked first; On (Beta) at once.
            onCheckedChange={(on) => (on ? void change("beta") : setAsking(true))}
          />
        }
        notes={error && !asking && <p className="text-xs text-red-400">{error}</p>}
      >
        {channel === "stable" ? (
          <StableVersions />
        ) : (
          <p className="text-sm text-muted-foreground">Beta です。公開された最新のバージョンを、更新として受け取ります。</p>
        )}
      </SettingsSection>
      {/* Beside the section, not in it: its body is not drawn while it is folded. */}
      {asking && (
        <ConfirmStable
          busy={busy}
          error={error}
          onClose={() => {
            setAsking(false);
            setError(undefined);
          }}
          onConfirm={async () => {
            if (await change("stable")) setAsking(false);
          }}
        />
      )}
    </>
  );
}

/** gasho-web's state, read once while the section shows Stable (a page gasho-hub serves has none). */
function useWebInfo(checkedAt: number | undefined): WebUpdateInfo | undefined {
  const [info, setInfo] = useState<WebUpdateInfo>();
  useEffect(() => {
    let live = true;
    void readWebUpdate().then((r) => {
      if (live) setInfo(r.kind === "info" ? r.info : undefined);
    });
    return () => {
      live = false;
    };
  }, [checkedAt]);
  return info;
}

/** Stable's version of each program, and which runs a newer one (it stays until Stable catches up). */
export function StableVersions() {
  const { server, machines, latest } = useAppState();
  const web = useWebInfo(latest?.checkedAt);
  if (!latestOnStable(latest)) {
    return <p className="text-sm text-muted-foreground">Stable のバージョンを調べています…</p>;
  }
  const rows: {
    key: string;
    label: string;
    version?: string;
    ahead: boolean;
  }[] = [
    {
      key: "hub",
      label: "Gasho サーバー",
      version: latest?.hub,
      ahead: hubAhead(server, latest),
    },
    ...machines.map((m) => ({
      key: `daemon:${m.id}`,
      label: `gasho-daemon（${m.name}）`,
      version: latest?.daemon,
      ahead: daemonAhead(m, latest),
    })),
    ...(web?.channel === "stable"
      ? [
          {
            key: "web",
            label: "Web（gasho-web）",
            version: web.latest?.version,
            ahead: webAhead(web),
          },
        ]
      : []),
  ];
  return (
    <>
      <p className="text-xs text-muted-foreground">Stable の今のバージョン</p>
      <ul className="divide-y divide-border rounded-xl border border-border bg-background">
        {rows.map((r) => (
          <li key={r.key} className="p-3">
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{r.label}</span>
              <span className="font-mono text-xs text-foreground/80">{r.version ?? "まだ公開されていません"}</span>
            </p>
            {r.ahead && <p className="mt-0.5 text-xs text-muted-foreground">{AHEAD_TEXT}</p>}
          </li>
        ))}
      </ul>
      {latest?.hubError && <p className="text-xs text-muted-foreground">{latest.hubError}</p>}
      {latest?.error && <p className="text-xs text-muted-foreground">{latest.error}</p>}
      {web?.channel === "stable" && web.latestError && <p className="text-xs text-muted-foreground">{web.latestError}</p>}
    </>
  );
}

/** What turning Beta Off changes, asked before it is switched. */
function ConfirmStable({ busy, error, onClose, onConfirm }: { busy: boolean; error?: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const focusBack = useFocusBack();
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
          <AlertDialog.Title className="text-base font-semibold tracking-tight">Beta を Off にしますか？</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {STABLE_CONFIRM_LINES.map((line) => (
                <p key={line}>{line}</p>
              ))}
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
            <button type="button" onClick={() => void onConfirm()} disabled={busy} className={BUTTON_PRIMARY}>
              {busy ? "切り替えています…" : "Off にする"}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
