// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The skills used in a turn, as tags of their names on its page (4rtofl/Gasho.Epic#322): a skill typed after "/" as
// the page's instruction, and those used, in order, under the answer. A tag pressed there tells what the skill does and how it was used. The colors are the design's (案A).
import { BookOpen } from "lucide-react";
import { useState } from "react";
import { clockTime } from "@/lib/format";
import type { SkillUse } from "@/lib/turns";
import { cn } from "@/lib/utils";

const TAG =
  "inline-flex max-w-full items-center gap-[5px] rounded-md border border-[#3d3160] bg-[#1e1830] px-2 py-px font-mono text-xs leading-5 whitespace-nowrap text-[#cdbbff]";

/** A skill's name in a small purple box; `icon` puts a book before it. */
export function SkillTag({ name, icon = false, className }: { name: string; icon?: boolean; className?: string }) {
  return (
    <span className={cn(TAG, className)}>
      {icon && <BookOpen aria-hidden className="size-3 shrink-0" />}
      <span className="truncate">{name}</span>
    </span>
  );
}

/** A page's instruction that is a skill typed after "/": its tag and arguments, and the start of what the skill does. */
export function TypedSkill({ use }: { use: Omit<SkillUse, "tools"> }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SkillTag name={use.skill.name} icon />
        {use.args && <span className="min-w-0 break-words whitespace-pre-wrap text-foreground/85">{use.args}</span>}
      </div>
      {use.skill.description && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{use.skill.description}</p>}
    </>
  );
}

/** Under a page's answer: the skills used, in order; the one pressed tells what it does, when and how it was used. */
export function UsedSkills({ uses }: { uses: readonly SkillUse[] }) {
  const [open, setOpen] = useState<number>();
  const shown = open === undefined ? undefined : uses[open];
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        <span className="mr-0.5">使ったスキル</span>
        {uses.map((u, i) => (
          <button
            key={i}
            type="button"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? undefined : i)}
            className="inline-flex min-h-8 max-w-full items-center rounded-md focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <SkillTag name={u.skill.name} className={cn("hover:border-[#6d5aa8]", open === i && "border-[#6d5aa8] bg-[#2d2448]")} />
          </button>
        ))}
      </div>
      {shown && (
        <div className="mt-1 rounded-[10px] border border-[#2f2f36] bg-[#141417] px-3 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
          <p className="flex flex-wrap items-center gap-x-2">
            <span className="font-mono text-[13px] font-medium break-all text-[#cdbbff]">{shown.skill.name}</span>
            <span className="text-xs text-muted-foreground">
              {shown.ts ? `${clockTime(shown.ts)} · ` : ""}
              {shown.by === "person" ? "あなたが打った" : "Claude が使った"}
            </span>
          </p>
          {shown.skill.description && <p className="mt-1.5 text-xs leading-relaxed text-foreground/80">{shown.skill.description}</p>}
          <p className="mt-1.5 text-xs text-muted-foreground">
            {shown.args && (
              <>
                渡した引数 <span className="font-mono break-all text-foreground/80">{shown.args}</span> ·{" "}
              </>
            )}
            この間のツール {shown.tools} 回
          </p>
        </div>
      )}
    </div>
  );
}
