// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Controls next to the model picker of the chat box (PromptInput's `actions`) of a session started from Gasho: the
// effort level, the tools (ultracode and fast mode; with the Beta feature prompt-tools, 4rtofl/Gasho.Epic#780, and in
// the effort menu without it) and the button that shows or hides the list of the work running in the background.
// What is picked in the menus is switched (for this session only) when the next message is sent. The SDK's
// MessageInput picks the effort level on a slider instead (EffortSlider).
import { Check, ChevronDown, Gauge, LoaderCircle, SlidersHorizontal, Workflow, Zap, type LucideIcon } from "lucide-react";
import { DropdownMenu, Popover, Slider } from "radix-ui";
import { useId, useRef, useState, type PointerEvent } from "react";
import type { EffortLevel, SessionModel } from "@gasho/protocol";
import { cn } from "@/lib/utils";

/**
 * The models of Claude Code's /model picker. Picking one switches the session, for this session only, before sending;
 * the settings pick the one a new session starts with. The names with their versions ("Opus 5.5") come from the
 * working server, which reads them from the picker.
 */
export const MODELS: { id: SessionModel; name: string; description: string }[] = [
  { id: "default", name: "既定", description: "Claude Code の既定（おすすめ）のモデル" },
  { id: "opus", name: "Opus", description: "複雑な作業にも、普段の作業にも" },
  { id: "fable", name: "Fable", description: "いちばん難しい課題に" },
  { id: "sonnet", name: "Sonnet", description: "簡単な作業を効率よく" },
  { id: "haiku", name: "Haiku", description: "短い質問に、いちばん速く答える" },
];

/** An effort level in the effort menu. */
export interface EffortChoice {
  id: string;
  name: string;
  description?: string;
}

/** Claude Code's effort levels, lowest first, with its own names. */
export const EFFORTS: { id: EffortLevel; name: string; description: string }[] = [
  { id: "low", name: "Low", description: "速さを優先する" },
  { id: "medium", name: "Medium", description: "標準" },
  { id: "high", name: "High", description: "じっくり考える" },
  { id: "xhigh", name: "xHigh", description: "さらにじっくり考える" },
  { id: "max", name: "Max", description: "いちばんじっくり考える" },
];

/** Codex's and Qwen Code's effort levels that Claude Code does not have, named as EFFORTS are. */
const OTHER_EFFORTS: EffortChoice[] = [
  { id: "none", name: "思考なし", description: "考えずに答える" },
  { id: "minimal", name: "Minimal", description: "ほとんど考えずに答える" },
  { id: "ultra", name: "Ultra", description: "いちばんじっくり考え、作業を自動で分けて進める" },
];

/** The menu's items for the effort levels an agent names (Codex's): one Gasho does not know shows as it is named. */
export function effortChoices(levels: readonly string[]): EffortChoice[] {
  return levels.map((id) => [...EFFORTS, ...OTHER_EFFORTS].find((e) => e.id === id) ?? { id, name: id });
}

// The same look as the model picker button of EasyUI's PromptInput (a little narrower on a phone).
const BUTTON =
  "relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-2 text-[13px] sm:px-2.5 font-medium text-neutral-500 transition-[color,background-color] duration-150 [-webkit-tap-highlight-color:transparent] outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-40 sm:h-9 [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-neutral-100";

/** A dot on a control whose choice differs from what the session uses now: it is switched when sending. */
function PendingDot() {
  return <span aria-hidden className="absolute top-1.5 right-1 size-1.5 rounded-full bg-amber-400" />;
}

/** A switch of a menu (ultracode, fast mode): what the session uses, and what is picked for the next message. */
export interface ToggleChoice {
  value: boolean;
  current: boolean;
  onChange: (on: boolean) => void;
}

/** Ultracode in the effort menu (without the Beta feature prompt-tools). */
export type UltracodeChoice = ToggleChoice;

/**
 * The open state of a menu whose button a touch opens on a tap, not when the finger lands: swiping the toolbar
 * sideways must only scroll it. The button takes `trigger`.
 */
