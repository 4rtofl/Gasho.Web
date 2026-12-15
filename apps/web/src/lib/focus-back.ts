// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The focus given back, once a dialog closes, to what had it when the dialog opened: the row or button whose menu opened
// it. Radix gives it back to the dialog's Dialog.Trigger, which a dialog opened from a menu has none of: the focus went
// to the page's body, and the keyboard lost its place.
import { useRef } from "react";

/**
 * `opened`: call first in the dialog's onOpenAutoFocus (the focus is still where it was); `closed`: its
 * onCloseAutoFocus. What had the focus gets it again, if it is still on the page.
 */
export function useFocusBack(): { opened: () => void; closed: (e: Event) => void } {
  const before = useRef<HTMLElement | null>(null);
  return {
    opened: () => {
      const el = document.activeElement;
      before.current = el instanceof HTMLElement && el !== document.body ? el : null;
    },
    closed: (e) => {
      const el = before.current;
      before.current = null;
      if (!el?.isConnected) return;
      e.preventDefault();
      el.focus();
    },
  };
}
