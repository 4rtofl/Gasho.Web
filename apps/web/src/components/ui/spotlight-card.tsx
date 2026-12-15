// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Spotlight Card (easyui.site/components/spotlight-card): a card whose border and face light up around the
// pointer. Changed for Gasho: the light is the plugins screen's one accent (emerald) and lights the 1px border itself
// (the card sits in a padded frame whose background is the light), as the design of 4rtofl/Gasho.Epic#331 draws it;
// nothing clips the card, so what opens from it (a Peek Card) can reach past its edges.
import { motion, useMotionTemplate, useMotionValue } from "framer-motion";
import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

const ACCENT = "52, 211, 153"; // emerald-400

export function SpotlightCard({ children, className, ...props }: { children: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLDivElement>, "children">) {
  const x = useMotionValue(-1000);
  const y = useMotionValue(-1000);
  const move = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    x.set(e.clientX - r.left);
    y.set(e.clientY - r.top);
  };
  const leave = () => {
    x.set(-1000);
    y.set(-1000);
  };
  const ring = useMotionTemplate`radial-gradient(260px circle at ${x}px ${y}px, rgba(${ACCENT}, 0.55), transparent 70%)`;
  const glow = useMotionTemplate`radial-gradient(320px circle at ${x}px ${y}px, rgba(${ACCENT}, 0.07), transparent 70%)`;
  return (
    <div onMouseMove={move} onMouseLeave={leave} className={cn("group relative rounded-2xl bg-border p-px", className)} {...props}>
      <motion.div aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background: ring }} />
      <div className="relative flex h-full flex-col rounded-[15px] bg-surface">
        <motion.div aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background: glow }} />
        {/* Placed, so it is drawn over the light. */}
        <div className="relative flex flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
