// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The clone dialog (4rtofl/Gasho.Epic#335): one box where the repository, the folder it goes into and its name are
// picked in turn, each kept as a chip at the box's left (its × goes back to it); then the clone and the registration as
// they go (lib/clone.ts), and what can be done next.
// Built on EasyUI's Spotlight Search as command-palette.tsx takes it: a box over a list whose one highlight glides to
// the row picked with ↑↓ or the mouse, Enter running it; EasyUI's Skeleton while the repositories are read.
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Book, Check, ChevronRight, Folder, LoaderCircle, Search, Server, TriangleAlert, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MachineInfo } from "@gasho/protocol";
import { DIALOG_OVERLAY } from "@/components/dialog-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { canClone, cannotCloneWhy, type CloneEnd, cloneAndRegister, registerCloned, type Unfinished } from "@/lib/clone";
import { loadCloneable, matchingRepos, useCloneable } from "@/lib/cloneable";
import { childPath, folderNameProblem, knownFolders, type PickedRepo, placeChoices, typedRepo } from "@/lib/folders";
import { useFocusBack } from "@/lib/focus-back";
import { onConnected, useAppState } from "@/lib/store";
import { composing, keepOpenWhileComposing } from "@/lib/text-input";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const TITLE = "リポジトリを clone";
const spring = { type: "spring", stiffness: 520, damping: 40, mass: 0.6 } as const;
/** The one colour besides black and greys: the mark of the row picked, what goes on, and the steps done. */
const ACCENT = "text-emerald-400";
const STEPS = ["リポジトリ", "置き場所", "名前", "clone"] as const;
const TYPE_TO_CLONE = "owner/name か URL を入れると、そのまま clone できます。";

/** Where the clone goes: the working server and its folder. */
interface Place {
  machine: string;
  machineName: string;
  path: string;
}

type Step =
  | { at: "repo" }
  | { at: "place"; repo: PickedRepo }
  | { at: "name"; repo: PickedRepo; place: Place }
  | { at: "clone" | "register" | "done"; repo: PickedRepo; place: Place; path: string; since: number }
  | { at: "failed"; repo: PickedRepo; place: Place; error: string }
  | { at: "unregistered"; repo: PickedRepo; place: Place; path: string; error: string }
  /** The connection was lost while cloning (`while: "clone"`) or registering. */
  | { at: "lost"; repo: PickedRepo; place: Place; unfinished: Unfinished; while: "clone" | "register" };

type Icon = "repo" | "folder" | "server" | "go" | "x";
type StageState = "run" | "ok" | "fail" | "warn" | "wait";

type Row =
  | { kind: "head"; key: string; label: string; server?: boolean; right?: string; dim?: boolean }
  | { kind: "item"; key: string; icon: Icon; accent?: boolean; mono?: boolean; pre?: string; main: string; sub?: string; right?: string; run?: () => void }
  | { kind: "skeleton"; key: string; widths: [string, string] }
  | { kind: "stage"; key: string; state: StageState; label: string; mono?: boolean; since?: number }
  | { kind: "note"; key: string; text: string; mono?: boolean }
  | { kind: "box"; key: string; tone: "red" | "amber" | "plain"; title: string; lines: { text: string; mono?: boolean }[] };

const ICONS: Record<Icon, ReactNode> = {
  repo: <Book />,
  folder: <Folder />,
  server: <Server />,
  go: <ArrowRight />,
  x: <X />,
};

const TONES = {
  red: "border-red-400/30 bg-red-400/10 text-red-300",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  plain: "border-border bg-surface-raised text-foreground",
};

/** A folder's path as two parts: the folders it is in, and its own name. */
function split(path: string): { pre: string; main: string } {
  const at = path.lastIndexOf("/");
  return at <= 0 && path.length <= 1 ? { pre: "", main: path } : { pre: path.slice(0, at + 1), main: path.slice(at + 1) };
}

function placeWhy(c: ReturnType<typeof placeChoices>[number]): string {
  if (c.why === "repos") return `登録したリポジトリが ${c.count} つあるフォルダー`;
  if (c.why === "holder") return `信頼しているフォルダーが ${c.count} つあるフォルダー`;
  return "Claude Code が信頼しているフォルダー";
}

