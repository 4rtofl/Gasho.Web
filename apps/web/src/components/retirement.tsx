// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho.Web ends with this version (4rtofl/Gasho.Epic#1020): a notice at the top of the screen, until it is closed in
// this browser, that opens the guide to the app and to stopping gasho-web in place; and the same guide in the settings
// (views/settings-nav, 「Gasho.Web の終了」).
import { ChevronDown, Download, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { CommandLine } from "@/components/command-line";
import { SettingsCard } from "@/components/settings-section";
import { useFlag } from "@/lib/flag";
import { hubOrigin } from "@/lib/hub-url";
import { APPS, RETIREMENT_CLOSED_KEY, STOP_COMMANDS } from "@/lib/retirement";
import { go } from "@/lib/route";
import { cn } from "@/lib/utils";

const LINK = "font-medium text-foreground underline underline-offset-2 hover:no-underline";

/** How to move to the app, and how to stop gasho-web after that. `onLeave`: one of its buttons opened the 端末 screen. */
export function RetirementGuide({ onLeave }: { onLeave?: () => void }) {
  const openDevices = (section?: "updates") => {
    go({ name: "devices", section });
    onLeave?.();
  };
  return (
    <>
      <SettingsCard title="1. アプリを入れる" bodyClassName="space-y-3 text-[13px]">
        <ul className="space-y-3">
          {APPS.map((a) => (
            <li key={a.file} className="space-y-0.5">
              <p className="flex flex-wrap items-center gap-x-2">
                <span>{a.system}</span>
                <a href={a.url} className={cn(LINK, "inline-flex min-w-0 items-center gap-1 break-all")}>
                  <Download aria-hidden className="size-3.5 shrink-0" />
                  {a.file}
                </a>
              </p>
              <p className="text-xs text-muted-foreground">{a.open}</p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">スマートフォン用のアプリは、まだ配っていません。</p>
      </SettingsCard>
      <SettingsCard title="2. アプリをつなぐ" bodyClassName="space-y-2 text-[13px]">
        <p>アプリを開いて、次の 2 つを入力します。</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Gasho サーバーの URL：<code className="font-mono break-all">{hubOrigin()}</code>
          </li>
          <li>
            登録コード：
            <button type="button" onClick={() => openDevices()} className={LINK}>
              「端末」の画面
            </button>
            で、「ブラウザ」の「＋」を押すと出ます。
          </li>
        </ul>
      </SettingsCard>
      <SettingsCard title="3. gasho-web を止める" bodyClassName="space-y-3 text-[13px]">
        <p>アプリで使えるのを確かめてから止めます。止めると、この画面は開けなくなります。</p>
        <p>
          先に Gasho サーバーを最新の版に更新してください（
          <button type="button" onClick={() => openDevices("updates")} className={LINK}>
            「端末」の画面
          </button>
          から）。古い版のまま止めると、working server やアプリがつながらなくなることがあります。
        </p>
        <p>gasho-web を動かしているマシン（ふつうは Gasho サーバーと同じマシン）で、次のコマンドを実行します。</p>
        <p>コマンドは、gasho-web のファイルも消します。消すと、Gasho サーバーを 1.128.0 以前の版に戻せなくなります。新しい Gasho サーバーで問題が無いのを確かめてから実行してください。</p>
        <Commands system="Linux" command={STOP_COMMANDS.linux} />
        <Commands system="Mac" command={STOP_COMMANDS.mac} />
        <p className="text-xs text-muted-foreground">
          設定の <code className="font-mono">~/.config/gasho/web.env</code> は残ります。中の <code className="font-mono">GASHO_HUB_URL</code> は Gasho サーバーも読むので、消さないでください。
        </p>
      </SettingsCard>
    </>
  );
}

function Commands({ system, command }: { system: string; command: string }) {
  return (
    <div>
      <p className="text-xs font-medium">{system}</p>
      <CommandLine command={command} />
    </div>
  );
}

/** The notice at the top of the screen, until it is closed. */
export function RetirementNotice() {
  const [closed, setClosed] = useFlag(RETIREMENT_CLOSED_KEY, false);
  const [open, setOpen] = useState(false);
  const guide = useId();
  if (closed) return null;
  return (
    <section aria-label="Gasho.Web の終了のお知らせ" className="flex min-h-0 shrink-0 flex-col border-b border-amber-500/30 bg-amber-500/10 text-xs">
      <div className="flex shrink-0 items-start gap-3 px-3 py-2 md:px-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="min-w-0 flex-1 basis-60 text-amber-200">Gasho.Web は、この版で終わります。これからは、パソコン用のアプリ Gasho Canary を使ってください。</p>
          <NoticeButton expanded={open} controls={guide} onClick={() => setOpen((o) => !o)}>
            {open ? "移り方をたたむ" : "移り方を見る"}
            <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
          </NoticeButton>
        </div>
        <button
          type="button"
          onClick={() => setClosed(true)}
          aria-label="閉じる"
          title="閉じる（設定の「Gasho.Web の終了」で読み直せます）"
          className="grid size-6 shrink-0 place-items-center rounded-md text-amber-100 hover:bg-amber-500/10"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      </div>
      <div id={guide} hidden={!open} className="max-h-[60dvh] overflow-y-auto border-t border-amber-500/30 bg-background">
        {open && (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 p-3 md:p-4">
            <RetirementGuide onLeave={() => setOpen(false)} />
          </div>
        )}
      </div>
    </section>
  );
}

function NoticeButton({ expanded, controls, onClick, children }: { expanded: boolean; controls: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/10"
    >
      {children}
    </button>
  );
}
