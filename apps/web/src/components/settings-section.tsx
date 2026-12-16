// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A section of the settings, drawn as the screen it is on wants it: a section that folds (AccordionSection) on the
// settings screen of one page, or, on the settings screen of categories (4rtofl/Gasho.Epic#320), a card
// that is always open under the heading of its category, with where it is kept beside its title when the category's
// sections are not kept in one place.
import { createContext, useContext, useId, type ReactNode } from "react";
import { AccordionSection } from "@/components/ui/unfold-accordion";
import { cn } from "@/lib/utils";

/** Where a setting is kept: this browser only, or the Gasho server (the same for every browser). */
export type SettingsScope = "browser" | "server";

export const SCOPE_NAMES: Record<SettingsScope, string> = { browser: "このブラウザだけ", server: "どのブラウザでも同じ" };

/** Where a setting is kept, as a chip beside a heading. */
export function ScopeChip({ scope }: { scope: SettingsScope }) {
  return <span className="shrink-0 rounded-full border border-border px-2.5 py-0.5 text-xs font-normal text-muted-foreground">{SCOPE_NAMES[scope]}</span>;
}

/** Drawn on the settings-sidebar screen. `scopes`: each section says where it is kept (its category's heading does not). */
const Flat = createContext<{ scopes: boolean } | null>(null);

export function FlatSettings({ scopes, children }: { scopes: boolean; children: ReactNode }) {
  return <Flat.Provider value={{ scopes }}>{children}</Flat.Provider>;
}

export function SettingsSection({
  scope,
  open,
  onOpenChange,
  ...props
}: Parameters<typeof AccordionSection>[0] & {
  /** Where it is kept; not said of what is not kept (the versions). */
  scope?: SettingsScope;
}) {
  const flat = useContext(Flat);
  if (!flat) return <AccordionSection open={open} onOpenChange={onOpenChange} {...props} />;
  return <SettingsCard {...props} scope={flat.scopes ? scope : undefined} />;
}

/** A section always open, on the settings-sidebar screen: SettingsSection drawn there, and what that screen alone has. */
export function SettingsCard({
  title,
  icon,
  description,
  actions,
  notes,
  id,
  className,
  bodyClassName = "space-y-3",
  children,
  scope,
}: Omit<Parameters<typeof AccordionSection>[0], "open" | "onOpenChange" | "instant"> & { scope?: SettingsScope }) {
  const titleId = `${useId()}-title`;
  return (
    <section id={id} aria-labelledby={titleId} className={cn("rounded-2xl border border-border bg-surface/40", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 p-4">
        <div className="min-w-0 flex-1 basis-60">
          <h3 id={titleId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            {icon}
            {title}
            {scope && <ScopeChip scope={scope} />}
          </h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="-mt-1 space-y-1 px-4 pb-4 empty:hidden">{notes}</div>
      <div className={cn("px-4 pb-4 empty:hidden", bodyClassName)}>{children}</div>
    </section>
  );
}