/**
 * The dialog. While a clone goes on it stays open, whatever is pressed. `onCloned`: cloned and registered (the working
 * server and the repository's folder). `onStartSession`: 「ここでセッションを始める」, called once the dialog has closed.
 */
export function ClonePalette({
  open,
  onClose,
  onCloned,
  onStartSession,
}: {
  open: boolean;
  onClose: () => void;
  onCloned?: (machine: string, path: string) => void;
  onStartSession: (machine: string, path: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  // Closed, the focus goes back to what opened the dialog (it has no Dialog.Trigger); then the session's form opens.
  const back = useFocusBack();
  const after = useRef<() => void>(undefined);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={DIALOG_OVERLAY} />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={keepOpenWhileComposing}
          onOpenAutoFocus={(e) => {
            back.opened();
            const first = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("input:not(:disabled), [role=listbox][tabindex]");
            if (first) {
              e.preventDefault();
              first.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            back.closed(e);
            const run = after.current;
            after.current = undefined;
            run?.();
          }}
          className="fixed top-[calc(var(--safe-top)+0.75rem)] left-1/2 z-[91] flex max-h-[calc(100dvh-var(--safe-top)-1.5rem)] w-[min(37.5rem,calc(100vw-1rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-surface text-sm shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:top-16"
        >
          <Dialog.Title className="sr-only">{TITLE}</Dialog.Title>
          <PaletteBody
            onBusyChange={setBusy}
            onClose={onClose}
            onCloned={(machine, path) => onCloned?.(machine, path)}
            onStartSession={(machine, path) => {
              after.current = () => onStartSession(machine, path);
              onClose();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** What the dialog holds while it is open: drawn afresh each time it opens, at the repository. */
function PaletteBody({
  onBusyChange,
  onClose,
  onCloned,
  onStartSession,
}: {
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
  onCloned: (machine: string, path: string) => void;
  onStartSession: (machine: string, path: string) => void;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const { machines } = useAppState();
  const usable = useMemo(() => machines.filter(canClone), [machines]);
  const usableIds = usable.map((m) => m.id);
  const [step, setStep] = useState<Step>({ at: "repo" });
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  /** The key of the row picked with ↑↓ or the mouse, which others may come in above; none yet, or gone: the first row. */
  const [pickedKey, setPickedKey] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const byKeyboard = useRef(false);
  const mouseAt = useRef<{ x: number; y: number }>(undefined);
  const cloneable = useCloneable(usableIds);

  const busy = step.at === "clone" || step.at === "register";
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  // The repositories are read from every working server that can clone, as the dialog opens, as one connects, and as the
  // page connects again to the Gasho server (what was being read was lost with the connection).
  const usableKey = usableIds.join("\n");
  useEffect(() => {
    const read = () => {
      for (const m of usableKey.split("\n").filter(Boolean)) loadCloneable(m);
    };
    read();
    return onConnected(read);
  }, [usableKey]);

  const inInput = step.at === "repo" || step.at === "place" || step.at === "name";
  const go = (next: Step, typed = "") => {
    setStep(next);
    setQuery(typed);
    setPickedKey(undefined);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const toRepo = (repo?: PickedRepo) => go({ at: "repo" }, repo?.label ?? "");
  const toPlace = (repo: PickedRepo) => go({ at: "place", repo });
  const pickRepo = (repo: PickedRepo) => toPlace(repo);
  const pickPlace = (repo: PickedRepo, place: Place) => {
    setName(repo.folder ?? "");
    go({ at: "name", repo, place });
  };

  const start = async (repo: PickedRepo, place: Place, folder: string) => {
    const path = childPath(place.path, folder);
    go({ at: "clone", repo, place, path, since: Date.now() });
    const end = await cloneAndRegister(place.machine, { parent: place.path, repo: repo.spec, name: folder }, path, () =>
      setStep({ at: "register", repo, place, path, since: Date.now() }),
    );
    settle(repo, place, end);
  };
  const retryRegister = async (repo: PickedRepo, place: Place, path: string) => {
    go({ at: "register", repo, place, path, since: Date.now() });
    settle(repo, place, await registerCloned(place.machine, path));
  };
  const settle = (repo: PickedRepo, place: Place, end: CloneEnd) => {
    if (end.kind === "done") {
      onCloned(place.machine, end.path);
      go({ at: "done", repo, place, path: end.path, since: 0 });
    } else if (end.kind === "failed") go({ at: "failed", repo, place, error: end.error });
    else if (end.kind === "unregistered") go({ at: "unregistered", repo, place, path: end.path, error: end.reason });
    else go({ at: "lost", repo, place, unfinished: end.unfinished, while: end.while });
  };

  // ---- the rows ----
  const rows: Row[] = [];
  const head = (key: string, label: string, more: Partial<Extract<Row, { kind: "head" }>> = {}) => rows.push({ kind: "head", key, label, ...more });
  const item = (r: Omit<Extract<Row, { kind: "item" }>, "kind">) => rows.push({ kind: "item", ...r });
  const note = (key: string, text: string, mono?: boolean) => rows.push({ kind: "note", key, text, mono });
  const box = (key: string, tone: "red" | "amber" | "plain", title: string, lines: { text: string; mono?: boolean }[] = []) =>
    rows.push({ kind: "box", key, tone, title, lines });

  if (inInput && usable.length === 0) {
    box("none", "plain", "clone できる working server がありません", [{ text: "接続していて、gasho-daemon が 0.10.0 以上の working server が必要です。" }]);
    if (machines.length > 0) head("servers", "working server");
    for (const m of machines) item({ key: `server:${m.id}`, icon: "server", main: m.name, right: cannotCloneWhy(m) });
  } else if (step.at === "repo") {
    const typed = typedRepo(query);
    const listed = (r: { owner: string; name: string }) => `${r.owner}/${r.name}`.toLowerCase();
    const typedRow = typed && !cloneable.repos.some((r) => listed(r) === typed.label.toLowerCase()) ? typed : undefined;
    const repoItem = (key: string, r: PickedRepo, sub?: string, right?: string) => {
      const [owner, ...rest] = r.label.split("/");
      const named = rest.length > 0;
      item({ key, icon: "repo", mono: true, pre: named ? `${owner}/` : undefined, main: named ? rest.join("/") : r.label, sub, right, run: () => pickRepo(r) });
    };
    const typedItem = () => typedRow && repoItem("typed", typedRow, "入れたとおりに clone します");
    if (cloneable.loading) {
      typedItem();
      head("mine", "GitHub のあなたのリポジトリ", { right: "読み込んでいます" });
      for (const [i, widths] of (
        [
          ["46%", "72%"],
          ["38%", "60%"],
          ["52%", "66%"],
          ["34%", "54%"],
        ] as [string, string][]
      ).entries())
        rows.push({ kind: "skeleton", key: `skeleton:${i}`, widths });
    } else if (cloneable.error) {
      typedItem();
      box("listfail", "plain", "候補を取れませんでした", [{ text: TYPE_TO_CLONE }, { text: cloneable.error, mono: true }]);
    } else {
      const shown = matchingRepos(cloneable.repos, query);
      head("mine", query.trim() ? "一致するリポジトリ" : "GitHub のあなたのリポジトリ");
      typedItem();
      for (const r of shown) {
        const full = `${r.owner}/${r.name}`;
        repoItem(`repo:${full}`, { spec: full, label: full, folder: r.name }, r.description, r.language);
      }
      if (!typedRow && shown.length === 0) note("nomatch", `一致するリポジトリがありません。${TYPE_TO_CLONE}`);
    }
  } else if (step.at === "place") {
    const typed = query.trim();
    const place = (m: MachineInfo, path: string): Place => ({ machine: m.id, machineName: m.name, path });
    if (typed.startsWith("/")) {
      const path = typed.replace(/\/+$/, "") || "/";
      head("typed", "入れたフォルダー");
      for (const m of usable) item({ key: `typed:${m.id}`, icon: "folder", mono: true, main: path, sub: m.name, run: () => pickPlace(step.repo, place(m, path)) });
    }
    const q = typed.normalize("NFKC").toLowerCase();
    let offered = 0;
    for (const m of usable) {
      const choices = placeChoices(m.folders ?? [], m.repos ?? []).filter((c) => c.path.normalize("NFKC").toLowerCase().includes(q));
      if (choices.length === 0) continue;
      offered += choices.length;
      head(`server:${m.id}`, m.name, { server: true });
      for (const c of choices) {
        item({ key: `place:${m.id}:${c.path}`, icon: "folder", mono: true, ...split(c.path), sub: placeWhy(c), run: () => pickPlace(step.repo, place(m, c.path)) });
      }
    }
    if (offered === 0 && !typed.startsWith("/")) note("noplace", "一致するフォルダーがありません。/ から始まるパスを入れると、そのフォルダーに clone できます。");
    for (const m of machines.filter((x) => !canClone(x))) {
      head(`off:${m.id}`, m.name, { server: true, dim: true, right: `${cannotCloneWhy(m)}のため、いまは clone できません` });
    }
  } else if (step.at === "name") {
    const { repo, place } = step;
    const target = childPath(place.path, name);
    const m = machines.find((x) => x.id === place.machine);
    const problem =
      !m || !canClone(m)
        ? `${place.machineName} では、いま clone できません（${m ? cannotCloneWhy(m) : "オフライン"}）。置き場所を選び直してください。`
        : (folderNameProblem(name) ?? (knownFolders(m).has(target) ? "このフォルダーはもうあります。別の名前にしてください。" : undefined));
    head("at", "clone する場所");
    item({
      key: "target",
      icon: problem ? "folder" : "go",
      accent: !problem,
      mono: true,
      pre: place.path === "/" ? "/" : `${place.path.replace(/\/+$/, "")}/`,
      main: name || "…",
      sub: `${repo.label} を ${place.machineName} に clone します`,
      run: problem ? undefined : () => void start(repo, place, name),
    });
    if (problem) box("problem", "red", problem);
  } else {
    const at = step.at;
    const s1: StageState = at === "clone" ? "run" : at === "failed" ? "fail" : at === "lost" && step.while === "clone" ? "warn" : "ok";
    const s2: StageState =
      at === "register" ? "run" : at === "done" ? "ok" : at === "unregistered" ? "fail" : at === "lost" && step.while === "register" ? "warn" : "wait";
    rows.push({ kind: "stage", key: "clone", state: s1, mono: true, label: `gh repo clone ${step.repo.label}`, since: at === "clone" ? step.since : undefined });
    rows.push({ kind: "stage", key: "register", state: s2, label: "サイドバーに出るように登録" });
    if (at === "clone" || at === "register") note("wait", "大きいリポジトリでは最長 10 分かかります。終わるまで、この画面は閉じられません。");
    const close = () => item({ key: "close", icon: "x", main: "閉じる", run: onClose });
    if (at === "done") {
      note("path", step.path, true);
      item({ key: "start", icon: "go", accent: true, main: "ここでセッションを始める", run: () => onStartSession(step.place.machine, step.path) });
      close();
    } else if (at === "failed") {
      box("failed", "red", "clone できませんでした", [{ text: step.error, mono: true }]);
      item({ key: "again", icon: "repo", main: "リポジトリを選び直す", run: () => toRepo(step.repo) });
      close();
    } else if (at === "unregistered") {
      box("unregistered", "amber", "clone できましたが、登録できませんでした", [{ text: step.path, mono: true }, { text: step.error }]);
      item({ key: "register", icon: "go", accent: true, main: "もう一度登録する", run: () => void retryRegister(step.repo, step.place, step.path) });
      close();
    } else if (at === "lost") {
      const u = step.unfinished;
      box("lost", "amber", u.title, [{ text: u.path, mono: true }, { text: u.reason }, { text: u.hint }]);
      close();
    }
  }

  // ---- the highlight ----
  const actions = rows.filter((r): r is Extract<Row, { kind: "item" }> => r.kind === "item" && r.run !== undefined);
  const active = Math.max(0, actions.findIndex((r) => r.key === pickedKey));
  const [hl, setHl] = useState<{ key: string; y: number; h: number } | null>(null);
  const activeKey = actions[active]?.key;
  useLayoutEffect(() => {
    const el = activeKey ? rowRefs.current.get(activeKey) : undefined;
    const scroller = scrollRef.current;
    if (!activeKey || !el || !scroller) {
      setHl(null);
      return;
    }
    const y = el.offsetTop;
    const h = el.offsetHeight;
    setHl((cur) => (cur?.key === activeKey && cur.y === y && cur.h === h ? cur : { key: activeKey, y, h }));
    // Kept in view as the keys move to it, and as rows that come in above move it.
    const moved = hl?.key === activeKey && hl.y !== y;
    if (byKeyboard.current || moved) {
      byKeyboard.current = false;
      if (el.offsetTop < scroller.scrollTop) scroller.scrollTop = el.offsetTop - 4;
      else if (el.offsetTop + el.offsetHeight > scroller.scrollTop + scroller.clientHeight)
        scroller.scrollTop = el.offsetTop + el.offsetHeight - scroller.clientHeight + 4;
    }
  });
  // At each step the keys go to the box (the × of a chip that had the focus is gone); out of it, once the clone
  // started, to the list.
  useEffect(() => {
    (inInput ? inputRef.current : listRef.current)?.focus();
  }, [step, inInput]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (composing(e)) return;
    const n = actions.length;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n > 0) {
      e.preventDefault();
      byKeyboard.current = true;
      setPickedKey(actions[(active + (e.key === "ArrowDown" ? 1 : -1) + n) % n]?.key);
    } else if (e.key === "Enter") {
      e.preventDefault();
      actions[active]?.run?.();
    } else if (e.key === "Backspace" && e.currentTarget === inputRef.current && inputRef.current.value === "") {
      if (step.at === "place") {
        e.preventDefault();
        toRepo(step.repo);
      } else if (step.at === "name") {
        e.preventDefault();
        toPlace(step.repo);
      }
    }
  };

  // The mouse picks the row it moves to. Safari says it moved also when it rests and the rows move under it.
  const onMouseMove = (e: MouseEvent<HTMLElement>) => {
    const was = mouseAt.current;
    mouseAt.current = { x: e.screenX, y: e.screenY };
    if (!was || (was.x === e.screenX && was.y === e.screenY)) return;
    const on = actions.find((r) => rowRefs.current.get(r.key)?.contains(e.target as Node));
    if (on && on.key !== activeKey) setPickedKey(on.key);
  };

  const placeholder =
    step.at === "repo" ? "clone するリポジトリ（owner/name か URL）" : step.at === "place" ? "置くフォルダーを探すか、/ から始まるパスを入れる" : "フォルダーの名前";
  const status =
    step.at === "clone"
      ? "clone しています"
      : step.at === "register"
        ? "登録しています"
        : step.at === "done"
          ? "終わりました"
          : step.at === "failed"
            ? "clone できませんでした"
            : step.at === "unregistered"
              ? "登録できませんでした"
              : step.at === "lost"
                ? step.unfinished.title
                : "";
  const repoChip = step.at === "repo" ? undefined : step.repo;
  const placeChip = step.at === "repo" || step.at === "place" ? undefined : step.place;
  const current = step.at === "repo" ? 0 : step.at === "place" ? 1 : step.at === "name" ? 2 : 3;
  const activeId = actions[active] ? `${id}-${actions[active].key}` : undefined;

  return (
    <>
      <div className="flex min-h-[3.625rem] shrink-0 flex-wrap items-center gap-2 px-4 py-2.5">
        <Search aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
        {repoChip && (
          <Chip label={repoChip.label} title={repoChip.spec} back={inInput ? { label: "リポジトリを選び直す", run: () => toRepo(repoChip) } : undefined} />
        )}
        {placeChip && repoChip && (
          <Chip
            label={`…/${placeChip.path.split("/").filter(Boolean).pop() ?? "/"}`}
            title={`${placeChip.machineName} ${placeChip.path}`}
            back={inInput ? { label: "置き場所を選び直す", run: () => toPlace(repoChip) } : undefined}
          />
        )}
        {/* 16px on phones stops iOS zooming into the box, which would push the list out of the screen. */}
        {inInput ? (
          <input
            ref={inputRef}
            value={step.at === "name" ? name : query}
            disabled={usable.length === 0}
            onChange={(e) => {
              if (step.at === "name") setName(e.target.value);
              else {
                setQuery(e.target.value);
                setPickedKey(undefined);
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            role="combobox"
            aria-label={placeholder}
            aria-expanded
            aria-controls={id}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            className="h-9 min-w-[11.25rem] flex-1 bg-transparent font-mono text-[16px] text-foreground sm:text-[15px] outline-none placeholder:font-sans placeholder:text-muted-foreground disabled:opacity-60"
          />
        ) : (
          <span role="status" className="flex-1 text-muted-foreground">
            {status}
          </span>
        )}
      </div>

      <div ref={scrollRef} onMouseMove={onMouseMove} className="h-[22.5rem] min-h-0 shrink overflow-y-auto overscroll-contain border-t border-border sm:h-[23.75rem]">
        <div
          id={id}
          ref={listRef}
          role="listbox"
          aria-label={inInput ? placeholder : status}
          tabIndex={inInput ? undefined : -1}
          aria-activedescendant={inInput ? undefined : activeId}
          onKeyDown={inInput ? undefined : onKeyDown}
          className="relative flex flex-col gap-0.5 p-1.5 outline-none"
        >
          {hl && (
            <motion.div
              aria-hidden
              initial={false}
              animate={{ y: hl.y, height: hl.h }}
              transition={reduce ? { duration: 0 } : spring}
              className="pointer-events-none absolute inset-x-1.5 top-0 rounded-[10px] bg-surface-raised"
            />
          )}
          {rows.map((r) => {
            switch (r.kind) {
              case "head":
                return (
                  <p key={r.key} className={cn("mx-3 mt-2 mb-1 flex items-center gap-1.5 text-xs", r.dim ? "text-neutral-600" : "text-muted-foreground")}>
                    {r.server && <Server className="size-[13px] shrink-0" />}
                    <span className="min-w-0 truncate">{r.label}</span>
                    {r.right && <span className="ml-auto shrink-0 text-muted-foreground">{r.right}</span>}
                  </p>
                );
              case "item": {
                const on = r.run !== undefined && r.key === activeKey;
                return (
                  <div
                    key={r.key}
                    id={`${id}-${r.key}`}
                    ref={(el) => {
                      if (el) rowRefs.current.set(r.key, el);
                      else rowRefs.current.delete(r.key);
                    }}
                    role="option"
                    aria-selected={on}
                    aria-disabled={r.run ? undefined : true}
                    // The box keeps the focus, and with it the keys.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => r.run?.()}
                    className={cn("relative flex items-center gap-3 rounded-[10px] px-3 py-2", r.run ? "cursor-pointer" : "cursor-default opacity-50")}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-[30px] shrink-0 place-items-center rounded-lg transition-colors [&>svg]:size-[15px]",
                        r.accent ? cn(ACCENT, on ? "bg-emerald-400/20" : "bg-emerald-400/10") : cn("text-muted-foreground", on ? "bg-surface-hover" : "bg-surface-raised"),
                      )}
                    >
                      {ICONS[r.icon]}
                    </span>
                    <span className="min-w-0 flex-1">
                      {/* A long path loses the folders it is in first: the folder's own name stays. */}
                      <span className={cn("flex min-w-0 text-[13px] text-foreground", r.mono && "font-mono")}>
                        {r.pre && <span className="min-w-0 truncate text-muted-foreground">{r.pre}</span>}
                        <span className={cn("truncate", r.pre && "max-w-full shrink-0")}>{r.main}</span>
                      </span>
                      {r.sub && (
                        <span className="block truncate text-xs text-muted-foreground" title={r.sub}>
                          {r.sub}
                        </span>
                      )}
                    </span>
                    {r.right && <span className="shrink-0 text-xs text-muted-foreground">{r.right}</span>}
                  </div>
                );
              }
              case "skeleton":
                return (
                  <div key={r.key} aria-hidden className="flex items-center gap-3 px-3 py-2">
                    <Skeleton className="size-[30px] shrink-0 rounded-lg" />
                    <span className="flex flex-1 flex-col gap-[7px]">
                      <Skeleton className="h-3 rounded" style={{ width: r.widths[0] }} />
                      <Skeleton className="h-2.5 rounded" style={{ width: r.widths[1] }} />
                    </span>
                  </div>
                );
              case "stage":
                return <Stage key={r.key} row={r} />;
              case "note":
                return (
                  <p key={r.key} className={cn("mx-3 mt-1.5 mb-2.5 text-[13px] break-all text-muted-foreground", r.mono && "font-mono")}>
                    {r.text}
                  </p>
                );
              case "box":
                return (
                  <div key={r.key} role="alert" className={cn("mx-1.5 mt-1 mb-2 flex flex-col gap-1 rounded-[10px] border px-3 py-2.5", TONES[r.tone])}>
                    <p className="text-[13px] font-semibold">{r.title}</p>
                    {r.lines.map((l, i) => (
                      <p key={i} className={cn("text-xs break-all", l.mono ? "font-mono" : "text-muted-foreground", l.mono && r.tone === "plain" && "text-muted-foreground")}>
                        {l.text}
                      </p>
                    ))}
                  </div>
                );
            }
          })}
        </div>
      </div>

      <div className="flex h-10 shrink-0 items-center gap-2 overflow-hidden border-t border-border px-4 text-xs">
        {STEPS.map((label, i) => {
          const done = i < current || step.at === "done";
          const now = i === current && !done;
          return (
            <span key={label} className="flex shrink-0 items-center gap-2">
              {i > 0 && <ChevronRight aria-hidden className="size-3 text-neutral-700" />}
              <span aria-current={now ? "step" : undefined} className={cn("flex items-center gap-1", now ? "font-semibold text-foreground" : done ? "text-muted-foreground" : "text-neutral-600")}>
                {done && <Check aria-label="済み" className={cn("size-3 stroke-[3]", ACCENT)} />}
                {label}
              </span>
            </span>
          );
        })}
      </div>
    </>
  );
}

/** A repository or folder picked, at the left of the box: its ×, while there is one, goes back to it. */
function Chip({ label, title, back }: { label: string; title: string; back?: { label: string; run: () => void } }) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      title={title}
      className={cn("inline-flex h-7 max-w-[14rem] items-center gap-1 rounded-lg border border-border bg-surface-raised font-mono text-xs", back ? "pr-1 pl-2.5" : "px-2.5")}
    >
      <span className="truncate">{label}</span>
      {back && (
        <button
          type="button"
          onClick={back.run}
          aria-label={back.label}
          className="grid size-5 shrink-0 place-items-center rounded-[5px] text-muted-foreground outline-none transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X className="size-3" />
        </button>
      )}
    </motion.span>
  );
}

const STAGE_ICONS: Record<StageState, ReactNode> = {
  run: <LoaderCircle className={cn("size-[15px] animate-spin", ACCENT)} />,
  ok: <Check className={cn("size-[15px] stroke-[2.5]", ACCENT)} />,
  fail: <X className="size-[15px] text-red-400" />,
  warn: <TriangleAlert className="size-[15px] text-amber-400" />,
  wait: <span className="size-1.5 rounded-full bg-neutral-700" />,
};

const STAGE_WORDS: Record<StageState, string> = { run: "進めています", ok: "済み", fail: "できませんでした", warn: "分かりません", wait: "待っています" };

/** One step of the clone, as it goes. */
function Stage({ row }: { row: Extract<Row, { kind: "stage" }> }) {
  return (
    <div className={cn("flex items-center gap-3 px-3 py-2.5", row.state === "wait" ? "text-muted-foreground" : "text-foreground")}>
      <span role="img" aria-label={STAGE_WORDS[row.state]} className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-surface-raised">
        {STAGE_ICONS[row.state]}
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", row.mono && "font-mono")}>{row.label}</span>
      {row.since !== undefined && <Elapsed since={row.since} />}
    </div>
  );
}

/** How long it has gone on, as m:ss. */
function Elapsed({ since }: { since: number }) {
  const now = useNow(1000);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <span className="text-xs text-muted-foreground tabular-nums" aria-label={`${Math.floor(s / 60)} 分 ${s % 60} 秒`}>
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}
