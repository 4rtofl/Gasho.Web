// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree of a plugin's view (plugin API 2: interface `parts`, revision 1, 4rtofl/Gasho.Web#385, and `parts-2`,
// revision 2, 4rtofl/Gasho.Web#442), drawn with Gasho's own parts. The screen runs no code of the plugin: what the
// person presses, sends, moves or drops goes to the plugin's handle as a ui-event (`onEvent`); typing, tabs and what is
// open stay in the screen.
//
// A tree of revision 1 is put in the shape of revision 2 first (upgrade.ts), so that one code draws both. Its flat list
// is then made into nodes that hold each other, the same objects as in the tree before where nothing changed (nodes.ts),
// which the parts draw (node.tsx: layout, shown, pressed, choosing, typing, lists, gasho). What the person made of the
// view is kept beside them (state.ts). A part of a newer revision shows as one this screen cannot draw, and the rest of
// the tree is drawn.
import { ArrowLeft } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PluginAnyTree, PluginUiEvent, PluginViewHeader } from "@gasho/protocol";
import { parseHash, returnTo } from "@/lib/route";
import { cn } from "@/lib/utils";
import type { TreeHost } from "./drafts";
import { ToneIcon } from "./icons";
import { FullPage } from "./layout";
import { EVEN } from "./looks";
import { Nodes, NodeView, UNKNOWN_PART } from "./node";
import type { TreeNode } from "./nodes";
import { forBrowser } from "./press";
import { ViewDialog } from "./pressed";
import { readTree } from "./read";
import { PART_TAGS, REVISION } from "./schema";
import { Scope, type ViewScope } from "./scope";
import { usePlaceScrolled } from "./scrolled";
import { ViewState } from "./state";
import { destinationOf } from "./target";

export { FullPage, PART_TAGS, REVISION, UNKNOWN_PART };

/** What a view asks of the place it shows in, which has a head of its own (a page, a panel). */
export interface ViewFrame {
  head?: { title: string; subtitle?: string | undefined; icon?: ReactNode; back?: ReactNode; actions?: ReactNode };
  /** It takes all of the height of the place. */
  fill: boolean;
  /** There is nothing to show now. */
  empty: boolean;
}
export type { TreeHost };

export interface TreeViewProps {
  tree: PluginAnyTree;
  /** The revision the tree is of (plugin.view.tree `revision`): 1 when it does not say. */
  revision?: number;
  /** The plugin and the place the view is of; while the view shows, only the id of its session changes (/clear). */
  host?: TreeHost;
  /** Sends what the person did to the view's handle; a rejection is shown by what was pressed. */
  onEvent: (event: PluginUiEvent) => void | Promise<void>;
  /** The view cannot be told now what is done in it (its working server is away): it stays as it was, and takes no press. */
  offline?: boolean;
  /** Why it cannot, for what was confirmed just then. */
  away?: string | undefined;
  /** How many times a new tree came after what the view was told may have been lost: what the person made of it is told again. */
  returns?: number;
  /** Something said over the view. */
  note?: ReactNode;
  /** Told what the view asks of its place, which then draws the head, unless `ownHead`; without it, the head is over the view. */
  onFrame?: ((frame: ViewFrame | undefined) => void) | undefined;
  ownHead?: boolean;
  className?: string;
}

const NO_HOST: TreeHost = { plugin: "", view: "" };

