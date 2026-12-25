// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// On the settings screen: the headings of 「手で決めた状態」 (lib/grouping-manual), to add, rename, move up and down and
// remove, as the plugin Worktree Status 1.0.0 had them (4rtofl/Gasho.Epic#221). Every change is kept on the Gasho server
// at once, the same for every browser (heading.*): the sidebar shows it without a reload. Not shown with an older Gasho
// server, which keeps no headings.
import { ArrowDown, ArrowUp, Plus, Tags, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { CommandResult, WorktreeHeading } from "@gasho/protocol";
import { SettingsSection } from "@/components/settings-section";
import { MAX_HEADING_TITLE } from "@/lib/grouping-manual";
import { addHeading, moveHeading, removeHeading, renameHeading, useAppSelector } from "@/lib/store";
import { cn } from "@/lib/utils";

const FIELD = "w-full min-w-0 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-border-hover";
const BUTTON =
  "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5";
const SECONDARY = "border-border bg-surface text-foreground hover:border-border-hover hover:bg-surface-hover";
const GHOST = "border-transparent text-muted-foreground hover:bg-surface-hover hover:text-foreground";

interface RowProps {
  heading: WorktreeHeading;
  index: number;
  count: number;
  onRename: (title: string) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}

/** A heading's name is kept once it is left (Enter or another field), so that the sidebar does not change at every key. */
function HeadingRow({ heading, index, count, onRename, onMove, onRemove }: RowProps) {
  const [draft, setDraft] = useState(heading.title);
  // What another browser saved shows here.
  useEffect(() => setDraft(heading.title), [heading.title]);
  const commit = () => {
    const title = draft.trim();
    // A heading has a name: an empty one is not kept.
    if (!title || title === heading.title) setDraft(heading.title);
    else onRename(title);
  };
  const n = index + 1;
  return (
    <li className="flex items-center gap-1.5">
      <input
        value={draft}
        maxLength={MAX_HEADING_TITLE}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(heading.title);
        }}
        aria-label={`見出し ${n} の名前`}
        className={FIELD}
      />
      <button type="button" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`見出し ${n} を上へ`} title="上へ" className={cn(BUTTON, GHOST, "w-8 px-0")}>
        <ArrowUp />
      </button>
      <button type="button" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`見出し ${n} を下へ`} title="下へ" className={cn(BUTTON, GHOST, "w-8 px-0")}>
        <ArrowDown />
      </button>
      <button type="button" onClick={onRemove} aria-label={`見出し ${n} を消す`} className={cn(BUTTON, GHOST)}>
        <Trash2 />
        消す
      </button>
    </li>
  );
}

export function HeadingSettingsSection() {
  const headings = useAppSelector((s) => s.server?.headings);
  const [title, setTitle] = useState("");
  // The name being added, still in its field: it is not sent again until the answer.
  const [adding, setAdding] = useState<string>();
  const [error, setError] = useState<string>();
  if (!headings) return null;
  const save = async (saving: Promise<CommandResult>) => {
    setError(undefined);
    const r = await saving;
    if (!r.ok) setError(r.error ?? "Gasho サーバーが断りました。");
    return r.ok;
  };
  const name = title.trim();
  const canAdd = name !== "" && name !== adding;
  const add = async () => {
    if (!canAdd) return;
    setAdding(name);
    const added = await save(addHeading(name));
    setAdding((a) => (a === name ? undefined : a));
    // Refused, the name stays to be sent again; so does another typed meanwhile.
    if (added) setTitle((t) => (t.trim() === name ? "" : t));
  };
  return (
    <SettingsSection
      icon={<Tags className="size-4" />}
      title="worktree の見出し"
      scope="server"
      description="サイドバーの worktree の分け方「手で決めた状態」の見出しです。どのブラウザーでも同じです。"
      actions={<span className="text-sm">{headings.length === 0 ? "なし" : `${headings.length} 個`}</span>}
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        サイドバーの worktree の一覧の ▤ のメニューで、分け方を「手で決めた状態」にすると、この順に見出しが並びます。worktree の行を見出しへドラッグすると、その見出しに入ります。どの見出しにも入れていない
        worktree と、消した見出しにあった worktree は、最後の「その他」に並びます。見出しと、worktree を入れた見出しは、どのブラウザーでも同じです。
      </p>
      {headings.length === 0 ? (
        <p className="text-xs text-muted-foreground">見出しはありません。どの worktree も「その他」に並びます。</p>
      ) : (
        <ol className="space-y-2">
          {headings.map((h, i) => (
            <HeadingRow
              key={h.id}
              heading={h}
              index={i}
              count={headings.length}
              onRename={(t) => void save(renameHeading(h.id, t))}
              onMove={(delta) => void save(moveHeading(h.id, delta))}
              onRemove={() => void save(removeHeading(h.id))}
            />
          ))}
        </ol>
      )}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input value={title} maxLength={MAX_HEADING_TITLE} onChange={(e) => setTitle(e.target.value)} placeholder="新しい見出しの名前" aria-label="新しい見出しの名前" className={FIELD} />
        <button type="submit" disabled={!canAdd} className={cn(BUTTON, SECONDARY)}>
          <Plus />
          見出しを足す
        </button>
      </form>
      {error && <p className="text-xs text-red-500">保存できませんでした：{error}</p>}
    </SettingsSection>
  );
}
