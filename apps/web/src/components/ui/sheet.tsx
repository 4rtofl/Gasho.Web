// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Sheet (easyui.site/components/sheet), from the bottom: a panel that rises from the bottom of the screen and is
// dragged down by its handle to close (let go short of that, it springs back). Changed for Gasho: it is the content of a
// Radix Dialog (the focus kept in it, Esc and the backdrop close it, the page under it does not scroll), as Gasho's other
// dialogs; only the bottom side; in Gasho's colors, clear of an iPhone's home bar; it closes at once.
import { motion, useDragControls } from "framer-motion";
import { Dialog } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { DIALOG_OVERLAY } from "@/components/dialog-styles";
import { cn } from "@/lib/utils";

const spring = { type: "spring", stiffness: 380, damping: 38, mass: 0.9 } as const;

/** Inside a Dialog.Root: the backdrop and the sheet. `onDismiss`: dragged down far or fast enough. */
export function SheetContent({
  children,
  className,
  onDismiss,
  ...props
}: { children: ReactNode; className?: string; onDismiss: () => void } & Omit<ComponentProps<typeof Dialog.Content>, "asChild" | "children" | "className">) {
  const drag = useDragControls();
  return (
    <Dialog.Portal>
      <Dialog.Overlay className={DIALOG_OVERLAY} />
      <Dialog.Content asChild {...props}>
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          transition={spring}
          drag="y"
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          dragMomentum={false}
          onDragEnd={(_, info) => {
            if (info.offset.y > 96 || info.velocity.y > 500) onDismiss();
          }}
          className={cn(
            "fixed inset-x-0 bottom-0 z-[91] mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border-x border-t border-border bg-surface pb-(--safe-bottom) break-words shadow-2xl outline-none",
            className,
          )}
        >
          <div onPointerDown={(e) => drag.start(e)} className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
            <span className="h-1 w-9 rounded-full bg-border-hover" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </motion.div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
