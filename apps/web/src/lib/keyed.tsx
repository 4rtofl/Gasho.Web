// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { memo, type ReactNode } from "react";

/**
 * Its children, drawn again only when `k` changes (4rtofl/Gasho.Web#310): `k` says all they show, as one string, and
 * what they do when used is to call what reads the latest (the app's state when it happens), not what was there when
 * they were drawn. With `k` undefined, they are drawn each time, as without it: a dialog while it is open, say, which
 * then shows the latest of everything.
 */
export const Keyed = memo(
  function Keyed({ children }: { k: string | undefined; children: ReactNode }) {
    return children;
  },
  (a, b) => a.k !== undefined && a.k === b.k,
);

/** `k` for what is drawn again only while it is open (`open`): closed, it shows nothing that changes. */
export const whileOpen = (open: boolean): string | undefined => (open ? undefined : "closed");
