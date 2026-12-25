// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { Copy } from "lucide-react";
import { copyToClipboard } from "@/lib/utils";

/** A command (or several, a line each) to run on a machine (a working server, the Gasho server's, gasho-web's), copied with a click. */
export function CommandLine({ command }: { command: string }) {
  return (
    <button
      type="button"
      onClick={() => void copyToClipboard(command)}
      className="mt-1.5 flex w-full items-start gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-left font-mono text-[11px] text-foreground/80 hover:border-border-hover"
      title="コピー"
    >
      <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">{command}</span>
      <Copy className="mt-0.5 size-3.5 shrink-0" />
    </button>
  );
}
