// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

"use client";
// EasyUI's iOS-style Search Bar (easyui.site/components/ios-search-bar): a search box whose border lights while it has
// the focus, and whose clear button comes in once something is typed. Changed for Gasho: it takes the width it is given
// (it does not widen on focus), with no hint of a key, its words in Japanese, and Gasho's colors. Esc clears what was
// typed, then leaves the box.
import { AnimatePresence, motion } from "framer-motion";
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function IOSSearchBar({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Also its name, for a screen reader. */
  placeholder: string;
  className?: string;
}) {
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      className={cn(
        "relative flex h-9 w-full items-center rounded-full border px-3 transition-colors duration-200",
        focused ? "border-border-hover bg-surface-raised" : "border-border bg-surface hover:border-border-hover",
        className,
      )}
    >
      <Search aria-hidden className={cn("mr-2 size-4 shrink-0 transition-colors", focused ? "text-foreground" : "text-muted-foreground")} />
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          if (value) onChange("");
          else input.current?.blur();
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:hidden"
      />
      <AnimatePresence>
        {value.length > 0 && (
          <motion.button
            type="button"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.15 }}
            aria-label="消す"
            className="ml-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded-full bg-surface-raised text-muted-foreground outline-none transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="size-3" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
