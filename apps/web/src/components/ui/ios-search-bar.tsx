// EasyUI's iOS-style Search Bar (easyui.site/components/ios-search-bar): a rounded search box that widens while it is
// used, with a × that clears it. Changed for Gasho: no key hint; on a phone it takes the whole width and does not widen;
// Esc clears what is typed (then leaves the box); in Gasho's colors.
import { AnimatePresence, motion } from "framer-motion";
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { motionTransitions } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export function IOSSearchBar({ value, onChange, placeholder, className }: { value: string; onChange: (value: string) => void; placeholder: string; className?: string }) {
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const desktop = useMediaQuery(DESKTOP);
  const wide = focused || value.length > 0;
  return (
    <motion.div
      animate={desktop ? { width: wide ? 340 : 260 } : { width: "100%" }}
      initial={false}
      transition={motionTransitions.springSmooth}
      className={cn("relative flex max-w-full items-center", className)}
    >
      <div
        className={cn(
          "flex h-10 w-full items-center rounded-full border px-3.5 transition-colors",
          focused ? "border-border-hover bg-surface-raised" : "border-border bg-surface hover:border-border-hover",
        )}
      >
        <Search className={cn("mr-2.5 size-4 shrink-0 transition-colors", focused ? "text-foreground" : "text-muted-foreground")} />
        <input
          ref={input}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            if (value) onChange("");
            else input.current?.blur();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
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
              aria-label="検索の文字を消す"
              className="ml-1.5 shrink-0 rounded-full bg-surface-hover p-1 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
