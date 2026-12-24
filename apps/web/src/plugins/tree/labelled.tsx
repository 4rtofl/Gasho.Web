// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The label over a control, and what is said under it: what is wrong with its value, else its hint.
import { useId, type ReactNode } from "react";

/** `label`: none over it when empty. */
export function Labelled({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label !== "" && (
        <label htmlFor={id} className="text-xs text-muted-foreground">
          {label}
        </label>
      )}
      {children}
    </div>
  );
}

interface UnderControl {
  /** For the control. */
  props: { "aria-describedby"?: string; "aria-invalid"?: true };
  id: string;
  hint: string | undefined;
  error: string | undefined;
}

export function useUnder({ hint, error }: { hint?: string | undefined; error?: string | undefined }): UnderControl {
  const id = useId();
  const says = error ?? hint;
  return { props: { ...(says !== undefined ? { "aria-describedby": id } : {}), ...(error !== undefined ? { "aria-invalid": true as const } : {}) }, id, hint, error };
}

export function Under({ under: { id, hint, error } }: { under: UnderControl }) {
  if (error !== undefined) {
    return (
      <p id={id} className="text-xs text-red-600 dark:text-red-400">
        {error}
      </p>
    );
  }
  if (hint === undefined) return null;
  return (
    <p id={id} className="text-xs text-muted-foreground">
      {hint}
    </p>
  );
}