/** A plugin's view, from its tree. */
export function TreeView({ tree: given, revision = 1, host = NO_HOST, onEvent, offline = false, away, returns = 0, note, onFrame, ownHead = false, className }: TreeViewProps) {
  const [state] = useState(() => new ViewState(host));
  const { tree, header, fill, problem } = useMemo(() => readTree(given, revision, state.tree), [given, revision, state]);
  state.host = host;
  // Before the parts are drawn: they show what the person made of the values.
  if (tree) state.adopt(tree);
  const latest = useRef(onEvent);
  latest.current = onEvent;
  const scope = useMemo<ViewScope>(() => ({ state, revision, offline, away, returns, send: async (e) => latest.current(e) }), [state, revision, offline, away, returns]);
  const view = useRef<HTMLDivElement>(null);
  const shows = tree !== undefined && (tree.root !== undefined || header !== undefined);
  usePlaceScrolled(view, state, shows ? (tree.root?.key ?? "") : undefined, revision >= 2 && !fill);
  useEffect(() => state.followDrafts(), [state]);
  const framed = onFrame !== undefined && !ownHead;
  useLayoutEffect(() => {
    if (!onFrame) return;
    const actions = tree?.actions ?? [];
    onFrame({
      fill: fill === true,
      empty: tree !== undefined && !shows,
      ...(header
        ? {
            head: {
              title: header.title,
              subtitle: header.subtitle,
              ...(header.icon ? { icon: <Scope.Provider value={scope}><ToneIcon icon={header.icon} /></Scope.Provider> } : {}),
              ...(header.back ? { back: <Back header={header} state={state} /> } : {}),
              ...(actions.length > 0
                ? {
                    actions: (
                      <Scope.Provider value={scope}>
                        <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-normal text-foreground", EVEN)}>
                          <Nodes nodes={actions} />
                        </div>
                      </Scope.Provider>
                    ),
                  }
                : {}),
            },
          }
        : {}),
    });
  }, [onFrame, tree, header, fill, shows, state, scope]);
  useLayoutEffect(() => () => onFrame?.(undefined), [onFrame]);
  useEffect(() => {
    if (problem) console.error(`gasho: a plugin's tree cannot be drawn: ${problem}`);
  }, [problem]);
  if (problem !== undefined) return <p className={cn("text-xs text-red-400", className)}>プラグインの画面を描けませんでした。</p>;
  // A tree with no nodes shows nothing.
  if (!shows) return null;
  return (
    <Scope.Provider value={scope}>
      <div ref={view} data-gasho-tree="" {...(fill ? { "data-gasho-fill": "" } : {})} className={cn("min-w-0 text-sm text-foreground", revision >= 2 && EVEN, fill && "flex h-full min-h-0 flex-col", className)}>
        {note}
        {header && !framed && <ViewHead header={header} actions={tree.actions} state={state} />}
        {tree.root && <NodeView key={tree.root.slot} node={tree.root} />}
      </div>
      {/* The dialog takes a press to close: it would stand over the screen for as long as nothing is pressed. */}
      <ViewDialog node={offline ? undefined : tree.dialog} />
    </Scope.Provider>
  );
}

/** The way back of a head: back in the history when that is where the person came from. */
function Back({ header, state }: { header: PluginViewHeader; state: ViewState }) {
  const back = header.back && destinationOf(header.back, state.host, parseHash(location.hash));
  if (!back) return null;
  return (
    <a
      href={back.href}
      aria-label="戻る"
      title="戻る"
      {...(back.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={(e) => {
        if (forBrowser(e) || !back.route) return;
        e.preventDefault();
        returnTo(back.route);
      }}
      className="-ml-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ArrowLeft aria-hidden className="size-4" />
    </a>
  );
}

/** The head of a view in a place that has none of its own. */
function ViewHead({ header, actions, state }: { header: PluginViewHeader; actions: readonly TreeNode[]; state: ViewState }) {
  return (
    <header className="mb-3 flex shrink-0 items-start gap-2">
      <Back header={header} state={state} />
      {header.icon && (
        <span className="grid h-6 shrink-0 place-items-center">
          <ToneIcon icon={header.icon} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold tracking-tight break-words">{header.title}</h2>
        {header.subtitle !== undefined && <p className="text-xs break-words text-muted-foreground">{header.subtitle}</p>}
      </div>
      {actions.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Nodes nodes={actions} />
        </div>
      )}
    </header>
  );
}
