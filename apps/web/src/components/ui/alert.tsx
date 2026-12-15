// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Alert (easyui.site/components/alert): a bordered notice with its tone's icon, a title, a description and a
// slot for an action. Changed for Gasho: only the danger tone (what tells that a part of the screen could not be
// drawn), and it cannot be dismissed, so it has no collapse animation.
import type { ComponentProps, ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AlertProps extends Omit<ComponentProps<"div">, "title"> {
  /** At the right, e.g. a button. */
  action?: ReactNode;
}

export function Alert({ action, className, children, ...props }: AlertProps) {
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/12 p-4 text-sm", className)} {...props}>
      <span className="mt-0.5 shrink-0 text-red-400 [&>svg]:size-4">
        <CircleAlert />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="-my-1 shrink-0">{action}</div>}
    </div>
  );
}

export function AlertTitle({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("font-medium text-neutral-100", className)} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("mt-0.5 break-words text-neutral-400", className)} {...props} />;
}
