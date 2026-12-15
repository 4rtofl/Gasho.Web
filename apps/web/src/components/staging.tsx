// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { pageStaging } from "@/lib/hub-url";
import { resumeStaging, useAppSelector } from "@/lib/store";

/**
 * On the staging of a pull request (gasho-web started with GASHO_STAGING=1): its mark and the number of its pull request
 * in a corner, and, once the connection dropped, a screen saying it pauses, with a button that wakes it by loading the
 * page again. Nothing elsewhere.
 */
export function StagingLayer() {
  const paused = useAppSelector((s) => s.paused);
  // Read once /web/config.json is: the store reads it before anything else, and tells of it (auth) after.
  useAppSelector((s) => s.auth);
  const staging = pageStaging();
  if (!staging) return null;
  return (
    <>
      <div
        aria-label={staging.pr ? `検証ステージ（PR #${staging.pr}）` : "検証ステージ"}
        className="pointer-events-none fixed bottom-[calc(0.5rem+var(--safe-bottom))] left-2 z-[100] rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200 opacity-80"
      >
        検証ステージ{staging.pr && ` · PR #${staging.pr}`}
      </div>
      {paused && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-background/85 p-4 backdrop-blur-sm">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="staging-paused-title"
            aria-describedby="staging-paused-text"
            className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-surface p-6 text-center shadow-2xl"
          >
            <h2 id="staging-paused-title" className="text-base font-semibold text-foreground">
              休止中
            </h2>
            <p id="staging-paused-text" className="text-sm text-muted-foreground">
              しばらく触られなかったか、接続が切れたので、この検証ステージは休んでいます。「再開する」で起こして、ページを読み込み直します。
            </p>
            <button
              type="button"
              autoFocus
              onClick={resumeStaging}
              className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              再開する
            </button>
          </div>
        </div>
      )}
    </>
  );
}
