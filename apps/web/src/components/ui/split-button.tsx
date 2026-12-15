// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Split Button (easyui.site/components/split-button): one pill holding the main action and, past a line, a ▾
// that opens the other actions. Changed for Gasho: the menu is Radix DropdownMenu in the look of Gasho's menus (its
// keys, focus and placement), an action can be shown as dangerous; two looks, bordered and, for an update, the accent;
// the ▾ turns while the menu is open.
import { motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { MENU, MENU_ITEM } from "@/components/dialog-styles";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface SplitButtonOption {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

export function SplitButton({
  label,
  onClick,
  options,
  menuLabel,
  accent = false,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  options: SplitButtonOption[];
  /** What the ▾ is called. */
  menuLabel: string;
  accent?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const look = accent ? "border-emerald-400/45 text-emerald-400" : "border-border-hover text-foreground";
  const part = "inline-flex h-9 items-center justify-center outline-none transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:cursor-not-allowed";
  return (
    <div className={cn("inline-flex overflow-hidden rounded-full border", look, disabled && "opacity-50")}>
      <button type="button" onClick={onClick} disabled={disabled} className={cn(part, "px-4 text-sm font-medium")}>
        {label}
      </button>
      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label={menuLabel} disabled={disabled} className={cn(part, "w-9 border-l", accent ? "border-emerald-400/45" : "border-border-hover")}>
            <motion.span aria-hidden animate={{ rotate: open ? 180 : 0 }} transition={motionTransitions.springSnappy} className="flex">
              <ChevronDown className="size-4" />
            </motion.span>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content side="top" align="end" sideOffset={8} collisionPadding={12} className={MENU}>
            {options.map((o) => (
              <DropdownMenu.Item key={o.label} onSelect={o.onSelect} className={cn(MENU_ITEM, o.danger && "text-red-400")}>
                {o.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
