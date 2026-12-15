// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's OTP Input (easyui.site/components/otp-input, MIT): one box for each character, which moves to the next box
// as a character goes in, back with Backspace and across with ← →, and bounces the box filled. Changed for Gasho's
// registration code (ABCD-EF23): it takes the 31 characters of the Gasho server's codeAlphabet, lower case made upper
// case; a paste or an autofill fills from the first box with the characters it can take, whatever else it holds; the
// boxes can be split into groups with a "-" between them, which is not typed; the colors are Gasho's; the bounce stops
// when motion is reduced; and the texts are Japanese.
import { type ClipboardEvent, type KeyboardEvent, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** The Gasho server's codeAlphabet (go/internal/auth/auth.go in Gasho.Hub): no I, L, O, 0 or 1. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** The characters of `text` a box takes, upper case, in order. */
export function codeChars(text: string): string {
  return [...text.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).join("");
}

export interface OtpInputProps {
  /** The characters in the boxes, without the "-". */
  value: string;
  onChange: (value: string) => void;
  /** Called when the last box is filled, with every box filled. */
  onComplete?: (value: string) => void;
  /** The number of boxes in each group, a "-" between two groups. */
  groups?: number[];
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

export function OtpInput({ value, onChange, onComplete, groups = [4, 4], disabled = false, className, ...aria }: OtpInputProps) {
  const length = groups.reduce((a, b) => a + b, 0);
  const chars = Array.from({ length }, (_, i) => value[i] ?? "");
  const [popped, setPopped] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const emit = (next: string[], pop: number | null) => {
    const joined = next.join("");
    onChange(joined);
    if (!reduced) setPopped(pop);
    if (joined.length === length) onComplete?.(joined);
  };

  /** Fills the boxes from the first with `text`'s characters, emptying the rest, and focuses the box after the last. */
  const fill = (text: string) => {
    const got = codeChars(text).slice(0, length);
    if (!got) return;
    const next = Array.from({ length }, (_, i) => got[i] ?? "");
    refs.current[Math.min(got.length, length - 1)]?.focus();
    emit(next, got.length - 1);
  };

  const setAt = (index: number, char: string) => {
    const next = [...chars];
    next[index] = char;
    emit(next, char ? index : null);
  };

  const handleChange = (index: number, raw: string) => {
    // More than the box held and the one typed: an autofill (or a paste the browser put in itself).
    if (raw.length > chars[index].length + 1) {
      fill(raw);
      return;
    }
    const typed = raw.replace(chars[index], "") || raw;
    const char = codeChars(typed).slice(-1);
    if (!char) {
      if (!raw) setAt(index, "");
      return;
    }
    setAt(index, char);
    if (index < length - 1) refs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      if (chars[index]) {
        setAt(index, "");
      } else if (index > 0) {
        refs.current[index - 1]?.focus();
        setAt(index - 1, "");
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      refs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < length - 1) {
      e.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    fill(e.clipboardData.getData("text"));
  };

  let start = 0;
  const boxes = groups.map((size, g) => {
    const first = start;
    start += size;
    return (
      <div key={g} className="contents">
        {g > 0 && (
          <span aria-hidden className="shrink-0 select-none font-mono text-lg text-muted-foreground">
            -
          </span>
        )}
        {Array.from({ length: size }, (_, k) => {
          const i = first + k;
          return (
            <motion.input
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="text"
              inputMode="text"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={chars[i]}
              disabled={disabled}
              aria-label={`${length} 文字中 ${i + 1} 文字め`}
              onChange={(e) => handleChange(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              onPaste={handlePaste}
              onFocus={(e) => e.target.select()}
              animate={popped === i ? { scale: [1, 1.25, 1] } : { scale: 1 }}
              onAnimationComplete={() => {
                if (popped === i) setPopped(null);
              }}
              transition={{ type: "spring", stiffness: 500, damping: 15 }}
              className={cn(
                "h-12 w-0 min-w-0 flex-1 rounded-lg border border-border bg-background text-center font-mono text-lg font-medium text-foreground",
                "outline-none focus:border-border-hover",
                "disabled:cursor-not-allowed disabled:opacity-50",
              )}
            />
          );
        })}
      </div>
    );
  });

  return (
    <div role="group" {...aria} className={cn("flex items-center gap-1.5", className)}>
      {boxes}
    </div>
  );
}
