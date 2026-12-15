// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a part of the screen shows in its place once it threw while drawing, so that the rest goes on: the whole screen
// (main.tsx), the sidebar, the main screen and a panel (App.tsx, components/ui/sidebar.tsx), and each row of a
// conversation (components/transcript.tsx). Only throws while drawing reach these; those of event handlers and of what
// runs later are handled where they happen. A plugin's parts have their own (PluginBoundary, plugins/parts.tsx), which
// also tell the plugin's errors.
import { Component, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

interface BoundaryProps {
  /** What to show instead: given what was thrown, and a function that draws the part again. */
  fallback: (error: Error, retry: () => void) => ReactNode;
  /** The part is drawn again once this changes (another screen opened) after it threw. */
  resetKey?: unknown;
  children: ReactNode;
}

export class ErrorBoundary extends Component<BoundaryProps, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(thrown: unknown) {
    return { error: thrown instanceof Error ? thrown : new Error(String(thrown)) };
  }

  componentDidUpdate(prev: BoundaryProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: undefined });
  }

  render() {
    const { error } = this.state;
    return error ? this.props.fallback(error, () => this.setState({ error: undefined })) : this.props.children;
  }
}

const BUTTON = "shrink-0 rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-100 hover:bg-red-500/10";

/** In place of the whole screen: what went wrong, and a button that reloads the page. */
export function ScreenError({ error }: { error: Error }) {
  return (
    <div className="grid h-dvh place-items-center bg-background p-6 text-foreground">
      <Alert className="w-full max-w-md">
        <AlertTitle>画面を表示できません</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
        <button type="button" onClick={() => location.reload()} className={cn(BUTTON, "mt-3")}>
          読み込み直す
        </button>
      </Alert>
    </div>
  );
}

/**
 * In place of the sidebar, the main screen or a panel (`what`): what went wrong, and a button that draws it again.
 * `compact`: only an icon, for the collapsed sidebar.
 */
export function PartError({ what, error, retry, compact = false }: { what: string; error: Error; retry: () => void; compact?: boolean }) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={retry}
        aria-label={`${what}を表示できません。もう一度`}
        title={`${what}を表示できません：${error.message}`}
        className="m-2 grid size-9 place-items-center rounded-lg text-red-400 hover:bg-red-500/10"
      >
        <CircleAlert className="size-4" />
      </button>
    );
  }
  return (
    <Alert
      className="m-3"
      action={
        <button type="button" onClick={retry} className={BUTTON}>
          もう一度
        </button>
      }
    >
      <AlertTitle>{what}を表示できません</AlertTitle>
      <AlertDescription>{error.message}</AlertDescription>
    </Alert>
  );
}

/** A part of the screen (`what`) in a boundary of its own, drawn again once `resetKey` changes after it threw. */
export function PartBoundary({ what, resetKey, children }: { what: string; resetKey: unknown; children: ReactNode }) {
  return (
    <ErrorBoundary resetKey={resetKey} fallback={(error, retry) => <PartError what={what} error={error} retry={retry} />}>
      {children}
    </ErrorBoundary>
  );
}

/** In place of a row of a conversation that cannot be drawn. */
export function RowError() {
  return (
    <div role="alert" className="flex items-center gap-2 text-xs text-red-400">
      <CircleAlert className="size-3.5 shrink-0" />
      この行を表示できません
    </div>
  );
}