function useTapToOpen() {
  const [open, setOpen] = useState(false);
  const touch = useRef(false);
  const trigger = {
    onPointerDown: (e: PointerEvent) => {
      touch.current = e.pointerType !== "mouse";
      // Keeps Radix from opening the menu now.
      if (touch.current) e.preventDefault();
    },
    onClick: () => {
      if (touch.current) setOpen((o) => !o);
      touch.current = false;
    },
  };
  return { open, setOpen, trigger };
}

/**
 * The effort level, picked from a menu of radio items: `levels`, Claude Code's by default. With `ultracode`, the menu
 * also turns ultracode on and off (it stays open for that), and the button shows it while it is on.
 */
export function EffortPicker({
  value,
  current,
  onChange,
  levels = EFFORTS,
  ultracode,
  disabled,
}: {
  value: string | undefined;
  current: string | undefined;
  onChange: (effort: string) => void;
  levels?: readonly EffortChoice[];
  ultracode?: UltracodeChoice;
  disabled?: boolean;
}) {
  const selected = levels.find((e) => e.id === value);
  const effortPending = value !== undefined && value !== current;
  const ultraOn = Boolean(ultracode?.value);
  const ultraPending = ultracode !== undefined && ultracode.value !== ultracode.current;
  const pending = effortPending || ultraPending;
  const titleId = useId();
  const { open, setOpen, trigger } = useTapToOpen();
  const label = `Effort：${selected?.name ?? "不明"}${ultraOn ? "・Ultracode オン" : ""}${pending ? "（送るときに切り替えます）" : ""}`;
  return (
    // Not modal: a modal menu would lock the page's scrolling under the floating chat box.
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          {...trigger}
          aria-label={label}
          title={pending ? "送るときに切り替えます" : ultracode ? "Effort と Ultracode" : "Effort"}
          className={cn(BUTTON, "data-[state=open]:bg-white/[0.07] data-[state=open]:text-neutral-100")}
        >
          <Gauge className="size-4 shrink-0" />
          <span>{selected?.name ?? "Effort"}</span>
          {ultraOn && <Workflow aria-hidden className="size-3.5 shrink-0 text-violet-300" />}
          {/* On a phone the toolbar is short of room; the button still opens the menu. */}
          <ChevronDown className="hidden size-3.5 shrink-0 sm:block" />
          {pending && <PendingDot />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          // Named by its title (Radix would name it after the button).
          aria-labelledby={titleId}
          className="z-[100] w-64 rounded-2xl bg-popover p-1.5 text-sm shadow-xl ring-1 ring-white/[0.1]"
        >
          <DropdownMenu.Label id={titleId} className="px-2.5 pt-1 pb-1.5 text-xs text-neutral-500">
            Effort
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={value ?? ""} onValueChange={onChange}>
            {levels.map((e) => (
              <DropdownMenu.RadioItem key={e.id} value={e.id} className={ITEM}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-medium text-neutral-100">{e.name}</span>
                    {e.id === current && <NowBadge />}
                  </span>
                  {e.description && <span className="block text-[12px] text-neutral-500">{e.description}</span>}
                </span>
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4 shrink-0 text-neutral-100" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {ultracode && (
            <>
              <DropdownMenu.Separator className="mx-1 my-1.5 h-px bg-white/[0.08]" />
              {/* Stays open: the effort level can be picked after it. */}
              <ToolItem tool={ULTRACODE} choice={ultracode} />
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A tool of the tools menu: its name, icon and color while on, and what it does. */
interface Tool {
  name: string;
  icon: LucideIcon;
  /** The icon's color while on (on the button and in the menu), and the switch's. */
  iconOn: string;
  switchOn: string;
  description: string;
}

const ULTRACODE: Tool = {
  name: "Ultracode",
  icon: Workflow,
  iconOn: "text-violet-300",
  switchOn: "bg-violet-500",
  description: "どの作業も複数のエージェントで進める（このセッションだけ）",
};

const FAST: Tool = {
  name: "Fast",
  icon: Zap,
  iconOn: "text-cyan-300",
  switchOn: "bg-cyan-500",
  description: "出力を速くする（このセッションだけ。使用量のクレジットを使う）",
};

/** A tool's switch in a menu, which stays open when it is turned over. */
function ToolItem({ tool, choice }: { tool: Tool; choice: ToggleChoice }) {
  const Icon = tool.icon;
  return (
    <DropdownMenu.CheckboxItem
      checked={choice.value}
      onCheckedChange={(on) => choice.onChange(on)}
      onSelect={(e) => e.preventDefault()}
      className={ITEM}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", choice.value ? tool.iconOn : "text-neutral-500")} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="font-medium text-neutral-100">{tool.name}</span>
          {choice.current && <NowBadge on />}
        </span>
        <span className="block text-[12px] text-neutral-500">{choice.value !== choice.current ? "送るときに切り替えます" : tool.description}</span>
      </span>
      <SwitchLook on={choice.value} color={tool.switchOn} />
    </DropdownMenu.CheckboxItem>
  );
}

/**
 * The tools of the session (the Beta feature prompt-tools, 4rtofl/Gasho.Epic#780): a button with a menu of switches,
 * ultracode and fast mode, of those given. The button shows the ones on, and a dot while one differs from what the
 * session uses. Nothing when neither is given.
 */
export function ToolsPicker({ ultracode, fast, disabled }: { ultracode?: ToggleChoice; fast?: ToggleChoice; disabled?: boolean }) {
  const titleId = useId();
  const { open, setOpen, trigger } = useTapToOpen();
  const tools = [
    ...(ultracode ? [{ tool: ULTRACODE, choice: ultracode }] : []),
    ...(fast ? [{ tool: FAST, choice: fast }] : []),
  ];
  if (tools.length === 0) return null;
  const on = tools.filter((t) => t.choice.value);
  const pending = tools.some((t) => t.choice.value !== t.choice.current);
  const label = `ツール${on.length > 0 ? `：${on.map((t) => t.tool.name).join("・")} オン` : ""}${pending ? "（送るときに切り替えます）" : ""}`;
  return (
    // Not modal: a modal menu would lock the page's scrolling under the floating chat box.
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          {...trigger}
          aria-label={label}
          title={pending ? "送るときに切り替えます" : tools.map((t) => t.tool.name).join(" と ")}
          className={cn(BUTTON, "data-[state=open]:bg-white/[0.07] data-[state=open]:text-neutral-100")}
        >
          <SlidersHorizontal className="size-4 shrink-0" />
          {on.map(({ tool }) => (
            <tool.icon key={tool.name} aria-hidden className={cn("size-3.5 shrink-0", tool.iconOn)} />
          ))}
          <ChevronDown className="hidden size-3.5 shrink-0 sm:block" />
          {pending && <PendingDot />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-labelledby={titleId}
          className="z-[100] w-72 rounded-2xl bg-popover p-1.5 text-sm shadow-xl ring-1 ring-white/[0.1]"
        >
          <DropdownMenu.Label id={titleId} className="px-2.5 pt-1 pb-1.5 text-xs text-neutral-500">
            ツール
          </DropdownMenu.Label>
          {tools.map(({ tool, choice }) => (
            <ToolItem key={tool.name} tool={tool} choice={choice} />
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The effort level, picked on a slider that opens over the button (the SDK's MessageInput, 4rtofl/Gasho.Epic#649):
 * `levels` lowest first, from left to right, with a short word of the one picked under them. The slider takes the
 * keyboard as a slider does (←→↑↓, Home, End) and a tap on a level's name.
 */
export function EffortSlider({
  value,
  current,
  onChange,
  levels = EFFORTS,
  disabled,
}: {
  value: string | undefined;
  current: string | undefined;
  onChange: (effort: string) => void;
  levels?: readonly EffortChoice[];
  disabled?: boolean;
}) {
  const at = levels.findIndex((e) => e.id === value);
  const selected = levels[at];
  const pending = value !== undefined && value !== current;
  const titleId = useId();
  const thumb = useRef<HTMLSpanElement>(null);
  const label = `Effort：${selected?.name ?? "不明"}${pending ? "（送るときに切り替えます）" : ""}`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          title={pending ? "送るときに切り替えます" : "Effort"}
          className={cn(BUTTON, "data-[state=open]:bg-white/[0.07] data-[state=open]:text-neutral-100")}
        >
          <Gauge className="size-4 shrink-0" />
          <span>{selected?.name ?? "Effort"}</span>
          <ChevronDown className="hidden size-3.5 shrink-0 sm:block" />
          {pending && <PendingDot />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-labelledby={titleId}
          // The slider takes the keyboard at once.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            thumb.current?.focus();
          }}
          className="z-[100] w-72 rounded-2xl bg-popover p-3 text-sm shadow-xl ring-1 ring-white/[0.1] outline-none"
        >
          <div className="flex items-baseline justify-between px-0.5">
            <span id={titleId} className="text-xs text-neutral-500">
              Effort
            </span>
            <span className="flex items-center gap-2">
              {selected && selected.id === current && <NowBadge />}
              <span className="font-medium text-neutral-100">{selected?.name ?? "不明"}</span>
            </span>
          </div>
          <Slider.Root
            min={0}
            max={Math.max(0, levels.length - 1)}
            step={1}
            value={[Math.max(0, at)]}
            onValueChange={([i]) => {
              const level = levels[i];
              if (level && level.id !== value) onChange(level.id);
            }}
            disabled={levels.length < 2}
            className="relative mt-3 flex h-5 w-full touch-none items-center select-none"
          >
            <Slider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-white/[0.1]">
              <Slider.Range className="absolute h-full rounded-full bg-neutral-300" />
            </Slider.Track>
            <Slider.Thumb
              ref={thumb}
              aria-labelledby={titleId}
              aria-valuetext={selected?.name ?? "不明"}
              className="block size-4 rounded-full bg-white shadow-md ring-1 ring-black/20 outline-none focus-visible:ring-4 focus-visible:ring-white/40"
            />
          </Slider.Root>
          <div className="mt-1.5 flex justify-between">
            {levels.map((e, i) => (
              <button
                key={e.id}
                type="button"
                // The slider is the one to reach by keyboard; these are for the pointer.
                tabIndex={-1}
                onClick={() => e.id !== value && onChange(e.id)}
                className={cn(
                  "rounded-md px-1 py-0.5 text-[11px] transition-colors duration-100 hover:text-neutral-100",
                  i === at ? "font-medium text-neutral-100" : "text-neutral-500",
                )}
              >
                {e.name}
              </button>
            ))}
          </div>
          {selected?.description && <p className="mt-2 px-0.5 text-[12px] text-neutral-400">{selected.description}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const ITEM =
  "flex w-full cursor-default items-center gap-2 rounded-xl px-2.5 py-2 text-left outline-none select-none data-[highlighted]:bg-white/[0.06]";

/** Marks what the session uses now. */
function NowBadge({ on }: { on?: boolean }) {
  return <span className="rounded-full bg-white/[0.08] px-1.5 py-px text-[10.5px] text-neutral-400">{on ? "いまオン" : "いま"}</span>;
}

/** A switch drawn in a menu item, which itself is the checkbox (menuitemcheckbox), in `color` while on. */
function SwitchLook({ on, color }: { on: boolean; color: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150", on ? color : "bg-white/[0.12]")}
    >
      <span className={cn("size-4 rounded-full bg-white shadow-sm transition-transform duration-150", on ? "translate-x-4" : "translate-x-0")} />
    </span>
  );
}

/**
 * Shows or hides the list of the work running in the background above the chat box. Only there while something runs;
 * it says how many.
 */
export function BackgroundToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  if (count === 0) return null;
  return (
    <button
      type="button"
      aria-label={`バックグラウンドで実行中（${count} 件）`}
      aria-pressed={open}
      title={open ? "バックグラウンドで実行中の一覧を隠す" : "バックグラウンドで実行中の一覧を出す"}
      onClick={onToggle}
      className={cn(BUTTON, open && "bg-white/[0.07] text-neutral-100")}
    >
      <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-sky-400 motion-reduce:animate-none" />
      <span className="tabular-nums">{count}</span>
    </button>
  );
}
